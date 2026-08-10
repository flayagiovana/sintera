# Backlog

Tudo aqui foi **deliberadamente adiado**, não esquecido. Nada entra no produto sem
responder afirmativamente a: *isto ajuda a validar uma hipótese central do MVP?*

---

## Adiado pela fundadora

| Item | Nota |
|---|---|
| Marketplace público de advisors | Depende de haver muitos advisors e demanda comprovada |
| Pagamentos complexos, planos, assinaturas, créditos | `engagements` já preparado (ADR-012) |
| Certificação de advisors | Depende da metodologia estar consolidada |
| Alumni | |
| Comunidade | |
| App mobile nativo | Web responsiva atende o piloto |
| Videoconferência própria | Ferramenta externa no MVP; só o registro é nosso |
| Gamificação | Conflita com "autonomia, não dependência" — avaliar com cuidado |
| Múltiplos idiomas completos | Interface em pt-BR; sem i18n no MVP |
| Integrações com ERP | |
| White label | |
| Dezenas de assessments | Um questionário de Pulso basta para validar |
| Conselho Digital com dezenas de agentes | Quatro bastam; conselheiros são dados (ADR-007) |
| Sistema autônomo multiagente complexo | Contraria ADR-008 |
| Remuneração automática de advisors | Pagamento manual a 2 advisors é trivial |
| Benchmark entre empresas | Exige volume e traz questões de privacidade |
| Relatórios altamente sofisticados | O painel da Fase 4 responde às perguntas de validação |

---

## Adiado por decisão arquitetural

| Item | Origem | Quando reconsiderar |
|---|---|---|
| Upload de documentos e anexos | ADR-013 | Quando um Caso real travar por falta deles. Exige: storage com política por organização, limites de tipo e tamanho, antivírus, decisão sobre envio ao LLM, auditoria de download |
| Tela de administração de prompts | ADR-007 | Quando ajustar prompts por migration virar gargalo |
| RAG e busca vetorial | ADR-016 | Quando o histórico de Casos não couber mais no prompt |
| Serviço externo de filas | ADR-010 | Quando o volume superar a fila em Postgres |
| Signup aberto | — | Depois do piloto; hoje o convite controla quem entra |
| Múltiplos usuários ativos por organização | — | `org_members` já existe; falta interface, convites e permissões por membro |
| Histórico de versões do perfil da empresa | — | Hoje só `audit_log` registra alterações |
| Event sourcing / CQRS | — | Provavelmente nunca |
| Microservices | — | Provavelmente nunca |
| Websockets / tempo real | — | Polling atende a atualização das análises |

---

## Evolução futura que a arquitetura não bloqueia

- Mais advisors e novas técnicas aprovadas pela metodologia — advisors são dados
- Conselho Digital ampliado — conselheiros são dados
- Planos, assinaturas e créditos
- Assessments adicionais, autoconhecimento, Human Design / BG5
- Organizações maiores, com times
- Internacionalização
- API pública
- Aplicativo
- Comunidade, Alumni
- Troca ou uso simultâneo de provedores de LLM — interface `LLMProvider`

---

## Integração de Campo — futuro próximo

Etapa posterior à decisão, distinta da Leitura de Campo:

- **Leitura de Campo** = perceber e investigar. É o que o Conselho Humano faz hoje.
- **Integração de Campo** = prática complementar de suporte ao movimento escolhido, depois
  que a decisão foi tomada.

**Não promete resultado.** Não é implementada neste ciclo.

**Encaixe arquitetural previsto:** um novo tipo de `engagement` vinculado a uma `decision`
em vez de diretamente ao Caso, reutilizando dossiê, atribuição, análise estruturada e o
gate de aprovação. Nenhuma mudança estrutural necessária.

---

## Dívidas técnicas aceitas conscientemente

Nenhuma ainda — a implementação não começou. Cada dívida assumida durante uma fatia
vertical é registrada aqui com data, motivo e condição de pagamento.
