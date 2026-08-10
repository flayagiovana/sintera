# Escopo do MVP

**Critério de admissão:** uma funcionalidade só entra se ajudar diretamente a validar uma
hipótese central. Caso contrário, vai para `BACKLOG.md`.

## Dentro do MVP

### Acesso
- Cadastro por convite da facilitadora (sem signup aberto).
- Autenticação por e-mail e senha, com recuperação.
- Papéis: `owner` (empresário), `advisor`, `admin`. `member` existe no schema, inativo.

### Onboarding — até ~10 minutos
Dados básicos do gestor. Dados básicos da empresa: segmento, produtos/serviços, canais,
sócios, número aproximado de colaboradores, estrutura/departamentos.

Nenhum dado pessoal desnecessário. **Data de nascimento não é solicitada no onboarding** —
apenas se uma técnica humana contratada realmente exigir.

### Pulso Organizacional
Escala 1–5, sobre sete dimensões: Estratégia, Finanças, Comercial, Pessoas & Liderança,
Operações, Capacidade de decisão, Percepção/Discernimento.

**Versão inicial: 12 perguntas** — dentro da faixa alvo de 10 a 15, com pelo menos uma por
dimensão. O número não é fixo no código: mudá-lo é editar dados, não lógica.

Reaplicável. Cada aplicação é preservada; a comparação histórica aparece na tela. As
perguntas vivem no banco, nunca hardcoded.

### Conselho Digital
Consulta estruturada com thread de aprofundamento. Quatro conselheiros analisam de forma
independente e em paralelo; uma função separada gera a síntese.

Sem debate entre agentes. Execução previsível, observável e auditável.

### Caso
Uma entidade única. Uma pergunta ao Conselho Digital **já nasce como Caso** em estado
`explorando`. "Transformar em Caso formal" é promoção de estado, não conversão de
entidade.

### Conselho Humano
Contratação com pagamento registrado manualmente pela facilitadora. Dossiê gerado por IA,
editado e aprovado pelo empresário, depois congelado. Atribuição aos dois advisors, prazo
de 3 dias úteis. Formulário estruturado de análise. Bloqueio cego entre advisors. Síntese
humana gerada por IA e aprovada pela facilitadora antes de chegar ao cliente.

### Reunião
Apenas registro estruturado: data, participantes, notas, insights, perguntas relevantes,
resultado. A videoconferência acontece em ferramenta externa.

### Decisão
Quatro resultados igualmente legítimos: decidir agir, decidir não agir, investigar mais,
manter pendente. Campos: decisão, nível de confiança, justificativa, perspectivas mais
relevantes, dados considerados e **o que o empresário percebe agora que não percebia
antes**.

### Plano de ação
Ação, responsável, prazo, status, indicador/evidência esperada, observações. A IA sugere;
o usuário sempre aprova. A origem de cada item é registrada.

### Follow-up e resultados
Agendados pelas **datas reais** de cada ação, nunca por prazo padrão. Registram: ação
executada ou não, resultado, aprendizados, perspectivas que fizeram sentido, perspectivas
que **não** se confirmaram, confiança atual e possibilidade de novo Caso.

### Painel da facilitadora
Fila de aprovações, estado dos casos, saúde das execuções de IA, métricas de validação.

### Privacidade
Consentimentos versionados, log de auditoria, exportação e exclusão por organização.

## Fora do MVP — decisões deliberadas

**Adiado com registro em `BACKLOG.md`:** marketplace público, pagamentos integrados,
certificação, Alumni, comunidade, app nativo, videoconferência própria, gamificação,
múltiplos idiomas, integrações ERP, white label, muitos assessments, Conselho Digital com
dezenas de agentes, sistema multiagente autônomo, remuneração automática de advisors,
benchmark entre empresas, relatórios sofisticados, upload de documentos, tela de
administração de prompts, signup aberto, múltiplos usuários ativos por organização.

**Não construído por escolha arquitetural:** RAG e busca vetorial, frameworks de
orquestração de agentes, event sourcing/CQRS, microservices, websockets, motor genérico
de assessments, serviço externo de filas.

## Preparado, não construído

A arquitetura não bloqueia, mas o MVP não implementa:

- **Múltiplos usuários por organização** — `org_members` já existe.
- **Pagamento na plataforma** — `engagements` já tem status e provedor de pagamento.
- **Anexos no Caso** — o Dossiê é um documento de seções extensível; um novo tipo de seção
  entra sem quebrar dossiês antigos.
- **Novos advisors e novas técnicas** — advisors são dados, não código.
- **Conselho Digital ampliado** — conselheiros são dados, não código.
- **Integração de Campo** — etapa futura, posterior à decisão. *Leitura de Campo* é
  perceber e investigar; *Integração de Campo* é prática complementar de suporte ao
  movimento escolhido. Não promete resultado. Encaixa como um novo tipo de `engagement`
  vinculado a uma `decision`.
- **Troca de provedor de LLM** — interface `LLMProvider`.
- **Exportação e portabilidade** — implementada na Fase 4.
