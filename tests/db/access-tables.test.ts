import { beforeEach, describe, expect, it } from 'vitest';
import { asUser, createTestUser, resetDb, withServiceRole } from '../helpers/db';

async function promoverAdmin(userId: string) {
  await withServiceRole(async (c) => {
    await c.query(
      `update public.users set papel_plataforma = 'admin' where id = $1`,
      [userId],
    );
  });
}

describe('advisor_profiles, consents e audit_log', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('permite ao advisor ler o próprio perfil e não o de outro', async () => {
    const a = await createTestUser('advisor-a@exemplo.com');
    const b = await createTestUser('advisor-b@exemplo.com');
    await withServiceRole(async (c) => {
      await c.query(
        `insert into public.advisor_profiles (user_id, nome_publico, tecnicas)
         values ($1, 'Advisor A', array['radiestesia']),
                ($2, 'Advisor B', array['constelacao'])`,
        [a.id, b.id],
      );
    });

    const vistos = await asUser(a.id, async (c) => {
      const { rows } = await c.query<{ nome_publico: string }>(
        `select nome_publico from public.advisor_profiles order by nome_publico`,
      );
      return rows.map((r) => r.nome_publico);
    });

    expect(vistos).toEqual(['Advisor A']);
  });

  // Regressão intencional: `status` e `prazo_padrao_dias` são decisão da
  // facilitadora sobre o advisor, não do advisor sobre si mesmo. `tecnicas`
  // também: autodeclarar técnica seria incoerente com proteger status, e vira
  // problema quando a tela de atribuição filtrar advisors por técnica. O
  // grant de update de advisor_profiles concede apenas (nome_publico, bio).
  // O advisor consegue mudar o próprio nome_publico, e é recusado ao tentar
  // mudar o próprio status ou prazo_padrao_dias.
  it('permite ao advisor mudar o próprio nome_publico, mas recusa status e prazo_padrao_dias', async () => {
    const a = await createTestUser('advisor-grant@exemplo.com');
    await withServiceRole(async (c) => {
      await c.query(
        `insert into public.advisor_profiles (user_id, nome_publico, status, prazo_padrao_dias)
         values ($1, 'Nome Original', 'ativo', 3)`,
        [a.id],
      );
    });

    // `asUser` roda tudo numa transação sempre revertida (ver tests/helpers/db.ts),
    // então o efeito da escrita só é observável DENTRO da mesma sessão, antes do
    // rollback — não por uma consulta separada via withServiceRole depois.
    const nomeAtualizado = await asUser(a.id, async (c) => {
      await c.query(
        `update public.advisor_profiles set nome_publico = $1 where user_id = $2`,
        ['Nome Novo', a.id],
      );
      const { rows } = await c.query<{ nome_publico: string }>(
        `select nome_publico from public.advisor_profiles where user_id = $1`,
        [a.id],
      );
      return rows[0]!.nome_publico;
    });
    expect(nomeAtualizado).toBe('Nome Novo');

    await expect(
      asUser(a.id, async (c) => {
        await c.query(
          `update public.advisor_profiles set status = 'inativo' where user_id = $1`,
          [a.id],
        );
      }),
    ).rejects.toThrow(/permission denied|row-level security/i);

    await expect(
      asUser(a.id, async (c) => {
        await c.query(
          `update public.advisor_profiles set prazo_padrao_dias = 10 where user_id = $1`,
          [a.id],
        );
      }),
    ).rejects.toThrow(/permission denied|row-level security/i);

    // Nota: NÃO reler via withServiceRole após o `asUser` acima para "confirmar"
    // que os valores não mudaram — `asUser` roda tudo numa transação que é
    // SEMPRE revertida, então essa leitura passaria mesmo que o update tivesse
    // sido aceito (a asserção não provaria nada). O que mede a granularidade do
    // grant de fato é o catálogo: `has_column_privilege` por coluna. `tecnicas`
    // entra aqui também: é decisão da facilitadora, não autodeclarável.
    const colunas = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ coluna: string; tem: boolean }>(
        `select coluna,
                has_column_privilege('authenticated', 'public.advisor_profiles', coluna, 'UPDATE') as tem
           from unnest(array['nome_publico', 'bio', 'status', 'prazo_padrao_dias', 'tecnicas']) as coluna`,
      );
      return Object.fromEntries(rows.map((r) => [r.coluna, r.tem]));
    });
    expect(colunas).toEqual({
      nome_publico: true,
      bio: true,
      status: false,
      prazo_padrao_dias: false,
      tecnicas: false,
    });
  });

  it('permite ao usuário registrar e ler o próprio consentimento', async () => {
    const ana = await createTestUser('ana-consent@exemplo.com');

    await asUser(ana.id, async (c) => {
      await c.query(
        `insert into public.consents (user_id, tipo, versao_texto, texto_hash)
         values ($1, 'termos_de_uso', 'v1', 'abc123')`,
        [ana.id],
      );
      const { rows } = await c.query<{ tipo: string }>(
        `select tipo from public.consents`,
      );
      expect(rows.map((r) => r.tipo)).toEqual(['termos_de_uso']);
    });
  });

  it('impede registrar consentimento em nome de outra pessoa', async () => {
    const ana = await createTestUser('ana-c2@exemplo.com');
    const bruno = await createTestUser('bruno-c2@exemplo.com');

    await expect(
      asUser(ana.id, async (c) => {
        await c.query(
          `insert into public.consents (user_id, tipo, versao_texto, texto_hash)
           values ($1, 'termos_de_uso', 'v1', 'abc123')`,
          [bruno.id],
        );
      }),
    ).rejects.toThrow(/row-level security/i);
  });

  // docs/SECURITY_PRIVACY.md: "Revogação registrada, não apagada." Um cliente
  // não pode apagar nem adulterar o próprio histórico de consentimento — só
  // service_role grava revoked_at (via função de revogação, fora do escopo
  // desta tarefa). Aqui provamos que a permissão de tabela já fecha a porta:
  // authenticated não tem UPDATE nem DELETE em consents.
  it('não concede a nenhum cliente apagar ou alterar consentimento (revogação nunca some)', async () => {
    const privilegios = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ comando: string; papel: string; tem: boolean }>(
        `select comando, papel,
                has_table_privilege(papel, 'public.consents', comando) as tem
           from unnest(array['UPDATE','DELETE']) as comando,
                unnest(array['anon','authenticated']) as papel`,
      );
      return rows.filter((r) => r.tem).map((r) => `${r.papel} tem ${r.comando}`);
    });

    expect(privilegios).toEqual([]);
  });

  // Regressão do IMPORTANT 1 encontrado na revisão adversarial: o grant de
  // insert em consents era de tabela inteira, e o revisor inseriu, via
  // PostgREST autenticado, um consentimento com granted_at em 1970 e
  // revoked_at em 1969 — nascido já revogado, com data anterior à concessão.
  // O grant agora é por coluna: só (user_id, tipo, versao_texto, texto_hash).
  it('consents recusa insert que tente escrever granted_at ou revoked_at', async () => {
    const ana = await createTestUser('ana-c3@exemplo.com');

    await expect(
      asUser(ana.id, async (c) => {
        await c.query(
          `insert into public.consents (user_id, tipo, versao_texto, texto_hash, granted_at)
           values ($1, 'termos_de_uso', 'v1', 'abc123', '1970-01-01T00:00:00Z')`,
          [ana.id],
        );
      }),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      asUser(ana.id, async (c) => {
        await c.query(
          `insert into public.consents (user_id, tipo, versao_texto, texto_hash, revoked_at)
           values ($1, 'termos_de_uso', 'v1', 'abc123', '1969-01-01T00:00:00Z')`,
          [ana.id],
        );
      }),
    ).rejects.toThrow(/permission denied/i);

    // Insert legítimo, só com as 4 colunas concedidas: passa, e granted_at vem
    // do default — nunca do corpo da requisição. Lido DENTRO da mesma sessão
    // `asUser`, que sempre reverte a transação ao final.
    const gravado = await asUser(ana.id, async (c) => {
      await c.query(
        `insert into public.consents (user_id, tipo, versao_texto, texto_hash)
         values ($1, 'termos_de_uso', 'v1', 'abc123')`,
        [ana.id],
      );
      const { rows } = await c.query<{ granted_at: Date; revoked_at: Date | null }>(
        `select granted_at, revoked_at from public.consents where user_id = $1`,
        [ana.id],
      );
      return rows[0]!;
    });

    expect(gravado.revoked_at).toBeNull();
    expect(gravado.granted_at).toBeInstanceOf(Date);
  });

  // A check constraint é a última linha de defesa: mesmo service_role, que tem
  // update completo em consents, não consegue gravar uma revogação anterior à
  // concessão.
  it('a constraint consents_revogacao_posterior recusa revoked_at anterior a granted_at', async () => {
    const ana = await createTestUser('ana-c4@exemplo.com');

    await expect(
      withServiceRole(async (c) => {
        await c.query(
          `insert into public.consents (user_id, tipo, versao_texto, texto_hash, granted_at, revoked_at)
           values ($1, 'termos_de_uso', 'v1', 'abc123', '1970-01-01T00:00:00Z', '1969-01-01T00:00:00Z')`,
          [ana.id],
        );
      }),
    ).rejects.toThrow(/consents_revogacao_posterior/);
  });

  it('não expõe o log de auditoria a usuário comum', async () => {
    const ana = await createTestUser('ana-audit@exemplo.com');
    await withServiceRole(async (c) => {
      await c.query(
        `insert into public.audit_log (actor_user_id, acao, recurso_tipo, recurso_id)
         values ($1, 'teste', 'nenhum', 'x')`,
        [ana.id],
      );
    });

    const total = await asUser(ana.id, async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.audit_log`,
      );
      return Number(rows[0]!.n);
    });

    expect(total).toBe(0);
  });

  it('expõe o log de auditoria ao admin', async () => {
    const admin = await createTestUser('admin-audit@exemplo.com');
    await promoverAdmin(admin.id);
    await withServiceRole(async (c) => {
      await c.query(
        `insert into public.audit_log (actor_user_id, acao, recurso_tipo, recurso_id)
         values ($1, 'teste', 'nenhum', 'x')`,
        [admin.id],
      );
    });

    const total = await asUser(admin.id, async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.audit_log`,
      );
      return Number(rows[0]!.n);
    });

    expect(total).toBe(1);
  });

  // Mesma lógica do teste de vínculos na Tarefa 3: a recusa vem da permissão de
  // tabela (authenticated só tem select em audit_log), não da política. Afirmamos
  // o resultado — nada foi gravado — e não a mensagem de uma camada específica.
  it('impede usuário comum de escrever no log de auditoria', async () => {
    const ana = await createTestUser('ana-audit2@exemplo.com');

    await expect(
      asUser(ana.id, async (c) => {
        await c.query(
          `insert into public.audit_log (actor_user_id, acao, recurso_tipo, recurso_id)
           values ($1, 'forjado', 'nenhum', 'x')`,
          [ana.id],
        );
      }),
    ).rejects.toThrow(/permission denied|row-level security/i);

    const total = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.audit_log where acao = 'forjado'`,
      );
      return Number(rows[0]!.n);
    });

    expect(total).toBe(0);
  });

  // Invariante de desenho: o log é append-only e escrito só por service_role.
  it('não concede escrita de auditoria a nenhum cliente', async () => {
    const privilegios = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ comando: string; papel: string; tem: boolean }>(
        `select comando, papel,
                has_table_privilege(papel, 'public.audit_log', comando) as tem
           from unnest(array['INSERT','UPDATE','DELETE']) as comando,
                unnest(array['anon','authenticated'])     as papel`,
      );
      return rows.filter((r) => r.tem).map((r) => `${r.papel} tem ${r.comando}`);
    });

    expect(privilegios).toEqual([]);
  });
});
