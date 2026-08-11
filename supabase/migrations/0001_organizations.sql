create table public.organizations (
  id          uuid primary key default gen_random_uuid(),
  nome        text        not null check (length(trim(nome)) > 0),
  slug        text        not null unique check (slug ~ '^[a-z0-9-]+$'),
  status      text        not null default 'ativa'
                          check (status in ('ativa', 'suspensa', 'encerrada')),
  created_at  timestamptz not null default now()
);

alter table public.organizations enable row level security;

-- Política provisória: ninguém acessa via cliente até a Tarefa 3 definir
-- as funções de pertencimento. Escritas passam apenas por service_role,
-- que ignora RLS por definição.
create policy organizations_sem_acesso_cliente
  on public.organizations
  for select
  using (false);
