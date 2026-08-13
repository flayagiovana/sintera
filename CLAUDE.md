# Sintera

Plataforma que apoia empresários em decisões difíceis, combinando um **Conselho Digital**
(agentes de IA especializados) com um **Conselho Humano de Campo** (advisors humanos:
radiestesia e constelação sistêmica). O objeto central é o **Caso**, que atravessa
contexto → perspectivas → síntese → decisão → ação → follow-up → aprendizado.

**Estamos construindo um MVP para validar um modelo de negócio, não a empresa de daqui a
dez anos.** Antes de implementar qualquer coisa, pergunte: *isto ajuda a validar uma
hipótese central do MVP?* Se não, vai para `docs/BACKLOG.md`.

## Princípios permanentes

1. Simples > sofisticado. Configurável > hardcoded. Modular > abstrato.
   Seguro > conveniente. Rastreável > mágico.
2. Uma experiência completa vale mais que muitas funcionalidades incompletas.
3. Monólito modular. Sem microservices. Sem frameworks de orquestração de agentes.
   Sem RAG/vetores. Sem event sourcing. Sem real-time.
4. **Nenhuma IA se apresenta como humana** nem finge executar radiestesia, constelação,
   astrologia, tarot ou qualquer leitura de campo. Essas técnicas são exclusivas dos
   advisors humanos.
5. **Percepção nunca vira fato.** A linguagem do produto distingue o que foi percebido do
   que foi verificado. Nada promete resultado ou prevê o futuro.
6. O empresário decide. A plataforma organiza e amplia perspectivas.
7. A plataforma estimula autonomia, não dependência.
8. Registrar o que **não** se confirmou é tão importante quanto registrar acertos.

## Regras técnicas invioláveis

- **RLS habilitada em toda tabela.** Sem exceção. O isolamento entre organizações é
  garantido pelo banco, não pela disciplina de quem escreve a query.
- **`service_role` só existe em `src/db/admin.ts`.** Uso fora dali é erro.
- **Advisor nunca acessa a organização.** Ele acessa apenas o Dossiê congelado dos Casos
  a que foi atribuído.
- **Funções de IA não têm ferramentas nem acesso a banco.** Recebem texto, devolvem JSON
  validado por schema.
- **Cada função de IA declara uma allowlist de campos de contexto.** Nada fora dela é
  enviado ao provedor.
- **Prompts são backend-only, versionados e rastreáveis.** Toda execução gera `ai_runs`.
- **`ai_runs` e logs nunca guardam conteúdo empresarial confidencial.**
- Dois gates humanos obrigatórios: o empresário aprova o Dossiê; a facilitadora aprova a
  síntese humana. Ambos aplicados no banco, não só na interface.
- Interface em português brasileiro. Desktop first, responsiva no mobile.

## Fluxo de trabalho por fatia vertical

Ao implementar, para cada fatia:

1. Releia os documentos relevantes desta pasta.
2. Diga exatamente o que vai implementar, antes de codar.
3. Faça alterações pequenas e incrementais.
4. Rode migrations quando necessário.
5. Rode lint, typecheck e testes.
6. Rode os testes de permissão e isolamento.
7. Revise segurança da mudança.
8. Atualize a documentação e `docs/DECISIONS.md`.
9. Apresente o que funciona e liste os débitos técnicos aceitos conscientemente.
10. Espere autorização explícita para qualquer mudança significativa de escopo.

Não esconda erros. Não diga que algo funciona sem ter testado. Não implemente fora do
escopo sem registrar e justificar.

## Documentação do projeto

- @docs/PRODUCT_BRIEF.md — o que é o produto, para quem, e por quê
- @docs/MVP_SCOPE.md — o que está dentro e fora do MVP
- @docs/USER_FLOWS.md — fluxos principais
- @docs/DOMAIN_MODEL.md — modelo de dados e agregados
- @docs/SECURITY_PRIVACY.md — autorização, threat model, privacidade
- @docs/ACCEPTANCE_CRITERIA.md — critérios de aceite por fase
- @docs/DECISIONS.md — decisões arquiteturais e seus porquês
- @docs/BACKLOG.md — o que foi deliberadamente adiado

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
