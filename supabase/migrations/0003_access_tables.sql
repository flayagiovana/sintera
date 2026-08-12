-- ---------------------------------------------------------------------------
-- Perfis de advisor
-- O advisor não pertence a organização alguma. Este perfil descreve quem ele é;
-- o acesso a casos vem de atribuições explícitas, criadas na Fatia Vertical 2.
-- ---------------------------------------------------------------------------
create table public.advisor_profiles (
  user_id            uuid primary key references public.users (id) on delete cascade,
  nome_publico       text        not null,
  tecnicas           text[]      not null default '{}',
  bio                text        not null default '',
  status             text        not null default 'ativo'
                                 check (status in ('ativo', 'inativo')),
  prazo_padrao_dias  int         not null default 3 check (prazo_padrao_dias between 1 and 30),
  created_at         timestamptz not null default now()
);

alter table public.advisor_profiles enable row level security;

-- `(select public.is_admin())` e não `public.is_admin()`: envolver a chamada faz
-- o planejador avaliá-la UMA vez por consulta (InitPlan) em vez de uma vez por
-- linha varrida. Funções `security definer` não são inlináveis. Este é o padrão
-- fixado na Tarefa 3 e vale para toda política daqui em diante.
create policy advisor_profiles_le_proprio_ou_admin
  on public.advisor_profiles for select
  using (user_id = auth.uid() or (select public.is_admin()));

create policy advisor_profiles_atualiza_proprio
  on public.advisor_profiles for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Consentimentos
-- Nunca são apagados. Revogação preenche revoked_at.
-- ---------------------------------------------------------------------------
create table public.consents (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid        not null references public.users (id) on delete cascade,
  tipo          text        not null,
  versao_texto  text        not null,
  texto_hash    text        not null,
  granted_at    timestamptz not null default now(),
  revoked_at    timestamptz
);

create index consents_user_idx on public.consents (user_id, tipo);

alter table public.consents enable row level security;

create policy consents_le_proprio_ou_admin
  on public.consents for select
  using (user_id = auth.uid() or (select public.is_admin()));

create policy consents_registra_proprio
  on public.consents for insert
  with check (user_id = auth.uid());

-- Sem política de update ou delete: revogação é registrada como uma nova
-- informação (revoked_at preenchido por service_role), nunca apagando a linha.
-- "Revogação registrada, não apagada" (docs/SECURITY_PRIVACY.md).

-- ---------------------------------------------------------------------------
-- Log de auditoria
-- Append-only. Escrito exclusivamente por service_role. Guarda quem, o quê,
-- quando e sobre qual recurso — nunca o conteúdo confidencial.
-- ---------------------------------------------------------------------------
create table public.audit_log (
  id             bigint generated always as identity primary key,
  actor_user_id  uuid references public.users (id) on delete set null,
  acao           text        not null,
  recurso_tipo   text        not null,
  recurso_id     text        not null,
  org_id         uuid references public.organizations (id) on delete set null,
  at             timestamptz not null default now(),
  metadata       jsonb       not null default '{}'::jsonb
);

create index audit_log_org_idx on public.audit_log (org_id, at desc);
create index audit_log_actor_idx on public.audit_log (actor_user_id, at desc);

alter table public.audit_log enable row level security;

create policy audit_log_le_admin
  on public.audit_log for select
  using ((select public.is_admin()));

-- Sem política de insert: apenas service_role escreve.

-- ---------------------------------------------------------------------------
-- Permissões de tabela — ver a constraint global sobre grants explícitos.
-- `anon` não recebe nada.
-- ---------------------------------------------------------------------------
revoke all on public.advisor_profiles from anon, authenticated;
revoke all on public.consents         from anon, authenticated;
revoke all on public.audit_log        from anon, authenticated;

-- Update coluna a coluna: `status` e `prazo_padrao_dias` são decisões da
-- facilitadora, não do advisor sobre si mesmo.
grant select                              on public.advisor_profiles to authenticated;
grant update (nome_publico, tecnicas, bio) on public.advisor_profiles to authenticated;
grant select, insert, update, delete      on public.advisor_profiles to service_role;

-- Sem update nem delete para authenticated: consentimento é histórico
-- append-only do ponto de vista do cliente. Revogar é responsabilidade de
-- service_role, que preenche revoked_at sem apagar a linha.
grant select, insert                 on public.consents         to authenticated;
grant select, insert, update, delete on public.consents         to service_role;

-- Só select: o log é append-only e escrito exclusivamente por service_role.
-- O grant de select existe porque a admin é um usuário `authenticated`, e é a
-- política `audit_log_le_admin` que a distingue dos demais.
grant select                         on public.audit_log        to authenticated;
grant insert, select                 on public.audit_log        to service_role;
