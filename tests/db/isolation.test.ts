import { beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { asUser, createTestUser, publicTables, resetDb, withServiceRole } from '../helpers/db';

type Cenario = {
  anaId: string;
  brunoId: string;
  orgAId: string;
  orgBId: string;
};

let cenario: Cenario;

/**
 * Classificação de eixo de isolamento por tabela. Toda tabela em `public`
 * precisa aparecer aqui, comparada abaixo contra `publicTables`. Criar uma
 * tabela nova sem classificá-la quebra o teste de cobertura — é a diferença
 * entre uma rede que cresce com o schema e uma que envelhece em silêncio.
 *
 * `'org_id'` e `'user_id'` dizem "esta tabela entra na varredura genérica
 * daquele eixo". Qualquer outro valor é a verificação dedicada e o motivo de
 * ela não caber num dos dois eixos genéricos.
 */
const EIXO_DE_ISOLAMENTO: Record<string, string> = {
  organizations:
    'dedicado — a própria linha É a organização (coluna id); não existe ' +
    'coluna org_id nem user_id para varrer. Verificado no teste ' +
    '"a organização alheia não aparece em organizations".',
  users:
    'dedicado — a própria linha É a pessoa (coluna id); não existe coluna ' +
    'user_id para varrer (outras tabelas referenciam este id, esta não tem ' +
    'a coluna). Verificado por users_le_proprio_ou_admin em tests/db/users.test.ts.',
  org_members: 'org_id',
  advisor_profiles: 'user_id',
  consents: 'user_id',
  audit_log: 'org_id',
  invitations: 'org_id',
};

/** Tabelas do schema public que carregam org_id. */
async function tabelasComOrgId(c: Client): Promise<string[]> {
  const { rows } = await c.query<{ table_name: string }>(
    `select c.table_name
       from information_schema.columns c
       join pg_tables t
         on t.schemaname = c.table_schema and t.tablename = c.table_name
      where c.table_schema = 'public'
        and c.column_name = 'org_id'
        and t.tablename not like 'supabase_%'
      order by c.table_name`,
  );
  return rows.map((r) => r.table_name);
}

/**
 * Tabelas do schema public que carregam user_id — o segundo eixo de
 * isolamento. `consents` e `advisor_profiles` não têm org_id: são chaveadas
 * por pessoa, não por organização, e ficavam sem guarda alguma até esta
 * correção.
 */
async function tabelasComUserId(c: Client): Promise<string[]> {
  const { rows } = await c.query<{ table_name: string }>(
    `select c.table_name
       from information_schema.columns c
       join pg_tables t
         on t.schemaname = c.table_schema and t.tablename = c.table_name
      where c.table_schema = 'public'
        and c.column_name = 'user_id'
        and t.tablename not like 'supabase_%'
      order by c.table_name`,
  );
  return rows.map((r) => r.table_name);
}

beforeAll(async () => {
  await resetDb();

  const ana = await createTestUser('ana-iso@exemplo.com', { nome: 'Ana' });
  const bruno = await createTestUser('bruno-iso@exemplo.com', { nome: 'Bruno' });

  const { orgAId, orgBId } = await withServiceRole(async (c) => {
    const a = await c.query<{ id: string }>(
      `insert into public.organizations (nome, slug) values ('Org A', 'org-a-iso') returning id`,
    );
    const b = await c.query<{ id: string }>(
      `insert into public.organizations (nome, slug) values ('Org B', 'org-b-iso') returning id`,
    );
    const orgA = a.rows[0]!.id;
    const orgB = b.rows[0]!.id;

    await c.query(
      `insert into public.org_members (org_id, user_id, papel)
       values ($1, $2, 'owner'), ($3, $4, 'owner')`,
      [orgA, ana.id, orgB, bruno.id],
    );

    // Uma linha de auditoria em cada organização, para haver o que vazar.
    //
    // `$2::uuid` explícito na coluna org_id: $2 também aparece com `::text`
    // (para recurso_id) na mesma instrução, e no PostgreSQL um placeholder
    // tem um único tipo por instrução preparada — não um tipo por ocorrência.
    // Sem o cast aqui, o servidor resolve $2 como `text` (a primeira forma
    // que encontra) e rejeita a segunda ocorrência, onde a coluna espera
    // `uuid`. Isto é resolução de tipo de parâmetro do próprio Postgres —
    // reproduz-se em psql puro, sem driver nenhum:
    //   prepare p as insert into t (a,b,c) values ($1, $2::text, $2);
    // Não é defeito de inferência do node-pg.
    await c.query(
      `insert into public.audit_log (actor_user_id, acao, recurso_tipo, recurso_id, org_id)
       values ($1, 'criou_org', 'organization', $2::text, $2::uuid),
              ($3, 'criou_org', 'organization', $4::text, $4::uuid)`,
      [ana.id, orgA, bruno.id, orgB],
    );

    // Uma linha de cada um em toda tabela chaveada por user_id, para haver o
    // que vazar no eixo de pessoa (ver EIXO_DE_ISOLAMENTO).
    await c.query(
      `insert into public.advisor_profiles (user_id, nome_publico)
       values ($1, 'Perfil de Ana'), ($2, 'Perfil de Bruno')`,
      [ana.id, bruno.id],
    );

    await c.query(
      `insert into public.consents (user_id, tipo, versao_texto, texto_hash)
       values ($1, 'termos_de_uso', 'v1', 'hash-ana'),
              ($2, 'termos_de_uso', 'v1', 'hash-bruno')`,
      [ana.id, bruno.id],
    );

    // Convite da Org B: a linha que Ana não pode ver na varredura de org_id.
    // `criado_por` exige um usuário existente; use o id de Bruno.
    await c.query(
      `insert into public.invitations
         (org_id, email, papel_destino, token_hash, expira_em, criado_por)
       values ($1, 'convidado-orgb@exemplo.com', 'owner', 'hash-cenario-orgb',
               now() + interval '7 days', $2)`,
      [orgB, bruno.id],
    );

    return { orgAId: orgA, orgBId: orgB };
  });

  cenario = { anaId: ana.id, brunoId: bruno.id, orgAId, orgBId };
});

describe('isolamento entre organizações', () => {
  it('encontra ao menos uma tabela com org_id para verificar', async () => {
    const tabelas = await withServiceRole(tabelasComOrgId);
    expect(tabelas.length).toBeGreaterThan(0);
  });

  // ESTE TESTE É O QUE IMPEDE A VARREDURA DE VIRAR TEATRO.
  //
  // A varredura descobre tabelas por introspecção, mas o cenário é semeado à
  // mão. Sem esta verificação, no dia em que a Fatia 1 criar `cases`, a
  // varredura passaria a incluí-la, não encontraria linha alguma da Org B,
  // contaria zero, e reportaria "sem vazamento" — verde, sem nunca ter testado
  // nada. Um teste de isolamento que degrada em silêncio é pior que teste
  // nenhum, porque produz confiança injustificada exatamente onde a falha é
  // invisível e cara.
  //
  // Falhar aqui NÃO é sinal de vazamento: é a suíte avisando que uma tabela
  // nova precisa de linha no cenário do `beforeAll`. Semeie a tabela; nunca
  // remova a tabela da varredura.
  it('o cenário semeia linha da Org B em toda tabela com org_id', async () => {
    const semCobertura = await withServiceRole(async (c) => {
      const tabelas = await tabelasComOrgId(c);
      const faltando: string[] = [];
      for (const tabela of tabelas) {
        const { rows } = await c.query<{ n: string }>(
          `select count(*)::text as n from public."${tabela}" where org_id = $1`,
          [cenario.orgBId],
        );
        if (Number(rows[0]!.n) === 0) faltando.push(tabela);
      }
      return faltando;
    });

    expect(semCobertura).toEqual([]);
  });

  // Controle positivo. Sem ele, uma política quebrada para `using (false)` em
  // toda tabela deixaria a suíte de isolamento inteira verde: nada vaza porque
  // nada é legível. O teste não saberia distinguir "isolado corretamente" de
  // "produto quebrado". Ana precisa enxergar as linhas DELA.
  it('a própria organização continua visível — o isolamento não é cegueira', async () => {
    const vistos = await asUser(cenario.anaId, async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.org_members where org_id = $1`,
        [cenario.orgAId],
      );
      return Number(rows[0]!.n);
    });

    expect(vistos).toBeGreaterThan(0);
  });

  it('nenhuma tabela com org_id devolve linhas da organização alheia', async () => {
    const tabelas = await withServiceRole(tabelasComOrgId);

    const vazamentos: string[] = [];
    for (const tabela of tabelas) {
      const n = await asUser(cenario.anaId, async (c) => {
        const { rows } = await c.query<{ n: string }>(
          `select count(*)::text as n from public."${tabela}" where org_id = $1`,
          [cenario.orgBId],
        );
        return Number(rows[0]!.n);
      });
      if (n > 0) vazamentos.push(`${tabela}: ${n} linha(s)`);
    }

    expect(vazamentos).toEqual([]);
  });

  it('a organização alheia não aparece em organizations', async () => {
    const ids = await asUser(cenario.anaId, async (c) => {
      const { rows } = await c.query<{ id: string }>(`select id from public.organizations`);
      return rows.map((r) => r.id);
    });

    expect(ids).toEqual([cenario.orgAId]);
  });

  // A recusa vem da permissão de tabela (authenticated não tem insert em
  // org_members), não da política. Nenhuma configuração produz as duas coisas:
  // sem grant, o Postgres responde `permission denied` antes de consultar
  // qualquer política. Por isso afirmamos o RESULTADO — a linha não existe —
  // e não a mensagem de uma camada específica. Qual camada recusou é detalhe de
  // implementação; que a escrita não aconteça é a garantia.
  it('nenhuma tabela com org_id aceita escrita para a organização alheia', async () => {
    await expect(
      asUser(cenario.anaId, async (c) => {
        await c.query(
          `insert into public.org_members (org_id, user_id, papel)
           values ($1, $2, 'member')`,
          [cenario.orgBId, cenario.anaId],
        );
      }),
    ).rejects.toThrow(/permission denied|row-level security/i);

    const vinculos = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.org_members
          where org_id = $1 and user_id = $2`,
        [cenario.orgBId, cenario.anaId],
      );
      return Number(rows[0]!.n);
    });

    expect(vinculos).toBe(0);
  });

  // `solitario` passa a nascer como advisor, não como owner. "Advisor nunca
  // acessa a organização" (docs/SECURITY_PRIVACY.md) é regra inviolável do
  // produto: antes, este teste cobria o comportamento certo por acidente
  // (owner sem organização), sem nunca exercitar o papel que a regra nomeia.
  it('um usuário sem organização não enxerga nada (papel advisor)', async () => {
    const solitario = await createTestUser('solitario@exemplo.com');
    await withServiceRole(async (c) => {
      await c.query(`update public.users set papel_plataforma = 'advisor' where id = $1`, [
        solitario.id,
      ]);
    });

    const total = await asUser(solitario.id, async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.organizations`,
      );
      return Number(rows[0]!.n);
    });

    expect(total).toBe(0);
  });

  // Segunda revisão adversarial, IMPORTANT — "o advisor não tem eixo de
  // varredura". `org_id` não diz nada sobre o advisor (ele não pertence a
  // organização alguma) e `user_id` não o alcança pelo nome da coluna — as
  // duas varreduras genéricas acima nunca examinam o papel que a regra
  // "advisor nunca acessa a organização" (docs/SECURITY_PRIVACY.md) protege.
  // Este teste varre TODAS as tabelas dos dois eixos e afirma que um advisor,
  // sem atribuição alguma (Fatia Vertical 2 ainda não existe), não enxerga
  // linha nenhuma — nem de organização, nem de outra pessoa.
  it('advisor não vê linha alguma em nenhuma tabela dos dois eixos de isolamento', async () => {
    const advisorSolitario = await createTestUser('advisor-eixo@exemplo.com');
    await withServiceRole(async (c) => {
      await c.query(`update public.users set papel_plataforma = 'advisor' where id = $1`, [
        advisorSolitario.id,
      ]);
    });

    const tabelas = await withServiceRole(async (c) => {
      const comOrgId = await tabelasComOrgId(c);
      const comUserId = await tabelasComUserId(c);
      return [...new Set([...comOrgId, ...comUserId])];
    });

    const vistos: string[] = [];
    for (const tabela of tabelas) {
      const n = await asUser(advisorSolitario.id, async (c) => {
        const { rows } = await c.query<{ n: string }>(
          `select count(*)::text as n from public."${tabela}"`,
        );
        return Number(rows[0]!.n);
      });
      if (n > 0) vistos.push(`${tabela}: ${n} linha(s)`);
    }

    expect(vistos).toEqual([]);
  });

  // Assimetria conhecida, deliberadamente não corrigida agora.
  // `organizations_le_das_proprias` tem ramo `is_admin()`; `org_members_le_da_propria_org`
  // não. A facilitadora enxerga toda organização e NENHUM membro delas. Não é
  // vazamento — falha fechada — mas é assimetria não intencional que o painel
  // do Fluxo 5 vai encontrar. Não ampliamos o acesso agora porque nada consome
  // essa leitura ainda, e alargar permissão sem consumidor é o oposto de
  // "seguro > conveniente". Este teste afirma o comportamento ATUAL para que a
  // mudança, quando vier, seja uma decisão registrada — não um efeito colateral
  // notado tarde demais.
  it('admin vê toda organização mas nenhum org_member — assimetria conhecida', async () => {
    const admin = await createTestUser('admin-iso@exemplo.com');
    await withServiceRole(async (c) => {
      await c.query(`update public.users set papel_plataforma = 'admin' where id = $1`, [
        admin.id,
      ]);
    });

    // Contagem RELATIVA, não absoluta (Correção d, segunda revisão
    // adversarial). Um `toBe(2)` sobre o total da tabela só é verde pela
    // ordem de execução: outros testes deste arquivo criam organizações sem
    // limpar, e `--sequence.shuffle.tests` embaralha essa ordem. Afirmamos
    // que as DUAS organizações do cenário estão entre as visíveis ao admin,
    // não quantas existem no total.
    const orgsVisiveis = await asUser(admin.id, async (c) => {
      const { rows } = await c.query<{ id: string }>(`select id from public.organizations`);
      return rows.map((r) => r.id);
    });
    expect(orgsVisiveis).toEqual(expect.arrayContaining([cenario.orgAId, cenario.orgBId]));

    const membrosVisiveis = await asUser(admin.id, async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.org_members`,
      );
      return Number(rows[0]!.n);
    });
    expect(membrosVisiveis).toBe(0);
  });

  // --------------------------------------------------------------------
  // Classificação de cobertura — IMPORTANT 1.
  // --------------------------------------------------------------------

  it('toda tabela de public está classificada por eixo de isolamento', async () => {
    const tabelas = await withServiceRole(publicTables);
    const semClassificacao = tabelas.filter((t) => !(t in EIXO_DE_ISOLAMENTO));
    expect(semClassificacao).toEqual([]);
  });

  // Defesa contra a classificação e a realidade do catálogo divergirem: uma
  // tabela marcada 'org_id' precisa de fato ter a coluna org_id (e vice-versa),
  // senão a varredura genérica nunca chegaria a examiná-la.
  it('a classificação por eixo bate com as colunas reais do catálogo', async () => {
    const [comOrgId, comUserId] = await withServiceRole(async (c) => {
      return [await tabelasComOrgId(c), await tabelasComUserId(c)];
    });

    for (const [tabela, eixo] of Object.entries(EIXO_DE_ISOLAMENTO)) {
      if (eixo === 'org_id') expect(comOrgId).toContain(tabela);
      if (eixo === 'user_id') expect(comUserId).toContain(tabela);
    }
  });

  // Ponto cego que a varredura genérica de org_id NÃO cobre. Convite de
  // advisor tem org_id NULO por constraint (invitations_org_coerente). Uma
  // linha com org_id nulo é invisível para a varredura do eixo org_id: ela
  // compara com o id da outra organização, e `null` não casa com nada. Ou
  // seja, a varredura sozinha diria "sem vazamento" mesmo que a política
  // estivesse escancarada para convites de advisor. Teste dedicado.
  it('convite de advisor (org_id nulo) não aparece para cliente autenticado', async () => {
    await withServiceRole(async (c) => {
      await c.query(
        `insert into public.invitations
           (org_id, email, papel_destino, token_hash, expira_em, criado_por)
         values (null, 'advisor-convidado@exemplo.com', 'advisor', 'hash-advisor-nulo',
                 now() + interval '7 days', $1)`,
        [cenario.brunoId],
      );
    });

    const visiveis = await asUser(cenario.anaId, async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.invitations`,
      );
      return Number(rows[0]!.n);
    });

    // Ana é `owner`, não admin. A política é is_admin() — ela não vê NENHUM
    // convite, nem os da própria organização, nem os de advisor sem org.
    expect(visiveis).toBe(0);
  });

  // --------------------------------------------------------------------
  // Segundo eixo — CRITICAL 1. `consents` e `advisor_profiles` não têm
  // org_id: são chaveadas por pessoa. Sem esta varredura, quebrar
  // `consents_le_proprio_ou_admin` para `using (true)` deixava a suíte
  // inteira verde, e todo usuário autenticado passava a ler o histórico de
  // consentimento de todo mundo.
  // --------------------------------------------------------------------

  it('encontra ao menos uma tabela com user_id para verificar', async () => {
    const tabelas = await withServiceRole(tabelasComUserId);
    expect(tabelas.length).toBeGreaterThan(0);
  });

  // Mesmo raciocínio do teste equivalente em org_id: guarda de cobertura de
  // cenário, para que a varredura nunca reporte "sem vazamento" por falta de
  // dado a vazar.
  it('o cenário semeia linha de Bruno em toda tabela com user_id', async () => {
    const semCobertura = await withServiceRole(async (c) => {
      const tabelas = await tabelasComUserId(c);
      const faltando: string[] = [];
      for (const tabela of tabelas) {
        const { rows } = await c.query<{ n: string }>(
          `select count(*)::text as n from public."${tabela}" where user_id = $1`,
          [cenario.brunoId],
        );
        if (Number(rows[0]!.n) === 0) faltando.push(tabela);
      }
      return faltando;
    });

    expect(semCobertura).toEqual([]);
  });

  it('nenhuma tabela com user_id devolve linhas da pessoa alheia', async () => {
    const tabelas = await withServiceRole(tabelasComUserId);

    const vazamentos: string[] = [];
    for (const tabela of tabelas) {
      const n = await asUser(cenario.anaId, async (c) => {
        const { rows } = await c.query<{ n: string }>(
          `select count(*)::text as n from public."${tabela}" where user_id = $1`,
          [cenario.brunoId],
        );
        return Number(rows[0]!.n);
      });
      if (n > 0) vazamentos.push(`${tabela}: ${n} linha(s)`);
    }

    expect(vazamentos).toEqual([]);
  });

  // --------------------------------------------------------------------
  // Escrita cruzada — CRITICAL 2. Ver a constraint global: uma escrita
  // recusada pela cláusula `using` da RLS não lança exceção, ela devolve
  // `UPDATE 0` em silêncio. `rejects.toThrow(...)` é o instrumento ERRADO
  // aqui — passaria com a política quebrada. Por isso afirmamos
  // `rowCount === 0` e confirmamos por service_role que o valor não mudou.
  // `authenticated` tem grant de update em exatamente três lugares:
  // organizations (nome), users (nome) e advisor_profiles (nome_publico, bio).
  //
  // Escolha do ATOR em cada teste, verificada manualmente contra o banco vivo
  // antes de escrever o teste: para uma linha totalmente ESTRANHA ao ator (ex.:
  // Ana tentando escrever na Org B, da qual não é membro), o UPDATE já é
  // bloqueado duas vezes — pela política de SELECT da tabela (a linha nem
  // existe do ponto de vista de quem consulta: sem candidatos, sem `using` do
  // UPDATE sendo sequer avaliado) e pela política de UPDATE. Quebrar só a
  // cláusula `using` do UPDATE não muda o resultado observável nesse caso: com
  // a política certa OU quebrada, o comando afeta 0 linhas, silenciosamente —
  // um teste construído assim NUNCA acusaria a quebra, não porque o teste
  // esteja errado, mas porque a política de SELECT já protege por completo.
  //
  // Para exercitar de fato a cláusula `using` do UPDATE, isolada da política
  // de SELECT, o ator precisa ENXERGAR a linha alvo sem ter direito de
  // editá-la. Com a política correta, `using` recusa mesmo assim e o
  // resultado continua silencioso (UPDATE 0). Com `using (true)`, a linha
  // passa a ser candidata e a decisão cai inteira sobre o `with check`
  // (inalterado) — que RECUSA e LANÇA ERRO ("new row violates row-level
  // security policy"), porque violação de `with check` sempre lança, ao
  // contrário de `using`. Por isso estes três testes usam um ator com
  // visibilidade cruzada (membro não-owner, ou admin) em vez de um estranho
  // completo — e por isso, quando a política é quebrada, a prova obrigatória
  // (ver relatório) captura uma mensagem de erro, não um rowCount diferente:
  // o teste "acusa" ao falhar com exceção, exatamente como deve.
  // --------------------------------------------------------------------

  it('escrita cruzada: membro não-owner não renomeia a organização (organizations.nome)', async () => {
    const carla = await createTestUser('carla-iso@exemplo.com', { nome: 'Carla' });
    const davi = await createTestUser('davi-iso@exemplo.com', { nome: 'Davi' });

    const orgDId = await withServiceRole(async (c) => {
      const orgC = await c.query<{ id: string }>(
        `insert into public.organizations (nome, slug) values ('Org C', 'org-c-iso') returning id`,
      );
      const orgD = await c.query<{ id: string }>(
        `insert into public.organizations (nome, slug) values ('Org D', 'org-d-iso') returning id`,
      );
      // Carla é owner da própria org (C) e MEMBRA — não owner — da org D.
      // Isso a torna capaz de ENXERGAR a org D (política de SELECT) sem ter
      // direito de editá-la (política de UPDATE exige papel = 'owner').
      await c.query(
        `insert into public.org_members (org_id, user_id, papel)
         values ($1, $2, 'owner'), ($3, $4, 'owner'), ($3, $2, 'member')`,
        [orgC.rows[0]!.id, carla.id, orgD.rows[0]!.id, davi.id],
      );
      return orgD.rows[0]!.id;
    });

    // Correção (b), segunda revisão adversarial: o raciocínio do teste só vale
    // se Carla ENXERGA a org D antes de tentar escrever nela. Sem esta
    // afirmação, se o ramo que a torna visível desaparecer um dia da política
    // de SELECT, este teste degrada para o caso duplamente bloqueado (ver
    // comentário acima) e continua verde para sempre, sem nunca voltar a
    // exercitar a cláusula `using` do UPDATE.
    const orgDVisivel = await asUser(carla.id, async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.organizations where id = $1`,
        [orgDId],
      );
      return Number(rows[0]!.n);
    });
    expect(orgDVisivel).toBe(1);

    const resultado = await asUser(carla.id, async (c) => {
      return c.query(`update public.organizations set nome = 'hackeado' where id = $1`, [orgDId]);
    });

    expect(resultado.rowCount).toBe(0);

    const nome = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ nome: string }>(
        `select nome from public.organizations where id = $1`,
        [orgDId],
      );
      return rows[0]!.nome;
    });
    expect(nome).toBe('Org D');
  });

  it('escrita cruzada: admin não renomeia outro usuário (users.nome)', async () => {
    const admin = await createTestUser('admin-escrita-iso@exemplo.com');
    await withServiceRole(async (c) => {
      await c.query(`update public.users set papel_plataforma = 'admin' where id = $1`, [
        admin.id,
      ]);
    });

    // Admin enxerga a linha de Bruno (ramo is_admin() da política de SELECT de
    // users), mas a política de UPDATE não tem ramo is_admin() — só o próprio
    // usuário edita o próprio nome.
    //
    // Correção (b): afirmar a pré-condição antes do UPDATE. Ver o comentário
    // equivalente no teste de organizations, acima.
    const brunoVisivel = await asUser(admin.id, async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.users where id = $1`,
        [cenario.brunoId],
      );
      return Number(rows[0]!.n);
    });
    expect(brunoVisivel).toBe(1);

    const resultado = await asUser(admin.id, async (c) => {
      return c.query(`update public.users set nome = 'hackeado' where id = $1`, [
        cenario.brunoId,
      ]);
    });

    expect(resultado.rowCount).toBe(0);

    const nome = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ nome: string }>(`select nome from public.users where id = $1`, [
        cenario.brunoId,
      ]);
      return rows[0]!.nome;
    });
    expect(nome).toBe('Bruno');
  });

  it('escrita cruzada: admin não altera o perfil público de outro advisor (advisor_profiles.nome_publico)', async () => {
    const admin = await createTestUser('admin-escrita2-iso@exemplo.com');
    await withServiceRole(async (c) => {
      await c.query(`update public.users set papel_plataforma = 'admin' where id = $1`, [
        admin.id,
      ]);
    });

    // Mesmo raciocínio: admin enxerga o perfil de Bruno (ramo is_admin() do
    // SELECT de advisor_profiles), mas a política de UPDATE exige
    // user_id = auth.uid() sem exceção para admin.
    //
    // Correção (b): afirmar a pré-condição antes do UPDATE.
    const perfilVisivel = await asUser(admin.id, async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.advisor_profiles where user_id = $1`,
        [cenario.brunoId],
      );
      return Number(rows[0]!.n);
    });
    expect(perfilVisivel).toBe(1);

    const resultado = await asUser(admin.id, async (c) => {
      return c.query(
        `update public.advisor_profiles set nome_publico = 'hackeado' where user_id = $1`,
        [cenario.brunoId],
      );
    });

    expect(resultado.rowCount).toBe(0);

    const nomePublico = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ nome_publico: string }>(
        `select nome_publico from public.advisor_profiles where user_id = $1`,
        [cenario.brunoId],
      );
      return rows[0]!.nome_publico;
    });
    expect(nomePublico).toBe('Perfil de Bruno');
  });

  // --------------------------------------------------------------------
  // Escrita cruzada SEM WHERE — CRITICAL da segunda revisão adversarial.
  //
  // Os três testes acima usam `where id = $1` / `where user_id = $1`. Ver a
  // constraint global: no PostgreSQL, um UPDATE só exige privilégio de
  // leitura quando REFERENCIA colunas — num `where`, num `returning`, do
  // lado direito de uma atribuição. Sem isso, a política de SELECT NUNCA é
  // avaliada, e a cláusula `using` do UPDATE passa a ser a ÚNICA porta. Os
  // três testes com `where`, portanto, medem a política de SELECT, não a de
  // UPDATE — provado pelo revisor: `advisor_profiles_atualiza_proprio`
  // quebrada para `using (user_id = auth.uid() or (select
  // public.platform_role()) = 'owner')` — chaveando no ATRIBUTO do ator em
  // vez da POSSE da linha — deixa a suíte inteira verde, enquanto uma
  // empresária comum (papel_plataforma = 'owner', o padrão de todo cliente
  // real) reescreve nome_publico e bio de TODO advisor com um único
  // `update ... set ...` sem `where`.
  //
  // ARMADILHA DESCOBERTA AO ESCREVER ESTE TESTE, registrada aqui porque é
  // fácil repeti-la: uma primeira versão usou `returning id` para capturar
  // exatamente quais linhas o UPDATE tocou. Isso está ERRADO — `returning`
  // REFERENCIA a coluna devolvida, e por isso, pela mesma regra do
  // PostgreSQL citada acima, reintroduz a avaliação da política de SELECT
  // exatamente como um `where` faria. E atenção ao mecanismo, porque é
  // contraintuitivo: a política de SELECT reintroduzida por `returning` NÃO
  // esconde do resultado linhas que já foram escritas — ela restringe quais
  // linhas são CANDIDATAS à escrita, igualzinho a um `where`. Verificado em
  // `psql` contra este banco, numa tabela de sondagem com `select using
  // (dono = <eu>)` e `update using (true)`, três linhas, uma minha:
  // `update probe set txt='X' returning id` devolveu `UPDATE 1` e as duas
  // linhas alheias permaneceram intactas; o MESMO update sem `returning`
  // devolveu `UPDATE 3` e reescreveu as três. Ou seja: um teste com
  // `returning` teria ficado verde com a política quebrada — não porque a
  // escrita indevida tivesse acontecido escondida, mas porque o `returning`
  // teria impedido a escrita indevida que o comando real, sem `returning`,
  // faz. O falso-negativo é o mesmo tipo que esta rodada existe para
  // eliminar. Por isso os três testes abaixo usam UPDATE cru — nenhum
  // `where`, nenhum `returning`, nenhuma coluna do lado direito de um SET —
  // e leem o resultado por duas vias: `rowCount` (contagem exata das linhas
  // tocadas pela instrução) e uma segunda consulta, dentro da MESMA
  // transação, com `reset role` de volta a `postgres` (superusuário, ignora
  // RLS) para ler o valor real da linha alheia. `reset role` é necessário —
  // e não uma leitura separada por `service_role` numa conexão nova — porque
  // `asUser` sempre reverte a transação no `finally` (ver o comentário em
  // tests/db/users.test.ts): uma consulta por uma conexão externa, feita
  // DEPOIS do `asUser` retornar, encontraria sempre o estado original,
  // tenha a política funcionado ou não, e a confirmação seria vazia por
  // construção. Ler dentro da mesma transação, antes do rollback, é a única
  // forma de observar o que o UPDATE realmente tocou.
  //
  // CUIDADO AO COPIAR ESTE PADRÃO: depois do `reset role`, a conexão é
  // superusuário e a RLS está DESLIGADA. Nada que dependa de RLS pode vir
  // depois dessa chamada — uma asserção colocada ali passaria por construção,
  // verde e vazia. Nos três testes abaixo o `reset role` é sempre a penúltima
  // instrução, depois de o `rowCount` já ter sido capturado, e o que vem
  // depois é uma leitura que falha alto se algo estiver errado.
  //
  // Cada teste abaixo usa um ator com papel_plataforma = 'owner' — o cliente
  // comum, não um admin. Dois dos três testes acima usam ator admin, e
  // qualquer quebra cujo ramo permissivo exclua admins seria invisível para
  // eles; aqui o ator é exatamente quem a plataforma tem aos milhares.
  // --------------------------------------------------------------------

  it('organizations: sem WHERE, o UPDATE afeta só a própria linha (organizations.nome)', async () => {
    const elias = await createTestUser('elias-semwhere@exemplo.com', { nome: 'Elias' });
    const fernanda = await createTestUser('fernanda-semwhere@exemplo.com', { nome: 'Fernanda' });

    const { orgEliasId, orgFernandaId } = await withServiceRole(async (c) => {
      const e = await c.query<{ id: string }>(
        `insert into public.organizations (nome, slug) values ('Org Elias', 'org-elias-semwhere') returning id`,
      );
      const f = await c.query<{ id: string }>(
        `insert into public.organizations (nome, slug) values ('Org Fernanda', 'org-fernanda-semwhere') returning id`,
      );
      await c.query(
        `insert into public.org_members (org_id, user_id, papel)
         values ($1, $2, 'owner'), ($3, $4, 'owner')`,
        [e.rows[0]!.id, elias.id, f.rows[0]!.id, fernanda.id],
      );
      return { orgEliasId: e.rows[0]!.id, orgFernandaId: f.rows[0]!.id };
    });

    // Correção (b): pré-condição — Elias enxerga a própria organização.
    const visivel = await asUser(elias.id, async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.organizations where id = $1`,
        [orgEliasId],
      );
      return Number(rows[0]!.n);
    });
    expect(visivel).toBe(1);

    const { rowCount, nomeFernanda } = await asUser(elias.id, async (c) => {
      // Nenhum `where`, nenhum `returning`: só a cláusula `using` do UPDATE
      // decide quais linhas são candidatas.
      const upd = await c.query(`update public.organizations set nome = 'sequestrado'`);
      // `reset role` volta ao papel de login da conexão (postgres,
      // superusuário) DENTRO da mesma transação — a única forma de observar
      // o valor real antes do rollback obrigatório do `asUser`.
      await c.query('reset role');
      const { rows } = await c.query<{ nome: string }>(
        `select nome from public.organizations where id = $1`,
        [orgFernandaId],
      );
      return { rowCount: upd.rowCount, nomeFernanda: rows[0]!.nome };
    });

    expect(rowCount).toBe(1);
    expect(nomeFernanda).toBe('Org Fernanda');
  });

  it('users: sem WHERE, o UPDATE afeta só a própria linha (users.nome)', async () => {
    const gabriel = await createTestUser('gabriel-semwhere@exemplo.com', { nome: 'Gabriel' });
    const helena = await createTestUser('helena-semwhere@exemplo.com', { nome: 'Helena' });

    const visivel = await asUser(gabriel.id, async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.users where id = $1`,
        [gabriel.id],
      );
      return Number(rows[0]!.n);
    });
    expect(visivel).toBe(1);

    const { rowCount, nomeHelena } = await asUser(gabriel.id, async (c) => {
      const upd = await c.query(`update public.users set nome = 'sequestrado'`);
      await c.query('reset role');
      const { rows } = await c.query<{ nome: string }>(`select nome from public.users where id = $1`, [
        helena.id,
      ]);
      return { rowCount: upd.rowCount, nomeHelena: rows[0]!.nome };
    });

    expect(rowCount).toBe(1);
    expect(nomeHelena).toBe('Helena');
  });

  it('advisor_profiles: sem WHERE, o UPDATE afeta só a própria linha (nome_publico, bio)', async () => {
    const joana = await createTestUser('joana-semwhere@exemplo.com', { nome: 'Joana' });
    const karla = await createTestUser('karla-semwhere@exemplo.com', { nome: 'Karla' });

    await withServiceRole(async (c) => {
      await c.query(
        `insert into public.advisor_profiles (user_id, nome_publico, bio)
         values ($1, 'Perfil de Joana', 'Bio de Joana'), ($2, 'Perfil de Karla', 'Bio de Karla')`,
        [joana.id, karla.id],
      );
    });

    const visivel = await asUser(joana.id, async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.advisor_profiles where user_id = $1`,
        [joana.id],
      );
      return Number(rows[0]!.n);
    });
    expect(visivel).toBe(1);

    // As DUAS colunas com grant de escrita são atacadas no mesmo comando:
    // `authenticated` tem `update (nome_publico, bio)` em advisor_profiles, e
    // um teste que só escrevesse nome_publico deixaria `bio` afirmada no
    // grant (access-tables.test.ts) mas nunca exercida sob RLS.
    const { rowCount, karla: alheia } = await asUser(joana.id, async (c) => {
      const upd = await c.query(
        `update public.advisor_profiles set nome_publico = 'sequestrado', bio = 'sequestrada'`,
      );
      await c.query('reset role');
      const { rows } = await c.query<{ nome_publico: string; bio: string }>(
        `select nome_publico, bio from public.advisor_profiles where user_id = $1`,
        [karla.id],
      );
      return { rowCount: upd.rowCount, karla: rows[0]! };
    });

    expect(rowCount).toBe(1);
    expect(alheia.nome_publico).toBe('Perfil de Karla');
    expect(alheia.bio).toBe('Bio de Karla');
  });
});
