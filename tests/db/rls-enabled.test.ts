import { describe, expect, it } from 'vitest';
import { publicTables, withServiceRole } from '../helpers/db';

describe('guarda de RLS', () => {
  it('toda tabela do schema public tem row level security habilitada', async () => {
    const semRls = await withServiceRole(async (c) => {
      const tabelas = await publicTables(c);
      expect(tabelas.length).toBeGreaterThan(0);

      const { rows } = await c.query<{ relname: string }>(
        `select cls.relname
           from pg_class cls
           join pg_namespace ns on ns.oid = cls.relnamespace
          where ns.nspname = 'public'
            and cls.relkind in ('r', 'p')
            and cls.relname not like 'supabase_%'
            and cls.relrowsecurity = false
          order by cls.relname`,
      );
      return rows.map((r) => r.relname);
    });

    expect(semRls).toEqual([]);
  });

  it('toda tabela do schema public tem ao menos uma política', async () => {
    const semPolitica = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ tablename: string }>(
        `select t.tablename
           from pg_tables t
          where t.schemaname = 'public'
            and t.tablename not like 'supabase_%'
            and not exists (
              select 1 from pg_policies p
               where p.schemaname = 'public'
                 and p.tablename = t.tablename
            )
          order by t.tablename`,
      );
      return rows.map((r) => r.tablename);
    });

    expect(semPolitica).toEqual([]);
  });

  // Guarda bidirecional. Um sentido: política sem grant é uma promessa que o
  // Postgres nega antes de consultá-la. O outro sentido, mais perigoso: grant
  // sem política é acesso concedido que nenhuma regra restringe.
  //
  // `has_any_column_privilege` em vez de `has_table_privilege` porque
  // concedemos update coluna a coluna — o segundo devolve false nesse caso.
  it('grants e políticas estão em correspondência exata para authenticated', async () => {
    const problemas = await withServiceRole(async (c) => {
      const { rows: tabelas } = await c.query<{ nome: string }>(
        `select tablename as nome from pg_tables
          where schemaname = 'public' and tablename not like 'supabase_%'
          order by 1`,
      );

      const { rows: politicas } = await c.query<{ nome: string; cmd: string }>(
        `select distinct tablename as nome, cmd from pg_policies
          where schemaname = 'public'
            and (roles::text[] && array['public','authenticated'])`,
      );

      const achados: string[] = [];
      const COMANDOS = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] as const;

      for (const { nome } of tabelas) {
        const declarados = new Set<string>();
        for (const p of politicas.filter((p) => p.nome === nome)) {
          if (p.cmd === 'ALL') COMANDOS.forEach((cm) => declarados.add(cm));
          else declarados.add(p.cmd);
        }

        for (const comando of COMANDOS) {
          // `has_any_column_privilege` só reconhece SELECT, INSERT, UPDATE e
          // REFERENCES — DELETE não existe como privilégio de coluna no
          // Postgres e a função lança "unrecognized privilege type" se
          // perguntada sobre ele. Para DELETE, a pergunta correta é sempre
          // de tabela inteira.
          const { rows } = await c.query<{ tem: boolean }>(
            comando === 'DELETE'
              ? `select has_table_privilege('authenticated', $1::regclass, $2) as tem`
              : `select has_any_column_privilege('authenticated', $1::regclass, $2) as tem`,
            [`public.${nome}`, comando],
          );
          const temGrant = rows[0]!.tem;
          const temPolitica = declarados.has(comando);

          if (temPolitica && !temGrant) {
            achados.push(`${nome}: política de ${comando} sem grant`);
          }
          if (temGrant && !temPolitica) {
            achados.push(`${nome}: grant de ${comando} sem política`);
          }
        }
      }
      return achados;
    });

    expect(problemas).toEqual([]);
  });

  it('anon não tem privilégio algum em nenhuma tabela', async () => {
    const concedidos = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ item: string }>(
        `select format('%s: anon tem %s', t.tablename, p.comando) as item
           from pg_tables t,
                unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE',
                             'REFERENCES','TRIGGER']) as p(comando)
          where t.schemaname = 'public'
            and t.tablename not like 'supabase_%'
            and has_table_privilege('anon', format('public.%I', t.tablename), p.comando)
          order by 1`,
      );
      return rows.map((r) => r.item);
    });

    expect(concedidos).toEqual([]);
  });

  // A guarda bidirecional acima só compara SELECT, INSERT, UPDATE e DELETE
  // contra políticas — porque só esses quatro comandos são o que uma política
  // de RLS pode restringir. TRUNCATE, REFERENCES e TRIGGER não são: a RLS não
  // filtra TRUNCATE (quem o possui apaga a tabela inteira, de todos os
  // inquilinos, numa única instrução, sem nenhuma política ser avaliada), e
  // REFERENCES/TRIGGER dizem respeito a alterar o esquema, não a linhas.
  // Nenhuma política jamais vai "cobrir" esses três — a única postura segura
  // é authenticated não ter o privilégio, ponto. Por isso são verificados à
  // parte, e não pela correspondência grant/política de cima.
  it('authenticated não tem TRUNCATE, REFERENCES nem TRIGGER em nenhuma tabela', async () => {
    const concedidos = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ item: string }>(
        `select format('%s: authenticated tem %s', t.tablename, p.comando) as item
           from pg_tables t,
                unnest(array['TRUNCATE','REFERENCES','TRIGGER']) as p(comando)
          where t.schemaname = 'public'
            and t.tablename not like 'supabase_%'
            and has_table_privilege('authenticated', format('public.%I', t.tablename), p.comando)
          order by 1`,
      );
      return rows.map((r) => r.item);
    });

    expect(concedidos).toEqual([]);
  });

  // A guarda bidirecional acima compara EXISTÊNCIA de grant contra existência de
  // política — nunca granularidade. `has_any_column_privilege` responde `true`
  // tanto para um grant de uma coluna quanto para um de tabela inteira, então
  // trocar `grant update (nome)` por `grant update` passaria despercebido por
  // todas as outras guardas.
  //
  // Sem este teste, a regra "coluna a coluna" dependeria de alguém lembrar de
  // escrever um teste específico por tabela — exatamente o modo de falha que a
  // ADR-002 existe para eliminar. A distinção é limpa no catálogo: um grant de
  // tabela inteira faz `has_table_privilege` responder `true`; um grant por
  // coluna, não.
  it('insert e update de authenticated são por coluna, nunca de tabela inteira', async () => {
    const largos = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ item: string }>(
        `select format('%s: grant de %s de TABELA INTEIRA para authenticated',
                       t.tablename, p.comando) as item
           from pg_tables t,
                unnest(array['INSERT','UPDATE']) as p(comando)
          where t.schemaname = 'public'
            and t.tablename not like 'supabase_%'
            and has_table_privilege('authenticated',
                                    format('public.%I', t.tablename), p.comando)
          order by 1`,
      );
      return rows.map((r) => r.item);
    });

    expect(largos).toEqual([]);
  });

  // Views são o buraco mais provável deste produto. Uma view sem
  // `security_invoker` roda com os privilégios de quem a criou, ignora a RLS
  // das tabelas por baixo, e o PostgREST a expõe automaticamente. O resultado
  // é uma consulta que devolve as linhas de todos os inquilinos — com a suíte
  // de testes inteira verde, porque nenhuma outra guarda olha para views.
  it('toda view em public roda com os privilégios de quem consulta', async () => {
    const inseguras = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ nome: string }>(
        `select c.relname as nome
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public'
            and c.relkind in ('v', 'm')
            and coalesce(
                  (select option_value from pg_options_to_table(c.reloptions)
                    where option_name = 'security_invoker'),
                  'false'
                ) <> 'true'
          order by 1`,
      );
      return rows.map((r) => r.nome);
    });

    expect(inseguras).toEqual([]);
  });

  // Oitava guarda — segunda revisão adversarial. O revisor criou uma tabela
  // com `select using (true)` e `update using (true) with check (true)`,
  // grants a `authenticated`, e as sete guardas acima passaram todas: RLS
  // habilitada (sim), tem política (sim), grant/política em correspondência
  // (sim, ambos existem), anon sem privilégio (sim), sem TRUNCATE/REFERENCES/
  // TRIGGER (sim), update por coluna — não se aplica, é SELECT — e não é
  // view. O único sinal foi a classificação manual em
  // tests/db/isolation.test.ts, cujo ramo de motivo dedicado aceita texto
  // livre: nada ali verifica que a "verificação dedicada" declarada de fato
  // exista. Esta guarda fecha essa lacuna no catálogo, não na classificação.
  //
  // LIMITE DESTA GUARDA, medido no catálogo e registrado para que ninguém a
  // trate como cobertura de "política permissiva" em geral: ela compara o
  // texto normalizado por `pg_policies` com a string `'true'`, e portanto pega
  // só a forma literal. Pega `using (true)`, `for all using (true) with check
  // (true)` e a política sem cláusula `TO` (roles `{public}`, que inclui
  // `authenticated`). NÃO pega equivalentes semânticas: `1=1`, `(select
  // true)`, `true or false`, `auth.uid() is not null`. O valor é estreito de
  // propósito — `using (true)` literal é exatamente o que o template do
  // dashboard do Supabase gera e o que uma cópia de tutorial produz, ou seja,
  // a forma de maior probabilidade real. As equivalentes que abrem a tabela a
  // qualquer autenticado seriam pegas hoje pelas varreduras de `org_id` e
  // `user_id` de tests/db/isolation.test.ts — exceto numa tabela classificada
  // como "dedicado" no `EIXO_DE_ISOLAMENTO`, que é o resíduo conhecido.
  //
  // Allowlist deliberadamente vazia. Entrar nela é declarar por escrito que a
  // tabela não contém dado de cliente algum — nenhuma tabela do schema atual
  // se qualifica.
  it('nenhuma política alcançável por authenticated é literalmente "true", fora da allowlist', async () => {
    const ALLOWLIST_POLITICA_PERMISSIVA: string[] = [];

    const achados = await withServiceRole(async (c) => {
      const { rows } = await c.query<{
        tablename: string;
        policyname: string;
        qual: string | null;
        with_check: string | null;
      }>(
        `select tablename, policyname, qual, with_check
           from pg_policies
          where schemaname = 'public'
            and (roles::text[] && array['public', 'authenticated'])
            and (qual = 'true' or with_check = 'true')
          order by tablename, policyname`,
      );
      return rows
        .filter((r) => !ALLOWLIST_POLITICA_PERMISSIVA.includes(r.policyname))
        .map((r) => `${r.tablename}.${r.policyname}`);
    });

    expect(achados).toEqual([]);
  });
});
