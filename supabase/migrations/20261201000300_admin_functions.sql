-- =============================================================================
-- GymScreen — 0003: funções do painel (regras de negócio no banco)
--
-- Convenção de erros: raise exception '<codigo_curto>' com errcode P0001
-- (regra de negócio) ou 42501 (sem permissão). O front-end traduz os códigos.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Cadastro de academia (onboarding)
-- -----------------------------------------------------------------------------
create or replace function public.create_gym(
  p_name text,
  p_timezone text default 'America/Sao_Paulo'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_slug text;
  v_gym_id uuid;
  v_owned integer;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  if char_length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;

  select count(*) into v_owned
  from public.gym_members
  where user_id = v_uid and role = 'owner';

  if v_owned >= 5 and not private.is_super_admin() then
    raise exception 'gym_limit_reached' using errcode = 'P0001';
  end if;

  v_slug := private.slugify(p_name);
  if char_length(v_slug) < 3 then
    v_slug := 'academia';
  end if;
  if exists (select 1 from public.gyms where slug = v_slug) then
    v_slug := left(v_slug, 50) || '-' || encode(extensions.gen_random_bytes(3), 'hex');
  end if;

  insert into public.gyms (name, slug, timezone, created_by)
  values (btrim(p_name), v_slug, coalesce(nullif(p_timezone, ''), 'America/Sao_Paulo'), v_uid)
  returning id into v_gym_id;

  insert into public.gym_members (gym_id, user_id, role)
  values (v_gym_id, v_uid, 'owner');

  insert into public.playlists (gym_id, name, description, created_by)
  values (v_gym_id, 'Programação principal', 'Playlist padrão das TVs', v_uid);

  return v_gym_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Equipe: convites e papéis
-- -----------------------------------------------------------------------------
create or replace function public.create_gym_invite(
  p_gym_id uuid,
  p_email text,
  p_role public.member_role default 'editor'
)
returns public.gym_invites
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_invite public.gym_invites;
begin
  if not private.has_gym_role(p_gym_id, 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if p_role = 'owner' then
    raise exception 'invalid_role' using errcode = 'P0001';
  end if;

  if exists (
    select 1
    from public.gym_members gm
    join public.profiles p on p.id = gm.user_id
    where gm.gym_id = p_gym_id and lower(p.email) = v_email
  ) then
    raise exception 'already_member' using errcode = 'P0001';
  end if;

  delete from public.gym_invites
  where gym_id = p_gym_id and lower(email) = v_email and accepted_at is null;

  insert into public.gym_invites (gym_id, email, role, invited_by)
  values (p_gym_id, v_email, p_role, auth.uid())
  returning * into v_invite;

  return v_invite;
end;
$$;

-- Usado pela página pública do convite (antes do login).
create or replace function public.get_invite_info(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when i.id is null then jsonb_build_object('status', 'not_found')
    when i.accepted_at is not null then jsonb_build_object('status', 'accepted')
    when i.expires_at < now() then jsonb_build_object('status', 'expired')
    else jsonb_build_object(
      'status', 'valid',
      'gym_name', g.name,
      'role', i.role,
      'email', i.email
    )
  end
  from (select 1) as dummy
  left join public.gym_invites i on i.token = p_token
  left join public.gyms g on g.id = i.gym_id;
$$;

create or replace function public.accept_gym_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_invite public.gym_invites;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  select * into v_invite
  from public.gym_invites
  where token = p_token
  for update;

  if v_invite.id is null then
    raise exception 'invite_not_found' using errcode = 'P0001';
  end if;
  if v_invite.accepted_at is not null then
    raise exception 'invite_already_used' using errcode = 'P0001';
  end if;
  if v_invite.expires_at < now() then
    raise exception 'invite_expired' using errcode = 'P0001';
  end if;
  if lower(v_invite.email) <> v_email then
    raise exception 'invite_email_mismatch' using errcode = 'P0001';
  end if;

  insert into public.gym_members (gym_id, user_id, role)
  values (v_invite.gym_id, v_uid, v_invite.role)
  on conflict (gym_id, user_id) do update
    set role = greatest(public.gym_members.role, excluded.role);

  update public.gym_invites
  set accepted_at = now(), accepted_by = v_uid
  where id = v_invite.id;

  return v_invite.gym_id;
end;
$$;

create or replace function public.update_member_role(
  p_gym_id uuid,
  p_user_id uuid,
  p_role public.member_role
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller public.member_role;
  v_target public.member_role;
  v_owners integer;
begin
  select role into v_caller from public.gym_members
  where gym_id = p_gym_id and user_id = auth.uid();

  if private.is_super_admin() then
    v_caller := 'owner';
  end if;

  if v_caller is null or v_caller < 'admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select role into v_target from public.gym_members
  where gym_id = p_gym_id and user_id = p_user_id
  for update;

  if v_target is null then
    raise exception 'member_not_found' using errcode = 'P0001';
  end if;

  -- Só o proprietário mexe em administradores/proprietários ou promove a admin+.
  if (v_target >= 'admin' or p_role >= 'admin') and v_caller <> 'owner' then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  if v_target = 'owner' and p_role <> 'owner' then
    select count(*) into v_owners from public.gym_members
    where gym_id = p_gym_id and role = 'owner';
    if v_owners <= 1 then
      raise exception 'last_owner' using errcode = 'P0001';
    end if;
  end if;

  update public.gym_members
  set role = p_role
  where gym_id = p_gym_id and user_id = p_user_id;
end;
$$;

create or replace function public.remove_member(p_gym_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_caller public.member_role;
  v_target public.member_role;
  v_owners integer;
  v_is_self boolean := p_user_id = auth.uid();
begin
  select role into v_caller from public.gym_members
  where gym_id = p_gym_id and user_id = auth.uid();

  if private.is_super_admin() then
    v_caller := 'owner';
  end if;

  select role into v_target from public.gym_members
  where gym_id = p_gym_id and user_id = p_user_id
  for update;

  if v_target is null then
    raise exception 'member_not_found' using errcode = 'P0001';
  end if;

  if not v_is_self then
    if v_caller is null or v_caller < 'admin' then
      raise exception 'forbidden' using errcode = '42501';
    end if;
    if v_target >= 'admin' and v_caller <> 'owner' then
      raise exception 'forbidden' using errcode = '42501';
    end if;
  end if;

  if v_target = 'owner' then
    select count(*) into v_owners from public.gym_members
    where gym_id = p_gym_id and role = 'owner';
    if v_owners <= 1 then
      raise exception 'last_owner' using errcode = 'P0001';
    end if;
  end if;

  delete from public.gym_members
  where gym_id = p_gym_id and user_id = p_user_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Televisores: pareamento e comandos remotos
-- -----------------------------------------------------------------------------
create or replace function public.pair_screen(
  p_gym_id uuid,
  p_code text,
  p_name text,
  p_location text default null,
  p_default_playlist_id uuid default null,
  p_replace_screen_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request private.pairing_requests;
  v_gym public.gyms;
  v_screen_id uuid;
  v_count integer;
  v_code text := upper(btrim(coalesce(p_code, '')));
begin
  if not private.has_gym_role(p_gym_id, 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_gym from public.gyms where id = p_gym_id for update;

  select * into v_request
  from private.pairing_requests
  where code = v_code
  for update;

  if v_request.id is null or v_request.expires_at < now() then
    raise exception 'pairing_code_invalid' using errcode = 'P0001';
  end if;
  if v_request.screen_id is not null then
    raise exception 'pairing_code_used' using errcode = 'P0001';
  end if;

  if p_replace_screen_id is not null then
    -- Troca de aparelho: mantém nome, programação e histórico da TV.
    select id into v_screen_id from public.screens
    where id = p_replace_screen_id and gym_id = p_gym_id;
    if v_screen_id is null then
      raise exception 'screen_not_found' using errcode = 'P0001';
    end if;
    update public.screens
    set paired_at = now(), last_seen_at = null, player_status = '{}'::jsonb
    where id = v_screen_id;
  else
    select count(*) into v_count from public.screens where gym_id = p_gym_id;
    if v_count >= v_gym.max_screens then
      raise exception 'screen_limit_reached' using errcode = 'P0001';
    end if;

    if char_length(btrim(coalesce(p_name, ''))) = 0 then
      raise exception 'invalid_name' using errcode = 'P0001';
    end if;

    insert into public.screens (gym_id, name, location, default_playlist_id, created_by)
    values (
      p_gym_id,
      btrim(p_name),
      nullif(btrim(coalesce(p_location, '')), ''),
      coalesce(
        p_default_playlist_id,
        (select id from public.playlists where gym_id = p_gym_id order by created_at limit 1)
      ),
      auth.uid()
    )
    returning id into v_screen_id;
  end if;

  insert into private.screen_credentials (screen_id, secret_hash)
  values (v_screen_id, v_request.secret_hash)
  on conflict (screen_id) do update
    set secret_hash = excluded.secret_hash, rotated_at = now();

  update private.pairing_requests
  set screen_id = v_screen_id, paired_at = now()
  where id = v_request.id;

  return v_screen_id;
end;
$$;

create or replace function public.send_screen_command(p_screen_id uuid, p_command text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_gym_id uuid;
begin
  if p_command not in ('reload', 'identify') then
    raise exception 'invalid_command' using errcode = 'P0001';
  end if;

  select gym_id into v_gym_id from public.screens where id = p_screen_id;
  if v_gym_id is null or not private.has_gym_role(v_gym_id, 'editor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  update public.screens
  set pending_command = p_command, pending_command_at = now()
  where id = p_screen_id;

  perform private.broadcast(
    'screen:' || p_screen_id::text,
    'command',
    jsonb_build_object('command', p_command)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Playlists: reordenação atômica (security invoker → RLS se aplica)
-- -----------------------------------------------------------------------------
create or replace function public.reorder_playlist_items(p_playlist_id uuid, p_item_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_expected integer;
begin
  select count(*) into v_expected
  from public.playlist_items
  where playlist_id = p_playlist_id;

  if v_expected <> coalesce(cardinality(p_item_ids), 0)
     or v_expected <> (select count(distinct x) from unnest(p_item_ids) as x) then
    raise exception 'reorder_mismatch' using errcode = 'P0001';
  end if;

  update public.playlist_items pi
  set position = o.ord - 1
  from unnest(p_item_ids) with ordinality as o(id, ord)
  where pi.id = o.id
    and pi.playlist_id = p_playlist_id
    and pi.position is distinct from (o.ord - 1)::integer;
end;
$$;

-- -----------------------------------------------------------------------------
-- Dashboard
-- -----------------------------------------------------------------------------
create or replace function public.gym_dashboard_stats(p_gym_id uuid, p_days integer default 7)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_today date;
  v_from date;
  v_result jsonb;
begin
  if not private.has_gym_role(p_gym_id, 'editor') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  p_days := least(greatest(coalesce(p_days, 7), 1), 90);

  select timezone into v_tz from public.gyms where id = p_gym_id;
  v_today := (now() at time zone v_tz)::date;
  v_from := v_today - (p_days - 1);

  with logs as (
    select
      (l.started_at at time zone v_tz)::date as day,
      l.duration_ms,
      l.content_id,
      l.content_title,
      l.content_type
    from public.play_logs l
    where l.gym_id = p_gym_id
      and l.started_at >= (v_from::timestamp at time zone v_tz)
  ),
  days as (
    select d::date as day
    from generate_series(v_from, v_today, interval '1 day') as d
  ),
  per_day as (
    select
      days.day,
      count(logs.day) as plays,
      coalesce(sum(logs.duration_ms), 0) / 1000 as seconds
    from days
    left join logs on logs.day = days.day
    group by days.day
  ),
  top as (
    select content_id, max(content_title) as title, max(content_type) as type, count(*) as plays
    from logs
    where content_id is not null
    group by content_id
    order by count(*) desc
    limit 5
  )
  select jsonb_build_object(
    'timezone', v_tz,
    'plays_today', coalesce((select plays from per_day where day = v_today), 0),
    'seconds_today', coalesce((select seconds from per_day where day = v_today), 0),
    'by_day', coalesce(
      (select jsonb_agg(jsonb_build_object('day', day, 'plays', plays, 'seconds', seconds) order by day) from per_day),
      '[]'::jsonb
    ),
    'top_contents', coalesce(
      (select jsonb_agg(jsonb_build_object('content_id', content_id, 'title', title, 'type', type, 'plays', plays) order by plays desc) from top),
      '[]'::jsonb
    )
  ) into v_result;

  return v_result;
end;
$$;

-- -----------------------------------------------------------------------------
-- Super administrador (operação da plataforma)
-- -----------------------------------------------------------------------------
create or replace function public.admin_list_gyms()
returns table (
  id uuid,
  name text,
  slug text,
  plan text,
  max_screens integer,
  trial_ends_at timestamptz,
  created_at timestamptz,
  owner_email text,
  screens_count bigint,
  screens_online bigint,
  contents_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  return query
  select
    g.id, g.name, g.slug, g.plan, g.max_screens, g.trial_ends_at, g.created_at,
    (select p.email from public.gym_members gm join public.profiles p on p.id = gm.user_id
      where gm.gym_id = g.id and gm.role = 'owner' order by gm.created_at limit 1),
    (select count(*) from public.screens s where s.gym_id = g.id),
    (select count(*) from public.screens s where s.gym_id = g.id and s.last_seen_at > now() - interval '90 seconds'),
    (select count(*) from public.contents c where c.gym_id = g.id)
  from public.gyms g
  order by g.created_at desc;
end;
$$;

create or replace function public.admin_update_gym_plan(
  p_gym_id uuid,
  p_plan text,
  p_max_screens integer,
  p_trial_ends_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_super_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  update public.gyms
  set plan = p_plan, max_screens = p_max_screens, trial_ends_at = p_trial_ends_at
  where id = p_gym_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Permissões de execução
-- -----------------------------------------------------------------------------
revoke execute on function public.create_gym(text, text) from public, anon;
revoke execute on function public.create_gym_invite(uuid, text, public.member_role) from public, anon;
revoke execute on function public.accept_gym_invite(text) from public, anon;
revoke execute on function public.update_member_role(uuid, uuid, public.member_role) from public, anon;
revoke execute on function public.remove_member(uuid, uuid) from public, anon;
revoke execute on function public.pair_screen(uuid, text, text, text, uuid, uuid) from public, anon;
revoke execute on function public.send_screen_command(uuid, text) from public, anon;
revoke execute on function public.reorder_playlist_items(uuid, uuid[]) from public, anon;
revoke execute on function public.gym_dashboard_stats(uuid, integer) from public, anon;
revoke execute on function public.admin_list_gyms() from public, anon;
revoke execute on function public.admin_update_gym_plan(uuid, text, integer, timestamptz) from public, anon;

grant execute on function public.create_gym(text, text) to authenticated;
grant execute on function public.create_gym_invite(uuid, text, public.member_role) to authenticated;
grant execute on function public.accept_gym_invite(text) to authenticated;
grant execute on function public.update_member_role(uuid, uuid, public.member_role) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.pair_screen(uuid, text, text, text, uuid, uuid) to authenticated;
grant execute on function public.send_screen_command(uuid, text) to authenticated;
grant execute on function public.reorder_playlist_items(uuid, uuid[]) to authenticated;
grant execute on function public.gym_dashboard_stats(uuid, integer) to authenticated;
grant execute on function public.admin_list_gyms() to authenticated;
grant execute on function public.admin_update_gym_plan(uuid, text, integer, timestamptz) to authenticated;

grant execute on function public.get_invite_info(text) to anon, authenticated;
