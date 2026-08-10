# Segurança e Privacidade

Este produto lida com informações empresariais confidenciais. Segurança e privacidade são
requisitos de design, não uma fase posterior.

---

## Modelo de autorização

Três camadas, sempre aplicadas:

**1. RLS no Postgres, obrigatória em toda tabela.** É a fronteira real. Nenhuma tabela
sem política. Um teste consulta o catálogo do Postgres e falha se alguma escapar.

*Por que o banco e não o código:* o projeto será mantido com auxílio de IA. Se alguém
esquecer um `where org_id = ...`, o banco recusa a linha. É uma rede que não depende de
disciplina humana.

**2. Contexto de autorização na aplicação.** Toda rota server-side resolve
`{userId, role, orgId}` antes de qualquer acesso a dados. O papel vem sempre do servidor,
nunca do cliente.

**3. `service_role` confinado a `src/db/admin.ts`.** Usado apenas por jobs de IA e
operações administrativas, sempre com `org_id` explícito. Uso fora dali é erro de lint.

## Papéis

| Papel | Alcance |
|---|---|
| `owner` | Tudo dentro da própria organização |
| `member` | Preparado no schema, inativo no MVP |
| `advisor` | **Não pertence a organização alguma.** Apenas os dossiês dos casos atribuídos |
| `admin` | Operação da plataforma; gates de aprovação; sem edição de conteúdo do cliente |

## O Dossiê como fronteira de disclosure

O advisor **nunca** recebe leitura da organização. Ele recebe um **snapshot imutável** — o
Dossiê aprovado pelo empresário — anexado ao Caso a que foi atribuído.

Isso resolve, de uma só vez:

- **Consentimento** — o empresário aprovou exatamente aquele texto.
- **Isolamento** — o advisor não navega pela empresa.
- **Reprodutibilidade** — ambos analisaram o mesmo texto, comprovado por hash.
- **Auditoria** — sabe-se exatamente o que cada humano viu.

Se o empresário editar o perfil da empresa depois, o que o advisor vê não muda.

## Análises cegas

A política de leitura de `advisor_analyses` só devolve a análise de outro advisor **depois
que a própria foi submetida**. Aplicado no banco. Não há como contornar pela URL.

Análise submetida trava. Correção posterior gera nova versão; a anterior permanece
consultável.

## Gates humanos

Dois, ambos aplicados no banco:

1. **Empresário aprova o Dossiê** — nada sai da empresa sem consentimento explícito.
2. **Facilitadora aprova a síntese humana** — nada chega ao cliente sem revisão de
   linguagem. Nunca automático.

---

## Camada de IA

**Allowlist por função.** Cada função declara quais campos de contexto pode ver. Nada além
disso é montado no prompt. Testado automaticamente: se um campo fora da lista aparecer, o
teste falha. É o que impede envio excessivo de dados confidenciais ao provedor.

**IA sem privilégio.** Nenhuma função tem ferramentas ou acesso a banco. Recebe texto,
devolve JSON validado por schema.

**Conteúdo do usuário é dado não-confiável.** Sempre em bloco delimitado e marcado como
tal dentro do prompt. Instruções embutidas no texto do cliente não são instruções.

**Rastreabilidade.** Toda execução gera `ai_runs`: função, versão do prompt, modelo,
tokens, latência, status, hash do input. **Sem conteúdo confidencial.** O conteúdo vive na
tabela de resultado, sob RLS.

**Prompts são backend-only, versionados e configuráveis** via banco, populados por
migration a partir de arquivos versionados.

**Dados de clientes não são usados para treinamento de modelos externos.** A configuração
de não-retenção do provedor deve ser verificada e documentada antes do piloto.

---

## Threat model

| Ameaça | Mitigação | Verificação |
|---|---|---|
| Vazamento entre organizações | RLS em toda tabela; `org_id` obrigatório | Teste: usuário da Org A tenta ler cada tabela da Org B |
| Advisor acessa caso indevido | Acesso só via `case_assignments`; só o dossiê | Teste: advisor não-atribuído recebe negativa em todo recurso, por URL direta |
| Advisor vê análise alheia antes de submeter | Política RLS condicionada à própria submissão | Teste: bloqueado antes, liberado depois |
| Exposição de secrets | Chaves só em env de servidor; nada em `NEXT_PUBLIC_*`; scan em CI | Build falha se chave sensível entrar no bundle |
| Prompt injection por conteúdo do cliente | Bloco delimitado não-confiável; saída validada por schema; IA sem ferramentas | Testes com payloads de injeção conhecidos |
| Envio indevido de dados ao LLM | Allowlist de campos por função | Teste: construtor de contexto não emite campo fora da allowlist |
| Escalada de privilégio | Papel lido do servidor; mudança de papel só por admin, com log | Teste: papel forjado no request é rejeitado |
| Acesso a documentos | Fora do MVP | — (reavaliar quando anexos entrarem) |

## Validação de input

Todo input validado por schema no servidor, na fronteira da rota. Validação no cliente é
conveniência, nunca segurança.

## Auditoria

`audit_log` registra ações sensíveis: mudança de papel, atribuição de advisor, aprovação
de dossiê, aprovação de síntese, exportação, exclusão. Registra **quem, o quê, quando e
sobre qual recurso** — não o conteúdo.

**Logs de aplicação nunca contêm conteúdo empresarial confidencial.** Identificadores e
metadados, sim; texto de Caso, dossiê ou análise, não.

---

## Privacidade

**Minimização.** Apenas o necessário para começar. Nenhum dado pessoal desnecessário.
**Data de nascimento não é solicitada no onboarding** — apenas se uma técnica humana
contratada realmente exigir, e no momento da contratação.

**Consentimentos** registrados com tipo, versão do texto, hash do texto e data. Revogação
registrada, não apagada.

**Residência dos dados:** banco em São Paulo. Os provedores de LLM são estrangeiros — isso
deve ser divulgado na política de privacidade.

**Portabilidade:** exportação completa de uma organização em JSON (Fase 4).

**Exclusão:** remoção ou anonimização verificável de uma organização (Fase 4). Política
formal de retenção fica para depois do piloto.

## Posição jurídica

**Este produto não é declarado juridicamente "compatível com a LGPD".** Ele está
*preparado* para revisão: dados no Brasil, consentimentos versionados, auditoria,
exportação e exclusão possíveis.

Antes de qualquer afirmação pública sobre conformidade, é necessária revisão jurídica e de
segurança por terceiros. A Fase 4 produz o documento listando exatamente o que falta.
