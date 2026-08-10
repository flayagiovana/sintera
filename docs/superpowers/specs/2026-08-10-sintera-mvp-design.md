# Spec de design — MVP Sintera

**Data:** 2026-08-10
**Status:** aprovado pela fundadora (blocos A, B e C)
**Escopo:** arquitetura, modelo de dados, segurança e roadmap do MVP. Nenhum código de
produto foi escrito.

Este documento é o registro consolidado da sessão de design. Os documentos vivos do
projeto — que devem ser atualizados durante a implementação — são os de `docs/`. Este spec
não é atualizado; ele registra o que foi decidido nesta data e por quê.

---

## 1. Leitura do produto

Sintera é um **sistema de registro de decisões empresariais**. A pergunta difícil de um
empresário vira um objeto durável — o Caso — que atravessa perspectivas, síntese, decisão,
ação e resultado, e volta como aprendizado.

As duas modalidades de conselho são produtores de perspectiva plugáveis que alimentam esse
objeto. O Conselho Digital é funil, acesso recorrente e coletor de contexto — não é o
diferencial. O Conselho Humano de Campo é o diferencial. O que se acumula não é a IA: é o
histórico.

Detalhamento em `docs/PRODUCT_BRIEF.md`.

## 2. Decisões tomadas em conversa com a fundadora

| Questão | Resposta | Consequência |
|---|---|---|
| Cobrança do Conselho Humano | Manual no MVP; tudo pela plataforma no futuro | Modelo já prevê status e provedor de pagamento (ADR-012) |
| Modelo de interação do Conselho Digital | Consulta estruturada + thread; tudo nasce como Caso | ADR-003 |
| Upload de documentos | Fora do MVP; necessário no futuro | Dossiê é documento de seções extensível (ADR-013) |
| Isolamento por RLS no banco | Aprovado explicitamente | ADR-002 |

## 3. Arquitetura

Monólito modular em Next.js (App Router, TypeScript) sobre Supabase (Postgres, Auth,
Storage) e Vercel. Banco em São Paulo. Custo estimado US$ 70–130/mês no piloto.

Módulos: `org`, `pulse`, `case`, `council`, `advisory`, `decision`, `admin`, mais as
camadas `ai`, `auth`, `db` e `jobs`. Módulos conversam por funções exportadas
explicitamente, nunca lendo tabelas uns dos outros.

Trabalho assíncrono por tabela `jobs` no Postgres, disparada após a submissão, com cron de
rede de segurança. Sem serviço externo de filas.

Rationale completo em `docs/DECISIONS.md` (ADR-001, ADR-010).

## 4. Segurança

Três camadas de autorização: RLS obrigatória em toda tabela · contexto de autorização na
aplicação · `service_role` confinado a `src/db/admin.ts`.

O advisor não pertence a organização alguma. Ele acessa apenas o **Dossiê congelado** dos
Casos atribuídos — snapshot imutável com hash, aprovado pelo empresário. Essa é a fronteira
de disclosure, e resolve consentimento, isolamento, reprodutibilidade e auditoria de uma só
vez.

Análises cegas aplicadas no banco. Dois gates humanos obrigatórios: empresário aprova o
Dossiê; facilitadora aprova a síntese humana.

Funções de IA sem ferramentas e sem acesso a banco, com allowlist de contexto por função.

Threat model completo em `docs/SECURITY_PRIVACY.md`.

## 5. Modelo de dados

Sete agregados, com `cases` como raiz do produto. Duas tabelas de análise honestas
(`council_analyses`, `advisor_analyses`) unificadas por uma view `case_perspectives`.
`case_events` serve simultaneamente como linha do tempo e como fonte das métricas de
validação. `perspective_feedback` é a tabela antiviés — registra o que **não** se
confirmou.

Schema completo em `docs/DOMAIN_MODEL.md`.

## 6. Fluxos

Ciclo digital, ciclo humano, da reflexão ao resultado, fluxo do advisor e fluxo da
facilitadora: `docs/USER_FLOWS.md`.

## 7. Roadmap

Fundação curta, depois três fatias verticais utilizáveis:

| Fase | Entrega | Estimativa |
|---|---|---|
| 0 | Fundação de segurança e deploy | ~1 semana |
| 1 | Ciclo Digital completo, utilizável por empresário real | ~2–3 semanas |
| 2 | Ciclo Humano completo | ~3 semanas |
| 3 | Reunião → decisão → ação → follow-up → resultado | ~2 semanas |
| 4 | Preparo para o piloto | ~1 semana |

Total estimado: 9 a 10 semanas.

Critérios de aceite objetivos por fase e estratégia de testes em
`docs/ACCEPTANCE_CRITERIA.md`.

## 8. Riscos identificados

Quatro chatbots indistinguíveis · ciclo mais lento que a janela de validação · latência e
custo do Conselho Digital · envio excessivo de contexto ao LLM · prompt injection · viés de
confirmação. Mitigações em `docs/PRODUCT_BRIEF.md`.

Tensão de produto reconhecida: "autonomia, não dependência" versus receita recorrente. A
resolução adotada é que o valor recorrente vem de novas decisões, não de dependência para a
mesma decisão.

## 9. Overengineering evitado

RAG e vetores · frameworks de orquestração de agentes · event sourcing e CQRS ·
microservices · websockets · motor genérico de assessments · videoconferência própria ·
tela de administração de prompts · serviço externo de filas.

## 10. Próximo passo

Nenhum código de produto até autorização explícita da fundadora. Ao autorizar, o próximo
artefato é o plano de implementação da Fase 0.
