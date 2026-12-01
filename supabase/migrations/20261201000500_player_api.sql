-- =============================================================================
-- GymScreen — 0005: API do player (TV)
--
-- A TV não tem login. No primeiro uso ela gera um segredo aleatório (>= 32
-- caracteres), guarda localmente e pede um código de pareamento. O banco
-- guarda apenas o SHA-256 do segredo. Depois do pareamento, toda chamada da
-- TV envia o segredo; as funções abaixo localizam a TV pelo hash.
--
-- Todas são security definer e acessíveis ao papel anon. Nenhuma tabela é
-- exposta diretamente ao anon.
-- =============================================================================

create or replace function private.hash_secret(p_secret text)
returns bytea
language sql
immutable
set search_path = ''
as $$
  select extensions.digest(convert_to(p_secret, 'UTF8'), 'sha256');
$$;

create or replace function private.screen_for_secret(p_secret text)
returns public.screens
language sql
stable
security definer
set search_path = ''
as $$
  select s.*
  from private.screen_credentials c
  join public.screens s on s.id = c.screen_id
  where c.secret_hash = private.hash_secret(p_secret)
    and char_length(coalesce(p_secret, '')) between 32 and 128;
$$;

create or replace function private.random_pairing_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  -- 32 símbolos sem I, O, 0 e 1 (evita confusão na leitura pela TV).
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := extensions.gen_random_bytes(6);
  v_code text := '';
begin
  for i in 0..5 loop
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
  end loop;
  return v_code;
end;
$$;

create or replace function private.request_ip()
returns text
language sql
stable
set search_path = ''
as $$
  select nullif(btrim(split_part(
    coalesce(current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for', ''),
    ',', 1
  )), '');
$$;

-- -----------------------------------------------------------------------------
-- 1. Pedido de pareamento (TV ainda sem dono)
-- -----------------------------------------------------------------------------
create or replace function public.player_request_pairing(
  p_device_secret text,
  p_device_info jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_hash bytea;
  v_ip text := private.request_ip();
  v_existing private.pairing_requests;
  v_code text;
  v_expires timestamptz;
  v_attempt integer := 0;
  v_info jsonb;
begin
  if char_length(coalesce(p_device_secret, '')) not between 32 and 128 then
    return jsonb_build_object('ok', false, 'error', 'invalid_secret');
  end if;

  v_hash := private.hash_secret(p_device_secret);

  -- Já pareada? Então não precisa de código.
  if exists (select 1 from private.screen_credentials where secret_hash = v_hash) then
    return jsonb_build_object('ok', true, 'status', 'paired');
  end if;

  -- Limpeza oportunista de pedidos velhos.
  delete from private.pairing_requests where expires_at < now() - interval '1 day';

  select * into v_existing from private.pairing_requests where secret_hash = v_hash;
  if v_existing.id is not null and v_existing.expires_at > now() + interval '1 minute' then
    return jsonb_build_object(
      'ok', true, 'status', 'pending',
      'code', v_existing.code, 'expires_at', v_existing.expires_at
    );
  end if;
  if v_existing.id is not null then
    delete from private.pairing_requests where id = v_existing.id;
  end if;

  -- Limites contra abuso (por IP quando disponível, e global).
  if v_ip is not null and (
    select count(*) from private.pairing_requests
    where client_ip = v_ip and created_at > now() - interval '10 minutes'
  ) >= 20 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  if (select count(*) from private.pairing_requests where expires_at > now()) >= 10000 then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;

  v_info := case when jsonb_typeof(p_device_info) = 'object' and pg_column_size(p_device_info) <= 2048
                 then p_device_info else '{}'::jsonb end;

  loop
    v_attempt := v_attempt + 1;
    v_code := private.random_pairing_code();
    begin
      insert into private.pairing_requests (code, secret_hash, device_info, client_ip)
      values (v_code, v_hash, v_info, v_ip)
      returning expires_at into v_expires;
      exit;
    exception
      when unique_violation then
        -- Colisão de código (ou de um pedido expirado com o mesmo código).
        delete from private.pairing_requests where code = v_code and expires_at < now();
        if v_attempt >= 8 then
          raise;
        end if;
    end;
  end loop;

  return jsonb_build_object('ok', true, 'status', 'pending', 'code', v_code, 'expires_at', v_expires);
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. A TV consulta se já foi pareada
-- -----------------------------------------------------------------------------
create or replace function public.player_pairing_status(p_device_secret text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_screen public.screens;
  v_request private.pairing_requests;
begin
  v_screen := private.screen_for_secret(p_device_secret);
  if v_screen.id is not null then
    return jsonb_build_object('ok', true, 'status', 'paired', 'screen_id', v_screen.id, 'gym_id', v_screen.gym_id);
  end if;

  select * into v_request
  from private.pairing_requests
  where secret_hash = private.hash_secret(coalesce(p_device_secret, ''));

  if v_request.id is null or v_request.expires_at < now() then
    return jsonb_build_object('ok', true, 'status', 'expired');
  end if;

  return jsonb_build_object('ok', true, 'status', 'pending', 'code', v_request.code, 'expires_at', v_request.expires_at);
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Heartbeat: status da TV + versão do conteúdo + comandos pendentes
-- -----------------------------------------------------------------------------
create or replace function public.player_heartbeat(p_device_secret text, p_status jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_screen public.screens;
  v_version bigint;
  v_command text;
  v_status jsonb;
  s jsonb := case when jsonb_typeof(p_status) = 'object' then p_status else '{}'::jsonb end;
begin
  v_screen := private.screen_for_secret(p_device_secret);
  if v_screen.id is null then
    return jsonb_build_object('ok', false, 'error', 'unpaired');
  end if;

  -- Só campos conhecidos, com tamanho limitado.
  v_status := jsonb_strip_nulls(jsonb_build_object(
    'app_version',    left(s ->> 'app_version', 32),
    'content_id',     case when (s ->> 'content_id') ~ '^[0-9a-f-]{36}$' then s ->> 'content_id' end,
    'content_title',  left(s ->> 'content_title', 160),
    'content_type',   left(s ->> 'content_type', 32),
    'playlist_id',    case when (s ->> 'playlist_id') ~ '^[0-9a-f-]{36}$' then s ->> 'playlist_id' end,
    'playlist_name',  left(s ->> 'playlist_name', 120),
    'resolution',     left(s ->> 'resolution', 32),
    'user_agent',     left(s ->> 'user_agent', 300),
    'offline',        case when s ->> 'offline' in ('true', 'false') then (s ->> 'offline')::boolean end,
    'cached_items',   case when (s ->> 'cached_items') ~ '^[0-9]{1,6}$' then (s ->> 'cached_items')::integer end,
    'uptime_seconds', case when (s ->> 'uptime_seconds') ~ '^[0-9]{1,9}$' then (s ->> 'uptime_seconds')::integer end,
    'manifest_version', case when (s ->> 'manifest_version') ~ '^[0-9]{1,18}$' then (s ->> 'manifest_version')::bigint end
  ));

  v_command := v_screen.pending_command;

  update public.screens
  set last_seen_at = now(),
      player_status = v_status,
      pending_command = null,
      pending_command_at = null
  where id = v_screen.id;

  select content_version into v_version from public.gyms where id = v_screen.gym_id;

  return jsonb_build_object(
    'ok', true,
    'screen_id', v_screen.id,
    'version', v_version,
    'command', v_command,
    'server_time', now()
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Manifesto: tudo o que a TV precisa para tocar (e guardar para offline)
--
-- A TV recebe todas as regras de programação que podem valer para ela e
-- resolve localmente qual playlist toca em cada instante. Assim ela segue a
-- programação mesmo sem internet.
-- -----------------------------------------------------------------------------
create or replace function public.player_get_manifest(p_device_secret text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_screen public.screens;
  v_gym public.gyms;
  v_result jsonb;
begin
  v_screen := private.screen_for_secret(p_device_secret);
  if v_screen.id is null then
    return jsonb_build_object('ok', false, 'error', 'unpaired');
  end if;

  select * into v_gym from public.gyms where id = v_screen.gym_id;

  with sched as (
    select s.*
    from public.schedules s
    where s.gym_id = v_gym.id
      and s.is_active
      and (s.screen_id is null or s.screen_id = v_screen.id)
      and (s.ends_on is null or s.ends_on >= ((now() at time zone v_gym.timezone)::date - 1))
  ),
  playlist_ids as (
    select playlist_id as id from sched
    union
    select v_screen.default_playlist_id where v_screen.default_playlist_id is not null
  ),
  items as (
    select
      pi.playlist_id,
      pi.position,
      jsonb_build_object(
        'id', pi.id,
        'position', pi.position,
        'duration_seconds', pi.duration_seconds,
        'content', jsonb_build_object(
          'id', c.id,
          'type', c.type,
          'title', c.title,
          'data', c.data,
          'duration_seconds', c.duration_seconds,
          'play_full', c.play_full,
          'starts_at', c.starts_at,
          'ends_at', c.ends_at,
          'media', case when m.id is null then null else jsonb_build_object(
            'id', m.id,
            'kind', m.kind,
            'path', m.storage_path,
            'thumbnail_path', m.thumbnail_path,
            'mime_type', m.mime_type,
            'size_bytes', m.size_bytes,
            'width', m.width,
            'height', m.height,
            'duration_seconds', m.duration_seconds
          ) end
        )
      ) as item
    from public.playlist_items pi
    join public.contents c on c.id = pi.content_id
    left join public.media_assets m on m.id = c.media_id
    where pi.playlist_id in (select id from playlist_ids)
      and pi.is_enabled
      and c.is_active
      and (c.ends_at is null or c.ends_at > now())
  )
  select jsonb_build_object(
    'ok', true,
    'version', v_gym.content_version,
    'generated_at', now(),
    'screen', jsonb_build_object(
      'id', v_screen.id,
      'name', v_screen.name,
      'location', v_screen.location,
      'is_active', v_screen.is_active,
      'default_playlist_id', v_screen.default_playlist_id
    ),
    'gym', jsonb_build_object(
      'id', v_gym.id,
      'name', v_gym.name,
      'timezone', v_gym.timezone,
      'brand_color', v_gym.brand_color,
      'logo_path', v_gym.logo_path,
      'player_settings', v_gym.player_settings
    ),
    'schedules', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'playlist_id', s.playlist_id,
        'screen_id', s.screen_id,
        'days_of_week', to_jsonb(s.days_of_week),
        'start_time', to_char(s.start_time, 'HH24:MI'),
        'end_time', to_char(s.end_time, 'HH24:MI'),
        'starts_on', s.starts_on,
        'ends_on', s.ends_on,
        'priority', s.priority,
        'created_at', s.created_at
      ) order by s.priority desc, s.created_at desc)
      from sched s
    ), '[]'::jsonb),
    'playlists', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', p.id,
        'name', p.name,
        'items', coalesce((
          select jsonb_agg(i.item order by i.position, i.item ->> 'id')
          from items i
          where i.playlist_id = p.id
        ), '[]'::jsonb)
      ))
      from public.playlists p
      where p.id in (select id from playlist_ids)
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Registro de exibições (em lote, idempotente por client_event_id)
-- -----------------------------------------------------------------------------
create or replace function public.player_log_plays(p_device_secret text, p_events jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_screen public.screens;
  v_inserted integer;
begin
  v_screen := private.screen_for_secret(p_device_secret);
  if v_screen.id is null then
    return jsonb_build_object('ok', false, 'error', 'unpaired');
  end if;

  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 500 then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;

  begin
    with ev as (
      select *
      from jsonb_to_recordset(p_events) as e(
        id uuid,
        content_id uuid,
        playlist_id uuid,
        started_at timestamptz,
        duration_ms integer,
        completed boolean
      )
      where e.id is not null
        and e.started_at is not null
        and e.started_at between now() - interval '30 days' and now() + interval '1 day'
        and e.duration_ms between 0 and 86400000
    ),
    ins as (
      insert into public.play_logs (
        gym_id, screen_id, content_id, playlist_id, content_type, content_title,
        client_event_id, started_at, duration_ms, completed
      )
      select
        v_screen.gym_id,
        v_screen.id,
        c.id,
        p.id,
        c.type,
        c.title,
        ev.id,
        ev.started_at,
        ev.duration_ms,
        coalesce(ev.completed, true)
      from ev
      left join public.contents c on c.id = ev.content_id and c.gym_id = v_screen.gym_id
      left join public.playlists p on p.id = ev.playlist_id and p.gym_id = v_screen.gym_id
      on conflict (gym_id, client_event_id) do nothing
      returning 1
    )
    select count(*) into v_inserted from ins;
  exception
    when invalid_text_representation or datetime_field_overflow or numeric_value_out_of_range
         or invalid_datetime_format then
      return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end;

  return jsonb_build_object('ok', true, 'inserted', v_inserted);
end;
$$;

-- -----------------------------------------------------------------------------
-- Permissões
-- -----------------------------------------------------------------------------
revoke all on function private.hash_secret(text) from public;
revoke all on function private.screen_for_secret(text) from public;
revoke all on function private.random_pairing_code() from public;
revoke all on function private.request_ip() from public;

revoke execute on function public.player_request_pairing(text, jsonb) from public;
revoke execute on function public.player_pairing_status(text) from public;
revoke execute on function public.player_heartbeat(text, jsonb) from public;
revoke execute on function public.player_get_manifest(text) from public;
revoke execute on function public.player_log_plays(text, jsonb) from public;

grant execute on function public.player_request_pairing(text, jsonb) to anon, authenticated;
grant execute on function public.player_pairing_status(text) to anon, authenticated;
grant execute on function public.player_heartbeat(text, jsonb) to anon, authenticated;
grant execute on function public.player_get_manifest(text) to anon, authenticated;
grant execute on function public.player_log_plays(text, jsonb) to anon, authenticated;
