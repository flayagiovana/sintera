# Decisões arquiteturais

Cada decisão registra contexto, escolha e consequência. Decisões revertidas não são
apagadas — são marcadas como substituídas.

---

## ADR-001 — Stack: Next.js + Supabase + Vercel
**2026-08-10 · Aceita**

**Contexto.** A fundadora não é desenvolvedora profissional. O projeto será mantido com
auxílio de IA. Prioridades: simplicidade operacional, segurança, baixo custo inicial.

**Alternativas.** (a) Next.js + Postgres gerenciado + Auth.js — mais controle, mas exige
construir autenticação e toda a autorização em código, sem rede de segurança no banco.
(b) Rails ou Laravel + Render — monólitos maduros, mas ecossistema de LLM menos direto em
TypeScript e dois "sotaques" no projeto.

**Decisão.** Next.js (App Router, TypeScript) + Supabase (Postgres, Auth, Storage) +
Vercel. Banco na região de São Paulo.

**Motivo decisivo:** segurança, não conveniência. O Supabase permite que o isolamento
entre organizações seja aplicado pelo banco, não pela disciplina de quem escreve a query.

**Consequência.** Dependência de dois fornecedores. Custo estimado de US$ 70–130/mês no
piloto. Migrar de Supabase depois exigiria reimplementar RLS e autenticação.

---

## ADR-002 — Isolamento garantido por RLS no banco
**2026-08-10 · Aceita**

**Contexto.** Vazamento entre organizações é a falha mais grave possível, e é silenciosa.

**Decisão.** RLS obrigatória em toda tabela, mais guarda de aplicação, mais `service_role`
confinado a `src/db/admin.ts`.

**Motivo.** Se alguém — humano ou IA — esquecer um filtro de `org_id`, o banco recusa a
linha. Uma rede que não depende de disciplina.

**Consequência.** RLS é mais difícil de escrever e depurar. Mitigado por políticas simples
e uniformes e por uma suíte de testes de isolamento que roda no CI.

---

## ADR-003 — Uma única entidade Caso
**2026-08-10 · Aceita**

**Contexto.** Risco de criar dois sistemas: "consulta rápida" e "caso formal".

**Decisão.** Uma pergunta ao Conselho Digital **já nasce como Caso**, em estado
`explorando`. "Transformar em Caso formal" é promoção de estado.

**Consequência.** A métrica "o Conselho Digital gera Casos?" passa a ser medida por
promoção de estado. Nenhuma duplicação de modelo.

---

## ADR-004 — Seis estados no Caso, detalhe fino nos filhos
**2026-08-10 · Aceita**

**Decisão.** `cases.status` tem seis valores. O progresso fino (dossiê aprovado, síntese em
revisão) vive nos objetos filhos.

**Motivo.** Uma máquina de quinze estados seria impossível de manter correta.

**Consequência.** Menos rastreamento granular no topo; consultas de painel fazem join com
os filhos.

---

## ADR-005 — Duas tabelas de análise, uma view unificada
**2026-08-10 · Aceita**

**Contexto.** Análises digitais e humanas têm estruturas genuinamente diferentes.

**Decisão.** `council_analyses` e `advisor_analyses` separadas, ambas ligadas ao mesmo
`case_id`; view `case_perspectives` para leitura unificada.

**Motivo.** Uma tabela única produziria colunas nulas e um schema que não descreve nada
bem. A view entrega o Caso único sem mentir sobre os dados.

---

## ADR-006 — O Dossiê é a fronteira de disclosure ao advisor
**2026-08-10 · Aceita**

**Decisão.** O advisor nunca acessa a organização. Recebe apenas o Dossiê congelado dos
Casos atribuídos, com hash de conteúdo.

**Motivo.** Resolve consentimento, isolamento, "mesmo contexto para ambos" e auditoria de
uma só vez.

**Consequência.** Se o empresário editar o perfil depois, o que o advisor vê não muda —
comportamento desejado.

---

## ADR-007 — Configurável significa dado versionado, não CMS
**2026-08-10 · Aceita**

**Contexto.** "Configurável" era ambíguo: editável em runtime, ou não-hardcoded?

**Decisão.** Definições de conselheiros, prompts e questionários do Pulso vivem em tabelas
do banco, populadas por migration a partir de arquivos versionados. **Sem tela de
administração de prompts no MVP.**

**Consequência.** Ganho de versionamento e rastreabilidade sem construir um CMS. Ajustar um
prompt exige uma migration, não uma tela. Tela de admin fica no backlog.

---

## ADR-008 — IA sem ferramentas e sem acesso a banco
**2026-08-10 · Aceita**

**Decisão.** Funções de IA recebem texto e devolvem JSON validado por schema. Sem tools,
sem acesso a dados, sem agentes autônomos.

**Motivo.** Torna prompt injection um problema de qualidade de texto, não de segurança: não
existe privilégio a escalar.

---

## ADR-009 — Allowlist de contexto por função de IA
**2026-08-10 · Aceita**

**Decisão.** Cada função declara quais campos pode ver. Testado automaticamente.

**Motivo.** O vazamento mais provável não é um invasor — é um prompt com contexto demais.

**Consequência.** Bônus: reduz custo de tokens e é o mecanismo que torna os quatro
conselheiros genuinamente distintos.

---

## ADR-010 — Fila em Postgres, sem serviço externo
**2026-08-10 · Aceita**

**Contexto.** Quatro análises + síntese não cabem numa requisição HTTP.

**Alternativas.** Inngest ou Trigger.dev — ótima experiência de desenvolvimento, mas mais
um fornecedor por onde contexto confidencial trafega.

**Decisão.** Tabela `jobs` no Postgres, disparada logo após a submissão, com cron de rede
de segurança para jobs travados.

**Consequência.** Menos um fornecedor e menos uma superfície de privacidade. A fundadora
consegue inspecionar a tabela diretamente. Não escala para volume alto — aceitável no MVP.

---

## ADR-011 — Síntese digital automática, síntese humana com gate
**2026-08-10 · Aceita**

**Decisão.** A síntese digital é publicada automaticamente, identificada como gerada por
IA. A síntese humana só chega ao cliente após aprovação da facilitadora.

**Motivo.** Exigir revisão humana nas duas mataria a escala do Conselho Digital, e com ela
o funil. A síntese humana carrega risco de linguagem — converter percepção em fato — e
exige revisão.

---

## ADR-012 — Cobrança manual no MVP, modelo preparado
**2026-08-10 · Aceita**

**Contexto.** A fundadora quer que tudo seja feito pela plataforma no futuro.

**Decisão.** `engagements` já tem `pagamento_status`, `pagamento_provedor` e
`pagamento_ref`. No MVP o provedor é `manual` e a facilitadora registra o recebimento.

**Consequência.** Integrar Stripe depois é uma migração pequena, não um refactor. A métrica
"pagariam de novo?" é medida por entrevista e recompra manual.

---

## ADR-013 — Sem upload de documentos no MVP; Dossiê extensível
**2026-08-10 · Aceita**

**Contexto.** Anexos serão necessários no futuro.

**Decisão.** Sem storage no MVP. `case_dossiers.secoes` é jsonb tipado, de modo que um novo
tipo de seção `anexos` entre depois sem quebrar dossiês antigos — que são imutáveis por
design.

**Consequência.** Elimina agora a maior superfície de vazamento do produto (antivírus,
políticas de arquivo, extração de PDF, auditoria de download).

---

## ADR-014 — `case_events` serve à timeline e às métricas
**2026-08-10 · Aceita**

**Decisão.** Um registro append-only de tudo que acontece com o Caso alimenta tanto a linha
do tempo do produto quanto as métricas de validação.

**Motivo.** Um artefato em vez de um sistema de analytics paralelo.

---

## ADR-015 — Distinção entre conselheiros é estrutural, não só de prompt
**2026-08-10 · Aceita**

**Contexto.** "Quatro chatbots com nomes diferentes" é o risco de morte do Conselho Digital
e não se resolve escrevendo prompts melhores.

**Decisão.** Três mecanismos: contexto diferente por conselheiro, schema de saída diferente,
e medição de divergência reportada no painel.

**Consequência.** Convergência alta demais vira sinal detectável de falha, em vez de ser
descoberta pelo churn.

---

## ADR-016 — Sem RAG, sem vetores, sem framework de agentes
**2026-08-10 · Aceita**

**Decisão.** Recuperação de contexto é estruturada por organização e cabe no prompt.

**Motivo.** O contexto de uma empresa é pequeno. RAG adicionaria infraestrutura, custo e
uma fonte de imprecisão sem benefício no MVP.

**Consequência.** Reavaliar quando o histórico de Casos por organização crescer o
suficiente para não caber no prompt.

---

## ADR-017 — O CI é a única porta para produção
**2026-08-25 · Aceita**

**Contexto.** Toda a Fase 0 é infraestrutura de segurança: RLS em toda tabela, matriz de
isolamento entre organizações, confinamento do `service_role`, bloqueio cego entre
advisors. Noventa testes que provam essas coisas não valem nada se for possível publicar
sem rodá-los. Uma suíte que ninguém é obrigado a rodar é documentação, não garantia.

**Decisão.** GitHub Actions roda, contra um Postgres real, lint, typecheck, a suíte
inteira e o build. `main` é protegida: só recebe merge por Pull Request com o job
`verificar` verde. As migrations de produção são um job separado, que só existe em push
para `main` e só depois da verificação passar.

**Motivo.** O CI é o que transforma "temos testes de isolamento" em "é impossível publicar
sem eles". A diferença entre as duas frases é o projeto inteiro.

**Consequência.** Cada execução leva alguns minutos por causa do `supabase start` — por
isso o CI sobe apenas db, auth, rest e kong, e não a pilha completa. Nenhum merge com
tabela sem RLS, sem política, ou com segredo no bundle chega a produção.

**Sobre o scan de segredos.** Ele roda como `postbuild`, e não como um passo à parte do
CI. O critério de aceite da Fase 0 diz *"o build falha se houver"* — e um passo separado
de CI não é o build falhando: é outra coisa falhando depois. Como `postbuild`, a mesma
garantia vale no CI, na Vercel e na máquina de quem desenvolve, pelo mesmo mecanismo e sem
ninguém precisar lembrar. Verificado por quebra deliberada: com a chave real colada num
componente de cliente, `npm run build` sai com código 1 e aponta o arquivo em
`.next/static/chunks/`.

---

## ADR-018 — O servidor executa em São Paulo, e isso é versionado
**2026-08-25 · Aceita**

**Contexto.** O ADR-001 colocou o banco em São Paulo, e `SECURITY_PRIVACY.md` declara
"Residência dos dados: banco em São Paulo". Mas quem lê o banco a cada requisição é o
servidor da aplicação, e a Vercel escolhe a região dele por conta própria — por padrão,
fora do Brasil. Dados de clientes atravessariam o Atlântico a cada página carregada, com o
documento de privacidade dizendo o contrário.

**Decisão.** `vercel.json` com `"regions": ["gru1"]`, e `engines.node` em `package.json`
para fixar a faixa de versão do Node.

**Motivo.** Ambas as coisas são clicáveis no painel da Vercel. Preferimos o arquivo porque
**configuração de painel não aparece em revisão de código** e ninguém descobre que ela
mudou. No arquivo, mudar a residência dos dados vira um diff.

**Consequência.** Latência um pouco maior para acessos fora do Brasil — irrelevante para
um piloto com empresários brasileiros. Se um dia houver clientes noutro país, a decisão
precisa ser reaberta junto com a política de privacidade, não separadamente.
