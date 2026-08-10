# Critérios de aceite

Roadmap com uma fundação curta seguida de **três fatias verticais utilizáveis**. Cada
fatia termina com algo que uma pessoa real usa de ponta a ponta — não com "o módulo X está
pronto".

Estimativas são estimativas.

---

## Fase 0 — Fundação *(~1 semana)*

Autenticação, organizações, papéis, RLS, migrations, deploy contínuo, CI.

Sem funcionalidade de produto. Existe para que toda linha escrita depois já nasça dentro
da fronteira de segurança — retrofitar isolamento é onde projetos vazam dados.

- [ ] Admin cria organização e convida um empresário; o convite chega por e-mail e o
      cadastro funciona.
- [ ] Toda tabela do schema tem RLS habilitada — verificado por teste que consulta o
      catálogo do Postgres e falha se alguma ficar de fora.
- [ ] Usuário da Org A não lê nenhuma linha da Org B — teste percorre todas as tabelas.
- [ ] Nenhum segredo no bundle do navegador; o build falha se houver.
- [ ] `git push` publica em produção; migrations rodam versionadas e reversíveis.
- [ ] CI roda lint, typecheck e testes; falha bloqueia publicação.

---

## Fatia Vertical 1 — Ciclo Digital completo *(~2–3 semanas)*

**Empresa → onboarding → Pulso → pergunta → Conselho Digital → síntese → feedback.**

Ao fim desta fatia, um empresário real pode usar o produto. É o ponto de decisão mais
importante do projeto: se o Conselho Digital não gerar retorno espontâneo, a estratégia
muda — e é melhor descobrir agora.

- [ ] Empresário completa o onboarding em menos de 10 minutos — cronometrado com 3 pessoas
      reais.
- [ ] Pulso concluído gera pontuação por dimensão.
- [ ] Reaplicar o Pulso cria nova aplicação **sem apagar a anterior**; a comparação entre
      as duas aparece na tela.
- [ ] As perguntas do Pulso vêm do banco — trocar uma pergunta não exige alterar código.
- [ ] Uma questão submetida produz 4 análises + 1 síntese em menos de 3 minutos, com as
      análises aparecendo conforme chegam.
- [ ] **Um leitor às cegas distingue qual conselheiro escreveu cada análise em ao menos 3
      de 4 casos** — teste conduzido pela fundadora, não automatizado.
- [ ] A síntese aponta explicitamente ao menos um ponto de divergência quando ele existe.
- [ ] Se um conselheiro falha, os outros três e a síntese entregam mesmo assim; a falha
      aparece no painel da facilitadora e não para o cliente.
- [ ] Cada análise pode ser marcada como "fez sentido" ou "não se confirmou".
- [ ] Todo evento relevante é registrado em `case_events`.
- [ ] Nenhum conselheiro se apresenta como humano nem executa técnicas reservadas aos
      advisors — verificado em revisão de prompts e em 5 saídas reais.

---

## Fatia Vertical 2 — Ciclo Humano *(~3 semanas)*

**Caso formal → dossiê aprovado → 2 análises independentes → síntese revisada.**

- [ ] Dossiê gerado por IA é editável pelo empresário e só é enviado após aprovação
      explícita.
- [ ] Dossiê aprovado é imutável: alteração é rejeitada pelo banco; o hash confirma que
      ambos os advisors viram exatamente o mesmo texto.
- [ ] Advisor autenticado enxerga **apenas** os casos atribuídos, e apenas o dossiê —
      nunca o perfil da empresa, nunca outros casos. **Testado por acesso direto via URL**,
      não só pela navegação.
- [ ] Advisor A não consegue ler a análise de B antes de submeter a sua — bloqueio no
      banco, verificado por teste.
- [ ] Análise submetida trava; correção cria versão nova e a anterior permanece
      consultável.
- [ ] Síntese humana **não fica visível ao empresário** até a aprovação da facilitadora —
      testado por tentativa de acesso direto.
- [ ] A síntese usa linguagem de percepção, não de fato — revisão editorial da fundadora
      sobre 5 sínteses reais antes do piloto.
- [ ] Prazo de 3 dias úteis calculado corretamente (pula fins de semana) e lembrete
      enviado ao advisor.
- [ ] Facilitadora registra pagamento e o engagement só avança depois disso.

---

## Fatia Vertical 3 — Da reflexão ao resultado *(~2 semanas)*

**Reunião → decisão → plano de ação → follow-up → resultado → aprendizado.**

- [ ] Registro da reunião com data, participantes, notas, insights, perguntas relevantes e
      resultado.
- [ ] Decisão registrável nos quatro tipos, incluindo "não agir" e "investigar mais",
      **sem que a interface trate nenhum como inferior**.
- [ ] O campo "o que percebo agora que não percebia antes" está presente e é obrigatório.
- [ ] IA sugere ações; nenhuma entra no plano sem aprovação explícita; cada ação registra
      se foi sugerida ou escrita pelo empresário.
- [ ] Follow-ups são agendados **pelas datas reais de cada ação** — teste com ações de
      prazos diferentes gera follow-ups em datas diferentes.
- [ ] E-mail de follow-up chega na data certa e leva a um formulário que registra execução,
      resultado, aprendizados e confiança atual.
- [ ] O follow-up pergunta explicitamente quais perspectivas **não** se confirmaram, com o
      mesmo peso visual das que se confirmaram.
- [ ] Um resultado pode originar novo Caso, com o vínculo preservado.

---

## Fase 4 — Preparo para o piloto *(~1 semana)*

- [ ] O painel responde, sem SQL manual, a cada pergunta de validação de
      `PRODUCT_BRIEF.md`.
- [ ] Exportação completa de uma organização em JSON.
- [ ] Exclusão de organização remove ou anonimiza tudo, de forma verificável.
- [ ] Consentimentos registrados com versão e data do texto aceito.
- [ ] Documento listando o que ainda precisa de revisão jurídica antes de qualquer
      afirmação sobre LGPD.
- [ ] Configuração de não-retenção do provedor de LLM verificada e documentada.

**Total estimado: 9 a 10 semanas** até um piloto com empresários reais completando os dois
ciclos.

---

# Estratégia de testes

Deliberadamente enxuta: pesada onde a falha é **invisível e cara**, leve onde a falha é
óbvia na tela.

## Camada 1 — Isolamento e permissões *(nunca pulada)*

Testes de integração contra Postgres real, no CI a cada mudança:

- Toda tabela tem RLS — varredura do catálogo.
- Matriz de acesso cruzado: cada papel × cada tabela × outra organização; leitura e
  escrita devem falhar.
- Advisor não-atribuído recebe negativa em todo recurso do caso.
- Advisor atribuído lê o dossiê e **não** lê o perfil da organização.
- Leitura de análise alheia bloqueada antes da própria submissão, liberada depois.
- Papel forjado no request é ignorado.

**Esses testes são a razão de existir do CI. Se algum falhar, nada é publicado.**

## Camada 2 — Ciclo de vida e regras de negócio

- Transições válidas e inválidas do Caso.
- Dossiê congelado rejeita alteração.
- Análise submetida rejeita edição; nova versão preserva a anterior.
- Síntese humana inacessível antes da aprovação.
- Cálculo de dias úteis e agendamento de follow-up por datas reais.

## Camada 3 — Funções de IA *(sem gastar com API)*

- Para cada função, o construtor de contexto é testado contra sua allowlist: campo fora da
  lista no prompt faz o teste falhar. **É o teste que impede vazamento ao provedor.**
- Respostas gravadas (fixtures) validam parsing e schema de saída.
- Payloads de prompt injection conhecidos verificam que a saída continua válida.
- **Qualidade é avaliada por humano:** um conjunto de 5 casos de referência que a fundadora
  lê e julga antes de cada mudança de prompt. Nenhum teste automatizado sabe se um
  conselheiro está sendo genérico.

## Camada 4 — Fumaça de ponta a ponta *(2 testes)*

Um percorre o ciclo digital, outro o humano, com o LLM simulado. Existem para pegar o
"quebrou tudo", não para cobertura.

## Fora do escopo de testes no MVP

Componentes de interface isolados, meta de cobertura percentual, testes de carga,
snapshots visuais.
