# Fluxos principais

## Fluxo geral

```
EMPRESA → diagnóstico inicial → questão → contextualização → perspectivas → síntese
→ reflexão → decisão ou próximo movimento → plano de ação → execução → follow-up
→ resultado → aprendizagem
```

A plataforma **impede que o assunto termine depois de uma análise**. Todo Caso analisado
gera um próximo movimento registrado, mesmo que esse movimento seja "não agir".

---

## Fluxo 1 — Ciclo Digital

```
Convite da facilitadora → cadastro
  ↓
Onboarding ~10min                                    → org_profiles
  ↓
Pulso: 12 perguntas 1–5                              → pulse_application + scores
  ↓
Empresário escreve uma questão                       → case (explorando) + consultation
  ↓
IA de contextualização avalia o que falta
  └─ se necessário: até 3 perguntas complementares   → consultation_messages
  ↓
4 jobs em paralelo, um por conselheiro               → council_analyses
   cada um recebe SUA fatia de contexto
  ↓
Concluídas as 4 → job de síntese                     → council_syntheses
  ↓
Empresário recebe 4 perspectivas + síntese com divergências
  ↓
Registra próximo movimento  OU  promove o Caso       → case.status
  ↓
Feedback por perspectiva                             → perspective_feedback
```

**Latência alvo:** 1 a 3 minutos. A tela mostra as análises chegando uma a uma.

**Degradação:** se um conselheiro falha, os outros três e a síntese entregam mesmo assim.
A falha fica visível no painel da facilitadora, não para o cliente.

---

## Fluxo 2 — Ciclo Humano

```
Caso existente ou novo → empresário contrata o Conselho Humano
  ↓
engagement criado (pagamento pendente)
  ↓
Facilitadora registra pagamento recebido             → pagamento_status: confirmado
  ↓
IA gera rascunho do Dossiê a partir de:
   perfil da empresa + Caso + consultas digitais + Pulso mais recente
  ↓
█ GATE 1 — EMPRESÁRIO REVISA, EDITA E APROVA █
  ↓
Dossiê CONGELA — imutável, com hash                  → case_dossiers
  ↓
Atribuição aos 2 advisors, prazo 3 dias úteis        → case_assignments
   cada advisor vê APENAS o dossiê congelado
  ↓
Cada advisor preenche a análise estruturada          → advisor_analyses
   rascunho → submetida; ao submeter, trava
   NENHUM vê o do outro antes de submeter (bloqueio no banco)
  ↓
Ambas submetidas → IA gera a síntese humana          → human_syntheses
   convergências · complementares · divergências
   · pontos de reflexão · o que verificar no mundo concreto
  ↓
█ GATE 2 — FACILITADORA REVISA E APROVA █
   nunca automático; linguagem de percepção, não de fato
  ↓
Empresário acessa a síntese
  ↓
Reunião de ~1h em ferramenta externa                 → meetings
```

**Os dois gates são regra de banco.** Nada sai da empresa sem aprovação do empresário;
nada chega ao cliente sem revisão da facilitadora.

---

## Fluxo 3 — Da reflexão ao resultado

```
Reunião registrada
  ↓
Decisão                                              → decisions
   tipo: agir | não agir | investigar mais | pendente
   + nível de confiança, justificativa, dados considerados
   + "o que percebo agora que não percebia antes"    ← obrigatório
  ↓
Plano de ação — IA sugere, empresário aprova e edita → action_items
   cada item registra sua origem (usuário ou IA)
  ↓
Follow-ups agendados PELAS DATAS REAIS de cada ação  → followups
  ↓
No vencimento: e-mail → formulário                   → followup_responses
   executou? resultado? aprendizados? confiança atual?
   quais perspectivas fizeram sentido?
   quais NÃO se confirmaram?                         ← mesmo peso visual
  ↓
Resultado registrado
  └─ pode originar novo Caso, com vínculo preservado
```

Os quatro tipos de decisão são apresentados como **igualmente legítimos**. A interface não
trata "não agir" como falha.

---

## Fluxo 4 — Advisor humano

```
Login → lista APENAS dos casos atribuídos a ele
  ↓
Abre o caso → vê SOMENTE o dossiê congelado
   nunca o perfil da empresa, nunca outros casos, nunca o histórico
  ↓
Preenche a análise estruturada, salvando rascunhos
   técnica utilizada · percepção · padrões relevantes · tensões
   · potenciais e oportunidades · pontos de atenção · perguntas
   · hipóteses · grau de relevância percebida (1–5)
   · ressalvas e limites · campo complementar
  ↓
Submete → análise TRAVA
   correção posterior gera nova versão; a anterior permanece consultável
  ↓
Só então pode ver a análise do outro advisor
```

---

## Fluxo 5 — Facilitadora

```
Painel
 ├─ Fila de aprovações: sínteses humanas aguardando revisão
 ├─ Casos por estado; engagements com prazo próximo do vencimento
 ├─ Pagamentos a registrar
 ├─ Saúde das execuções de IA: falhas, latência, custo
 ├─ Taxa de convergência entre conselheiros digitais
 └─ Métricas de validação, lidas de case_events
```
