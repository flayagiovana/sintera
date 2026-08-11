# Sintera

Sintera é uma plataforma para pequenas organizações organizarem suas
operações internas. Veja `docs/PRODUCT_BRIEF.md` para o que o produto faz e
`CLAUDE.md` para como o código está organizado.

## Pré-requisitos

- Node 22 ou mais recente
- Docker Desktop instalado e **rodando**

## Primeira vez

```bash
npm install
npm run db:start
```

`db:start` sobe o Supabase local (Postgres + Auth + API) e gera
automaticamente `.env.test` com as chaves desse ambiente.

## Se `db:start` travar num timeout de health check

Isso acontece quando o Docker tem pouca memória disponível, ou quando outro
projeto Supabase já está rodando na mesma máquina. Nesta máquina de
desenvolvimento, é comum o projeto `prestacao-contas-curatela` estar
rodando — ele ocupa as portas `54321`-`54324`, por isso o Supabase do
Sintera foi configurado para usar as portas `5433x` em vez das padrão.

Nesse caso, use a versão enxuta, que sobe só o que o Sintera usa hoje
(banco, autenticação e API — sem realtime, storage, functions etc.):

```bash
npm run db:start:lean
```

## Comandos

| Comando               | O que faz                                              |
| ---------------------- | ------------------------------------------------------- |
| `npm run dev`           | Sobe o Next.js em modo desenvolvimento                  |
| `npm run test`          | Roda a suíte de testes (Vitest)                         |
| `npm run test:env`      | Regera `.env.test` a partir do Supabase local rodando   |
| `npm run lint`          | Roda o ESLint                                            |
| `npm run typecheck`     | Gera tipos de rota do Next e roda `tsc --noEmit`         |
| `npm run build`         | Build de produção do Next.js                             |
| `npm run db:start`      | Sobe o Supabase local completo e gera `.env.test`         |
| `npm run db:start:lean` | Sobe só banco + auth + API e gera `.env.test`             |
| `npm run db:stop`       | Para o Supabase local                                    |
| `npm run db:reset`      | Reaplica todas as migrations do zero e gera `.env.test`   |

`.env.test` é gerado automaticamente por `db:start` / `db:start:lean` /
`db:reset` — nunca o commite.
