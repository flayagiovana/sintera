# Fase 0 — Fundação: Plano de Implementação

> **Para agentes executores:** SUB-SKILL OBRIGATÓRIA: use `superpowers:subagent-driven-development` (recomendado) ou `superpowers:executing-plans` para implementar tarefa a tarefa. Os passos usam checkbox (`- [ ]`) para acompanhamento.

**Goal:** Entregar a fundação de segurança e entrega contínua do Sintera — autenticação, organizações, papéis, isolamento por RLS testado, e deploy automático — sem nenhuma funcionalidade de produto.

**Architecture:** Monólito Next.js (App Router, TypeScript) sobre Supabase. O isolamento entre organizações é aplicado por Row Level Security no Postgres; a aplicação apenas resolve o contexto de autorização e delega. O cliente `service_role` existe em um único arquivo, protegido por teste. Os testes de RLS rodam direto contra o Postgres local via `pg`, assumindo a identidade de um usuário através de `request.jwt.claims` — rápidos, determinísticos e sem passar pela camada HTTP.

**Tech Stack:** Next.js 15 (App Router) · React 19 · TypeScript 5 (strict) · Tailwind CSS 4 · Supabase (Postgres 15, Auth, CLI local via Docker) · `@supabase/ssr` · Vitest 3 · `pg` · Zod 4 · Resend · GitHub Actions · Vercel

---

## Global Constraints

Estas regras valem para **todas** as tarefas deste plano. Os requisitos de cada tarefa as incluem implicitamente.

- **Toda tabela em `public` tem `enable row level security`.** Sem exceção. Há um teste que varre o catálogo do Postgres e falha se alguma escapar.
- **Toda tabela em `public` declara `grant` explícito.** Não existe exposição automática: `auto_expose_new_tables = false` está fixado em `supabase/config.toml`. No Postgres, RLS só é avaliada **depois** da permissão de tabela — sem `grant`, a resposta é `permission denied` e a política nunca chega a rodar. Cada migration **primeiro revoga** (`revoke all ... from anon, authenticated`) e depois concede o mínimo que suas próprias políticas exigem. O revoke não é cerimônia: o bootstrap do Supabase concede `TRUNCATE` por padrão, e **RLS não se aplica a TRUNCATE** — quem o possui apaga a tabela inteira, de todos os inquilinos, numa instrução.
- **`insert` e `update` para `authenticated` são concedidos coluna a coluna, nunca por tabela.** Grant de tabela inteira deixa o cliente escrever qualquer coluna que a política não fixe explicitamente — inclusive colunas que **ainda não existem**. Uma coluna acrescentada amanhã nasce escrevível pelo cliente, sem ninguém decidir isso. `with check (true)` é proibido: ele não restringe nada. Vale igualmente para `insert`: `id`, carimbos de tempo e campos de estado devem vir de `default` ou do servidor, nunca do corpo da requisição. Há uma guarda de catálogo que falha se algum grant de `insert` ou `update` a `authenticated` for de tabela inteira. **Se essa guarda incomodar, a resposta é enumerar as colunas, não remover a guarda.**
- **`anon` não recebe nada, e há um teste que prova isso.** `service_role` recebe DML completo.
- **`UPDATE` sem `WHERE` não passa pela política de `SELECT`.** No PostgreSQL, um `update` ou `delete` só exige privilégio de leitura quando **referencia colunas** (num `where`, num `returning`, do lado direito de uma atribuição). Sem isso, as políticas de `SELECT` **não são aplicadas**, e a cláusula `using` da política de `UPDATE` passa a ser a única porta. Verificado neste banco: com `select using (dono = auth.uid())` e `update using (true)`, o comando `update t set txt='x' where id=2` afeta **0 linhas**, e `update t set txt='y'` — o mesmo comando sem `where` — afeta **2**, incluindo a linha de outra pessoa. Consequência para os testes: **um teste de escrita cruzada que usa `where` mede a política de `SELECT`, não a de `UPDATE`.** Toda tabela com grant de `update` a `authenticated` precisa de um teste na forma **sem `where`**, com ator estranho, afirmando que apenas a própria linha foi afetada.
- **Escrita recusada pela RLS não lança exceção — ela afeta zero linhas.** Um `update` ou `delete` cuja cláusula `using` não admite a linha devolve `UPDATE 0`, silenciosamente. Só a *permissão de tabela* ausente e o `with check` violado é que lançam erro. Consequência prática: `rejects.toThrow(...)` é o instrumento **errado** para testar escrita cruzada entre organizações — escrito assim, o teste falha com a política correta e passa com a política quebrada, que é o pior comportamento possível. **Para escrita cruzada, afirme `rowCount === 0`**, e confirme por leitura via `service_role` que o dado não mudou. Isto vale para toda tabela em que `authenticated` tenha grant de `update`.
- **Toda view em `public` precisa de `security_invoker = true`.** Sem isso ela roda com os privilégios de quem a criou, ignora a RLS das tabelas por baixo, e o PostgREST a expõe — devolvendo linhas de todos os inquilinos com a suíte de testes verde. Há um teste que falha se alguma view escapar.
- **`service_role` só é instanciado em `src/db/admin.ts`.** Importar esse módulo fora da allowlist definida em `tests/security/admin-import.test.ts` faz o teste falhar.
- **Nenhum segredo pode chegar ao navegador.** Somente variáveis com prefixo `NEXT_PUBLIC_` são expostas. `scripts/check-bundle-secrets.mjs` varre o build e falha se um valor secreto aparecer.
- **O papel do usuário nunca vem do cliente.** `papel_plataforma` é sempre `'owner'` na criação; qualquer outro valor é atribuído server-side a partir de um convite ou por migration.
- **Funções SQL auxiliares usadas em políticas RLS são `security definer`, `stable`, com `set search_path = ''`** e referenciam tabelas com nome totalmente qualificado (`public.x`). É isso que evita recursão infinita de políticas.
- **TypeScript em modo `strict`.** Sem `any` implícito, sem `@ts-ignore`.
- **Nomes de tabelas, colunas e estados seguem `docs/DOMAIN_MODEL.md` exatamente.**
- **Todo texto de interface em português brasileiro.**
- Comandos padrão: `npm run lint` · `npm run typecheck` · `npm run test` · `npm run build`
- Migrations ficam em `supabase/migrations/`, numeradas e nunca editadas depois de aplicadas em produção. Correções entram como nova migration.

---

## Pré-requisitos manuais da fundadora

Estas etapas exigem contas e não podem ser feitas pelo agente. **A Tarefa 1 pode começar sem elas**; a Tarefa 2 exige o item 1; a Tarefa 9 exige todos.

1. **Docker Desktop instalado e rodando** (necessário para o Supabase local). https://docker.com
2. **Conta GitHub** e um repositório privado vazio chamado `sintera`.
3. **Conta Supabase** com um projeto criado na região **South America (São Paulo)**. Guardar: URL do projeto, `anon key`, `service_role key`, senha do banco, e o *project ref*.
4. **Conta Vercel** conectada ao repositório GitHub.
5. **Conta Resend** com um domínio verificado (ou usar o domínio de teste `onboarding@resend.dev` no início). Guardar a API key.

Nenhuma chave deve ser colada em arquivo versionado. Elas vão em `.env.local` (ignorado pelo git) e nos *secrets* do GitHub e da Vercel.

---

## Estrutura de arquivos

```
.github/workflows/ci.yml              lint, typecheck, testes, build, scan de segredos
.env.example                          nomes das variáveis, sem valores
scripts/
  write-test-env.mjs                  gera .env.test a partir do supabase local
  check-bundle-secrets.mjs            varre o build atrás de valores secretos
supabase/
  config.toml                         configuração do Supabase local
  migrations/
    0001_organizations.sql            organizations + RLS
    0002_users_and_members.sql        users, org_members, funções auxiliares, trigger
    0003_access_tables.sql            advisor_profiles, consents, audit_log
    0004_invitations.sql              invitations
src/
  lib/env.ts                          schema e parseEnv — puro, sem efeito colateral
  lib/env.server.ts                   o objeto env já validado — SÓ servidor
  lib/mailer.ts                       envio de e-mail: driver console ou Resend
  db/client.ts                        cliente Supabase por request — respeita RLS
  db/admin.ts                         cliente service_role — ÚNICO lugar autorizado
  auth/context.ts                     getAuthContext(): { userId, role, orgIds }
  auth/actions.ts                     server actions de login e logout
  modules/admin/organizations.ts      criar organização (admin)
  modules/auth/invitations.ts         criar e aceitar convite
  app/layout.tsx                      layout raiz
  app/login/page.tsx                  formulário de login
  app/convite/[token]/page.tsx        aceite de convite
  app/(app)/layout.tsx                layout autenticado
  app/(app)/inicio/page.tsx           página inicial autenticada
  middleware.ts                       renovação de sessão + proteção de rotas
tests/
  helpers/db.ts                       conexão pg, asUser(), resetDb(), createTestUser()
  lib/env.test.ts
  db/rls-enabled.test.ts              guarda de catálogo: toda tabela com RLS
  db/users.test.ts                    espelho auth→public, papel não escalável
  db/isolation.test.ts                matriz genérica de isolamento entre organizações
  db/invitations.test.ts              ciclo de vida do convite
  security/admin-import.test.ts       restrição de import do service_role
vitest.config.ts
```

**Responsabilidade por arquivo:** `db/client.ts` e `db/admin.ts` são os dois únicos pontos de acesso ao banco, e a diferença entre eles é a fronteira de segurança inteira. `auth/context.ts` é o único lugar que decide quem é o usuário. Nenhum componente de página fala com o banco diretamente.

---

## Task 1: Bootstrap do projeto

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `eslint.config.mjs`, `vitest.config.ts`, `.env.example`
- Create: `src/lib/env.ts`, `src/lib/env.server.ts`
- Create: `src/app/layout.tsx`, `src/app/page.tsx`, `src/app/globals.css`
- Test: `tests/lib/env.test.ts`

**Interfaces:**
- Consumes: nada
- Produces: `parseEnv(source: Record<string, string | undefined>): Env` e o tipo `Env` em `src/lib/env.ts` — módulo **puro**, sem efeito colateral, importável por qualquer teste. E o objeto já validado `env: Env` em `src/lib/env.server.ts` — módulo **só de servidor**, que valida no momento do import. Todo consumidor de produção importa `@/lib/env.server`; testes de unidade importam `@/lib/env`. O tipo `Env` tem os campos `NEXT_PUBLIC_SUPABASE_URL: string`, `NEXT_PUBLIC_SUPABASE_ANON_KEY: string`, `SUPABASE_SERVICE_ROLE_KEY: string`, `EMAIL_DRIVER: 'console' | 'resend'`, `RESEND_API_KEY?: string`, `EMAIL_FROM: string`, `APP_URL: string`.

- [ ] **Step 1: Criar o projeto Next.js**

Rodar na pasta do projeto (que já contém `docs/` e `CLAUDE.md`):

```bash
npx create-next-app@latest . --typescript --tailwind --eslint --app --src-dir --import-alias "@/*" --no-turbopack --use-npm
```

Responder **Yes** para sobrescrever arquivos se perguntado sobre conflito — os arquivos de `docs/` não são tocados. Se o instalador recusar por a pasta não estar vazia, criar em `../sintera-tmp` e mover o conteúdo para cá, preservando `docs/`, `CLAUDE.md`, `.git` e `.gitignore`.

- [ ] **Step 2: Instalar as dependências restantes**

```bash
npm install @supabase/supabase-js @supabase/ssr zod resend
npm install -D vitest @vitest/coverage-v8 pg @types/pg dotenv tsx
```

- [ ] **Step 3: Endurecer o TypeScript**

Em `tsconfig.json`, dentro de `compilerOptions`, garantir:

```json
{
  "strict": true,
  "noUncheckedIndexedAccess": true,
  "noImplicitOverride": true,
  "forceConsistentCasingInFileNames": true
}
```

- [ ] **Step 4: Configurar o Vitest**

Criar `vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    hookTimeout: 30_000,
    testTimeout: 30_000,
    fileParallelism: false,
  },
  resolve: {
    alias: { '@': resolve(__dirname, 'src') },
  },
});
```

`fileParallelism: false` é deliberado: os testes de banco compartilham um único Postgres local e truncam tabelas entre si.

Criar `tests/setup.ts`:

```ts
import { config } from 'dotenv';

config({ path: '.env.test', quiet: true });
```

- [ ] **Step 5: Definir os scripts do `package.json`**

```json
{
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "next lint",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:env": "node scripts/write-test-env.mjs",
    "db:start": "supabase start && node scripts/write-test-env.mjs",
    "db:start:lean": "supabase start --exclude realtime,storage-api,imgproxy,postgres-meta,edge-runtime,logflare,vector,supavisor,mailpit && node scripts/write-test-env.mjs",
    "db:stop": "supabase stop",
    "db:reset": "supabase db reset && node scripts/write-test-env.mjs",
    "check:secrets": "node scripts/check-bundle-secrets.mjs"
  }
}
```

- [ ] **Step 6: Escrever o teste que falha**

Criar `tests/lib/env.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { parseEnv } from '@/lib/env';

const base = {
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  EMAIL_DRIVER: 'console',
  EMAIL_FROM: 'Sintera <ola@sintera.app>',
  APP_URL: 'http://localhost:3000',
};

describe('parseEnv', () => {
  it('aceita um ambiente completo', () => {
    const env = parseEnv(base);
    expect(env.EMAIL_DRIVER).toBe('console');
    expect(env.APP_URL).toBe('http://localhost:3000');
  });

  it('recusa quando falta uma variável obrigatória', () => {
    const incompleto = { ...base, SUPABASE_SERVICE_ROLE_KEY: undefined };
    expect(() => parseEnv(incompleto)).toThrow(/SUPABASE_SERVICE_ROLE_KEY/);
  });

  it('exige RESEND_API_KEY quando o driver de e-mail é resend', () => {
    const semChave = { ...base, EMAIL_DRIVER: 'resend' };
    expect(() => parseEnv(semChave)).toThrow(/RESEND_API_KEY/);
  });

  it('recusa um driver de e-mail desconhecido', () => {
    expect(() => parseEnv({ ...base, EMAIL_DRIVER: 'smtp' })).toThrow();
  });
});
```

- [ ] **Step 7: Rodar o teste e confirmar que falha**

Run: `npm run test -- tests/lib/env.test.ts`
Expected: FAIL — `Failed to resolve import "@/lib/env"`

- [ ] **Step 8: Implementar `src/lib/env.ts` e `src/lib/env.server.ts`**

São dois arquivos de propósito. `env.ts` é **puro**: define o schema e exporta uma
função. Nada acontece ao importá-lo, então o teste unitário consegue exercitar
`parseEnv` sem que exista qualquer variável de ambiente.

`env.server.ts` é onde mora o efeito colateral: ele valida `process.env` no momento
do import e falha alto se algo estiver faltando. O sufixo `.server` no nome é o
aviso — é esse arquivo que carrega segredos, e é ele que código de cliente jamais
pode importar.

`src/lib/env.ts`:

```ts
import { z } from 'zod';

const schema = z
  .object({
    NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
    NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
    EMAIL_DRIVER: z.enum(['console', 'resend']),
    RESEND_API_KEY: z.string().min(1).optional(),
    EMAIL_FROM: z.string().min(1),
    APP_URL: z.string().url(),
  })
  .refine((v) => v.EMAIL_DRIVER !== 'resend' || Boolean(v.RESEND_API_KEY), {
    message: 'RESEND_API_KEY é obrigatória quando EMAIL_DRIVER=resend',
    path: ['RESEND_API_KEY'],
  });

export type Env = z.infer<typeof schema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const resultado = schema.safeParse(source);
  if (!resultado.success) {
    const detalhes = resultado.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Variáveis de ambiente inválidas — ${detalhes}`);
  }
  return resultado.data;
}
```

`src/lib/env.server.ts`:

```ts
import { parseEnv, type Env } from '@/lib/env';

/**
 * Variáveis de ambiente validadas.
 *
 * ⚠️ SÓ SERVIDOR. Contém segredos. Importar este módulo de um componente de
 * cliente é uma falha de segurança — há um teste que verifica isso.
 *
 * A validação roda no import: se faltar alguma variável, a aplicação não sobe.
 * Falhar no boot é melhor do que falhar na primeira requisição de um cliente.
 */
export const env: Env = parseEnv(process.env);
```

- [ ] **Step 9: Rodar o teste e confirmar que passa**

Run: `npm run test -- tests/lib/env.test.ts`
Expected: PASS — 4 testes

- [ ] **Step 10: Criar `.env.example`**

```bash
# Supabase — copie de Settings > API no painel do projeto
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# E-mail — use console em desenvolvimento
EMAIL_DRIVER=console
RESEND_API_KEY=
EMAIL_FROM=Sintera <ola@exemplo.com>

# Aplicação
APP_URL=http://localhost:3000
```

- [ ] **Step 11: Rodar lint, typecheck e testes**

Run: `npm run lint && npm run typecheck && npm run test`
Expected: os três passam. Corrigir o que aparecer antes de seguir.

- [ ] **Step 12: Commit**

```bash
git add -A
git commit -m "chore: bootstrap do projeto Next.js com TypeScript strict, Vitest e validação de env"
```

---

## Task 2: Supabase local, primeira tabela e a guarda de RLS

**Files:**
- Create: `supabase/config.toml` (gerado), `supabase/migrations/0001_organizations.sql`
- Create: `scripts/write-test-env.mjs`
- Create: `tests/helpers/db.ts`
- Test: `tests/db/rls-enabled.test.ts`

**Interfaces:**
- Consumes: nada da Tarefa 1 além do ambiente de testes.
- Produces: em `tests/helpers/db.ts` — `withServiceRole<T>(fn: (c: Client) => Promise<T>): Promise<T>`, `asUser<T>(userId: string, fn: (c: Client) => Promise<T>): Promise<T>`, `resetDb(): Promise<void>`, `createTestUser(email: string, metadata?: Record<string, unknown>): Promise<{ id: string; email: string }>`. Tabela `public.organizations` com colunas `id uuid`, `nome text`, `slug text`, `status text`, `created_at timestamptz`.

- [ ] **Step 1: Inicializar o Supabase local**

Com o Docker Desktop rodando:

```bash
npx supabase init
npx supabase start
```

O comando `start` demora vários minutos na primeira vez. Ao final ele imprime as URLs e chaves locais. O Postgres fica em `postgresql://postgres:postgres@127.0.0.1:54322/postgres`.

- [ ] **Step 2: Criar o script que gera o ambiente de testes**

Criar `scripts/write-test-env.mjs`:

```js
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const saida = execSync('npx supabase status -o env', { encoding: 'utf8' });

const valores = new Map();
for (const linha of saida.split('\n')) {
  const m = linha.match(/^([A-Z_]+)="?([^"]*)"?$/);
  if (m) valores.set(m[1], m[2]);
}

const obrigatorias = ['API_URL', 'ANON_KEY', 'SERVICE_ROLE_KEY', 'DB_URL'];
const faltando = obrigatorias.filter((k) => !valores.get(k));
if (faltando.length > 0) {
  console.error(`supabase status não retornou: ${faltando.join(', ')}`);
  console.error('O Supabase local está rodando? Tente: npm run db:start');
  process.exit(1);
}

const conteudo = [
  `SUPABASE_URL=${valores.get('API_URL')}`,
  `NEXT_PUBLIC_SUPABASE_URL=${valores.get('API_URL')}`,
  `NEXT_PUBLIC_SUPABASE_ANON_KEY=${valores.get('ANON_KEY')}`,
  `SUPABASE_SERVICE_ROLE_KEY=${valores.get('SERVICE_ROLE_KEY')}`,
  `TEST_DATABASE_URL=${valores.get('DB_URL')}`,
  `EMAIL_DRIVER=console`,
  `EMAIL_FROM=Sintera <ola@exemplo.com>`,
  `APP_URL=http://localhost:3000`,
  '',
].join('\n');

writeFileSync('.env.test', conteudo);
console.log('.env.test gerado.');
```

Rodar: `npm run test:env`

Confirmar que `.env.test` foi criado. Ele **não** deve ser versionado — `.env.*` já está no `.gitignore`.

- [ ] **Step 3: Escrever o helper de banco para testes**

Criar `tests/helpers/db.ts`:

```ts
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
```

- [ ] **Step 4: Escrever o teste que falha**

Criar `tests/db/rls-enabled.test.ts`:

```ts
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
            -- 'p' além de 'r': tabela particionada também é tabela, e as outras
            -- guardas deste arquivo usam pg_tables, que inclui 'p'. Filtrar só
            -- 'r' aqui deixaria uma partição escapar justamente da guarda mais
            -- básica — "toda tabela tem RLS" — enquanto as demais a cobram.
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
});
```

- [ ] **Step 5: Rodar o teste e confirmar que falha**

Run: `npm run test -- tests/db/rls-enabled.test.ts`
Expected: FAIL — `expected 0 to be greater than 0`, porque ainda não existe nenhuma tabela.

- [ ] **Step 6: Criar a migration com a primeira tabela, sem RLS**

Criar `supabase/migrations/0001_organizations.sql`:

```sql
create table public.organizations (
  id          uuid primary key default gen_random_uuid(),
  nome        text        not null check (length(trim(nome)) > 0),
  slug        text        not null unique check (slug ~ '^[a-z0-9-]+$'),
  status      text        not null default 'ativa'
                          check (status in ('ativa', 'suspensa', 'encerrada')),
  created_at  timestamptz not null default now()
);
```

Aplicar: `npm run db:reset`

- [ ] **Step 7: Rodar o teste e confirmar que falha pelo motivo certo**

Run: `npm run test -- tests/db/rls-enabled.test.ts`
Expected: FAIL — o primeiro teste agora reporta `expected [ 'organizations' ] to deeply equal []`. A guarda está funcionando: ela detectou uma tabela sem RLS.

- [ ] **Step 8: Adicionar RLS e a política à migration**

Acrescentar ao final de `supabase/migrations/0001_organizations.sql`:

```sql
alter table public.organizations enable row level security;

-- Política provisória: ninguém acessa via cliente até a Tarefa 3 definir
-- as funções de pertencimento. Escritas passam apenas por service_role,
-- que ignora RLS por definição.
create policy organizations_sem_acesso_cliente
  on public.organizations
  for select
  using (false);
```

Aplicar: `npm run db:reset`

- [ ] **Step 9: Rodar o teste e confirmar que passa**

Run: `npm run test -- tests/db/rls-enabled.test.ts`
Expected: PASS — 2 testes

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "feat(db): supabase local, tabela organizations e guarda de RLS no catálogo"
```

---

## Task 3: Usuários, membros de organização e funções de autorização

**Files:**
- Create: `supabase/migrations/0002_users_and_members.sql`
- Test: `tests/db/users.test.ts`

**Interfaces:**
- Consumes: `tests/helpers/db.ts` (`asUser`, `withServiceRole`, `resetDb`, `createTestUser`), tabela `public.organizations`.
- Produces:
  - Tabela `public.users` — `id uuid` (FK para `auth.users`), `email text`, `nome text`, `papel_plataforma text` (`owner|advisor|admin`), `created_at timestamptz`.
  - Tabela `public.org_members` — `org_id uuid`, `user_id uuid`, `papel text` (`owner|member`), chave primária composta.
  - Funções SQL: `public.platform_role() returns text`, `public.is_admin() returns boolean`, `public.member_org_ids() returns setof uuid`, `public.has_org_access(alvo uuid) returns boolean`.

- [ ] **Step 1: Escrever o teste que falha**

Criar `tests/db/users.test.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { asUser, createTestUser, resetDb, withServiceRole } from '../helpers/db';

async function criarOrg(nome: string, slug: string): Promise<string> {
  return withServiceRole(async (c) => {
    const { rows } = await c.query<{ id: string }>(
      `insert into public.organizations (nome, slug) values ($1, $2) returning id`,
      [nome, slug],
    );
    return rows[0]!.id;
  });
}

async function vincular(orgId: string, userId: string, papel = 'owner') {
  await withServiceRole(async (c) => {
    await c.query(
      `insert into public.org_members (org_id, user_id, papel) values ($1, $2, $3)`,
      [orgId, userId, papel],
    );
  });
}

describe('users e org_members', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('espelha um novo usuário do auth para public.users', async () => {
    const user = await createTestUser('ana@exemplo.com', { nome: 'Ana' });

    const linha = await withServiceRole(async (c) => {
      const { rows } = await c.query(
        `select id, email, nome, papel_plataforma from public.users where id = $1`,
        [user.id],
      );
      return rows[0];
    });

    expect(linha).toMatchObject({
      id: user.id,
      email: 'ana@exemplo.com',
      nome: 'Ana',
      papel_plataforma: 'owner',
    });
  });

  it('ignora papel enviado pelo cliente no cadastro', async () => {
    const user = await createTestUser('impostor@exemplo.com', {
      nome: 'Impostor',
      papel_plataforma: 'admin',
    });

    const papel = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ papel_plataforma: string }>(
        `select papel_plataforma from public.users where id = $1`,
        [user.id],
      );
      return rows[0]!.papel_plataforma;
    });

    expect(papel).toBe('owner');
  });

  it('permite ao usuário ler o próprio registro e nenhum outro', async () => {
    const ana = await createTestUser('ana2@exemplo.com', { nome: 'Ana' });
    await createTestUser('bruno@exemplo.com', { nome: 'Bruno' });

    const visiveis = await asUser(ana.id, async (c) => {
      const { rows } = await c.query<{ email: string }>(
        `select email from public.users order by email`,
      );
      return rows.map((r) => r.email);
    });

    expect(visiveis).toEqual(['ana2@exemplo.com']);
  });

  it('permite ao admin ler todos os usuários', async () => {
    const admin = await createTestUser('admin@exemplo.com', { nome: 'Admin' });
    await createTestUser('cliente@exemplo.com', { nome: 'Cliente' });
    await withServiceRole(async (c) => {
      await c.query(
        `update public.users set papel_plataforma = 'admin' where id = $1`,
        [admin.id],
      );
    });

    const total = await asUser(admin.id, async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.users`,
      );
      return Number(rows[0]!.n);
    });

    expect(total).toBe(2);
  });

  it('impede o usuário de alterar o próprio papel de plataforma', async () => {
    const ana = await createTestUser('ana3@exemplo.com', { nome: 'Ana' });

    // A cláusula `with check` da política faz o Postgres rejeitar a escrita,
    // em vez de silenciosamente ignorá-la.
    await expect(
      asUser(ana.id, async (c) => {
        await c.query(
          `update public.users set papel_plataforma = 'admin' where id = $1`,
          [ana.id],
        );
      }),
    ).rejects.toThrow(/permission denied|row-level security/i);

    const papel = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ papel_plataforma: string }>(
        `select papel_plataforma from public.users where id = $1`,
        [ana.id],
      );
      return rows[0]!.papel_plataforma;
    });

    expect(papel).toBe('owner');
  });

  it('mostra ao membro apenas a própria organização', async () => {
    const ana = await createTestUser('ana4@exemplo.com', { nome: 'Ana' });
    const bruno = await createTestUser('bruno4@exemplo.com', { nome: 'Bruno' });
    const orgA = await criarOrg('Empresa A', 'empresa-a');
    const orgB = await criarOrg('Empresa B', 'empresa-b');
    await vincular(orgA, ana.id);
    await vincular(orgB, bruno.id);

    const vistas = await asUser(ana.id, async (c) => {
      const { rows } = await c.query<{ slug: string }>(
        `select slug from public.organizations order by slug`,
      );
      return rows.map((r) => r.slug);
    });

    expect(vistas).toEqual(['empresa-a']);
  });

  // Duas camadas recusam esta escrita: a permissão de tabela (authenticated não
  // tem insert em org_members) e, se um dia tivesse, a ausência de política.
  // O teste afirma o RESULTADO — a escrita não acontece — em vez de casar com a
  // mensagem de uma camada específica. Qual delas recusou é detalhe de
  // implementação; que a linha não exista é a garantia.
  it('impede o membro de se vincular a uma organização alheia', async () => {
    const ana = await createTestUser('ana5@exemplo.com', { nome: 'Ana' });
    const orgB = await criarOrg('Empresa B', 'empresa-b5');

    await expect(
      asUser(ana.id, async (c) => {
        await c.query(
          `insert into public.org_members (org_id, user_id, papel)
           values ($1, $2, 'owner')`,
          [orgB, ana.id],
        );
      }),
    ).rejects.toThrow(/permission denied|row-level security/i);

    const vinculos = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.org_members where user_id = $1`,
        [ana.id],
      );
      return Number(rows[0]!.n);
    });

    expect(vinculos).toBe(0);
  });

  // A invariante de desenho, testada diretamente em vez de inferida de uma
  // mensagem de erro: vínculos entre pessoa e organização nascem apenas pelo
  // servidor, no aceite de convite. Conceder insert aqui quebraria a Tarefa 7.
  it('não concede escrita de vínculos a nenhum cliente', async () => {
    const privilegios = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ comando: string; papel: string; tem: boolean }>(
        `select comando, papel,
                has_table_privilege(papel, 'public.org_members', comando) as tem
           from unnest(array['INSERT','UPDATE','DELETE']) as comando,
                unnest(array['anon','authenticated'])     as papel`,
      );
      return rows.filter((r) => r.tem).map((r) => `${r.papel} tem ${r.comando}`);
    });

    expect(privilegios).toEqual([]);
  });
});
```

- [ ] **Step 2: Rodar o teste e confirmar que falha**

Run: `npm run test -- tests/db/users.test.ts`
Expected: FAIL — `relation "public.users" does not exist`

- [ ] **Step 3: Escrever a migration**

Criar `supabase/migrations/0002_users_and_members.sql`:

```sql
-- ---------------------------------------------------------------------------
-- Espelho de auth.users
-- ---------------------------------------------------------------------------
create table public.users (
  id                uuid primary key references auth.users (id) on delete cascade,
  email             text        not null,
  nome              text        not null default '',
  papel_plataforma  text        not null default 'owner'
                                check (papel_plataforma in ('owner', 'advisor', 'admin')),
  created_at        timestamptz not null default now()
);

-- O papel NUNCA vem do cadastro. Um cliente pode escrever qualquer coisa em
-- raw_user_meta_data; se lêssemos o papel de lá, qualquer pessoa viraria admin.
create function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- `coalesce` no e-mail: login anônimo, por telefone e alguns provedores OAuth
  -- criam auth.users com email NULL. Como este trigger roda dentro da transação
  -- do cadastro, uma violação de not-null aqui derrubaria o cadastro inteiro.
  insert into public.users (id, email, nome)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'nome', '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- Mantém o espelho em dia quando o e-mail muda no auth (fluxo de verificação).
-- Sem isto o espelho diverge silenciosamente da fonte de verdade.
create function public.handle_auth_user_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.users
     set email = coalesce(new.email, '')
   where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_updated
  after update of email on auth.users
  for each row execute function public.handle_auth_user_updated();

-- auth.users.email é único; o espelho acompanha. O índice é parcial porque
-- provedores sem e-mail (telefone, login anônimo) gravam string vazia.
create unique index users_email_unico
  on public.users (email)
  where email <> '';

-- ---------------------------------------------------------------------------
-- Membros de organização
-- ---------------------------------------------------------------------------
create table public.org_members (
  org_id      uuid        not null references public.organizations (id) on delete cascade,
  user_id     uuid        not null references public.users (id) on delete cascade,
  papel       text        not null default 'owner' check (papel in ('owner', 'member')),
  created_at  timestamptz not null default now(),
  primary key (org_id, user_id)
);

create index org_members_user_idx on public.org_members (user_id);

-- ---------------------------------------------------------------------------
-- Funções de autorização
--
-- Todas são SECURITY DEFINER: elas leem as tabelas ignorando RLS. É isso que
-- evita recursão infinita — uma política de org_members que chamasse uma
-- função sujeita a RLS sobre org_members entraria em laço.
-- `set search_path = ''` impede sequestro de resolução de nomes.
-- ---------------------------------------------------------------------------
create function public.platform_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.papel_plataforma from public.users u where u.id = auth.uid();
$$;

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.platform_role() = 'admin', false);
$$;

create function public.member_org_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.org_id from public.org_members m where m.user_id = auth.uid();
$$;

create function public.has_org_access(alvo uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
      or exists (
        select 1 from public.org_members m
         where m.user_id = auth.uid() and m.org_id = alvo
      );
$$;

-- ---------------------------------------------------------------------------
-- Políticas
-- ---------------------------------------------------------------------------
alter table public.users enable row level security;

-- Nota sobre `(select ...)`: envolver a chamada faz o planejador avaliá-la UMA
-- vez por consulta (InitPlan) em vez de uma vez por linha varrida. Sem isso,
-- toda tabela protegida do produto paga uma chamada de função por linha.
-- Corrigir aqui é barato; corrigir depois de dez tabelas copiarem o padrão, não.

create policy users_le_proprio_ou_admin
  on public.users for select
  using (id = auth.uid() or (select public.is_admin()));

-- O usuário edita apenas o próprio nome. `papel_plataforma` é comparado com o
-- valor anterior — `platform_role()` é `stable`, então lê o snapshot de antes
-- da escrita. Esta é a segunda camada; a primeira é o grant por coluna abaixo.
create policy users_atualiza_proprio_sem_papel
  on public.users for update
  using (id = auth.uid())
  with check (id = auth.uid() and papel_plataforma = (select public.platform_role()));

alter table public.org_members enable row level security;

create policy org_members_le_da_propria_org
  on public.org_members for select
  using (org_id in (select public.member_org_ids()));

-- Nenhuma política de insert, update ou delete: vínculos são criados apenas
-- por service_role, no aceite de convite.

-- ---------------------------------------------------------------------------
-- Substitui a política provisória de organizations
-- ---------------------------------------------------------------------------
drop policy organizations_sem_acesso_cliente on public.organizations;

create policy organizations_le_das_proprias
  on public.organizations for select
  using (id in (select public.member_org_ids()) or (select public.is_admin()));

-- `with check` repete o `using`: a linha resultante precisa continuar sendo uma
-- organização do próprio usuário. NUNCA use `with check (true)` aqui — ela
-- deixaria toda coluna presente e futura da tabela editável pelo cliente.
-- Quais COLUNAS podem mudar é decidido pelo grant por coluna, mais abaixo.
--
-- SEM ramo `is_admin()`, deliberadamente. `SECURITY_PRIVACY.md` define o papel
-- admin como "operação da plataforma; gates de aprovação; **sem edição de
-- conteúdo do cliente**" — e `organizations.nome` é conteúdo do cliente. Um ramo
-- de admin aqui deixaria a facilitadora renomear a empresa de qualquer cliente,
-- contradizendo o próprio documento. Nada consome essa escrita: a criação de
-- organização (Tarefa 7) roda por `service_role`. Permissão sem consumidor é
-- superfície de graça.
create policy organizations_atualiza_owner
  on public.organizations for update
  using (
    exists (
      select 1 from public.org_members m
       where m.org_id = organizations.id
         and m.user_id = auth.uid()
         and m.papel = 'owner'
    )
  )
  with check (
    exists (
      select 1 from public.org_members m
       where m.org_id = organizations.id
         and m.user_id = auth.uid()
         and m.papel = 'owner'
    )
  );

-- ---------------------------------------------------------------------------
-- Permissões de tabela
--
-- RLS só é avaliada DEPOIS da permissão de tabela. Sem grant, o Postgres
-- responde `permission denied` e a política nunca roda. Concedemos apenas os
-- comandos para os quais existe política — se uma política sair errada, a
-- ausência de grant ainda barra a operação.
--
-- `organizations` foi criada em 0001 sem grants; corrigimos aqui, sem editar
-- aquela migration.
--
-- `anon` não recebe nada: nenhuma tela pública lê estas tabelas.
-- ---------------------------------------------------------------------------
-- PRIMEIRO revogar o que o bootstrap do Supabase concedeu por padrão. `anon` e
-- `authenticated` herdam TRUNCATE, REFERENCES, TRIGGER e MAINTAIN de
-- `alter default privileges`. TRUNCATE é especialmente grave: **RLS não se
-- aplica a TRUNCATE** — quem o possui apaga a tabela inteira, de todos os
-- inquilinos, numa instrução. "anon não recebe nada" precisa ser verdade de
-- fato, não de intenção.
revoke all on public.organizations from anon, authenticated;
revoke all on public.users         from anon, authenticated;
revoke all on public.org_members   from anon, authenticated;

-- Agora conceder o mínimo, COLUNA A COLUNA no update.
--
-- Update por tabela inteira deixaria o cliente reescrever qualquer coluna que a
-- política não fixasse explicitamente — inclusive colunas que ainda nem existem.
-- Duas consequências concretas que isso já teria causado:
--   · `organizations.status`: uma organização suspensa se reativaria sozinha.
--   · `organizations.slug`: sendo único, tentar gravar o slug de outra empresa
--     devolve erro de duplicidade — um oráculo para enumerar a lista de clientes.
--   · `users.email`: o espelho passaria a mentir, e a Tarefa 7 casa convites
--     por e-mail. Forjar o espelho seria entrar na organização de outra pessoa.
grant select                         on public.organizations to authenticated;
grant update (nome)                  on public.organizations to authenticated;
grant select, insert, update, delete on public.organizations to service_role;

grant select                         on public.users         to authenticated;
grant update (nome)                  on public.users         to authenticated;
grant select, insert, update, delete on public.users         to service_role;

-- Sem insert/update/delete para authenticated: vínculos nascem apenas pelo
-- servidor, no aceite de convite (Tarefa 7).
grant select                         on public.org_members   to authenticated;
grant select, insert, update, delete on public.org_members   to service_role;

-- Funções recebem EXECUTE para PUBLIC por padrão do PostgreSQL. Nenhuma delas
-- vaza dados com auth.uid() nulo, mas postura implícita foi exatamente o que já
-- custou uma rodada nesta tarefa. Tornar explícito.
revoke execute on function
  public.platform_role(), public.is_admin(),
  public.member_org_ids(), public.has_org_access(uuid)
  from public;

grant execute on function
  public.platform_role(), public.is_admin(),
  public.member_org_ids(), public.has_org_access(uuid)
  to authenticated, service_role;
```

> **Armadilha para tarefas futuras.** A ausência de recursão nas políticas depende
> de as funções serem `security definer` e de as tabelas **não** terem
> `force row level security`. Ativar `force` em `users` ou `org_members` parece
> um endurecimento razoável e quebraria tudo com *"infinite recursion detected in
> policy"*, porque o dono da tabela deixaria de contornar a própria RLS.
> Não ative.

- [ ] **Step 3b: Fixar a exposição automática como desligada**

Em `supabase/config.toml`, na seção `[api]`, deixar explícito:

```toml
auto_expose_new_tables = false
```

O comportamento legado de conceder permissões automaticamente a toda tabela nova
está sendo removido pelo Supabase. Depender dele significaria o projeto quebrar
sozinho numa data futura. Além disso, a exposição automática concede os quatro
comandos a `anon` e `authenticated` em tudo, deixando a RLS como única barreira.
Grants explícitos nos dão uma segunda.

- [ ] **Step 3c: Adicionar a guarda de permissões ao teste de catálogo**

Uma política para um comando que o papel não tem permissão de executar é uma
mentira: ela promete um acesso que o Postgres nega antes de chegar nela. Este
teste torna essa incoerência impossível de passar despercebida — e vale para
todas as tabelas das Tarefas 4 e 7 também.

Acrescentar a `tests/db/rls-enabled.test.ts`:

```ts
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

  // TRUNCATE, REFERENCES e TRIGGER ficam à parte dos quatro comandos DML porque
  // NENHUMA política jamais os restringe: **RLS não se aplica a TRUNCATE** —
  // quem o possui apaga a tabela inteira, de todos os inquilinos, numa única
  // instrução — e REFERENCES/TRIGGER são privilégios de esquema, não de linha.
  // Para esses três, a única barreira é não conceder. A guarda bidirecional
  // acima cobre `authenticated` apenas nos quatro DML; sem este teste, uma
  // migration futura devolveria TRUNCATE a `authenticated` sem ninguém notar.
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
```

Aplicar: `npm run db:reset`

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npm run test -- tests/db/users.test.ts`
Expected: PASS — 10 testes (7 do desenho original + 3 acrescentados pela rodada de
correção: regressão do grant por coluna, oráculo de slug fechado, e a invariante
de que nenhum cliente escreve vínculos)

Se o teste "impede o usuário de alterar o próprio papel" falhar com o papel virando `admin`, a cláusula `with check` da política de update está errada — revise-a antes de seguir.

- [ ] **Step 5: Rodar a guarda de RLS**

Run: `npm run test -- tests/db/rls-enabled.test.ts`
Expected: PASS — as duas novas tabelas têm RLS e políticas.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "feat(db): users espelhado de auth, org_members e funções de autorização com RLS"
```

---

## Task 4: Perfis de advisor, consentimentos e log de auditoria

**Files:**
- Create: `supabase/migrations/0003_access_tables.sql`
- Test: `tests/db/access-tables.test.ts`

**Interfaces:**
- Consumes: `public.users`, `public.organizations`, funções `public.is_admin()`, `public.has_org_access(uuid)`.
- Produces:
  - `public.advisor_profiles` — `user_id uuid` PK, `nome_publico text`, `tecnicas text[]`, `bio text`, `status text` (`ativo|inativo`), `prazo_padrao_dias int`.
  - `public.consents` — `id uuid`, `user_id uuid`, `tipo text`, `versao_texto text`, `texto_hash text`, `granted_at timestamptz`, `revoked_at timestamptz`.
  - `public.audit_log` — `id bigint`, `actor_user_id uuid`, `acao text`, `recurso_tipo text`, `recurso_id text`, `org_id uuid`, `at timestamptz`, `metadata jsonb`.

- [ ] **Step 1: Escrever o teste que falha**

Criar `tests/db/access-tables.test.ts`:

```ts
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
```

- [ ] **Step 2: Rodar o teste e confirmar que falha**

Run: `npm run test -- tests/db/access-tables.test.ts`
Expected: FAIL — `relation "public.advisor_profiles" does not exist`

- [ ] **Step 3: Escrever a migration**

Criar `supabase/migrations/0003_access_tables.sql`:

```sql
-- ---------------------------------------------------------------------------
-- Perfis de advisor
-- O advisor não pertence a organização alguma. Este perfil descreve quem ele é;
-- o acesso a casos vem de atribuições explícitas, criadas na Fatia Vertical 2.
-- ---------------------------------------------------------------------------
create table public.advisor_profiles (
  user_id            uuid primary key references public.users (id) on delete cascade,
  nome_publico       text        not null,
  tecnicas           text[]      not null default '{}',
  bio                text        not null default '',
  status             text        not null default 'ativo'
                                 check (status in ('ativo', 'inativo')),
  prazo_padrao_dias  int         not null default 3 check (prazo_padrao_dias between 1 and 30),
  created_at         timestamptz not null default now()
);

alter table public.advisor_profiles enable row level security;

-- `(select public.is_admin())` e não `public.is_admin()`: envolver a chamada faz
-- o planejador avaliá-la UMA vez por consulta (InitPlan) em vez de uma vez por
-- linha varrida. Funções `security definer` não são inlináveis. Este é o padrão
-- fixado na Tarefa 3 e vale para toda política daqui em diante.
create policy advisor_profiles_le_proprio_ou_admin
  on public.advisor_profiles for select
  using (user_id = auth.uid() or (select public.is_admin()));

create policy advisor_profiles_atualiza_proprio
  on public.advisor_profiles for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Consentimentos
-- Nunca são apagados. Revogação preenche revoked_at.
-- ---------------------------------------------------------------------------
create table public.consents (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid        not null references public.users (id) on delete cascade,
  tipo          text        not null,
  versao_texto  text        not null,
  texto_hash    text        not null,
  granted_at    timestamptz not null default now(),
  revoked_at    timestamptz,
  -- Revogar antes de conceder é incoerente. Sem esta checagem, um cliente grava
  -- um consentimento que já nasce revogado numa data anterior à concessão.
  constraint consents_revogacao_posterior
    check (revoked_at is null or revoked_at >= granted_at)
);

create index consents_user_idx on public.consents (user_id, tipo);

alter table public.consents enable row level security;

create policy consents_le_proprio_ou_admin
  on public.consents for select
  using (user_id = auth.uid() or (select public.is_admin()));

create policy consents_registra_proprio
  on public.consents for insert
  with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Log de auditoria
-- Append-only. Escrito exclusivamente por service_role. Guarda quem, o quê,
-- quando e sobre qual recurso — nunca o conteúdo confidencial.
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id             bigint generated always as identity primary key,
  actor_user_id  uuid references public.users (id) on delete set null,
  acao           text        not null,
  recurso_tipo   text        not null,
  recurso_id     text        not null,
  org_id         uuid references public.organizations (id) on delete set null,
  at             timestamptz not null default now(),
  metadata       jsonb       not null default '{}'::jsonb
);

create index audit_log_org_idx on public.audit_log (org_id, at desc);
create index audit_log_actor_idx on public.audit_log (actor_user_id, at desc);

alter table public.audit_log enable row level security;

create policy audit_log_le_admin
  on public.audit_log for select
  using ((select public.is_admin()));

-- Sem política de insert: apenas service_role escreve.

-- ---------------------------------------------------------------------------
-- Permissões de tabela — ver a constraint global sobre grants explícitos.
-- `anon` não recebe nada.
-- ---------------------------------------------------------------------------
revoke all on public.advisor_profiles from anon, authenticated;
revoke all on public.consents         from anon, authenticated;
revoke all on public.audit_log        from anon, authenticated;

-- Update coluna a coluna. `status`, `prazo_padrao_dias` e `tecnicas` são
-- decisões da facilitadora, não do advisor sobre si mesmo: ela seleciona os
-- advisors e a certificação está no backlog. Deixar `tecnicas` autodeclarável
-- seria incoerente com proteger `status`, e vira problema concreto no momento
-- em que a tela de atribuição filtrar advisors por técnica.
grant select                    on public.advisor_profiles to authenticated;
grant update (nome_publico, bio) on public.advisor_profiles to authenticated;
grant select, insert, update, delete on public.advisor_profiles to service_role;

-- Insert coluna a coluna. Com grant de tabela inteira o cliente escolhe o
-- próprio `granted_at` e já nasce com `revoked_at` preenchido — a revogação
-- deixaria de ser um ato registrado e passaria a ser um campo do formulário.
-- `id` e os carimbos de tempo vêm de `default`, nunca do corpo da requisição.
grant select                                        on public.consents to authenticated;
grant insert (user_id, tipo, versao_texto, texto_hash) on public.consents to authenticated;
grant select, insert, update, delete                on public.consents to service_role;

-- Só select: o log é append-only e escrito exclusivamente por service_role.
-- O grant de select existe porque a admin é um usuário `authenticated`, e é a
-- política `audit_log_le_admin` que a distingue dos demais.
grant select                         on public.audit_log        to authenticated;
grant insert, select                 on public.audit_log        to service_role;

-- O `revoke all` acima só atinge anon e authenticated. `service_role` mantém do
-- bootstrap do Supabase o ACL `arDxtm`, e `D` é TRUNCATE: recusar `delete` e
-- permitir `truncate` é uma porta trancada com a janela aberta ao lado.
--
-- Só o audit_log recebe este tratamento, e a razão é específica: nas outras
-- tabelas o service_role legitimamente apaga dados (a exclusão de organização
-- da Fase 4). Aqui não. O log de auditoria precisa resistir ao próprio servidor
-- da plataforma — é o que impede que um operador, ou um servidor comprometido,
-- apague o rastro do que fez. Um log que o atacante pode zerar não é auditoria.
revoke truncate on public.audit_log from service_role;
```

Aplicar: `npm run db:reset`

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npm run test -- tests/db/access-tables.test.ts`
Expected: PASS — 7 testes

- [ ] **Step 5: Rodar a suíte inteira**

Run: `npm run test`
Expected: PASS — todos os arquivos, incluindo a guarda de RLS com as três novas tabelas.

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/0003_access_tables.sql tests/db/access-tables.test.ts
git commit -m "feat(db): advisor_profiles, consents e audit_log com políticas de acesso"
```

> **Nunca `git add -A` aqui.** Já aconteceu duas vezes nesta fase: o implementador
> varreu para dentro do próprio commit edições de documento que o controlador
> tinha em andamento. O conteúdo saiu certo, o histórico saiu enganoso. Adicione
> os caminhos que você criou, um a um.

---

## Task 5: Matriz genérica de isolamento entre organizações

**Files:**
- Test: `tests/db/isolation.test.ts`

**Interfaces:**
- Consumes: todas as tabelas criadas até aqui, `tests/helpers/db.ts`.
- Produces: nenhum artefato de produção. Produz a **rede de segurança** que toda tabela futura herda automaticamente.

Este teste é o critério de aceite "usuário da Org A não lê nenhuma linha da Org B — teste percorre todas as tabelas". Ele descobre as tabelas por introspecção: qualquer tabela nova com coluna `org_id` passa a ser verificada sem que ninguém precise lembrar de adicioná-la.

- [ ] **Step 1: Escrever o teste**

Criar `tests/db/isolation.test.ts`:

```ts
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
    await c.query(
      `insert into public.audit_log (actor_user_id, acao, recurso_tipo, recurso_id, org_id)
       values ($1, 'criou_org', 'organization', $2::text, $2),
              ($3, 'criou_org', 'organization', $4::text, $4)`,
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
```

- [ ] **Step 1b: O segundo eixo de isolamento e a escrita cruzada**

A revisão adversarial mostrou que a varredura acima, sozinha, deixa buracos que a
deixam verde diante de vazamento real. Três acréscimos obrigatórios.

**(a) Varredura pelo eixo `user_id`.** `consents`, `advisor_profiles` e `users` não
têm `org_id` — são chaveadas por pessoa. Hoje `consents` não é guardada por teste
algum: quebrar `consents_le_proprio_ou_admin` para `using (true)` deixa a suíte
inteira verde, e todo usuário autenticado passa a ler o histórico de consentimento
de todo mundo. Espelhe a varredura de `org_id` para `user_id`, com a mesma guarda
de cobertura de cenário: Ana não vê nenhuma linha cujo `user_id` seja o de Bruno.

**(b) Escrita cruzada com `rowCount`, nunca com `toThrow`.** Ver a constraint
global sobre isto. `authenticated` tem grant de `update` em três lugares:
`organizations (nome)`, `users (nome)` e `advisor_profiles (nome_publico, bio)`.
Nenhum tinha teste de escrita cruzada. Quebrar
`organizations_atualiza_owner_ou_admin` para `using (true)` deixa a suíte verde —
e um cliente renomeia **toda organização da plataforma** com
`update public.organizations set nome = 'x'`, sem `where`, sem conhecer uuid
nenhum. Para cada uma das três: como Ana, tentar escrever na linha alheia, afirmar
`rowCount === 0`, e confirmar por `service_role` que o valor não mudou.

**(c) Cobertura total, não só do eixo `org_id`.** A guarda de cenário atual só
cobre tabelas com `org_id`. Acrescente uma classificação explícita — um mapa de
tabela para eixo de isolamento (`org_id`, `user_id`, ou verificação dedicada com
o motivo) — comparada contra `publicTables`. **Criar tabela nova deve quebrar a
suíte** até que alguém declare por qual eixo ela é isolada. É a diferença entre
uma rede que cresce com o schema e uma que envelhece em silêncio.

Além disso:
- `solitario` passa a ser criado com `papel_plataforma = 'advisor'`. Hoje ele é
  `owner` e cobre o comportamento certo por acidente. "Advisor nunca acessa a
  organização" é regra inviolável do produto e merece ser afirmada, não tropeçada.
- `tabelasComOrgId` precisa filtrar `supabase_%`, como `publicTables` já faz.
- O comentário sobre `node-pg` está factualmente errado: não é defeito de
  inferência do driver, é resolução de tipo de parâmetro do próprio PostgreSQL —
  um placeholder tem um único tipo por instrução, e `::text` o fixa. Reproduz-se
  em psql puro, sem driver. Corrigir o comentário: comitado como afirmação de
  fato, ele manda o próximo mantenedor ao issue tracker errado.

> **Assimetria conhecida, deliberadamente não corrigida agora.**
> `organizations_le_das_proprias` tem ramo `is_admin()`; `org_members_le_da_propria_org`
> não. A facilitadora enxerga toda organização e **nenhum membro** delas. Não é
> vazamento — falha fechada — mas é assimetria não intencional que o painel do
> Fluxo 5 vai encontrar.
>
> Não ampliamos o acesso agora porque nada consome essa leitura ainda, e alargar
> permissão sem consumidor é o oposto de "seguro > conveniente". O que a Tarefa 5
> deve fazer é **afirmar o comportamento atual num teste**, para que a mudança,
> quando vier, seja uma decisão registrada e não um efeito colateral.

- [ ] **Step 1c: A forma sem `WHERE`, e o eixo do advisor**

Segunda revisão adversarial. Ver a constraint global sobre `UPDATE` sem `WHERE`:
os testes de escrita cruzada do Step 1b usam `where`, e por isso medem a política
de **SELECT**, não a de `UPDATE`. Provado: com uma quebra plausível em
`advisor_profiles_atualiza_proprio` — chavear no atributo do ator em vez da posse
da linha — a suíte fica **verde** enquanto uma empresária comum reescreve
`nome_publico` e `bio` de **todo advisor** com um update sem `where`.

**(a) Teste sem `WHERE` para os três grants de update.** Para `organizations
(nome)`, `users (nome)` e `advisor_profiles (nome_publico, bio)`: ator estranho à
linha alvo, `update` **sem `where`**, afirmar `rowCount === 1` (apenas a própria
linha) e confirmar por `service_role` que a linha alheia não mudou. É a única
forma que isola a cláusula `using` do `UPDATE` da política de `SELECT`.

**(b) Afirmar a pré-condição dos testes do Step 1b.** Eles só significam algo se
o ator **enxerga** a linha alvo. Nada afirma isso hoje: se um ramo `is_admin()`
sumir de uma política de `SELECT`, os três degradam para o caso duplamente
bloqueado e ficam verdes para sempre, sem sinal. Antes de cada `update`, afirmar
que o ator vê 1 linha alvo. É a mesma doutrina do controle positivo, aplicada aos
testes novos.

**(c) O advisor precisa de eixo próprio.** "Advisor nunca acessa a organização" é
regra inviolável e hoje não tem varredura alguma: o eixo `org_id` não diz nada
sobre ele (advisor não pertence a organização), e o eixo `user_id` não o alcança
pelo nome da coluna. Estenda o teste do `solitario` para varrer **todas** as
tabelas dos dois eixos e afirmar que um advisor não vê linha alguma de cliente.

**(d) Contagem relativa, não absoluta.** O teste da assimetria admin afirma
`toBe(2)` sobre uma contagem global de organizações, e outros testes criam
organizações sem limpar. Verde hoje só pela ordem de declaração; quebra com
`--sequence.shuffle.tests`. Afirmar que as duas organizações do cenário estão
entre as visíveis, em vez do total.

**(e) Oitava guarda de catálogo: nenhuma política permissiva para
`authenticated`.** Uma tabela nova com `using (true)` passa por **todas as sete**
guardas atuais — demonstrado pela revisão. A classificação por eixo não protege
disso, porque o ramo de motivo dedicado aceita texto livre e nada verifica que a
tal verificação exista. Acrescente uma guarda que falhe quando alguma política
alcançável por `authenticated` tenha `qual` ou `with_check` literalmente `true`,
com uma allowlist explícita e **hoje vazia**. Entrar nessa lista é declarar, por
escrito, que a tabela não contém dado de cliente.

- [ ] **Step 2: Rodar o teste e confirmar que passa**

Run: `npm run test -- tests/db/isolation.test.ts`
Expected: PASS — 7 testes da versão original, mais os acrescentados no Step 1b

Se algum falhar, **não relaxe o teste** — o problema está na política RLS. Este é o teste que impede o pior defeito possível do produto.

A única exceção é *"o cenário semeia linha da Org B em toda tabela com org_id"*:
falhar ali significa que existe tabela nova sem linha no cenário. A correção é
semear a tabela no `beforeAll`, nunca tirá-la da varredura.

- [ ] **Step 3: Confirmar que o teste realmente detecta um vazamento**

Isto verifica que o teste não passa por vacuidade. Alterar temporariamente a
política de leitura de `organizations` em
`supabase/migrations/0002_users_and_members.sql`, trocando o `using` de
`organizations_le_das_proprias` — que hoje é
`id in (select public.member_org_ids()) or (select public.is_admin())` — por:

```sql
using (true);
```

Rodar `npm run db:reset && npm run test -- tests/db/isolation.test.ts`
Expected: FAIL — o teste "a organização alheia não aparece em organizations" acusa duas organizações.

**Reverter a alteração** e rodar `npm run db:reset && npm run test -- tests/db/isolation.test.ts` novamente.
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add tests/db/isolation.test.ts
git commit -m "test(db): matriz genérica de isolamento entre organizações"
```

> **Nunca `git add -A`.** Pode haver edições de documento do controlador na
> árvore. Adicione os caminhos que você criou, um a um.

---

## Task 6: Autenticação na aplicação

**Files:**
- Create: `src/db/client.ts`, `src/db/admin.ts`
- Create: `src/auth/context.ts`, `src/auth/actions.ts`
- Create: `src/middleware.ts`
- Create: `src/app/login/page.tsx`, `src/app/(app)/layout.tsx`, `src/app/(app)/inicio/page.tsx`
- Modify: `src/app/page.tsx` (redireciona para `/login` ou `/inicio`)

**Files (emenda):**
- Create também: `tests/auth/context.test.ts`, e o helper `clienteAutenticado` em `tests/helpers/db.ts`.

**Interfaces:**
- Consumes: `env` de `src/lib/env.server.ts`; tabelas `public.users`, `public.org_members`.
- Produces:
  - `src/db/client.ts` — `createServerClient(): Promise<SupabaseClient>` (respeita RLS, lê a sessão dos cookies).
  - `src/db/admin.ts` — `createAdminClient(): SupabaseClient` (service_role, ignora RLS).
  - `src/auth/context.ts` — `type AuthContext = { userId: string; email: string; nome: string; role: 'owner' | 'advisor' | 'admin'; orgIds: string[] }`, `resolverContexto(supabase): Promise<AuthContext | null>` (**puro: recebe o cliente, não toca em `cookies()` — é o que torna o contexto testável**), `getAuthContext(): Promise<AuthContext | null>` e `requireAuth(): Promise<AuthContext>`.
  - `src/auth/actions.ts` — server actions `entrar(anterior: { erro: string } | null, formData: FormData): Promise<{ erro: string }>` (assinatura de `useActionState`; em caso de sucesso chama `redirect`, que interrompe a execução) e `sair(): Promise<void>`.

- [ ] **Step 1: Criar o cliente que respeita RLS**

Criar `src/db/client.ts`:

```ts
import { createServerClient as createSSRClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { env } from '@/lib/env.server';

/**
 * Cliente Supabase autenticado com a sessão do usuário.
 * Todas as consultas passam por RLS. Este é o caminho padrão.
 */
export async function createServerClient() {
  const cookieStore = await cookies();

  return createSSRClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (cookiesToSet) => {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Chamado de um Server Component: o middleware já renova a sessão.
          }
        },
      },
    },
  );
}
```

- [ ] **Step 2: Criar o cliente `service_role` — único no projeto**

Criar `src/db/admin.ts`:

```ts
import { createClient } from '@supabase/supabase-js';
import { env } from '@/lib/env.server';

/**
 * ⚠️ Cliente com service_role. IGNORA row level security.
 *
 * Este é o ÚNICO arquivo autorizado a instanciá-lo. A allowlist de módulos que
 * podem importá-lo está em tests/security/admin-import.test.ts.
 *
 * Toda consulta feita por aqui DEVE filtrar org_id explicitamente.
 */
export function createAdminClient() {
  return createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}
```

- [ ] **Step 3: Criar o contexto de autorização**

São DOIS arquivos, e a separação é deliberada: `src/auth/resolver.ts` não importa
nada do Next, e por isso pode ser exercitado pelo Vitest contra o Supabase local
sem arrastar `cookies()` nem o runtime de requisição para dentro do teste. Um
teste que quebra por infraestrutura é um teste que alguém acaba enfraquecendo —
e este é justamente o teste que o threat model exige.

Criar `src/auth/resolver.ts`:

```ts
import type { SupabaseClient } from '@supabase/supabase-js';

export type PapelPlataforma = 'owner' | 'advisor' | 'admin';

export type AuthContext = {
  userId: string;
  email: string;
  nome: string;
  role: PapelPlataforma;
  orgIds: string[];
};

/**
 * Resolve quem é o usuário, a partir de um cliente Supabase já autenticado.
 *
 * O papel vem SEMPRE de `public.users`, lido sob RLS — nunca de cookie, header,
 * corpo da requisição ou `user_metadata`. `user_metadata` é escrito pelo
 * próprio usuário no cadastro: confiar nele para autorização seria entregar a
 * escolha do papel a quem se cadastra. A migration 0002 já protege o banco
 * (o trigger ignora `raw_user_meta_data` e a política de update proíbe
 * autopromoção); esta função é a metade da aplicação da mesma regra, e
 * tests/auth/context.test.ts é o que a mantém honesta.
 *
 * Recebe o cliente em vez de construí-lo porque `createServerClient()` depende
 * de `cookies()` do Next, que não existe fora de uma requisição. Separar as
 * duas coisas é o que permite testar esta função contra o Supabase local, pelo
 * mesmo caminho que a aplicação usa: PostgREST com RLS ligada.
 */
export async function resolverContexto(
  supabase: SupabaseClient,
): Promise<AuthContext | null> {
  const { data: sessao } = await supabase.auth.getUser();
  const authUser = sessao.user;
  if (!authUser) return null;

  const { data: perfil } = await supabase
    .from('users')
    .select('id, email, nome, papel_plataforma')
    .eq('id', authUser.id)
    .single();

  // Sessão válida e sem linha em public.users é invariante quebrada: o trigger
  // handle_new_auth_user deveria ter criado a linha. NÃO devolvemos null aqui —
  // null significaria "não autenticado", requireAuth mandaria para /login, o
  // login funcionaria (a sessão é válida!) e voltaríamos para cá: um laço de
  // redirecionamento infinito, sem mensagem, impossível de diagnosticar pela
  // tela. Falhar alto é pior para uma pessoa e muito melhor para todas as
  // outras: o erro aparece, em vez de virar um cliente preso na porta.
  if (!perfil) {
    throw new Error(
      `Sessão válida sem perfil em public.users (id ${authUser.id}). ` +
        'O trigger handle_new_auth_user falhou ou a linha foi removida.',
    );
  }

  // Sem filtro por org_id de propósito: quem filtra é a RLS
  // (org_members_le_da_propria_org). Se um dia esta linha voltar org alheia, o
  // problema é a política, e tests/db/isolation.test.ts falha antes daqui.
  const { data: vinculos } = await supabase.from('org_members').select('org_id');

  return {
    userId: perfil.id,
    email: perfil.email,
    nome: perfil.nome,
    role: perfil.papel_plataforma as PapelPlataforma,
    orgIds: (vinculos ?? []).map((v) => v.org_id),
  };
}
```

Criar `src/auth/context.ts` — a metade que conhece o Next:

```ts
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createServerClient } from '@/db/client';
import { resolverContexto, type AuthContext } from '@/auth/resolver';

export type { AuthContext, PapelPlataforma } from '@/auth/resolver';

/**
 * `cache()` deduplica por requisição. Sem ele, layout e página chamam
 * `requireAuth()` cada um por sua conta e a mesma pessoa custa duas idas ao
 * servidor de auth e quatro consultas por navegação.
 */
export const getAuthContext = cache(async (): Promise<AuthContext | null> => {
  return resolverContexto(await createServerClient());
});

export async function requireAuth(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) redirect('/login');
  return ctx;
}
```

- [ ] **Step 4: Criar as server actions de login e logout**

Criar `src/auth/actions.ts`:

```ts
'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createServerClient } from '@/db/client';

const loginSchema = z.object({
  email: z.string().email('Informe um e-mail válido.'),
  senha: z.string().min(8, 'A senha precisa de ao menos 8 caracteres.'),
});

export async function entrar(
  _anterior: { erro: string } | null,
  formData: FormData,
): Promise<{ erro: string }> {
  const parsed = loginSchema.safeParse({
    email: formData.get('email'),
    senha: formData.get('senha'),
  });

  if (!parsed.success) {
    return { erro: parsed.error.issues[0]?.message ?? 'Dados inválidos.' };
  }

  const supabase = await createServerClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.senha,
  });

  // Mensagem genérica de propósito: não revelamos se o e-mail existe.
  if (error) return { erro: 'E-mail ou senha incorretos.' };

  redirect('/inicio');
}

export async function sair(): Promise<void> {
  const supabase = await createServerClient();
  await supabase.auth.signOut();
  redirect('/login');
}
```

- [ ] **Step 5: Criar o middleware de sessão**

Criar `src/middleware.ts`:

```ts
import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/**
 * ⚠️ ESTE MIDDLEWARE NÃO É A FRONTEIRA DE AUTORIZAÇÃO.
 *
 * Ele existe para duas coisas: renovar o cookie de sessão e evitar que quem não
 * está autenticado veja uma tela piscar antes do redirecionamento. É conforto,
 * não segurança.
 *
 * As fronteiras reais são duas, e nenhuma delas mora aqui:
 *   1. `requireAuth()` em cada layout e página server-side;
 *   2. RLS no Postgres, que recusa a linha mesmo que 1 falhe.
 *
 * Historicamente, middleware de framework já foi contornável por header
 * forjado. Por isso nada que dependa SÓ deste arquivo pode ser considerado
 * protegido: acrescentar uma rota a ROTAS_PUBLICAS nunca desprotege dado
 * algum, e remover este arquivo inteiro não vazaria uma linha sequer.
 */
const ROTAS_PUBLICAS = ['/login', '/convite'];

/** Casa a rota exata e os filhos dela, mas não `/loginfalso`. */
function ehPublica(caminho: string): boolean {
  return ROTAS_PUBLICAS.some((p) => caminho === p || caminho.startsWith(`${p}/`));
}

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  // Sem `!`. Variável ausente aqui deixaria o cliente indefinido e todo mundo
  // seria mandado para /login com um erro ilegível; melhor dizer o que falta.
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      'NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY são obrigatórias no middleware.',
    );
  }

  const supabase = createServerClient(
    url,
    anonKey,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (cookiesToSet) => {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  const { data } = await supabase.auth.getUser();
  const caminho = request.nextUrl.pathname;
  const publica = ehPublica(caminho);

  if (!data.user && !publica) {
    const destino = request.nextUrl.clone();
    destino.pathname = '/login';
    return NextResponse.redirect(destino);
  }

  // Quem já entrou não tem por que ver a tela de login de novo.
  if (data.user && caminho === '/login') {
    const destino = request.nextUrl.clone();
    destino.pathname = '/inicio';
    return NextResponse.redirect(destino);
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|webp)$).*)'],
};
```

- [ ] **Step 6: Criar a página de login**

Criar `src/app/login/page.tsx`:

```tsx
'use client';

import { useActionState } from 'react';
import { entrar } from '@/auth/actions';

export default function LoginPage() {
  const [estado, acao, pendente] = useActionState(entrar, { erro: '' });

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-8 px-6">
      <div>
        <h1 className="text-2xl font-medium tracking-tight">Sintera</h1>
        <p className="mt-2 text-sm text-neutral-600">Entre para continuar.</p>
      </div>

      <form action={acao} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm">
          E-mail
          <input
            name="email"
            type="email"
            required
            autoComplete="email"
            className="rounded-md border border-neutral-300 px-3 py-2"
          />
        </label>

        <label className="flex flex-col gap-1.5 text-sm">
          Senha
          <input
            name="senha"
            type="password"
            required
            autoComplete="current-password"
            className="rounded-md border border-neutral-300 px-3 py-2"
          />
        </label>

        {estado.erro ? (
          <p role="alert" className="text-sm text-red-700">
            {estado.erro}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={pendente}
          className="rounded-md bg-neutral-900 px-4 py-2 text-white disabled:opacity-60"
        >
          {pendente ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </main>
  );
}
```

- [ ] **Step 7: Criar a área autenticada**

Criar `src/app/(app)/layout.tsx`:

```tsx
import { requireAuth } from '@/auth/context';
import { sair } from '@/auth/actions';

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await requireAuth();

  return (
    <div className="min-h-screen">
      <header className="flex items-center justify-between border-b border-neutral-200 px-6 py-3">
        <span className="font-medium">Sintera</span>
        <div className="flex items-center gap-4 text-sm text-neutral-600">
          <span>{ctx.nome || ctx.email}</span>
          <form action={sair}>
            <button type="submit" className="underline">
              Sair
            </button>
          </form>
        </div>
      </header>
      <main className="px-6 py-8">{children}</main>
    </div>
  );
}
```

Criar `src/app/(app)/inicio/page.tsx`:

```tsx
import { requireAuth } from '@/auth/context';

export default async function InicioPage() {
  const ctx = await requireAuth();

  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-xl font-medium">Olá, {ctx.nome || ctx.email}.</h1>
      <p className="text-sm text-neutral-600">
        Papel: {ctx.role} · Organizações vinculadas: {ctx.orgIds.length}
      </p>
    </div>
  );
}
```

Substituir `src/app/page.tsx` por:

```tsx
import { redirect } from 'next/navigation';
import { getAuthContext } from '@/auth/context';

export default async function RootPage() {
  const ctx = await getAuthContext();
  redirect(ctx ? '/inicio' : '/login');
}
```

- [ ] **Step 8: Testar o contexto de autorização — o papel vem do servidor**

Este passo não é opcional e não pode ser substituído por verificação manual.
`SECURITY_PRIVACY.md` lista, no threat model, *"Escalada de privilégio — papel
lido do servidor — **Teste: papel forjado no request é rejeitado**"*, e
`ACCEPTANCE_CRITERIA.md` repete na Camada 1: *"Papel forjado no request é
ignorado."* A Tarefa 3 já provou a metade do banco (o trigger ignora
`raw_user_meta_data`; a política de update proíbe autopromoção). Falta a metade
da aplicação, que é exatamente o código deste passo.

Acrescentar a `tests/helpers/db.ts`:

```ts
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
```

Criar `tests/auth/context.test.ts`:

```ts
import { beforeEach, describe, expect, it } from 'vitest';
import { resolverContexto } from '@/auth/resolver';
import {
  clienteAnonimo,
  clienteAutenticado,
  createTestUser,
  resetDb,
  withServiceRole,
} from '../helpers/db';

describe('contexto de autorização', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('ignora papel forjado no metadata do cadastro', async () => {
    // Tudo que uma pessoa mal-intencionada consegue escrever sozinha no
    // cadastro. `user_metadata` é campo do usuário, não da plataforma.
    const impostor = await createTestUser('impostor@exemplo.com', {
      nome: 'Impostor',
      papel_plataforma: 'admin',
      papel: 'admin',
      role: 'admin',
      platform_role: 'admin',
    });

    const supabase = await clienteAutenticado('impostor@exemplo.com');
    const ctx = await resolverContexto(supabase);

    expect(ctx?.role).toBe('owner');

    // CONTROLE POSITIVO — sem ele, `resolverContexto` poderia devolver 'owner'
    // fixo e o teste acima passaria sem provar coisa alguma.
    await withServiceRole(async (c) => {
      await c.query(`update public.users set papel_plataforma = 'admin' where id = $1`, [
        impostor.id,
      ]);
    });
    const depois = await resolverContexto(await clienteAutenticado('impostor@exemplo.com'));
    expect(depois?.role).toBe('admin');
  });

  it('orgIds traz só as organizações do próprio usuário', async () => {
    const ana = await createTestUser('ana-ctx@exemplo.com', { nome: 'Ana' });
    await createTestUser('bruno-ctx@exemplo.com', { nome: 'Bruno' });

    const orgAId = await withServiceRole(async (c) => {
      const a = await c.query<{ id: string }>(
        `insert into public.organizations (nome, slug) values ('Org A', 'org-a-ctx') returning id`,
      );
      // Org B existe e Ana NÃO é membro dela. É a linha que o teste precisa
      // não ver; sem ela, a asserção abaixo seria verdadeira por vacuidade.
      await c.query(
        `insert into public.organizations (nome, slug) values ('Org B', 'org-b-ctx')`,
      );
      await c.query(
        `insert into public.org_members (org_id, user_id, papel) values ($1, $2, 'owner')`,
        [a.rows[0]!.id, ana.id],
      );
      return a.rows[0]!.id;
    });

    const ctx = await resolverContexto(await clienteAutenticado('ana-ctx@exemplo.com'));
    expect(ctx?.orgIds).toEqual([orgAId]);
  });

  it('devolve null sem sessão', async () => {
    expect(await resolverContexto(clienteAnonimo())).toBeNull();
  });

  it('falha alto — e não em laço de redirecionamento — se a sessão não tiver perfil', async () => {
    const orfao = await createTestUser('orfao@exemplo.com', { nome: 'Órfão' });
    const supabase = await clienteAutenticado('orfao@exemplo.com');

    await withServiceRole(async (c) => {
      await c.query(`delete from public.users where id = $1`, [orfao.id]);
    });

    await expect(resolverContexto(supabase)).rejects.toThrow(/sem perfil/i);
  });
});
```

Run: `npx vitest run tests/auth/context.test.ts`
Expected: 4 passam.

Verificar que não são vazios — quebrar de propósito e observar cada um acusar:

1. Em `resolverContexto`, trocar a leitura do papel por
   `role: (authUser.user_metadata?.papel_plataforma ?? perfil.papel_plataforma)` —
   exatamente o erro que o teste existe para pegar.
   Expected: `ignora papel forjado` falha com `expected 'admin' to be 'owner'`.
2. Reverter e confirmar os 4 verdes de novo.

- [ ] **Step 9: Verificar manualmente**

```bash
npm run test:env && cp .env.test .env.local
npm run dev
```

Abrir `http://localhost:3000`.
Expected: redireciona para `/login`.

Criar um usuário de teste:

```bash
npx supabase db reset
node --env-file=.env.local -e "
import('@supabase/supabase-js').then(async ({ createClient }) => {
  const s = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const { data, error } = await s.auth.admin.createUser({
    email: 'teste@exemplo.com', password: 'senha-de-teste-123',
    email_confirm: true, user_metadata: { nome: 'Teste' },
  });
  console.log(error ?? data.user.id);
});
"
```

Entrar com `teste@exemplo.com` / `senha-de-teste-123`.
Expected: chega em `/inicio` mostrando o nome, papel `owner` e 0 organizações. O botão Sair volta ao login. Acessar `/inicio` deslogado redireciona para `/login`.

- [ ] **Step 10: Rodar lint, typecheck, testes e build**

Run: `npm run lint && npm run typecheck && npm run test && npm run build`
Expected: os quatro passam. A suíte inteira, não só o arquivo novo — a Tarefa 5
deixou 53 testes verdes e nenhum deles pode regredir.

- [ ] **Step 11: Commit**

```bash
git add -A
git commit -m "feat(auth): login, logout, contexto de autorização e proteção de rotas"
```

---

## Task 7: Convites — admin cria organização e convida o empresário

**Files:**
- Create: `supabase/migrations/0004_invitations.sql`
- Create: `src/lib/mailer.ts`
- Create: `src/modules/admin/organizations.ts`
- Create: `src/modules/auth/invitations.ts`
- Create: `src/app/convite/[token]/page.tsx`
- Test: `tests/db/invitations.test.ts`
- **Modify (emenda): `tests/db/isolation.test.ts`** — classificar a tabela nova
  e semear o cenário. Ver Step 1b; sem isso, três testes ficam vermelhos.
- **Rename (emenda, decisão da fundadora): `src/middleware.ts` → `src/proxy.ts`.**
  Ver Step 0.

- [ ] **Step 0 (emenda): migrar `middleware.ts` para `proxy.ts`**

O Next 16.3 marca a convenção `middleware` como obsoleta em favor de `proxy`, com
aviso a cada build. A fundadora autorizou a migração nesta tarefa, que já mexe nas
rotas públicas para acrescentar `/convite`.

```bash
npx @next/codemod@canary middleware-to-proxy .
```

Se o codemod não rodar de forma limpa, faça à mão: renomear o arquivo para
`src/proxy.ts` e a função exportada de `middleware` para `proxy`. A `config` com o
`matcher` não muda.

Depois de migrar, **confirme que a proteção continua de pé** — não confie no build:

```bash
npm run dev
curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' http://localhost:3000/inicio
```
Expected: `307 http://localhost:3000/login`. E `npm run build` sem o aviso de
depreciação.

Ajustar o docblock: ele explica que aquele arquivo NÃO é a fronteira de
autorização. O argumento continua idêntico — e o nome novo passa a favorecê-lo,
porque "proxy" não sugere porteiro. Mantenha o texto e troque só o nome.

**Interfaces:**
- Consumes: `createAdminClient()` de `src/db/admin.ts`; `AuthContext` de `src/auth/context.ts`; tabelas `organizations`, `users`, `org_members`, `audit_log`.
- Produces:
  - Tabela `public.invitations` — `id uuid`, `org_id uuid` (nulo para advisor), `email text`, `papel_destino text` (`owner|advisor`), `token_hash text`, `expira_em timestamptz`, `aceito_em timestamptz`, `criado_por uuid`, `created_at timestamptz`.
  - `src/lib/mailer.ts` — `enviarEmail(input: { para: string; assunto: string; html: string }): Promise<void>`.
  - `src/modules/admin/organizations.ts` — `criarOrganizacao(ctx: AuthContext, input: { nome: string; slug: string }): Promise<{ id: string }>`.
  - `src/modules/auth/invitations.ts` — `criarConvite(ctx: AuthContext, input: { email: string; papelDestino: 'owner' | 'advisor'; orgId?: string }): Promise<{ url: string }>` e `aceitarConvite(input: { token: string; nome: string; senha: string }): Promise<{ userId: string }>`.

- [ ] **Step 1: Escrever a migration**

Criar `supabase/migrations/0004_invitations.sql`:

```sql
create table public.invitations (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid references public.organizations (id) on delete cascade,
  email          text        not null,
  papel_destino  text        not null check (papel_destino in ('owner', 'advisor')),
  token_hash     text        not null unique,
  expira_em      timestamptz not null,
  aceito_em      timestamptz,
  criado_por     uuid        not null references public.users (id),
  created_at     timestamptz not null default now(),

  -- Convite de empresário exige organização; convite de advisor não tem.
  constraint invitations_org_coerente check (
    (papel_destino = 'owner'   and org_id is not null) or
    (papel_destino = 'advisor' and org_id is null)
  )
);

create index invitations_email_idx on public.invitations (email);

alter table public.invitations enable row level security;

-- Nenhum acesso por cliente autenticado. Convites são criados e consumidos
-- exclusivamente por service_role: quem aceita um convite ainda não tem sessão,
-- e quem tem sessão não precisa vê-los. O admin usa o painel, que é server-side.
create policy invitations_le_admin
  on public.invitations for select
  using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Permissões de tabela — ver a constraint global sobre grants explícitos.
--
-- `authenticated` recebe apenas select, porque só existe política de select
-- (e ela ainda exige is_admin()). Criação e consumo de convites passam
-- exclusivamente por service_role. `anon` não recebe nada: quem clica no link
-- do convite ainda não tem sessão, e o aceite roda no servidor.
-- ---------------------------------------------------------------------------
revoke all on public.invitations from anon, authenticated;

grant select                         on public.invitations to authenticated;
grant select, insert, update, delete on public.invitations to service_role;
```

Aplicar: `npm run db:reset`

**Emenda à política.** Escreva `(select public.is_admin())`, com o `select`, e não
`public.is_admin()` cru — como já fazem todas as políticas da migration 0002. Ver a
constraint global: envolver em `(select ...)` faz o planner elevar a chamada a
InitPlan, avaliando uma vez por consulta em vez de uma vez por linha.

- [ ] **Step 1b (emenda): classificar a tabela nova nos testes de isolamento**

**Isto não é opcional e vai acontecer de qualquer jeito.** A Tarefa 5 deixou uma
armadilha deliberada: nascer uma tabela em `public` sem classificação quebra os
testes. Assim que a migration rodar, ficam vermelhos:

1. `toda tabela de public está classificada por eixo de isolamento`
2. `o cenário semeia linha de Org B em toda tabela com org_id`
3. (se a classificação divergir do catálogo) `a classificação por eixo bate com as
   colunas reais`

**A resposta certa é classificar e semear — nunca afrouxar a guarda.** Em
`tests/db/isolation.test.ts`:

```ts
  invitations: 'org_id',
```

E semear, no `beforeAll` do cenário, um convite pertencente à Org B — senão a
varredura relata "sem vazamento" por falta de dado a vazar:

```ts
    // Convite da Org B: a linha que Ana não pode ver na varredura de org_id.
    // `criado_por` exige um usuário existente; use o id de Bruno.
    await c.query(
      `insert into public.invitations
         (org_id, email, papel_destino, token_hash, expira_em, criado_por)
       values ($1, 'convidado-orgb@exemplo.com', 'owner', 'hash-cenario-orgb',
               now() + interval '7 days', $2)`,
      [orgBId, bruno.id],
    );
```

**PONTO CEGO QUE A VARREDURA GENÉRICA NÃO COBRE, e que precisa de teste próprio.**
Convite de advisor tem `org_id` **nulo** por constraint. Linha com `org_id` nulo é
invisível para a varredura do eixo `org_id`: ela compara com o id da outra
organização, e `null` não casa com nada. Ou seja, a varredura sozinha diria "sem
vazamento" mesmo que a política estivesse escancarada para convites de advisor.
Acrescente um teste dedicado:

```ts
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
```

Verifique que este teste não é vazio: troque a política para
`using (true)`, confirme que ele acusa, e reverta.

- [ ] **Step 2: Escrever o teste que falha**

Criar `tests/db/invitations.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestUser, resetDb, withServiceRole } from '../helpers/db';
import type { AuthContext } from '@/auth/context';

vi.mock('@/lib/mailer', () => ({
  enviarEmail: vi.fn(async () => undefined),
}));

const { criarOrganizacao } = await import('@/modules/admin/organizations');
const { criarConvite, aceitarConvite } = await import('@/modules/auth/invitations');

function ctxAdmin(userId: string): AuthContext {
  return {
    userId,
    email: 'admin@exemplo.com',
    nome: 'Admin',
    role: 'admin',
    orgIds: [],
  };
}

function ctxCliente(userId: string): AuthContext {
  return { userId, email: 'ana@exemplo.com', nome: 'Ana', role: 'owner', orgIds: [] };
}

async function promoverAdmin(userId: string) {
  await withServiceRole(async (c) => {
    await c.query(`update public.users set papel_plataforma = 'admin' where id = $1`, [
      userId,
    ]);
  });
}

describe('convites', () => {
  beforeEach(async () => {
    await resetDb();
  });

  it('admin cria organização e convida o empresário; o aceite cria o vínculo', async () => {
    const admin = await createTestUser('admin-inv@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);

    const org = await criarOrganizacao(ctxAdmin(admin.id), {
      nome: 'Padaria do Bairro',
      slug: 'padaria-do-bairro',
    });

    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'dona@padaria.com',
      papelDestino: 'owner',
      orgId: org.id,
    });

    const token = url.split('/').pop()!;
    expect(token.length).toBeGreaterThan(20);

    const { userId } = await aceitarConvite({
      token,
      nome: 'Dona Maria',
      senha: 'senha-de-teste-123',
    });

    const estado = await withServiceRole(async (c) => {
      const u = await c.query<{ nome: string; papel_plataforma: string }>(
        `select nome, papel_plataforma from public.users where id = $1`,
        [userId],
      );
      const m = await c.query<{ org_id: string; papel: string }>(
        `select org_id, papel from public.org_members where user_id = $1`,
        [userId],
      );
      const i = await c.query<{ aceito_em: string | null }>(
        `select aceito_em from public.invitations where email = 'dona@padaria.com'`,
      );
      return { user: u.rows[0], membro: m.rows[0], convite: i.rows[0] };
    });

    expect(estado.user).toMatchObject({ nome: 'Dona Maria', papel_plataforma: 'owner' });
    expect(estado.membro).toMatchObject({ org_id: org.id, papel: 'owner' });
    expect(estado.convite?.aceito_em).not.toBeNull();
  });

  it('atribui o papel advisor a partir do convite, não do cadastro', async () => {
    const admin = await createTestUser('admin-inv2@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);

    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'radiestesista@exemplo.com',
      papelDestino: 'advisor',
    });

    const { userId } = await aceitarConvite({
      token: url.split('/').pop()!,
      nome: 'Advisor Um',
      senha: 'senha-de-teste-123',
    });

    const papel = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ papel_plataforma: string }>(
        `select papel_plataforma from public.users where id = $1`,
        [userId],
      );
      return rows[0]!.papel_plataforma;
    });

    expect(papel).toBe('advisor');
  });

  it('recusa criação de organização por quem não é admin', async () => {
    const ana = await createTestUser('ana-inv@exemplo.com', { nome: 'Ana' });

    await expect(
      criarOrganizacao(ctxCliente(ana.id), { nome: 'Empresa X', slug: 'empresa-x' }),
    ).rejects.toThrow(/permissão/i);
  });

  it('recusa criação de convite por quem não é admin', async () => {
    const ana = await createTestUser('ana-inv2@exemplo.com', { nome: 'Ana' });

    await expect(
      criarConvite(ctxCliente(ana.id), {
        email: 'alguem@exemplo.com',
        papelDestino: 'advisor',
      }),
    ).rejects.toThrow(/permissão/i);
  });

  it('recusa um token inválido', async () => {
    await expect(
      aceitarConvite({ token: 'token-inventado', nome: 'X', senha: 'senha-de-teste-123' }),
    ).rejects.toThrow(/inválido|expirado/i);
  });

  it('recusa um convite já aceito', async () => {
    const admin = await createTestUser('admin-inv3@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);
    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'unico@exemplo.com',
      papelDestino: 'advisor',
    });
    const token = url.split('/').pop()!;

    await aceitarConvite({ token, nome: 'Primeiro', senha: 'senha-de-teste-123' });

    await expect(
      aceitarConvite({ token, nome: 'Segundo', senha: 'senha-de-teste-123' }),
    ).rejects.toThrow(/inválido|expirado/i);
  });

  it('recusa um convite expirado', async () => {
    const admin = await createTestUser('admin-inv4@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);
    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'atrasado@exemplo.com',
      papelDestino: 'advisor',
    });
    const token = url.split('/').pop()!;

    await withServiceRole(async (c) => {
      await c.query(`update public.invitations set expira_em = now() - interval '1 day'`);
    });

    await expect(
      aceitarConvite({ token, nome: 'Atrasado', senha: 'senha-de-teste-123' }),
    ).rejects.toThrow(/inválido|expirado/i);
  });

  it('registra as ações no log de auditoria', async () => {
    const admin = await createTestUser('admin-inv5@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);
    const org = await criarOrganizacao(ctxAdmin(admin.id), {
      nome: 'Empresa Y',
      slug: 'empresa-y',
    });
    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'y@exemplo.com',
      papelDestino: 'owner',
      orgId: org.id,
    });
    await aceitarConvite({
      token: url.split('/').pop()!,
      nome: 'Y',
      senha: 'senha-de-teste-123',
    });

    const acoes = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ acao: string }>(
        `select acao from public.audit_log order by id`,
      );
      return rows.map((r) => r.acao);
    });

    expect(acoes).toEqual([
      'organizacao_criada',
      'convite_criado',
      'convite_aceito',
    ]);
  });
});
```

- [ ] **Step 3: Rodar o teste e confirmar que falha**

Run: `npm run test -- tests/db/invitations.test.ts`
Expected: FAIL — `Failed to resolve import "@/modules/admin/organizations"`

- [ ] **Step 4: Implementar o mailer**

Criar `src/lib/mailer.ts`:

```ts
import { Resend } from 'resend';
import { env } from '@/lib/env.server';

export type EmailInput = {
  para: string;
  assunto: string;
  html: string;
};

export async function enviarEmail(input: EmailInput): Promise<void> {
  if (env.EMAIL_DRIVER === 'console') {
    // Em desenvolvimento o e-mail vai para o terminal. Nunca em produção.
    //
    // ATENÇÃO (emenda): o corpo do convite contém o TOKEN, que é credencial —
    // quem o tem cria o acesso. Este ramo despeja isso no log de propósito,
    // porque em desenvolvimento é a única forma de abrir o link. É também a
    // razão de `EMAIL_DRIVER=console` jamais poder existir em produção: a
    // Tarefa 9 precisa garantir `EMAIL_DRIVER=resend` no ambiente publicado.
    // O token nunca vai para `audit_log` — lá gravamos só o id do convite.
    console.info(`[email] para=${input.para} assunto=${input.assunto}\n${input.html}`);
    return;
  }

  const resend = new Resend(env.RESEND_API_KEY);
  const { error } = await resend.emails.send({
    from: env.EMAIL_FROM,
    to: input.para,
    subject: input.assunto,
    html: input.html,
  });

  if (error) throw new Error(`Falha ao enviar e-mail: ${error.message}`);
}
```

- [ ] **Step 5: Implementar a criação de organização**

Criar `src/modules/admin/organizations.ts`:

```ts
import { z } from 'zod';
import { createAdminClient } from '@/db/admin';
import type { AuthContext } from '@/auth/context';

const schema = z.object({
  nome: z.string().trim().min(2, 'Nome muito curto.'),
  slug: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+$/, 'Use apenas letras minúsculas, números e hífens.'),
});

export async function criarOrganizacao(
  ctx: AuthContext,
  input: { nome: string; slug: string },
): Promise<{ id: string }> {
  if (ctx.role !== 'admin') {
    throw new Error('Sem permissão para criar organizações.');
  }

  const dados = schema.parse(input);
  const db = createAdminClient();

  const { data, error } = await db
    .from('organizations')
    .insert({ nome: dados.nome, slug: dados.slug })
    .select('id')
    .single();

  if (error) throw new Error(`Não foi possível criar a organização: ${error.message}`);

  await db.from('audit_log').insert({
    actor_user_id: ctx.userId,
    acao: 'organizacao_criada',
    recurso_tipo: 'organization',
    recurso_id: data.id,
    org_id: data.id,
    metadata: { slug: dados.slug },
  });

  return { id: data.id };
}
```

- [ ] **Step 6: Implementar os convites**

Criar `src/modules/auth/invitations.ts`:

```ts
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { createAdminClient } from '@/db/admin';
import { enviarEmail } from '@/lib/mailer';
import { env } from '@/lib/env.server';
import type { AuthContext } from '@/auth/context';

const VALIDADE_DIAS = 7;

const criarSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Informe um e-mail válido.'),
    papelDestino: z.enum(['owner', 'advisor']),
    orgId: z.string().uuid().optional(),
  })
  .refine((v) => (v.papelDestino === 'owner' ? Boolean(v.orgId) : !v.orgId), {
    message: 'Convite de empresário exige organização; convite de advisor não usa.',
    path: ['orgId'],
  });

const aceitarSchema = z.object({
  token: z.string().min(20),
  nome: z.string().trim().min(2, 'Informe seu nome.'),
  senha: z.string().min(8, 'A senha precisa de ao menos 8 caracteres.'),
});

/** O token vai por e-mail; no banco guardamos só o hash. */
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function criarConvite(
  ctx: AuthContext,
  input: { email: string; papelDestino: 'owner' | 'advisor'; orgId?: string },
): Promise<{ url: string }> {
  if (ctx.role !== 'admin') {
    throw new Error('Sem permissão para criar convites.');
  }

  const dados = criarSchema.parse(input);
  const db = createAdminClient();

  const token = randomBytes(32).toString('base64url');
  const expiraEm = new Date(Date.now() + VALIDADE_DIAS * 24 * 60 * 60 * 1000);

  const { data, error } = await db
    .from('invitations')
    .insert({
      org_id: dados.orgId ?? null,
      email: dados.email,
      papel_destino: dados.papelDestino,
      token_hash: hashToken(token),
      expira_em: expiraEm.toISOString(),
      criado_por: ctx.userId,
    })
    .select('id')
    .single();

  if (error) throw new Error(`Não foi possível criar o convite: ${error.message}`);

  const url = `${env.APP_URL}/convite/${token}`;

  await enviarEmail({
    para: dados.email,
    assunto: 'Seu acesso à Sintera',
    html: `
      <p>Olá,</p>
      <p>Você foi convidada(o) para a Sintera. Clique no link abaixo para criar sua senha e entrar:</p>
      <p><a href="${url}">${url}</a></p>
      <p>O link vale por ${VALIDADE_DIAS} dias.</p>
    `,
  });

  await db.from('audit_log').insert({
    actor_user_id: ctx.userId,
    acao: 'convite_criado',
    recurso_tipo: 'invitation',
    recurso_id: data.id,
    org_id: dados.orgId ?? null,
    metadata: { papel_destino: dados.papelDestino },
  });

  return { url };
}

export async function aceitarConvite(input: {
  token: string;
  nome: string;
  senha: string;
}): Promise<{ userId: string }> {
  const dados = aceitarSchema.parse(input);
  const db = createAdminClient();

  const { data: convite } = await db
    .from('invitations')
    .select('id, org_id, email, papel_destino, expira_em, aceito_em')
    .eq('token_hash', hashToken(dados.token))
    .maybeSingle();

  // Mensagem única para token inexistente, expirado ou já usado:
  // não damos pistas sobre convites de terceiros.
  const invalido =
    !convite ||
    convite.aceito_em !== null ||
    new Date(convite.expira_em).getTime() < Date.now();

  if (invalido) throw new Error('Convite inválido ou expirado.');

  // REIVINDICAÇÃO ATÔMICA — emenda. A checagem acima é feita em memória, e duas
  // requisições simultâneas com o mesmo token passariam as duas por ela. Aqui o
  // `is('aceito_em', null)` dentro do próprio UPDATE faz o Postgres decidir quem
  // ganha: só uma das duas afeta uma linha, e a outra sai por esta porta com a
  // mesma mensagem genérica de sempre.
  //
  // Reivindicar ANTES de criar o acesso, e não depois, é o que impede o estado
  // pela metade: sem isso, uma falha entre criar o usuário e gravar o vínculo
  // deixaria a pessoa com conta, sem organização e com o convite ainda aberto —
  // e a nova tentativa esbarraria em "e-mail já cadastrado", sem saída.
  const { data: reivindicado } = await db
    .from('invitations')
    .update({ aceito_em: new Date().toISOString() })
    .eq('id', convite.id)
    .is('aceito_em', null)
    .select('id')
    .maybeSingle();

  if (!reivindicado) throw new Error('Convite inválido ou expirado.');

  let userIdCriado: string | null = null;

  try {
    const { data: criado, error: erroAuth } = await db.auth.admin.createUser({
      // O token no link prova controle do e-mail; não há segunda confirmação.
      email: convite.email,
      password: dados.senha,
      email_confirm: true,
      user_metadata: { nome: dados.nome },
    });

    if (erroAuth || !criado.user) {
      throw new Error(
        `Não foi possível criar o acesso: ${erroAuth?.message ?? 'erro desconhecido'}`,
      );
    }

    userIdCriado = criado.user.id;

    // O papel vem do convite — nunca do formulário de cadastro.
    if (convite.papel_destino === 'advisor') {
      const { error: e1 } = await db
        .from('users')
        .update({ papel_plataforma: 'advisor' })
        .eq('id', userIdCriado);
      if (e1) throw new Error(`Falha ao atribuir o papel: ${e1.message}`);

      const { error: e2 } = await db
        .from('advisor_profiles')
        .insert({ user_id: userIdCriado, nome_publico: dados.nome });
      if (e2) throw new Error(`Falha ao criar o perfil de advisor: ${e2.message}`);
    }

    if (convite.org_id) {
      const { error: e3 } = await db
        .from('org_members')
        .insert({ org_id: convite.org_id, user_id: userIdCriado, papel: 'owner' });
      if (e3) throw new Error(`Falha ao vincular à organização: ${e3.message}`);
    }
  } catch (erro) {
    // COMPENSAÇÃO. Uma falha transitória não pode queimar o único link que a
    // pessoa tem. Apagar o usuário de auth cascateia para public.users (o FK é
    // `on delete cascade`), e devolver o convite ao estado não usado permite
    // tentar de novo. A ordem importa: solta o convite por último, para que ele
    // nunca fique reutilizável com um usuário órfão ainda de pé.
    if (userIdCriado) await db.auth.admin.deleteUser(userIdCriado);
    await db.from('invitations').update({ aceito_em: null }).eq('id', convite.id);
    throw erro;
  }

  const userId = userIdCriado;

  await db.from('audit_log').insert({
    actor_user_id: userId,
    acao: 'convite_aceito',
    recurso_tipo: 'invitation',
    recurso_id: convite.id,
    org_id: convite.org_id,
    metadata: { papel_destino: convite.papel_destino },
  });

  return { userId };
}
```

**Emenda — dois testes a mais em `tests/db/invitations.test.ts`:**

```ts
  it('convite para e-mail que já tem conta falha e NÃO queima o convite', async () => {
    const admin = await createTestUser('admin-inv6@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);
    await createTestUser('jaexiste@exemplo.com', { nome: 'Já Existe' });

    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'jaexiste@exemplo.com',
      papelDestino: 'advisor',
    });
    const token = url.split('/').pop()!;

    await expect(
      aceitarConvite({ token, nome: 'Tentativa', senha: 'senha-de-teste-123' }),
    ).rejects.toThrow(/não foi possível criar o acesso/i);

    // A compensação precisa ter devolvido o convite: uma falha aqui não pode
    // deixar a pessoa sem link e sem recurso.
    const aceitoEm = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ aceito_em: string | null }>(
        `select aceito_em from public.invitations where email = 'jaexiste@exemplo.com'`,
      );
      return rows[0]!.aceito_em;
    });
    expect(aceitoEm).toBeNull();
  });

  it('duas aceitações simultâneas do mesmo token criam UM acesso só', async () => {
    const admin = await createTestUser('admin-inv7@exemplo.com', { nome: 'Admin' });
    await promoverAdmin(admin.id);
    const { url } = await criarConvite(ctxAdmin(admin.id), {
      email: 'corrida@exemplo.com',
      papelDestino: 'advisor',
    });
    const token = url.split('/').pop()!;

    const resultados = await Promise.allSettled([
      aceitarConvite({ token, nome: 'A', senha: 'senha-de-teste-123' }),
      aceitarConvite({ token, nome: 'B', senha: 'senha-de-teste-123' }),
    ]);

    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);

    const contas = await withServiceRole(async (c) => {
      const { rows } = await c.query<{ n: string }>(
        `select count(*)::text as n from public.users where email = 'corrida@exemplo.com'`,
      );
      return Number(rows[0]!.n);
    });
    expect(contas).toBe(1);
  });
```

**Verifique que o teste de corrida não é vazio:** remova o `.is('aceito_em', null)`
da reivindicação e confirme que ele acusa. Reverta em seguida. Se por acaso ele
continuar verde sem a cláusula — porque a unicidade de e-mail do Auth já contém a
corrida — **diga isso no relatório em vez de fingir que o teste prova a
reivindicação atômica.** O valor dele passa a ser garantir que a contenção
existe em alguma camada, e isso precisa estar escrito.

- [ ] **Step 7: Rodar o teste e confirmar que passa**

Run: `npm run test -- tests/db/invitations.test.ts`
Expected: PASS — 8 testes

- [ ] **Step 8: Criar a página de aceite do convite**

**Emenda — a versão original engolia o erro.** A action inline não tratava
exceção: token expirado, já usado ou inválido derrubava a página num erro não
tratado, DEPOIS de a pessoa ter preenchido o formulário. Quem recebe um convite
vencido é justamente quem mais precisa de uma frase clara. Siga o mesmo padrão da
tela de login: `useActionState` com a mensagem na tela.

Criar `src/auth/convite-actions.ts`:

```ts
'use server';

import { redirect } from 'next/navigation';
import { aceitarConvite } from '@/modules/auth/invitations';

export async function aceitarConviteAction(
  _anterior: { erro: string } | null,
  formData: FormData,
): Promise<{ erro: string }> {
  try {
    await aceitarConvite({
      token: String(formData.get('token') ?? ''),
      nome: String(formData.get('nome') ?? ''),
      senha: String(formData.get('senha') ?? ''),
    });
  } catch (erro) {
    // `redirect()` sinaliza por exceção; deixe-a passar.
    if (erro instanceof Error && erro.message === 'NEXT_REDIRECT') throw erro;
    return {
      erro:
        erro instanceof Error
          ? erro.message
          : 'Não foi possível criar seu acesso.',
    };
  }

  redirect('/login');
}
```

Criar `src/app/convite/[token]/formulario.tsx` (`'use client'`, com
`useActionState`, um `<input type="hidden" name="token" value={token} />`, e o
mesmo bloco `role="alert"` da tela de login).

Criar `src/app/convite/[token]/page.tsx`:

```tsx
import { Formulario } from './formulario';

export default async function ConvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-8 px-6">
      <div>
        <h1 className="text-2xl font-medium tracking-tight">Bem-vinda(o) à Sintera</h1>
        <p className="mt-2 text-sm text-neutral-600">
          Crie sua senha para acessar a plataforma.
        </p>
      </div>

      <Formulario token={token} />
    </main>
  );
}
```

O `<Formulario>` traz os campos nome e senha (`minLength={2}` e `minLength={8}`,
`autoComplete="new-password"`), o token em campo oculto, o botão com estado
`pendente`, e a mensagem de erro em `role="alert"` — tudo espelhando
`src/app/login/page.tsx`.

**Verificação obrigatória deste passo:** abrir `/convite/token-que-nao-existe`,
preencher e enviar. Expected: a página continua de pé e mostra "Convite inválido
ou expirado." Sem tela de erro do Next, sem 500.

- [ ] **Step 9: Verificar o fluxo completo manualmente**

Com `npm run dev` rodando e `EMAIL_DRIVER=console` no `.env.local`, criar uma organização e um convite a partir de um script pontual:

```bash
npx tsx -e "
import('./src/modules/admin/organizations').then(async (orgs) => {
  const invs = await import('./src/modules/auth/invitations');
  const ctx = { userId: process.env.ADMIN_USER_ID, email: '', nome: '', role: 'admin', orgIds: [] };
  const org = await orgs.criarOrganizacao(ctx, { nome: 'Piloto', slug: 'piloto' });
  const { url } = await invs.criarConvite(ctx, { email: 'piloto@exemplo.com', papelDestino: 'owner', orgId: org.id });
  console.log(url);
});
"
```

Definir `ADMIN_USER_ID` com o id de um usuário promovido a admin. Abrir a URL impressa, criar a senha, entrar.
Expected: `/inicio` mostra papel `owner` e **1 organização vinculada**.

- [ ] **Step 10: Rodar tudo e commitar**

Run: `npm run lint && npm run typecheck && npm run test && npm run build`
Expected: os quatro passam.

```bash
git add -A
git commit -m "feat(auth): convites por e-mail com papel atribuído server-side e auditoria"
```

---

## Task 7b: Tela de administração — o gesto que a Fase 0 existe para permitir

**Por que esta tarefa existe.** O critério de aceite da Fase 0 é *"Admin cria
organização e convida um empresário; o convite chega por e-mail e o cadastro
funciona."* Depois da Tarefa 7, a segunda metade está de pé e a primeira só
existe como função exportada sem rota, sem tela e sem chamador em `src/` — para
convidar alguém, a fundadora teria de rodar um arquivo de teste. Autorizada
explicitamente pela fundadora em 2026-08-13.

**Files:**
- Create: `supabase/migrations/0005_invitation_revocation.sql`
- Create: `src/app/(app)/admin/page.tsx`, `src/app/(app)/admin/actions.ts`,
  `src/app/(app)/admin/formularios.tsx`
- Modify: `src/modules/auth/invitations.ts` (`revogarConvite`, `listarConvites`,
  e o aceite passa a recusar convite revogado)
- Modify: `src/modules/admin/organizations.ts` (`listarOrganizacoes`)
- Modify: `src/app/(app)/layout.tsx` (link para /admin, só para admin)
- Test: `tests/db/invitations.test.ts` (revogação), `tests/auth/admin-guard.test.ts`

---

- [ ] **Step 1: Migration da revogação**

`supabase/migrations/0005_invitation_revocation.sql`:

```sql
-- Revogar NÃO apaga a linha. Um convite revogado é evidência: quem convidou
-- quem, quando, e que foi cancelado. Apagar destruiria o rastro que o
-- audit_log referencia por id.
alter table public.invitations
  add column revogado_em  timestamptz,
  add column revogado_por uuid references public.users (id);

comment on column public.invitations.revogado_em is
  'Quando o convite foi cancelado. Linha preservada de propósito: é evidência.';
```

Não há grant novo: `authenticated` já tem `select` na tabela inteira, e a
política continua sendo `is_admin()`.

- [ ] **Step 2: O aceite passa a recusar convite revogado**

Em `aceitarConvite`, duas mudanças:

1. Incluir `revogado_em` no `select`, e no cálculo de `invalido`:
   `convite.revogado_em !== null` entra na mesma disjunção — **mesma mensagem
   genérica**, sem distinguir revogado de expirado de inexistente.
2. Na reivindicação atômica, acrescentar `.is('revogado_em', null)` ao lado do
   `.is('aceito_em', null)`. Sem isso existe uma janela real: a checagem em
   memória passa, a revogação acontece, e o convite revogado ainda é aceito. É
   exatamente a razão pela qual a reivindicação existe — quem decide é o
   Postgres, não a aplicação.

- [ ] **Step 3: `revogarConvite` e as funções de leitura**

Em `src/modules/auth/invitations.ts`:

```ts
export async function revogarConvite(
  ctx: AuthContext,
  input: { conviteId: string },
): Promise<void>
```

- Recusa se `ctx.role !== 'admin'`, com a mesma frase das outras funções.
- Valida `conviteId` como uuid por Zod.
- Revoga com **reivindicação atômica**, pelo mesmo motivo do aceite:
  `.eq('id', ...).is('aceito_em', null).is('revogado_em', null).select('id').maybeSingle()`.
  Se não afetou linha, lançar `'Convite não encontrado, já aceito ou já revogado.'`
  Aqui a mensagem PODE ser específica: quem chama já é admin autenticado.
- Grava `revogado_por: ctx.userId`.
- Auditoria `convite_revogado` **verificada**; se ela falhar, desfaz a revogação
  (volta as duas colunas a null) e lança. Mesma regra da Tarefa 7: ação sensível
  sem rastro é falha, não sucesso.

```ts
export async function listarConvites(ctx: AuthContext): Promise<Convite[]>
export async function listarOrganizacoes(ctx: AuthContext): Promise<Org[]>  // organizations.ts
```

**Leitura NÃO usa `createAdminClient()`.** Use o cliente que respeita RLS
(`createServerClient()` de `@/db/client`). As políticas já restringem: convites
só para `is_admin()`, organizações para membros ou admin. Ler pela RLS faz a
política ser exercitada de verdade em produção, em vez de ficar sendo afirmada
só por teste — e se um dia a política quebrar, a tela some em vez de vazar.
Escrita continua por `service_role`, porque criar organização e conceder papel
não têm política que permita.

- [ ] **Step 4: As server actions**

`src/app/(app)/admin/actions.ts`, com `'use server'` no topo.

**A REGRA MAIS IMPORTANTE DESTA TAREFA:** cada action chama `requireAuth()` por
conta própria e verifica `ctx.role === 'admin'` antes de qualquer coisa. Uma
server action é um ENDPOINT — alcançável por requisição direta, independente da
tela que a renderizou. Guardar só a página seria teatro: bastaria descobrir o id
da action. O `ctx` nunca vem do cliente, nem por argumento, nem por campo de
formulário, nem por props.

Três actions, todas com a assinatura de `useActionState`
(`(anterior, formData) => Promise<{ erro: string; ok?: string }>`):
`criarOrganizacaoAction`, `criarConviteAction`, `revogarConviteAction`.

Erros seguem o padrão de `src/auth/convite-actions.ts`: `ZodError` devolve a
mensagem do primeiro issue; erro conhecido devolve a própria mensagem (aqui o
destinatário é admin autenticado, então pode ser específica); qualquer outra
coisa vira frase genérica com `console.error` no servidor.

`revalidatePath('/admin')` ao final de cada uma que deu certo.

- [ ] **Step 5: A tela**

`src/app/(app)/admin/page.tsx` — Server Component:

```ts
const ctx = await requireAuth();
if (ctx.role !== 'admin') notFound();
```

`notFound()` e não `redirect('/')`: para quem não é admin, a área administrativa
não existe. Não confirma nem nega que exista.

Conteúdo em português, seguindo o vocabulário do produto (`PRODUCT_BRIEF.md`:
caloroso, sofisticado, simples — nunca SaaS genérico, nunca esotérico):
- Formulário "Nova organização" (nome, slug).
- Formulário "Convidar" (e-mail; papel: Empresário / Advisor; organização,
  exigida só para empresário — `<select>` alimentado por `listarOrganizacoes`).
- Lista "Convites pendentes": e-mail, papel, organização, prazo, e botão
  "Revogar". Convites aceitos ou revogados aparecem em seção separada, apagados
  visualmente, com o estado escrito — **nunca somem da tela sem explicação**.

`src/app/(app)/admin/formularios.tsx` é `'use client'` com `useActionState`,
espelhando `src/app/login/page.tsx` (erro em `role="alert"`, botão com estado
pendente).

**A URL do convite aparece na tela depois de criado**, com aviso de que é o
único momento em que ela é exibida — o banco guarda só o hash, o token não é
recuperável depois.

- [ ] **Step 6: Link no layout**

Em `src/app/(app)/layout.tsx`, mostrar "Administração" apenas quando
`ctx.role === 'admin'`. Esconder o link é conveniência; as guardas são o
`notFound()` do Step 5 e a verificação dentro de cada action.

- [ ] **Step 7: Testes**

Em `tests/db/invitations.test.ts`:
- Revogar impede o aceite — e a mensagem é a genérica de sempre.
- Revogar convite já aceito falha e **não** desfaz o aceite.
- Não-admin não revoga.
- A revogação é auditada como `convite_revogado`.

Criar `tests/auth/admin-guard.test.ts`: para cada função de admin
(`criarOrganizacao`, `criarConvite`, `revogarConvite`, `listarConvites`,
`listarOrganizacoes`), um contexto com `role: 'owner'` e outro com
`role: 'advisor'` são recusados. É uma varredura sobre uma lista explícita —
acrescentar função de admin nova sem acrescentá-la aqui é exatamente o
esquecimento que este arquivo existe para pegar, então **deixe isso escrito num
comentário no topo do arquivo.**

**Prove que cada guarda não é vazia:** remova a checagem `ctx.role !== 'admin'`
de uma das funções, confirme que o teste acusa, cole a mensagem no relatório, e
reverta.

- [ ] **Step 8: Verificar o fluxo completo no navegador**

Promova um usuário a admin por SQL, entre, e faça o percurso inteiro pela tela:
criar organização → convidar → copiar a URL → abrir em janela anônima → criar
senha → entrar → confirmar "Papel: owner · Organizações vinculadas: 1".

Depois: criar outro convite e **revogá-lo**; abrir a URL dele e confirmar que
mostra "Convite inválido ou expirado." sem derrubar a página.

E o que mais importa: entrar como um usuário `owner` comum e pedir `/admin`.
Expected: **404**.

- [ ] **Step 9: Rodar tudo e commitar**

`npm run lint && npm run typecheck && npm run test && npm run build` — os quatro.

---

## Task 8: Guardas de segredo

**Files:**
- Create: `tests/security/admin-import.test.ts`
- Create: `scripts/check-bundle-secrets.mjs`
- **Modify (emenda): `eslint.config.mjs`** — a regra que a documentação já promete.
- **Modify (emenda): `src/db/admin.ts`, `src/lib/env.server.ts`** — `import 'server-only'`.
- **Modify (emenda): `package.json`** — dependência `server-only`.

**Interfaces:**
- Consumes: a árvore de arquivos de `src/` e a saída de build em `.next/`.
- Produces: nenhum artefato de produção. Produz as guardas que sustentam as regras globais "service_role em um lugar só" e "nenhum segredo no navegador".

---

### Emenda: são TRÊS guardas, não uma, e elas pegam coisas diferentes

O plano original tinha só o teste de regex. Ele é útil e legível, mas sozinho
deixa dois buracos, e a revisão da branch mostrou que a documentação já afirma
uma guarda que não existe.

**1. `import 'server-only'` — a única guarda transitiva.** O teste de regex só
enxerga import DIRETO. Um componente `'use client'` que importe um módulo que
importe `@/lib/env.server` passa despercebido. A revisão da Tarefa 6 provou que
isso compila hoje sem erro nem aviso: o módulo de env atravessa para o bundle do
navegador, e o que salva é acidente de plataforma — só `NEXT_PUBLIC_*` é
inlinado, então `parseEnv` lança em runtime em vez de vazar. Depender disso é
depender de sorte. `server-only` transforma a quebra silenciosa em falha de
build, e é o bundler quem resolve o grafo inteiro.

**2. Regra de ESLint — porque `CLAUDE.md` e `docs/SECURITY_PRIVACY.md` dizem
"Uso fora dali é erro de lint".** Hoje isso é falso, e documento que mente é
pior que documento omisso. A regra dá o retorno na hora, no editor, em vez de
só na suíte.

**3. O teste de regex — a allowlist explícita e legível.** É o único dos três
que registra POR ESCRITO quais módulos podem ignorar a RLS, e que quebra quando
a lista diverge da realidade.

- [ ] **Step 0 (emenda): `server-only`**

```bash
npm install server-only
```

Acrescentar `import 'server-only';` como PRIMEIRA linha de `src/db/admin.ts` e
`src/lib/env.server.ts`, com um comentário de uma linha dizendo o que é.

**VERIFICAR RODANDO, não assumir:** `tests/db/invitations.test.ts` importa
`@/modules/auth/invitations`, que importa `@/db/admin`. Se `server-only` quebrar
sob o Vitest, a suíte inteira cai. Rode `npm test` logo depois de instalar. Se
quebrar, **pare e me diga** — a saída provavelmente é configurar a condição de
resolução no `vitest.config.ts`, não remover a guarda.

**Prova de que a guarda funciona:** crie um componente `'use client'` temporário
que importe `@/lib/env.server` e rode `npm run build`. Antes desta emenda isso
compilava com sucesso. Expected agora: build FALHA. Apague o arquivo e confirme
que volta a compilar. Cole as duas saídas no relatório.

- [ ] **Step 0b (emenda): a regra de ESLint**

Em `eslint.config.mjs`, depois dos presets do Next:

```js
  {
    files: ['src/**/*.{ts,tsx}'],
    // Os únicos módulos autorizados a instanciar o cliente que ignora RLS.
    // Esta lista e a de tests/security/admin-import.test.ts precisam contar a
    // mesma história — o teste da allowlist quebra se divergirem da realidade.
    ignores: [
      'src/db/admin.ts',
      'src/modules/admin/organizations.ts',
      'src/modules/auth/invitations.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@/db/admin',
              message:
                'service_role ignora RLS. Só src/db/admin.ts e os módulos da ' +
                'allowlist podem importar daqui — ver tests/security/admin-import.test.ts.',
            },
          ],
        },
      ],
    },
  },
```

**Prova:** acrescente `import { createAdminClient } from '@/db/admin';` ao topo
de `src/app/(app)/inicio/page.tsx`, rode `npm run lint`, confirme o erro, e
remova. Cole a saída real.

- [ ] **Step 1: Escrever o teste de restrição de import**

Criar `tests/security/admin-import.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

const RAIZ = join(process.cwd(), 'src');

/**
 * Arquivos autorizados a importar o cliente service_role.
 * Acrescentar a esta lista é uma decisão de segurança: o módulo adicionado
 * passa a poder ler e escrever qualquer linha de qualquer organização.
 */
const ALLOWLIST = [
  'db/admin.ts',
  'modules/admin/organizations.ts',
  'modules/auth/invitations.ts',
];

async function arquivosTs(dir: string): Promise<string[]> {
  const entradas = await readdir(dir, { withFileTypes: true });
  const resultado: string[] = [];
  for (const e of entradas) {
    const caminho = join(dir, e.name);
    if (e.isDirectory()) {
      resultado.push(...(await arquivosTs(caminho)));
    } else if (/\.(ts|tsx)$/.test(e.name)) {
      resultado.push(caminho);
    }
  }
  return resultado;
}

describe('restrição do cliente service_role', () => {
  it('somente arquivos da allowlist importam @/db/admin', async () => {
    const arquivos = await arquivosTs(RAIZ);
    expect(arquivos.length).toBeGreaterThan(5);

    const infratores: string[] = [];
    for (const arquivo of arquivos) {
      const conteudo = await readFile(arquivo, 'utf8');
      // Emenda: `from '...'` não é a única forma de importar. `await
      // import('@/db/admin')` e `require('@/db/admin')` escapavam da versão
      // original — e import dinâmico é justamente o que alguém escreve quando
      // o import estático está dando erro de lint.
      const importa =
        /from\s+['"](@\/db\/admin|.*\/db\/admin)['"]/.test(conteudo) ||
        /\bimport\s*\(\s*['"](@\/db\/admin|.*\/db\/admin)['"]/.test(conteudo) ||
        /\brequire\s*\(\s*['"](@\/db\/admin|.*\/db\/admin)['"]/.test(conteudo);
      if (!importa) continue;

      const rel = relative(RAIZ, arquivo).split(sep).join('/');
      if (!ALLOWLIST.includes(rel)) infratores.push(rel);
    }

    expect(infratores).toEqual([]);
  });

  it('nenhum componente de cliente lê variáveis secretas', async () => {
    const arquivos = await arquivosTs(RAIZ);

    const infratores: string[] = [];
    for (const arquivo of arquivos) {
      const conteudo = await readFile(arquivo, 'utf8');
      const ehCliente = /^\s*['"]use client['"]/m.test(conteudo);
      if (!ehCliente) continue;

      const usaSegredo =
        /process\.env\.(?!NEXT_PUBLIC_)[A-Z_]+/.test(conteudo) ||
        /from\s+['"]@\/lib\/env\.server['"]/.test(conteudo);

      if (usaSegredo) infratores.push(relative(RAIZ, arquivo).split(sep).join('/'));
    }

    expect(infratores).toEqual([]);
  });

  it('a allowlist não referencia arquivos inexistentes', async () => {
    const arquivos = (await arquivosTs(RAIZ)).map((a) =>
      relative(RAIZ, a).split(sep).join('/'),
    );
    const fantasmas = ALLOWLIST.filter((p) => !arquivos.includes(p));
    expect(fantasmas).toEqual([]);
  });
});
```

- [ ] **Step 2: Rodar o teste e confirmar que passa**

Run: `npm run test -- tests/security/admin-import.test.ts`
Expected: PASS — 3 testes

- [ ] **Step 3: Confirmar que o teste detecta uma violação**

Adicionar temporariamente ao topo de `src/app/(app)/inicio/page.tsx`:

```ts
import { createAdminClient } from '@/db/admin';
```

Run: `npm run test -- tests/security/admin-import.test.ts`
Expected: FAIL — infratores contém `app/(app)/inicio/page.tsx`

**Remover a linha** e rodar de novo.
Expected: PASS

- [ ] **Step 4: Escrever o scanner de segredos no build**

Criar `scripts/check-bundle-secrets.mjs`:

```js
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const ALVO = '.next';

/**
 * Variáveis cujo VALOR jamais pode aparecer em código enviado ao navegador.
 * Comparamos o valor literal, não o nome: é o vazamento que importa.
 */
const SEGREDOS = [
  'SUPABASE_SERVICE_ROLE_KEY',
  'RESEND_API_KEY',
  'ANTHROPIC_API_KEY',
];

const MIN_TAMANHO = 12; // evita falso positivo com valores curtos de teste

if (!existsSync(ALVO)) {
  console.error(`Pasta ${ALVO} não encontrada. Rode "npm run build" antes.`);
  process.exit(1);
}

const valores = SEGREDOS.map((nome) => ({ nome, valor: process.env[nome] })).filter(
  (s) => typeof s.valor === 'string' && s.valor.length >= MIN_TAMANHO,
);

if (valores.length === 0) {
  console.error(
    'Nenhum segredo definido no ambiente — o scan não verificaria nada. ' +
      `Defina ao menos uma de: ${SEGREDOS.join(', ')}`,
  );
  process.exit(1);
}

async function arquivos(dir) {
  const entradas = await readdir(dir, { withFileTypes: true });
  const saida = [];
  for (const e of entradas) {
    const caminho = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'cache') continue;
      saida.push(...(await arquivos(caminho)));
    } else if (/\.(js|mjs|json|css|html|txt|map)$/.test(e.name)) {
      saida.push(caminho);
    }
  }
  return saida;
}

const encontrados = [];
for (const arquivo of await arquivos(ALVO)) {
  const conteudo = await readFile(arquivo, 'utf8');
  for (const { nome, valor } of valores) {
    if (conteudo.includes(valor)) encontrados.push(`${nome} em ${arquivo}`);
  }
}

if (encontrados.length > 0) {
  console.error('SEGREDO VAZADO PARA O BUILD:');
  for (const e of encontrados) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(`OK — nenhum dos ${valores.length} segredo(s) verificado(s) apareceu em ${ALVO}.`);
```

- [ ] **Step 5: Rodar o scanner e confirmar que passa**

```bash
npm run build
node --env-file=.env.local scripts/check-bundle-secrets.mjs
```

Expected: `OK — nenhum dos N segredo(s) verificado(s) apareceu em .next.`

- [ ] **Step 6: Confirmar que o scanner detecta um vazamento real**

Adicionar temporariamente a `src/app/login/page.tsx`, dentro do componente:

```tsx
const vazamento = process.env.NEXT_PUBLIC_TESTE_VAZAMENTO;
console.log(vazamento);
```

E rodar com o valor do service role atribuído a essa variável pública:

```bash
NEXT_PUBLIC_TESTE_VAZAMENTO="$(grep SUPABASE_SERVICE_ROLE_KEY .env.local | cut -d= -f2-)" npm run build
node --env-file=.env.local scripts/check-bundle-secrets.mjs
```

Expected: FAIL — `SEGREDO VAZADO PARA O BUILD: SUPABASE_SERVICE_ROLE_KEY em .next/...`, saída com código 1.

**Remover as duas linhas de `login/page.tsx`**, rodar `npm run build` e o scanner de novo.
Expected: OK

- [ ] **Step 6b (emenda): deixar claro que o critério da Fase 0 AINDA NÃO está cumprido**

O critério diz *"Nenhum segredo no bundle do navegador; **o build falha se
houver**"*. Depois desta tarefa, o scanner existe e funciona — mas
`npm run build` sozinho não o executa, e um `postbuild` local falharia por
falta das variáveis no ambiente do script (o Next carrega `.env.local` para a
aplicação, não para scripts de npm).

Portanto: **quem cumpre o critério é a Tarefa 9**, ligando `check:secrets` ao CI,
onde os segredos existem no ambiente. Registre isso no relatório e não declare o
critério cumprido aqui. Se a Tarefa 9 esquecer, a Fase 0 fecha com um item de
aceite falso — que é exatamente o tipo de coisa que esta tarefa existe para
impedir.

- [ ] **Step 7: Rodar tudo e commitar**

`npm run lint && npm run typecheck && npm run test && npm run build` — os quatro.

```bash
git add -A
git commit -m "test(security): guarda de import do service_role e scanner de segredos no build"
```

---

## Checkpoint: revisão completa da branch — antes de qualquer deploy

**Emenda ao plano (2026-08-10), a pedido da fundadora.** A revisão do conjunto
rodava originalmente no fim de tudo, depois da Tarefa 9. Isso é tarde demais:
revisar o código depois que ele já está em produção inverte a ordem de quem
protege o quê. A revisão passa a rodar **aqui**, entre a Tarefa 8 e a Tarefa 9.

Nada vai a produção sem que o conjunto tenha sido revisado.

As revisões por tarefa são de escopo estreito — cada uma vê apenas o que aquela
tarefa mudou. Elas não conseguem enxergar uma política de RLS que faz sentido
sozinha mas abre uma brecha quando combinada com outra. Essa é a classe de
defeito que só a revisão do conjunto pega, e é exatamente a classe que mais
importa neste produto.

**Neste ponto o controlador PARA e avisa a fundadora.** Ela pode acionar:

- `/code-review ultra` — revisão profunda multiagente da branch inteira.
- `/security-review` — revisão de segurança das mudanças da branch.

Ambos são acionados por ela, não pelo agente.

**Critérios para liberar a Tarefa 9:**

- [ ] Revisão whole-branch sem achados Critical ou Important em aberto.
- [ ] Achados menores adiados triados: cada um corrigido ou registrado com a
      justificativa de por que não bloqueia o merge.
- [ ] `npm run lint && npm run typecheck && npm run test && npm run build` passando.
- [ ] Os testes de isolamento entre organizações verificados como capazes de
      detectar um vazamento real, não apenas passando (Tarefa 5, Step 3).

---

## Task 9: Integração contínua e deploy

> ### Emenda de 2026-08-25 — o plano envelheceu em seis pontos
>
> Escrito em 10/08, antes das Tarefas 5 a 8 existirem. Onde o texto abaixo divergir
> desta emenda, **vale a emenda**.
>
> **1. O trabalho não está em `main`.** Está no branch `fase-0-fundacao`, e não há
> remoto. O Step 1 manda `git push -u origin main`; o correto é publicar o branch e
> abrir um Pull Request para `main`. Isso não é formalidade: é o PR que faz o job
> `verificar` rodar **antes** de qualquer coisa tocar `main`. Empurrar direto para
> `main` publicaria dez dias de trabalho sem que o CI jamais tivesse opinado.
>
> **2. São seis migrations, não quatro.** 0005 (revogação de convite) e 0006
> (reivindicação) nasceram depois. Todo lugar que diz "as quatro migrations" está
> errado.
>
> **3. `middleware.ts` não existe mais.** Virou `src/proxy.ts` na Tarefa 7.
>
> **4. O scan de segredos vira `postbuild`, não um passo separado de CI.** O critério
> de aceite da Fase 0 diz *"o build falha se houver"* — e um passo separado de CI não
> é o build falhando: é outra coisa passando a falhar depois. Ligado como `postbuild`,
> a mesma garantia vale no CI, **na Vercel** e na máquina da fundadora, pelo mesmo
> mecanismo. Para isso o scanner passa a carregar `.env.local` quando existir; sem
> isso ele abortaria localmente por não ter segredo nenhum para procurar.
>
> Isso fecha o único critério de aceite da Fase 0 que a Tarefa 8 deixou explicitamente
> em aberto.
>
> **5. Falta fixar a região de execução.** `docs/SECURITY_PRIVACY.md` promete banco em
> São Paulo, mas nada hoje impede a Vercel de executar o servidor noutro continente,
> lendo dados de clientes a cada requisição. Acrescentar `vercel.json` com
> `"regions": ["gru1"]` — versionado, não clicado no painel, porque configuração de
> painel não aparece em revisão de código.
>
> **6. O Step 9 destruiria trabalho real.** Ele manda *substituir* a seção de dívidas
> de `docs/BACKLOG.md` por uma tabela de cinco linhas escrita em 10/08 — quando
> nenhuma dessas dívidas existia ainda. Hoje a seção tem cinco registros detalhados,
> escritos a partir de defeitos reais, e duas linhas daquela tabela já são **falsas**:
> o painel do admin virou tela na Tarefa 7b, e o parágrafo sobre limite de login foi
> corrigido desde então (o limite por IP do Supabase não protege contra varredura
> distribuída). O Step 9 passa a ser **acrescentar**, nunca substituir.
>
> **Dívida nova a registrar nesta tarefa:** em `main`, a Vercel publica o código novo
> **em paralelo** com o job que aplica as migrations. Existe uma janela de segundos em
> que código novo fala com banco velho.
>
> **7. A tabela de secrets do CI e a porta local estão erradas.** O plano manda
> guardar `CI_ANON_KEY_PLACEHOLDER` e `CI_SERVICE_KEY_PLACEHOLDER` como *secrets*
> do GitHub. Mas esses dois valores são **iscas, não credenciais**: escondê-los
> esconderia de quem revisa o código o único valor que prova que o scanner está
> procurando alguma coisa, e um secret esquecido viraria string vazia — build
> vermelho por variável inválida, que é pior que verde. Vão à vista no workflow.
> E `http://127.0.0.1:54321` está errado: `supabase/config.toml` usa a porta
> **54331**. Em vez de corrigir o número, a URL do build passa a apontar para o
> vazio de propósito — ver o comentário em `ci.yml`.
>
> **Contagem de testes esperada:** 90, não 49.

**Files:**
- Create: `.github/workflows/ci.yml`, `vercel.json`
- Modify: `scripts/check-bundle-secrets.mjs` (carregar `.env.local`), `package.json`
  (`postbuild`), `docs/DECISIONS.md` (ADR-017), `docs/BACKLOG.md` (acrescentar)

**Interfaces:**
- Consumes: todos os scripts de `package.json` e os testes das tarefas anteriores.
- Produces: pipeline que bloqueia publicação quando lint, typecheck, testes, build ou scan de segredos falham; e migrations aplicadas automaticamente em produção.

- [ ] **Step 1: Publicar o repositório no GitHub**

```bash
git remote add origin git@github.com:<usuario>/sintera.git
git push -u origin main
```

- [ ] **Step 2: Escrever o workflow de CI**

Criar `.github/workflows/ci.yml`:

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:

jobs:
  verificar:
    runs-on: ubuntu-latest

    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm

      - name: Instalar dependências
        run: npm ci

      - name: Instalar Supabase CLI
        uses: supabase/setup-cli@v1
        with:
          version: latest

      - name: Subir o Supabase local
        run: supabase start

      - name: Gerar o ambiente de testes
        run: node scripts/write-test-env.mjs

      - name: Lint
        run: npm run lint

      - name: Typecheck
        run: npm run typecheck

      - name: Testes
        run: npm run test

      - name: Build
        run: npm run build
        env:
          NEXT_PUBLIC_SUPABASE_URL: http://127.0.0.1:54321
          NEXT_PUBLIC_SUPABASE_ANON_KEY: ${{ secrets.CI_ANON_KEY_PLACEHOLDER }}
          SUPABASE_SERVICE_ROLE_KEY: ${{ secrets.CI_SERVICE_KEY_PLACEHOLDER }}
          EMAIL_DRIVER: console
          EMAIL_FROM: Sintera <ci@exemplo.com>
          APP_URL: http://localhost:3000

      - name: Scan de segredos no build
        run: node scripts/check-bundle-secrets.mjs
        env:
          SUPABASE_SERVICE_ROLE_KEY: ${{ secrets.CI_SERVICE_KEY_PLACEHOLDER }}

  migrar:
    needs: verificar
    if: github.ref == 'refs/heads/main' && github.event_name == 'push'
    runs-on: ubuntu-latest

    steps:
      - uses: actions/checkout@v4

      - uses: supabase/setup-cli@v1
        with:
          version: latest

      - name: Aplicar migrations em produção
        env:
          SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}
          SUPABASE_DB_PASSWORD: ${{ secrets.SUPABASE_DB_PASSWORD }}
        run: |
          supabase link --project-ref ${{ secrets.SUPABASE_PROJECT_REF }}
          supabase db push
```

**Secrets a cadastrar no GitHub** (Settings → Secrets and variables → Actions):

| Secret | Onde encontrar |
|---|---|
| `CI_ANON_KEY_PLACEHOLDER` | Qualquer string longa de 40+ caracteres. É só para o build compilar; não dá acesso a nada. |
| `CI_SERVICE_KEY_PLACEHOLDER` | Idem, e diferente do anterior. É o valor que o scanner procura no build. |
| `SUPABASE_ACCESS_TOKEN` | Supabase → Account → Access Tokens |
| `SUPABASE_DB_PASSWORD` | Senha do banco definida ao criar o projeto |
| `SUPABASE_PROJECT_REF` | Supabase → Project Settings → General → Reference ID |

Os dois primeiros são deliberadamente valores falsos: o build de CI não precisa acessar o Supabase real, e assim nenhuma chave verdadeira circula no pipeline de verificação.

- [ ] **Step 3: Empurrar e confirmar que o CI passa**

```bash
git add -A
git commit -m "ci: lint, typecheck, testes, build, scan de segredos e migrations automáticas"
git push
```

Abrir a aba Actions no GitHub.
Expected: o job `verificar` passa e, em seguida, `migrar` aplica as quatro migrations no projeto Supabase de produção.

- [ ] **Step 4: Confirmar que o CI bloqueia uma regressão**

Criar um branch com uma quebra deliberada de RLS:

```bash
git checkout -b teste/ci-bloqueia
```

Criar `supabase/migrations/0099_tabela_insegura.sql`:

```sql
create table public.tabela_insegura (
  id uuid primary key default gen_random_uuid(),
  org_id uuid,
  segredo text
);
```

```bash
git add -A && git commit -m "test: tabela sem RLS para verificar o CI" && git push -u origin teste/ci-bloqueia
```

Abrir o Pull Request.
Expected: o CI **falha** em `tests/db/rls-enabled.test.ts` com `expected [ 'tabela_insegura' ] to deeply equal []`.

Apagar o branch e o arquivo:

```bash
git checkout main
git branch -D teste/ci-bloqueia
git push origin --delete teste/ci-bloqueia
```

- [ ] **Step 5: Configurar o deploy na Vercel**

No painel da Vercel: importar o repositório `sintera`, framework Next.js, região de execução `gru1` (São Paulo).

Cadastrar as variáveis de ambiente em Production e Preview:

```
NEXT_PUBLIC_SUPABASE_URL       = URL do projeto Supabase
NEXT_PUBLIC_SUPABASE_ANON_KEY  = anon key do projeto
SUPABASE_SERVICE_ROLE_KEY      = service_role key do projeto
EMAIL_DRIVER                   = resend
RESEND_API_KEY                 = chave do Resend
EMAIL_FROM                     = Sintera <ola@seudominio.com>
APP_URL                        = https://<dominio-da-vercel>
```

- [ ] **Step 6: Verificar o deploy**

Fazer um push vazio para disparar:

```bash
git commit --allow-empty -m "chore: verificar deploy"
git push
```

Abrir a URL de produção.
Expected: redireciona para `/login` e a página carrega.

Criar o primeiro admin no Supabase de produção — SQL Editor do painel:

```sql
-- Substitua pelo e-mail do usuário já cadastrado que será admin.
update public.users
   set papel_plataforma = 'admin'
 where email = 'seu-email@exemplo.com';
```

Entrar com esse usuário em produção.
Expected: `/inicio` mostra papel `admin`.

- [ ] **Step 7: Confirmar que as migrations são reversíveis**

Rodar localmente:

```bash
npm run db:reset
```

Expected: o banco é recriado do zero aplicando as quatro migrations em ordem, sem erro. É essa reprodutibilidade que torna as migrations reversíveis na prática — o histórico versionado reconstrói qualquer estado.

- [ ] **Step 8: Registrar a decisão**

Acrescentar ao final de `docs/DECISIONS.md`:

```markdown
---

## ADR-017 — Verificação em CI antes de qualquer publicação
**2026-08-10 · Aceita**

**Decisão.** O GitHub Actions roda lint, typecheck, testes contra um Postgres real,
build e scan de segredos. Migrations em produção são aplicadas por um job separado,
apenas em `main`, e somente depois da verificação passar.

**Motivo.** Os testes de isolamento por RLS só têm valor se for impossível publicar
sem eles. O CI é o que converte a intenção em garantia.

**Consequência.** Nenhum merge com tabela sem RLS ou vazamento de segredo chega a
produção. O pipeline leva alguns minutos por causa do `supabase start`.
```

- [ ] **Step 9: Atualizar o backlog com as dívidas aceitas**

Substituir a seção de dívidas técnicas em `docs/BACKLOG.md` por:

```markdown
Cada dívida assumida durante uma fatia vertical é registrada aqui com data, motivo e
condição de pagamento.

| Data | Dívida | Por quê | Quando pagar |
|---|---|---|---|
| 2026-08-10 | Sem recuperação de senha | Fase 0 usa convites; ninguém esqueceu senha ainda | Fatia Vertical 1, antes do primeiro piloto |
| 2026-08-10 | Sem verificação de e-mail no aceite de convite | O convite chega no e-mail — receber o link já prova posse | Se abrirmos cadastro sem convite |
| 2026-08-10 | Painel do admin é script, não tela | Criar organizações e convites é raro e feito pela fundadora | Fatia Vertical 2, quando houver mais de 3 organizações |
| 2026-08-10 | Sem rate limit no login | Supabase Auth já limita por IP no plano gratuito | Antes do lançamento público |
| 2026-08-10 | Sem teste E2E de navegador | Os testes de RLS cobrem o risco real da Fase 0 | Fatia Vertical 1, com os 2 testes de fumaça |
```

- [ ] **Step 10: Commit final**

```bash
git add -A
git commit -m "docs: ADR-017 sobre CI e registro das dívidas técnicas da Fase 0"
git push
```

---

## Critérios de aceite da Fase 0 — verificação final

Rodar esta lista antes de declarar a fase concluída. Cada item aponta o comando ou a evidência.

- [ ] **Admin cria organização e convida empresário; o convite chega por e-mail e o cadastro funciona** — verificado na Tarefa 7, Step 9, e em produção com `EMAIL_DRIVER=resend`.
- [ ] **Toda tabela tem RLS** — `npm run test -- tests/db/rls-enabled.test.ts`
- [ ] **Org A não lê nenhuma linha da Org B** — `npm run test -- tests/db/isolation.test.ts`, com a verificação de que o teste detecta um vazamento real (Tarefa 5, Step 3).
- [ ] **Nenhum segredo no bundle; o build falha se houver** — `npm run build && node --env-file=.env.local scripts/check-bundle-secrets.mjs`, com a verificação de que o scanner detecta um vazamento real (Tarefa 8, Step 6).
- [ ] **`git push` publica em produção; migrations versionadas e reversíveis** — Tarefa 9, Steps 6 e 7.
- [ ] **CI roda lint, typecheck e testes; falha bloqueia publicação** — Tarefa 9, Step 4.
- [ ] **Papel de plataforma não é escalável pelo cliente** — `npm run test -- tests/db/users.test.ts`

**Contagem esperada de testes ao final:** 4 (env) + 7 (guardas de catálogo) +
10 (users) + 10 (tabelas de acesso) + 7 (isolamento) + 8 (convites) + 3 (segredos)
= **49 testes**.

A guarda de catálogo cresceu de 2 para 7, e é o número que mais importa aqui.
Além de "toda tabela tem RLS" e "toda tabela tem política", ela verifica: a
correspondência bidirecional entre grant e política; a ausência total de
privilégio para `anon`; a ausência de TRUNCATE/REFERENCES/TRIGGER para
`authenticated`; que todo `insert` e `update` de `authenticated` seja por coluna e
nunca de tabela inteira; e `security_invoker` em toda view.

Cada tabela criada daqui em diante é verificada por essas sete sem que ninguém
precise lembrar. **É essa a diferença entre uma regra escrita num documento e uma
regra que o CI aplica.** As sete nasceram de defeitos reais encontrados em revisão,
não de teoria: cada uma existe porque algo passou por baixo dela antes.

---

## O que a Fase 0 deliberadamente NÃO entrega

Registrado para que ninguém confunda ausência com esquecimento:

- Nenhuma tabela de produto — `org_profiles`, `cases`, `pulse_*`, `consultations` e as demais chegam na Fatia Vertical 1.
- Nenhuma chamada a LLM, nenhum prompt, nenhuma tabela `ai_*` ou `jobs`.
- Nenhuma tela além de login, aceite de convite e uma página inicial mínima.
- Nenhum trabalho de design visual — a identidade da interface é tratada na Fatia Vertical 1, quando houver telas que a justifiquem.
