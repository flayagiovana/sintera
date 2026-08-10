# Modelo de domínio

## Agregados

| Agregado | Raiz | Responsabilidade |
|---|---|---|
| Identidade & Acesso | `users` | Quem é quem, papéis, consentimentos, auditoria |
| Organização | `organizations` | A empresa e seu contexto vivo |
| Pulso | `pulse_applications` | Diagnóstico reaplicável e histórico comparável |
| **Caso** | `cases` | **Raiz do produto.** A questão e toda a sua trajetória |
| Conselho Digital | `consultations` | Consulta, análises dos 4 agentes, síntese |
| Conselho Humano | `engagements` | Contratação, dossiê, atribuições, análises, síntese |
| Decisão & Execução | `decisions` | Decisão, plano, follow-ups, resultados |

Infraestrutura: **IA** (`ai_prompts`, `ai_runs`) e **Jobs** (`jobs`).

**Regra de fronteira:** módulos conversam por funções exportadas explicitamente. Um módulo
nunca lê as tabelas de outro. É isso que mantém o monólito modular.

---

## Decisão de modelagem: perspectivas

Análises digitais e humanas têm estruturas genuinamente diferentes — um conselheiro de
Finanças não produz "técnica utilizada" nem "ressalvas de percepção". Uma tabela única
produziria colunas nulas e um schema que não descreve nada bem.

**Solução:** duas tabelas honestas (`council_analyses`, `advisor_analyses`), ambas ligadas
ao mesmo `case_id`, e uma view `case_perspectives` que as apresenta juntas na linha do
tempo e no feedback.

Um único Caso com perspectivas de ambas as origens, sem dois sistemas separados.

---

## Tabelas

Todas as tabelas com dados de cliente têm `org_id` e RLS habilitada.

### Identidade & Acesso

```
users                  id, email, nome, papel_plataforma (owner|advisor|admin), created_at
organizations          id, nome, slug, status, created_at
org_members            org_id, user_id, papel (owner|member)      ← preparado, member inativo
advisor_profiles       user_id, nome_publico, tecnicas[], bio, status, prazo_padrao_dias
consents               user_id, tipo, versao_texto, texto_hash, granted_at, revoked_at
audit_log              actor_user_id, acao, recurso_tipo, recurso_id, org_id, at, metadata
```

### Organização

```
org_profiles           org_id, segmento, produtos_servicos, canais, num_colaboradores,
                       estrutura (jsonb), socios (jsonb), momento_atual, updated_at
```

Um registro por organização. Alterações ficam registradas em `audit_log`; não há histórico
de versões do perfil no MVP.

### Pulso

```
pulse_questionnaires   id, versao, titulo, status (draft|active|retired), publicado_em
pulse_questions        questionnaire_id, ordem, dimensao, texto, escala_min, escala_max
pulse_applications     id, org_id, questionnaire_id, iniciado_em, concluido_em
pulse_answers          application_id, question_id, valor (1..5)
pulse_dimension_scores application_id, dimensao, media           ← calculado na conclusão
```

Perguntas vivem no banco, populadas por migration a partir de arquivo versionado.
Reaplicar cria nova `application`; nunca sobrescreve. Se o questionário mudar de versão,
a comparação histórica usa apenas as dimensões presentes em ambos.

### Caso — raiz do produto

```
cases                  id, org_id, criado_por, titulo, pergunta_central, contexto_texto,
                       status, criado_em, promovido_em, encerrado_em
case_events            case_id, tipo, ator_user_id, at, payload (jsonb)   ← append-only
```

**`cases.status`:** `explorando` → `em_analise` → `em_reflexao` → `decidido` →
`em_execucao` → `encerrado`. Mais `arquivado`.

Deliberadamente seis estados. O progresso fino (dossiê aprovado? síntese em revisão?) vive
nos objetos filhos. Uma máquina de quinze estados seria impossível de manter correta.

**`case_events` serve a dois propósitos:** é a linha do tempo que o empresário vê **e** a
fonte de todas as métricas de validação. Um artefato em vez de um sistema de analytics
paralelo.

### Conselho Digital

```
consultations          id, case_id, org_id, pergunta, status, criado_em, concluido_em
consultation_messages  consultation_id, papel (usuario|sistema), texto, at
council_advisors       id, chave, nome, especialidade, objetivo, perspectiva, limites,
                       instrucoes, prompt_key, modelo, status
council_analyses       consultation_id, advisor_key, conteudo (jsonb), ai_run_id, criado_em
council_syntheses      consultation_id, conteudo (jsonb), ai_run_id, criado_em
```

`council_advisors` é dado, não código — seed por migration. Adicionar um conselheiro não
exige alterar lógica.

### Conselho Humano

```
engagements            id, case_id, org_id, tipo, status, prazo_em,
                       pagamento_status, pagamento_provedor ('manual'), pagamento_ref
case_dossiers          id, case_id, engagement_id, versao, secoes (jsonb),
                       aprovado_por, aprovado_em, congelado_em, conteudo_hash
case_assignments       engagement_id, advisor_user_id, atribuido_em, visualizado_em, prazo_em
advisor_analyses       id, assignment_id, tecnica, percepcao, padroes, tensoes,
                       potenciais, atencao, perguntas, hipoteses,
                       relevancia_percebida (1..5), ressalvas, complementar,
                       status (rascunho|submetida), submetida_em, versao
human_syntheses        engagement_id, conteudo (jsonb), ai_run_id,
                       status (gerada|em_revisao|aprovada), revisado_por, aprovado_em
```

**`case_dossiers.secoes` como jsonb** é o que permite anexos entrarem depois: um novo tipo
de seção passa a existir sem quebrar dossiês antigos, que são imutáveis.

**`conteudo_hash`** comprova que ambos os advisors viram exatamente o mesmo texto.

### Reunião, Decisão e Execução

```
meetings               case_id, data, participantes (jsonb), notas, insights,
                       perguntas_relevantes, resultado, registrado_por
decisions              case_id, tipo (agir|nao_agir|investigar_mais|pendente), descricao,
                       nivel_confianca (1..5), justificativa, dados_considerados,
                       percepcao_nova, decidido_em
action_items           case_id, decision_id, acao, responsavel, prazo, status,
                       indicador_esperado, observacoes, origem (usuario|ia_sugerida)
followups              case_id, action_item_id, agendado_para, status, respondido_em
followup_responses     followup_id, executada (bool), resultado, aprendizados,
                       confianca_atual (1..5), gerou_novo_caso_id
perspective_feedback   case_id, origem_tipo (council|advisor), origem_id,
                       avaliacao (fez_sentido|nao_se_confirmou|nao_avaliado),
                       comentario, at
```

**`perspective_feedback` é a tabela antiviés.** Permite registrar que uma percepção *não*
se confirmou. Sem ela, o sistema só acumula confirmações e todos se convencem de que está
funcionando.

**`decisions.percepcao_nova`** — "o que percebo agora que não percebia antes" — é
obrigatório. É o indicador central da filosofia do produto.

### Infraestrutura

```
ai_prompts             chave, versao, funcao, texto, schema_saida, modelo_padrao, ativo
ai_runs                id, funcao, prompt_chave, prompt_versao, modelo, org_id, case_id,
                       tokens_entrada, tokens_saida, latencia_ms, status, erro, input_hash
jobs                   id, tipo, payload, status, tentativas, agendado_para, erro, at
```

**`ai_runs` não guarda conteúdo** — apenas metadados de execução. O conteúdo vive na tabela
de resultado, sob RLS.

---

## Funções de IA

**Oito funções separadas**, cada uma com prompt versionado e **allowlist explícita de
campos de contexto**:

| # | Função | Recebe (allowlist) | Produz |
|---|---|---|---|
| 1 | Contextualização | Caso + perfil resumido | O que falta saber |
| 2 | Perguntas complementares | Caso + lacunas | Até 3 perguntas |
| 3 | Conselheiro digital | ver abaixo | Análise no schema do conselheiro |
| 4 | Síntese digital | As 4 análises + a pergunta | Convergências, divergências, próximos passos |
| 5 | Dossiê | Perfil + Caso + consultas + Pulso | Documento de seções |
| 6 | Síntese humana | Dossiê + as 2 análises | Convergências, complementares, divergências, o que verificar |
| 7 | Plano de ação | Decisão + Caso | Ações sugeridas |
| 8 | Follow-up | Ação + contexto mínimo | Perguntas de acompanhamento |

**"Conselheiro digital" é uma função com quatro configurações**, definidas em
`council_advisors`. Cada configuração tem sua própria allowlist e seu próprio schema de
saída — é isso que os torna estruturalmente distintos:

| Conselheiro | Allowlist de contexto | Forma da saída |
|---|---|---|
| Estratégia | Caso + perfil + Pulso | Cenários e trade-offs |
| Finanças | Caso + dados comerciais e financeiros | Números a verificar, riscos de caixa |
| Pessoas & Liderança | Caso + estrutura, sócios, colaboradores | Tensões relacionais e perguntas |
| Comercial & Crescimento | Caso + produtos, canais, Pulso comercial | Hipóteses testáveis |

Nenhuma função de IA tem ferramentas ou acesso a banco. Recebe texto, devolve JSON
validado por schema. Isso torna prompt injection um problema de qualidade de texto, não de
segurança: não existe privilégio a escalar.
