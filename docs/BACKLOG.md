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

Cada dívida assumida durante uma fatia vertical é registrada aqui com data, motivo e
condição de pagamento.

### 2026-08-12 — `consents.texto_hash` não prova nada ainda

**O que é.** O usuário registra o próprio consentimento e escolhe livremente `tipo`,
`versao_texto` e `texto_hash`. Não existe tabela de textos canônicos contra a qual o
hash possa ser conferido, nem constraint que o valide. Os carimbos de tempo e a
revogação já foram fechados (grant por coluna, `granted_at` vem de `default`), mas os
três campos que descrevem *a que* a pessoa consentiu continuam sendo declaração não
verificada de quem consente.

**Por que aceitamos.** Fechar isso exige uma tabela de textos de consentimento
versionados, populada por migration, mais a verificação do hash na fronteira da rota.
Isso é a Fase 4, e nenhuma hipótese central do MVP depende disso agora: no piloto os
consentimentos são poucos e a facilitadora conhece cada participante.

**O que isso significa hoje.** `SECURITY_PRIVACY.md` apoia a posição jurídica em
"consentimentos registrados com tipo, versão do texto, hash do texto e data". Enquanto
esta dívida existir, essa frase descreve o formato do registro, **não** uma prova
criptográfica de a que a pessoa consentiu. Isso reforça — e não contradiz — a posição
já declarada de que o produto não é afirmado como juridicamente compatível com a LGPD
sem revisão de terceiros.

**Condição de pagamento.** Antes do piloto com empresários reais, ou no primeiro
momento em que um consentimento precisar ser oposto a alguém. O que falta: tabela
`consent_texts` versionada e verificação do hash no servidor.

### 2026-08-13 — o login diz pelo tempo o que a mensagem esconde

**O que é.** A mensagem de erro do login é genérica de propósito — "E-mail ou
senha incorretos" — mas a **duração** da resposta não é. Medido nesta base, com
dez amostras de cada: e-mail existente responde em ~245ms, e-mail inexistente
em ~84ms, **sem sobreposição** entre os dois conjuntos. Uma única requisição
classifica um endereço com certeza. A causa é do servidor de auth, não nossa:
ele não gasta tempo verificando senha de usuário que não existe.

Junto disso: não há limite de tentativas. Setenta tentativas seguidas de senha
foram aceitas sem nenhuma recusa por excesso.

**Por que aceitamos, e por que NÃO pusemos um piso de tempo.** Um atraso
constante em `entrar` fecharia a porta da aplicação e deixaria escancarada a do
Supabase: a chave anônima é pública por desenho, e o mesmo oráculo responde
direto em `/auth/v1/token`. Seria uma correção que parece segurança sem ser —
custaria latência em todo login legítimo e não fecharia o buraco. Fechar de
verdade é ativar CAPTCHA no projeto Supabase, que é configuração de nuvem e não
existe no ambiente local.

**O que isso significa hoje.** O risco é de **privacidade, não de acesso**:
revela *quem* é cliente da Sintera, e não dá acesso a linha alguma de dado. Para
uma consultoria pequena e por convite, "fulano é cliente" é informação
confidencial — por isso está registrado, e não ignorado.

**Condição de pagamento.** Antes do piloto com empresários reais. O que falta:
`[auth.captcha]` habilitado no projeto Supabase de produção, e uma decisão sobre
limite de tentativas por conta (o limite por IP do Supabase em nuvem é 30 a cada
5 minutos, e não protege contra varredura distribuída de e-mails).

### 2026-08-13 — as server actions de login não têm teste automatizado

**O que é.** `src/auth/actions.ts` (`entrar` e `sair`) é o único endpoint POST
exposto do produto e não tem teste. O contexto de autorização que ele produz
tem — seis testes, incluindo papel forjado por dois vetores diferentes — mas o
caminho do formulário em si foi verificado só por clique manual.

**Por que aceitamos.** Testar as actions exige o runtime de requisição do Next
(`cookies()`), o que empurra para teste de ponta a ponta com servidor no ar.
`ACCEPTANCE_CRITERIA.md` já prevê exatamente isso na **Camada 4 — Fumaça de
ponta a ponta (2 testes)**, e o login é parte do percurso do ciclo digital. Criar
agora uma terceira forma de teste, só para este arquivo, custaria mais do que
esperar o lugar certo.

**O que isso significa hoje.** As duas coisas que mais importam já estão
cobertas por outro caminho: que o papel vem do servidor (`tests/auth/`) e que a
RLS contém tudo (53 testes de isolamento). O que falta é a mecânica do
formulário: senha errada não cria sessão, `sair()` limpa o cookie.

**Condição de pagamento.** Junto com os testes de fumaça da Camada 4, antes do
piloto.

### ~~2026-08-13 — não existe revogação de convite~~ — PAGA no mesmo dia

**O que era.** `criarConvite` emitia um link de 7 dias que concede papel de
plataforma, e não havia como cancelá-lo pela aplicação. O risco não era ataque:
era a facilitadora digitar o e-mail errado num convite de empresário, deixando
uma credencial viva apontando para uma organização real na caixa de alguém
desconhecido.

**Como foi paga.** A fundadora autorizou a Tarefa 7b no mesmo dia. Migration
0005 (`revogado_em`, `revogado_por`), `revogarConvite`, e o botão na tela de
administração. A dívida durou horas, não semanas — mantida aqui riscada porque
`DECISIONS.md` diz que decisão revertida não se apaga, se marca.

### 2026-08-13 — o token do convite viaja no caminho da URL

**O que é.** O link é `APP_URL/convite/<token>`, com o token de 256 bits no path.
Caminhos de URL entram em log de acesso do provedor de hospedagem, no histórico
do navegador e — com `EMAIL_DRIVER=console` — no log da aplicação.

**Por que aceitamos.** O token é de uso único, expira em 7 dias, e é o padrão da
indústria para links de convite. A alternativa (token no fragmento, resgatado por
JavaScript) troca uma exposição por outra e complica o fluxo.

**Condição de pagamento.** Reavaliar se o volume de convites crescer, ou se algum
provedor de log passar a reter conteúdo de URL por muito tempo. A Tarefa 9 precisa
garantir `EMAIL_DRIVER=resend` em produção, o que fecha a via do log da aplicação.

### 2026-08-25 — em `main`, o código novo chega antes das migrations

**O que é.** Um push para `main` dispara duas coisas independentes: a Vercel
publica o código novo, e o job `migrar` aplica as migrations no Supabase de
produção. Ninguém espera pelo outro. Existe uma janela — segundos a poucos
minutos, dependendo de qual termina primeiro — em que código novo conversa com
um banco que ainda não tem a coluna que ele espera. O sintoma seria erro de
consulta em produção, não vazamento: a RLS continua valendo para o schema que
existe.

**Por que aceitamos.** Fechar isso exige desligar a integração git da Vercel e
passar a publicar a partir do próprio CI, depois das migrations — mais uma peça
móvel, mais um segredo no pipeline, e uma forma de publicar que a fundadora não
consegue inspecionar pelo painel. No estado atual, a única pessoa que usa
produção é ela, e cada publicação é deliberada.

**O que isso significa hoje.** A regra prática é a de sempre em banco de dados:
migrations aditivas. Acrescentar coluna e tabela é seguro nesta janela; remover
ou renomear não é. Enquanto esta dívida existir, uma migration destrutiva em
`main` precisa ser feita em dois passos, em dois deploys.

**Condição de pagamento.** Quando houver empresários reais em produção, ou na
primeira vez que uma migration precisar remover ou renomear algo. O que falta:
`vercel deploy --prod` como último passo do job `migrar`, com a integração git
desligada.

### 2026-08-25 — o CI verifica, mas ninguém verifica o CI

**O que é.** O workflow em `.github/workflows/ci.yml` não tem teste. Se um dia
alguém escrever `npm run tests` em vez de `npm run test`, ou o passo do build
perder a variável de ambiente que o scanner procura, o job pode ficar **verde
sem ter verificado nada** — e verde é exatamente o sinal em que todo o resto
confia.

**Por que aceitamos.** A verificação certa é a do Step 4 do plano: abrir um PR
com uma tabela sem RLS de propósito e confirmar que o CI **recusa**. Isso exige
o repositório publicado no GitHub, que ainda não existe. Não é uma dívida de
código — é um passo de verificação represado por uma conta.

**O que isso significa hoje.** Até esse PR de teste existir, "o CI bloqueia
publicação" é uma expectativa razoável, não um fato observado. Nesta conversa
todos os comandos que o workflow invoca foram rodados um a um nesta máquina e
passaram; o que não foi observado é o GitHub rodando-os e reprovando.

**Condição de pagamento.** No mesmo dia em que o repositório for publicado —
antes de qualquer merge em `main`.
