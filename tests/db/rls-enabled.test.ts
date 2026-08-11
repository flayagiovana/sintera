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
            and cls.relkind = 'r'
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

  it('todo comando com política tem grant correspondente para authenticated', async () => {
    const lacunas = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ tablename: string; cmd: string }>(
        `select distinct tablename, cmd
           from pg_policies
          where schemaname = 'public'
          order by tablename, cmd`,
      );

      const faltando: string[] = [];
      for (const { tablename, cmd } of rows) {
        const comandos =
          cmd === 'ALL' ? ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] : [cmd];

        for (const comando of comandos) {
          const { rows: priv } = await c.query<{ ok: boolean }>(
            `select has_table_privilege('authenticated', $1::regclass, $2) as ok`,
            [`public.${tablename}`, comando],
          );
          if (!priv[0]?.ok) {
            faltando.push(`authenticated não tem ${comando} em ${tablename}`);
          }
        }
      }
      return faltando;
    });

    expect(lacunas).toEqual([]);
  });
});
