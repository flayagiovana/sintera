-- ---------------------------------------------------------------------------
-- Espelho de auth.users
-- ---------------------------------------------------------------------------
create table public.users (
  id                uuid primary key references auth.users (id) on delete cascade,
  email             text        not null,
  nome              text        not null default '',
  papel_plataforma  text        not null default 'owner'
                                check (papel_plataforma in ('owner', 'advisor', 'admin')),
  created_at        timestamptz not null default now()
);

-- O papel NUNCA vem do cadastro. Um cliente pode escrever qualquer coisa em
-- raw_user_meta_data; se lêssemos o papel de lá, qualquer pessoa viraria admin.
create function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.users (id, email, nome)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'nome', '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- Membros de organização
-- ---------------------------------------------------------------------------
create table public.org_members (
  org_id      uuid        not null references public.organizations (id) on delete cascade,
  user_id     uuid        not null references public.users (id) on delete cascade,
  papel       text        not null default 'owner' check (papel in ('owner', 'member')),
  created_at  timestamptz not null default now(),
  primary key (org_id, user_id)
);

create index org_members_user_idx on public.org_members (user_id);

-- ---------------------------------------------------------------------------
-- Funções de autorização
--
-- Todas são SECURITY DEFINER: elas leem as tabelas ignorando RLS. É isso que
-- evita recursão infinita — uma política de org_members que chamasse uma
-- função sujeita a RLS sobre org_members entraria em laço.
-- `set search_path = ''` impede sequestro de resolução de nomes.
-- ---------------------------------------------------------------------------
create function public.platform_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.papel_plataforma from public.users u where u.id = auth.uid();
$$;

create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.platform_role() = 'admin', false);
$$;

create function public.member_org_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.org_id from public.org_members m where m.user_id = auth.uid();
$$;

create function public.has_org_access(alvo uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
      or exists (
        select 1 from public.org_members m
         where m.user_id = auth.uid() and m.org_id = alvo
      );
$$;

-- ---------------------------------------------------------------------------
-- Políticas
-- ---------------------------------------------------------------------------
alter table public.users enable row level security;

create policy users_le_proprio_ou_admin
  on public.users for select
  using (id = auth.uid() or public.is_admin());

-- O usuário edita nome e e-mail, nunca o papel. A cláusula `with check`
-- compara o papel resultante com o papel atual lido sem RLS.
create policy users_atualiza_proprio_sem_papel
  on public.users for update
  using (id = auth.uid())
  with check (id = auth.uid() and papel_plataforma = public.platform_role());

alter table public.org_members enable row level security;

create policy org_members_le_da_propria_org
  on public.org_members for select
  using (public.has_org_access(org_id));

-- Nenhuma política de insert, update ou delete: vínculos são criados apenas
-- por service_role, no aceite de convite.

-- ---------------------------------------------------------------------------
-- Substitui a política provisória de organizations
-- ---------------------------------------------------------------------------
drop policy organizations_sem_acesso_cliente on public.organizations;

create policy organizations_le_das_proprias
  on public.organizations for select
  using (public.has_org_access(id));

create policy organizations_atualiza_owner_ou_admin
  on public.organizations for update
  using (
    public.is_admin()
    or exists (
      select 1 from public.org_members m
       where m.org_id = organizations.id
         and m.user_id = auth.uid()
         and m.papel = 'owner'
    )
  )
  with check (true);

-- ---------------------------------------------------------------------------
-- Permissões de tabela
--
-- RLS só é avaliada DEPOIS da permissão de tabela. Sem grant, o Postgres
-- responde `permission denied` e a política nunca roda. Concedemos apenas os
-- comandos para os quais existe política — se uma política sair errada, a
-- ausência de grant ainda barra a operação.
--
-- `organizations` foi criada em 0001 sem grants; corrigimos aqui, sem editar
-- aquela migration.
--
-- `anon` não recebe nada: nenhuma tela pública lê estas tabelas.
-- ---------------------------------------------------------------------------
grant select, update                   on public.organizations to authenticated;
grant select, insert, update, delete   on public.organizations to service_role;

grant select, update                   on public.users         to authenticated;
grant select, insert, update, delete   on public.users         to service_role;

-- Sem insert/update/delete para authenticated: vínculos nascem apenas pelo
-- servidor, no aceite de convite (Tarefa 7).
grant select                           on public.org_members   to authenticated;
grant select, insert, update, delete   on public.org_members   to service_role;
