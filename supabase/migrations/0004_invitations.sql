create table public.invitations (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid references public.organizations (id) on delete cascade,
  email          text        not null,
  papel_destino  text        not null check (papel_destino in ('owner', 'advisor')),
  token_hash     text        not null unique,
  expira_em      timestamptz not null,
  aceito_em      timestamptz,
  criado_por     uuid        not null references public.users (id),
  created_at     timestamptz not null default now(),

  -- Convite de empresário exige organização; convite de advisor não tem.
  constraint invitations_org_coerente check (
    (papel_destino = 'owner'   and org_id is not null) or
    (papel_destino = 'advisor' and org_id is null)
  )
);

create index invitations_email_idx on public.invitations (email);

alter table public.invitations enable row level security;

-- Nenhum acesso por cliente autenticado. Convites são criados e consumidos
-- exclusivamente por service_role: quem aceita um convite ainda não tem sessão,
-- e quem tem sessão não precisa vê-los. O admin usa o painel, que é server-side.
--
-- `(select public.is_admin())` e não `public.is_admin()` cru: envolver a
-- chamada faz o planejador avaliá-la UMA vez por consulta (InitPlan) em vez de
-- uma vez por linha varrida — o padrão fixado na Tarefa 3 para toda política.
create policy invitations_le_admin
  on public.invitations for select
  using ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- Permissões de tabela — ver a constraint global sobre grants explícitos.
--
-- `authenticated` recebe apenas select, porque só existe política de select
-- (e ela ainda exige is_admin()). Criação e consumo de convites passam
-- exclusivamente por service_role. `anon` não recebe nada: quem clica no link
-- do convite ainda não tem sessão, e o aceite roda no servidor.
-- ---------------------------------------------------------------------------
revoke all on public.invitations from anon, authenticated;

grant select                         on public.invitations to authenticated;
grant select, insert, update, delete on public.invitations to service_role;
