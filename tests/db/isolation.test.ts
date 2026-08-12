import { beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { asUser, createTestUser, resetDb, withServiceRole } from '../helpers/db';

type Cenario = {
  anaId: string;
  brunoId: string;
  orgAId: string;
  orgBId: string;
};

let cenario: Cenario;

/** Tabelas do schema public que carregam org_id. */
async function tabelasComOrgId(c: Client): Promise<string[]> {
  const { rows } = await c.query<{ table_name: string }>(
    `select c.table_name
       from information_schema.columns c
       join pg_tables t
         on t.schemaname = c.table_schema and t.tablename = c.table_name
      where c.table_schema = 'public'
        and c.column_name = 'org_id'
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
    // `$2::uuid` explícito na coluna org_id: como $2 também aparece com
    // `::text` (para recurso_id) na mesma instrução, o node-pg unifica o tipo
    // do parâmetro para todas as ocorrências. Sem o cast aqui, o Postgres
    // recebe um `text` onde a coluna espera `uuid` e rejeita a escrita —
    // um defeito de inferência de tipo do driver, não de política RLS.
    await c.query(
      `insert into public.audit_log (actor_user_id, acao, recurso_tipo, recurso_id, org_id)
       values ($1, 'criou_org', 'organization', $2::text, $2::uuid),
              ($3, 'criou_org', 'organization', $4::text, $4::uuid)`,
      [ana.id, orgA, bruno.id, orgB],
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

  it('um usuário sem organização não enxerga nada', async () => {
    const solitario = await createTestUser('solitario@exemplo.com');

    const total = await asUser(solitario.id, async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.organizations`,
      );
      return Number(rows[0]!.n);
    });

    expect(total).toBe(0);
  });
});
