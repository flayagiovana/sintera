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
  -- `coalesce` no e-mail: login anônimo, por telefone e alguns provedores OAuth
  -- criam auth.users com email NULL. Como este trigger roda dentro da transação
  -- do cadastro, uma violação de not-null aqui derrubaria o cadastro inteiro.
  insert into public.users (id, email, nome)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'nome', '')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- Mantém o espelho em dia quando o e-mail muda no auth (fluxo de verificação).
-- Sem isto o espelho diverge silenciosamente da fonte de verdade.
create function public.handle_auth_user_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.users
     set email = coalesce(new.email, '')
   where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_updated
  after update of email on auth.users
  for each row execute function public.handle_auth_user_updated();

-- auth.users.email é único; o espelho acompanha. O índice é parcial porque
-- provedores sem e-mail (telefone, login anônimo) gravam string vazia.
create unique index users_email_unico
  on public.users (email)
  where email <> '';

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

-- Nota sobre `(select ...)`: envolver a chamada faz o planejador avaliá-la UMA
-- vez por consulta (InitPlan) em vez de uma vez por linha varrida. Sem isso,
-- toda tabela protegida do produto paga uma chamada de função por linha.
-- Corrigir aqui é barato; corrigir depois de dez tabelas copiarem o padrão, não.

create policy users_le_proprio_ou_admin
  on public.users for select
  using (id = auth.uid() or (select public.is_admin()));

-- O usuário edita apenas o próprio nome. `papel_plataforma` é comparado com o
-- valor anterior — `platform_role()` é `stable`, então lê o snapshot de antes
-- da escrita. Esta é a segunda camada; a primeira é o grant por coluna abaixo.
create policy users_atualiza_proprio_sem_papel
  on public.users for update
  using (id = auth.uid())
  with check (id = auth.uid() and papel_plataforma = (select public.platform_role()));

alter table public.org_members enable row level security;

create policy org_members_le_da_propria_org
  on public.org_members for select
  using (org_id in (select public.member_org_ids()));

-- Nenhuma política de insert, update ou delete: vínculos são criados apenas
-- por service_role, no aceite de convite.

-- ---------------------------------------------------------------------------
-- Substitui a política provisória de organizations
-- ---------------------------------------------------------------------------
drop policy organizations_sem_acesso_cliente on public.organizations;

create policy organizations_le_das_proprias
  on public.organizations for select
  using (id in (select public.member_org_ids()) or (select public.is_admin()));

-- `with check` repete o `using`: a linha resultante precisa continuar sendo uma
-- organização do próprio usuário. NUNCA use `with check (true)` aqui — ela
-- deixaria toda coluna presente e futura da tabela editável pelo cliente.
-- Quais COLUNAS podem mudar é decidido pelo grant por coluna, mais abaixo.
--
-- SEM ramo `is_admin()`, deliberadamente. `SECURITY_PRIVACY.md` define o papel
-- admin como "operação da plataforma; gates de aprovação; **sem edição de
-- conteúdo do cliente**" — e `organizations.nome` é conteúdo do cliente. Um ramo
-- de admin aqui deixaria a facilitadora renomear a empresa de qualquer cliente,
-- contradizendo o próprio documento. Nada consome essa escrita: a criação de
-- organização (Tarefa 7) roda por `service_role`. Permissão sem consumidor é
-- superfície de graça.
create policy organizations_atualiza_owner
  on public.organizations for update
  using (
    exists (
      select 1 from public.org_members m
       where m.org_id = organizations.id
         and m.user_id = auth.uid()
         and m.papel = 'owner'
    )
  )
  with check (
    exists (
      select 1 from public.org_members m
       where m.org_id = organizations.id
         and m.user_id = auth.uid()
         and m.papel = 'owner'
    )
  );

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
-- PRIMEIRO revogar o que o bootstrap do Supabase concedeu por padrão. `anon` e
-- `authenticated` herdam TRUNCATE, REFERENCES, TRIGGER e MAINTAIN de
-- `alter default privileges`. TRUNCATE é especialmente grave: **RLS não se
-- aplica a TRUNCATE** — quem o possui apaga a tabela inteira, de todos os
-- inquilinos, numa instrução. "anon não recebe nada" precisa ser verdade de
-- fato, não de intenção.
revoke all on public.organizations from anon, authenticated;
revoke all on public.users         from anon, authenticated;
revoke all on public.org_members   from anon, authenticated;

-- Agora conceder o mínimo, COLUNA A COLUNA no update.
--
-- Update por tabela inteira deixaria o cliente reescrever qualquer coluna que a
-- política não fixasse explicitamente — inclusive colunas que ainda nem existem.
-- Duas consequências concretas que isso já teria causado:
--   · `organizations.status`: uma organização suspensa se reativaria sozinha.
--   · `organizations.slug`: sendo único, tentar gravar o slug de outra empresa
--     devolve erro de duplicidade — um oráculo para enumerar a lista de clientes.
--   · `users.email`: o espelho passaria a mentir, e a Tarefa 7 casa convites
--     por e-mail. Forjar o espelho seria entrar na organização de outra pessoa.
grant select                         on public.organizations to authenticated;
grant update (nome)                  on public.organizations to authenticated;
grant select, insert, update, delete on public.organizations to service_role;

grant select                         on public.users         to authenticated;
grant update (nome)                  on public.users         to authenticated;
grant select, insert, update, delete on public.users         to service_role;

-- Sem insert/update/delete para authenticated: vínculos nascem apenas pelo
-- servidor, no aceite de convite (Tarefa 7).
grant select                         on public.org_members   to authenticated;
grant select, insert, update, delete on public.org_members   to service_role;

-- Funções recebem EXECUTE para PUBLIC por padrão do PostgreSQL. Nenhuma delas
-- vaza dados com auth.uid() nulo, mas postura implícita foi exatamente o que já
-- custou uma rodada nesta tarefa. Tornar explícito.
revoke execute on function
  public.platform_role(), public.is_admin(),
  public.member_org_ids(), public.has_org_access(uuid)
  from public;

grant execute on function
  public.platform_role(), public.is_admin(),
  public.member_org_ids(), public.has_org_access(uuid)
  to authenticated, service_role;
