import { Client } from 'pg';
import { createClient } from '@supabase/supabase-js';

/**
 * NUNCA use um valor padrão aqui.
 *
 * `resetDb()` abaixo roda `truncate` em todas as tabelas e `delete from
 * auth.users`. Se esta constante "adivinhasse" um endereço, um ambiente mal
 * configurado apagaria o banco errado em silêncio — inclusive o de outro
 * projeto Supabase rodando na mesma máquina em porta vizinha.
 *
 * Função destrutiva não tem palpite. Sem configuração, ela para.
 */
const CONN = process.env.TEST_DATABASE_URL;
if (!CONN) {
  throw new Error(
    'TEST_DATABASE_URL não definida. Rode `npm run test:env` com o Supabase local no ar.',
  );
}

/** Executa SQL como superusuário — ignora RLS. Use para preparar dados. */
export async function withServiceRole<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = new Client({ connectionString: CONN });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

/**
 * Executa SQL assumindo a identidade de um usuário autenticado.
 * As políticas RLS são aplicadas exatamente como em produção.
 * Tudo roda numa transação que é sempre revertida.
 */
export async function asUser<T>(
  userId: string,
  fn: (c: Client) => Promise<T>,
): Promise<T> {
  const c = new Client({ connectionString: CONN });
  await c.connect();
  try {
    await c.query('begin');
    await c.query(
      `select set_config(
         'request.jwt.claims',
         json_build_object('sub', $1::text, 'role', 'authenticated')::text,
         true
       )`,
      [userId],
    );
    await c.query('set local role authenticated');
    return await fn(c);
  } finally {
    await c.query('rollback').catch(() => undefined);
    await c.end();
  }
}

/** Lista as tabelas do schema public, exceto as internas de migration. */
export async function publicTables(c: Client): Promise<string[]> {
  const { rows } = await c.query<{ tablename: string }>(
    `select tablename from pg_tables
      where schemaname = 'public'
        and tablename not like 'supabase_%'
      order by tablename`,
  );
  return rows.map((r) => r.tablename);
}

/** Limpa todos os dados entre testes. */
export async function resetDb(): Promise<void> {
  await withServiceRole(async (c) => {
    const tabelas = await publicTables(c);
    if (tabelas.length > 0) {
      const lista = tabelas.map((t) => `public."${t}"`).join(', ');
      await c.query(`truncate ${lista} restart identity cascade`);
    }
    await c.query('delete from auth.users');
  });
}

function adminAuth() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('Rode `npm run test:env` antes dos testes de banco.');
  }
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/** Cria um usuário real no Supabase Auth. Dispara os triggers de produção. */
export async function createTestUser(
  email: string,
  metadata: Record<string, unknown> = {},
): Promise<{ id: string; email: string }> {
  const { data, error } = await adminAuth().auth.admin.createUser({
    email,
    password: 'senha-de-teste-123',
    email_confirm: true,
    user_metadata: metadata,
  });
  if (error) throw error;
  return { id: data.user.id, email: data.user.email ?? email };
}

export const SENHA_TESTE = 'senha-de-teste-123';

function anonKeys() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new Error('Rode `npm run test:env` antes dos testes.');
  return { url, anon };
}

/** Cliente sem sessão — o mesmo que o navegador de um visitante. */
export function clienteAnonimo() {
  const { url, anon } = anonKeys();
  return createClient(url, anon, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/**
 * Cliente autenticado como o usuário, pela chave anônima.
 * Passa por PostgREST com RLS ligada — o MESMO caminho da aplicação, e não o
 * atalho de superusuário que `withServiceRole` usa.
 */
export async function clienteAutenticado(email: string, senha = SENHA_TESTE) {
  const c = clienteAnonimo();
  const { error } = await c.auth.signInWithPassword({ email, password: senha });
  if (error) throw error;
  return c;
}
