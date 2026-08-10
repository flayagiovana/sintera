# Product Brief — Sintera

## O problema

Empresários e gestores tomam decisões difíceis sozinhos. Falta com quem pensar, e falta
um lugar onde a decisão não se dissolva depois da conversa.

## O que estamos construindo

Um **sistema de registro de decisões empresariais**. A pergunta difícil de um empresário
vira um objeto durável — o **Caso** — que atravessa perspectivas, síntese, decisão, ação
e resultado, e volta como aprendizado.

As duas modalidades de conselho são produtores de perspectiva que alimentam esse objeto:

| | Papel |
|---|---|
| **Conselho Digital** | Escala, acesso recorrente, inteligência convencional de negócio. Porta de entrada do ecossistema. **Não é o diferencial.** |
| **Conselho Humano de Campo** | Diferenciação e profundidade perceptiva. Advisors humanos selecionados. **É o diferencial.** |
| **Plataforma** | Integração, contexto, memória, acompanhamento e aprendizagem. |
| **Empresário** | Responsável pela decisão. |

> A tecnologia organiza e amplia perspectivas. O humano percebe. O empresário decide.

O ativo que se acumula não é a IA. É o histórico: contexto da empresa, Casos, o que foi
decidido, e o que aconteceu depois.

## O que o produto desenvolve no empresário

Não apenas respostas: percepção, discernimento, capacidade de integrar perspectivas
diferentes, confiança para analisar decisões, capacidade de transformar reflexão em ação
e de aprender com os resultados.

## Camadas do produto

**Core** — Organização e contexto · Caso e seu ciclo de vida completo · Perspectivas de
qualquer origem · Síntese · Decisão · Plano de ação · Follow-up · Resultado e aprendizado.

**Diferencial** — Dossiê congelado · análises humanas independentes e cegas · síntese
revisada por humano · linguagem que não converte percepção em fato · follow-up que
registra também o que não se confirmou.

**Infraestrutura** — Autenticação · multi-tenancy isolado · RBAC · camada de IA com
prompts versionados e execuções rastreáveis · auditoria.

## O Conselho Digital

Quatro conselheiros no MVP: Estratégia, Finanças, Pessoas & Liderança, Comercial &
Crescimento. Cada definição é configurável e contém especialidade, objetivo, perspectiva,
limites, instruções, prompt versionado, modelo e status.

Nenhum conselheiro se apresenta como humano.

**Como garantimos que não são quatro chatbots com nomes diferentes** — três mecanismos
estruturais além do prompt:

1. **Contexto diferente.** Finanças não recebe organograma; Pessoas não recebe
   faturamento. Lentes diferentes veem coisas diferentes — e isso reduz custo e exposição.
2. **Saída com forma diferente.** Estratégia produz cenários e trade-offs; Finanças,
   números a verificar e riscos de caixa; Pessoas, tensões relacionais e perguntas;
   Comercial, hipóteses testáveis.
3. **Medição de divergência.** A síntese aponta onde discordam, e o painel da facilitadora
   mostra a taxa de convergência ao longo do tempo. Convergência alta demais é sinal de
   falha, detectável cedo.

## O Conselho Humano de Campo

Advisors humanos selecionados. No MVP: um radiestesista e um constelador sistêmico.

O objetivo dessas leituras **não é prever o futuro nem decidir pelo empresário**. Elas
acrescentam perspectivas humanas e de campo ausentes das análises convencionais.

Nenhuma IA executa ou simula essas técnicas.

## Tensão reconhecida

"Estimular autonomia, não dependência" está em tensão com receita recorrente. A resolução
adotada: o valor recorrente vem de **novas decisões**, não de dependência para a mesma
decisão. O campo *"o que percebo agora que não percebia antes"* é o indicador dessa
filosofia funcionando, e é tratado como métrica de produto de primeira classe.

## Identidade de experiência

**Deve ser:** calorosa, sofisticada, humana, simples, prática, contemporânea, confiável.

**Não deve parecer:** esotérica, "new age", mística, fria, excessivamente corporativa,
SaaS genérico.

Profundidade coexistindo com simplicidade. Português brasileiro. Desktop first.

## Definição de sucesso do MVP

Não é ter muitas telas. É colocar empresários reais dentro do produto e completar, com
segurança, os dois ciclos:

- **Ciclo Digital:** problema → perspectivas → síntese → decisão ou próximo passo → feedback.
- **Ciclo Humano:** caso → contexto → análises humanas independentes → síntese → reunião →
  decisão ou próximo passo → ação → follow-up → resultado.

Todo o restante é secundário.

## Métricas de validação

Empresários usam o Conselho Digital espontaneamente? Voltam? Consideram as respostas
contextualizadas? O Conselho Digital gera Casos? Empresários contratam o Conselho Humano?
As análises humanas trazem perspectivas novas? O contexto digital melhora a qualidade do
Conselho Humano? Perspectivas viram decisões? Decisões viram ações? Ações recebem
follow-up? Clientes registram resultados? Usariam de novo? Pagariam de novo? Usuários do
Digital migram para o Humano?

Todas respondidas a partir da tabela `case_events` — ver `DOMAIN_MODEL.md`.

## Riscos conhecidos

| Risco | Natureza | Mitigação |
|---|---|---|
| Quatro chatbots indistinguíveis | Morte do funil | Contexto, schema e medição de divergência distintos |
| Ciclo mais lento que a janela de validação | Medição | Métricas proxy de curto prazo; pilotos com problemas já em andamento |
| Latência e custo do Conselho Digital | Técnico | Execução assíncrona com estado por análise |
| Envio excessivo de contexto ao LLM | Privacidade | Allowlist por função, testada automaticamente |
| Prompt injection via texto do cliente | Segurança | IA sem ferramentas nem acesso a banco; saída validada por schema |
| Viés de confirmação no aprendizado | Metodológico | `perspective_feedback` com peso igual para "não se confirmou" |
