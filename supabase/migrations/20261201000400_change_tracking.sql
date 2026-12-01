-- =============================================================================
-- GymScreen — 0004: rastreamento de mudanças e avisos em tempo real
--
-- Qualquer mudança que altere o que as TVs exibem incrementa
-- gyms.content_version e envia um broadcast "content_changed" no tópico
-- "gym:<id>" do Supabase Realtime. A TV recebe o aviso e baixa o manifesto.
-- Se o Realtime falhar, o heartbeat (a cada 30 s) devolve a versão atual e
-- a TV percebe a diferença do mesmo jeito.
--
-- O payload do broadcast não carrega dados da academia, só o número da versão.
-- =============================================================================

create or replace function private.broadcast(p_topic text, p_event text, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- realtime.send(payload, event, topic, private)
  perform realtime.send(p_payload, p_event, p_topic, false);
exception
  when others then
    -- Nunca deixar uma falha de notificação desfazer a gravação do usuário.
    raise log 'gymscreen: broadcast em % falhou: %', p_topic, sqlerrm;
end;
$$;

create or replace function private.bump_gym_versions(p_gym_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    update public.gyms
    set content_version = content_version + 1
    where id = any (p_gym_ids)
    returning id, content_version
  loop
    perform private.broadcast(
      'gym:' || r.id::text,
      'content_changed',
      jsonb_build_object('version', r.content_version)
    );
  end loop;
end;
$$;

-- Triggers por instrução (statement-level) com tabelas de transição:
-- reordenar 30 itens gera um único incremento, não 30.
create or replace function private.bump_from_new_rows()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.bump_gym_versions(array(select distinct gym_id from new_rows));
  return null;
end;
$$;

create or replace function private.bump_from_old_rows()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.bump_gym_versions(array(select distinct gym_id from old_rows));
  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['contents', 'playlists', 'playlist_items', 'schedules'] loop
    execute format(
      'create trigger %1$s_bump_ins after insert on public.%1$s
         referencing new table as new_rows
         for each statement execute function private.bump_from_new_rows()', t);
    execute format(
      'create trigger %1$s_bump_upd after update on public.%1$s
         referencing new table as new_rows
         for each statement execute function private.bump_from_new_rows()', t);
    execute format(
      'create trigger %1$s_bump_del after delete on public.%1$s
         referencing old table as old_rows
         for each statement execute function private.bump_from_old_rows()', t);
  end loop;
end;
$$;

-- TVs: só o que muda a exibição. O heartbeat (last_seen_at, player_status)
-- atualiza outras colunas e não dispara nada.
create or replace function private.screens_bump_if_relevant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.bump_gym_versions(array(
    select distinct n.gym_id
    from new_rows n
    join old_rows o on o.id = n.id
    where n.default_playlist_id is distinct from o.default_playlist_id
       or n.is_active is distinct from o.is_active
       or n.name is distinct from o.name
  ));
  return null;
end;
$$;

create trigger screens_bump_upd
  after update on public.screens
  referencing new table as new_rows old table as old_rows
  for each statement execute function private.screens_bump_if_relevant();

-- Academia: identidade visual e fuso horário afetam o player.
create or replace function private.gyms_bump_if_relevant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.name is distinct from old.name
     or new.timezone is distinct from old.timezone
     or new.brand_color is distinct from old.brand_color
     or new.logo_path is distinct from old.logo_path
     or new.player_settings is distinct from old.player_settings then
    new.content_version := old.content_version + 1;
    perform private.broadcast(
      'gym:' || new.id::text,
      'content_changed',
      jsonb_build_object('version', new.content_version)
    );
  end if;
  return new;
end;
$$;

create trigger gyms_bump_branding
  before update on public.gyms
  for each row execute function private.gyms_bump_if_relevant();

revoke all on function private.broadcast(text, text, jsonb) from public;
revoke all on function private.bump_gym_versions(uuid[]) from public;
