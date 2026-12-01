-- =============================================================================
-- GymScreen — 0002: controle de acesso (RLS + privilégios por coluna)
--
-- Papéis:
--   owner   — proprietário: tudo, inclusive equipe e transferência de posse
--   admin   — administrador: TVs, programação, configurações, convites
--   editor  — editor de conteúdo: mídia, conteúdos e playlists
--   super admin (profiles.is_super_admin) — operação da plataforma
--
-- O player (TV) não usa estas tabelas: ele fala apenas com as funções
-- player_* (security definer), autenticado pelo segredo do aparelho.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Funções auxiliares (security definer evita recursão de RLS em gym_members)
-- -----------------------------------------------------------------------------
create or replace function private.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.is_super_admin from public.profiles p where p.id = (select auth.uid())),
    false
  );
$$;

create or replace function private.my_gym_ids(p_min public.member_role default 'editor')
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select gm.gym_id
  from public.gym_members gm
  where gm.user_id = (select auth.uid())
    and gm.role >= p_min;
$$;

create or replace function private.has_gym_role(p_gym_id uuid, p_min public.member_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_super_admin()
    or exists (
      select 1
      from public.gym_members gm
      where gm.gym_id = p_gym_id
        and gm.user_id = (select auth.uid())
        and gm.role >= p_min
    );
$$;

create or replace function private.shares_gym_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.gym_members mine
    join public.gym_members theirs on theirs.gym_id = mine.gym_id
    where mine.user_id = (select auth.uid())
      and theirs.user_id = p_user_id
  );
$$;

revoke all on all functions in schema private from public;
grant execute on function private.is_super_admin() to authenticated;
grant execute on function private.my_gym_ids(public.member_role) to authenticated;
grant execute on function private.has_gym_role(uuid, public.member_role) to authenticated;
grant execute on function private.shares_gym_with(uuid) to authenticated;
-- Funções chamadas por triggers e checks precisam ser executáveis por quem escreve.
grant execute on function private.set_updated_at() to authenticated;
grant execute on function private.set_created_by() to authenticated;
grant execute on function private.prevent_gym_change() to authenticated;
grant execute on function private.content_data_is_valid(text, jsonb, uuid) to authenticated;
grant execute on function private.validate_gym() to authenticated;

-- -----------------------------------------------------------------------------
-- Privilégios: começamos do zero e liberamos só o necessário.
-- (Supabase concede ALL por padrão a anon/authenticated em public.)
-- -----------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;

grant select on public.gyms to authenticated;
grant update (name, timezone, brand_color, logo_path, player_settings) on public.gyms to authenticated;

grant select on public.gym_members to authenticated;
grant select, delete on public.gym_invites to authenticated;

grant select, delete on public.screens to authenticated;
grant update (name, location, default_playlist_id, is_active) on public.screens to authenticated;

grant select, insert, delete on public.media_assets to authenticated;
grant update (original_name) on public.media_assets to authenticated;

grant select, insert, update, delete on public.contents to authenticated;
grant select, insert, update, delete on public.playlists to authenticated;
grant select, insert, update, delete on public.playlist_items to authenticated;
grant select, insert, update, delete on public.schedules to authenticated;
grant select on public.play_logs to authenticated;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.gyms enable row level security;
alter table public.gym_members enable row level security;
alter table public.gym_invites enable row level security;
alter table public.screens enable row level security;
alter table public.media_assets enable row level security;
alter table public.contents enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_items enable row level security;
alter table public.schedules enable row level security;
alter table public.play_logs enable row level security;
alter table private.screen_credentials enable row level security;
alter table private.pairing_requests enable row level security;

-- Perfis
create policy profiles_select on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or (select private.is_super_admin())
    or private.shares_gym_with(id)
  );

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- Academias
create policy gyms_select on public.gyms
  for select to authenticated
  using (
    (select private.is_super_admin())
    or id in (select private.my_gym_ids('editor'))
  );

create policy gyms_update on public.gyms
  for update to authenticated
  using (
    (select private.is_super_admin())
    or id in (select private.my_gym_ids('admin'))
  )
  with check (
    (select private.is_super_admin())
    or id in (select private.my_gym_ids('admin'))
  );

-- Membros (escrita somente via funções com regras de negócio)
create policy gym_members_select on public.gym_members
  for select to authenticated
  using (
    (select private.is_super_admin())
    or gym_id in (select private.my_gym_ids('editor'))
  );

-- Convites
create policy gym_invites_select on public.gym_invites
  for select to authenticated
  using (
    (select private.is_super_admin())
    or gym_id in (select private.my_gym_ids('admin'))
  );

create policy gym_invites_delete on public.gym_invites
  for delete to authenticated
  using (
    (select private.is_super_admin())
    or gym_id in (select private.my_gym_ids('admin'))
  );

-- Televisores: leitura para a equipe; gestão para admin+
create policy screens_select on public.screens
  for select to authenticated
  using (
    (select private.is_super_admin())
    or gym_id in (select private.my_gym_ids('editor'))
  );

create policy screens_update on public.screens
  for update to authenticated
  using (
    (select private.is_super_admin())
    or gym_id in (select private.my_gym_ids('admin'))
  )
  with check (
    (select private.is_super_admin())
    or gym_id in (select private.my_gym_ids('admin'))
  );

create policy screens_delete on public.screens
  for delete to authenticated
  using (
    (select private.is_super_admin())
    or gym_id in (select private.my_gym_ids('admin'))
  );

-- Mídia, conteúdos, playlists e itens: editor+
do $$
declare
  t text;
begin
  foreach t in array array['media_assets', 'contents', 'playlists', 'playlist_items'] loop
    execute format($f$
      create policy %1$s_select on public.%1$s
        for select to authenticated
        using (
          (select private.is_super_admin())
          or gym_id in (select private.my_gym_ids('editor'))
        );
      create policy %1$s_insert on public.%1$s
        for insert to authenticated
        with check (
          (select private.is_super_admin())
          or gym_id in (select private.my_gym_ids('editor'))
        );
      create policy %1$s_update on public.%1$s
        for update to authenticated
        using (
          (select private.is_super_admin())
          or gym_id in (select private.my_gym_ids('editor'))
        )
        with check (
          (select private.is_super_admin())
          or gym_id in (select private.my_gym_ids('editor'))
        );
      create policy %1$s_delete on public.%1$s
        for delete to authenticated
        using (
          (select private.is_super_admin())
          or gym_id in (select private.my_gym_ids('editor'))
        );
    $f$, t);
  end loop;
end;
$$;

-- Programação: leitura para a equipe; escrita para admin+
create policy schedules_select on public.schedules
  for select to authenticated
  using (
    (select private.is_super_admin())
    or gym_id in (select private.my_gym_ids('editor'))
  );

create policy schedules_insert on public.schedules
  for insert to authenticated
  with check (
    (select private.is_super_admin())
    or gym_id in (select private.my_gym_ids('admin'))
  );

create policy schedules_update on public.schedules
  for update to authenticated
  using (
    (select private.is_super_admin())
    or gym_id in (select private.my_gym_ids('admin'))
  )
  with check (
    (select private.is_super_admin())
    or gym_id in (select private.my_gym_ids('admin'))
  );

create policy schedules_delete on public.schedules
  for delete to authenticated
  using (
    (select private.is_super_admin())
    or gym_id in (select private.my_gym_ids('admin'))
  );

-- Exibições: somente leitura (gravação via player_log_plays)
create policy play_logs_select on public.play_logs
  for select to authenticated
  using (
    (select private.is_super_admin())
    or gym_id in (select private.my_gym_ids('editor'))
  );

-- screen_credentials e pairing_requests: RLS ligado e nenhuma política.
-- Acesso apenas por funções security definer.
