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
  // facilitadora sobre o advisor, não do advisor sobre si mesmo. O grant de
  // update de advisor_profiles concede apenas (nome_publico, tecnicas, bio).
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

    const linha = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ status: string; prazo_padrao_dias: number }>(
        `select status, prazo_padrao_dias from public.advisor_profiles where user_id = $1`,
        [a.id],
      );
      return rows[0]!;
    });
    expect(linha).toEqual({ status: 'ativo', prazo_padrao_dias: 3 });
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
