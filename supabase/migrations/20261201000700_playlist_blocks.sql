-- =============================================================================
-- GymScreen — Roteiro em blocos com rodízio
--
-- Cada item de playlist passa a ser um BLOCO da sequência ("01 Vídeo
-- motivacional, YouTube, 10 s"). Um bloco tem um ou mais conteúdos; a cada
-- volta da playlist a TV mostra o próximo conteúdo de cada bloco. Uma
-- playlist comum é só um roteiro em que cada bloco tem um conteúdo.
--
-- O ponteiro do rodízio fica na TV (como a programação), então o rodízio
-- continua funcionando sem internet.
--
-- Também adiciona QR Code e crédito ("@perfil") opcionais aos conteúdos.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Conteúdos: QR Code, crédito e início do YouTube opcionais
-- -----------------------------------------------------------------------------
create or replace function private.content_extras_are_valid(p_data jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select
    (
      coalesce(jsonb_typeof(p_data -> 'qr_url'), 'null') = 'null'
      or (
        jsonb_typeof(p_data -> 'qr_url') = 'string'
        and (p_data ->> 'qr_url') ~* '^https?://[^[:space:]]+$'
        and char_length(p_data ->> 'qr_url') <= 2048
      )
    )
    and char_length(coalesce(p_data ->> 'qr_label', '')) <= 60
    and char_length(coalesce(p_data ->> 'credit', '')) <= 60
    and (
      coalesce(jsonb_typeof(p_data -> 'start_seconds'), 'null') = 'null'
      or (
        jsonb_typeof(p_data -> 'start_seconds') = 'number'
        and (p_data ->> 'start_seconds')::numeric between 0 and 86400
      )
    );
$$;

create or replace function private.content_data_is_valid(p_type text, p_data jsonb, p_media_id uuid)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select private.content_extras_are_valid(p_data) and case p_type
    when 'image' then p_media_id is not null
    when 'video' then p_media_id is not null
    when 'youtube' then coalesce(p_data ->> 'video_id', '') ~ '^[A-Za-z0-9_-]{11}$'
    when 'announcement' then
      char_length(coalesce(p_data ->> 'headline', '')) between 1 and 140
      and char_length(coalesce(p_data ->> 'body', '')) <= 600
    when 'promotion' then
      char_length(coalesce(p_data ->> 'headline', '')) between 1 and 140
      and char_length(coalesce(p_data ->> 'body', '')) <= 600
      and char_length(coalesce(p_data ->> 'highlight', '')) <= 40
    when 'quote' then
      char_length(coalesce(p_data ->> 'text', '')) between 1 and 280
      and char_length(coalesce(p_data ->> 'author', '')) <= 80
    when 'qrcode' then
      coalesce(p_data ->> 'url', '') ~* '^https?://[^[:space:]]+$'
      and char_length(p_data ->> 'url') <= 2048
      and char_length(coalesce(p_data ->> 'headline', '')) <= 140
    else false
  end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Itens de playlist viram blocos
-- -----------------------------------------------------------------------------
alter table public.playlist_items
  add column title text check (title is null or char_length(btrim(title)) between 1 and 80),
  add column purpose text check (purpose is null or char_length(purpose) <= 160),
  add column source text not null default 'mixed'
    check (source in ('youtube', 'instagram', 'announcement', 'ad', 'media', 'mixed')),
  add column source_handle text check (source_handle is null or source_handle ~ '^@?[A-Za-z0-9._]{1,30}$'),
  add column rotation text not null default 'sequential' check (rotation in ('sequential', 'shuffle')),
  add column resume boolean not null default false,
  add constraint playlist_items_id_gym_id_key unique (id, gym_id);

comment on column public.playlist_items.title is 'Nome do bloco no roteiro. Vazio: o painel mostra o nome do conteúdo.';
comment on column public.playlist_items.source is 'Fonte sugerida do bloco (guia o painel). Não restringe o tipo de conteúdo.';
comment on column public.playlist_items.rotation is 'sequential: um conteúdo por volta, em ordem. shuffle: sorteia, sem repetir o anterior.';
comment on column public.playlist_items.resume is 'Vídeos continuam de onde pararam na volta anterior.';

-- Conteúdos de cada bloco
create table public.playlist_item_contents (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  item_id uuid not null,
  content_id uuid not null,
  position integer not null default 0 check (position >= 0),
  is_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (item_id, content_id),
  foreign key (item_id, gym_id) references public.playlist_items (id, gym_id) on delete cascade,
  foreign key (content_id, gym_id) references public.contents (id, gym_id) on delete cascade
);

create index playlist_item_contents_item_idx on public.playlist_item_contents (item_id, position);
create index playlist_item_contents_content_idx on public.playlist_item_contents (content_id);
create index playlist_item_contents_gym_idx on public.playlist_item_contents (gym_id);

-- Dados existentes: cada item vira um bloco com o seu único conteúdo.
insert into public.playlist_item_contents (gym_id, item_id, content_id, position, created_at)
select gym_id, id, content_id, 0, created_at
from public.playlist_items;

alter table public.playlist_items drop column content_id;

create trigger playlist_item_contents_prevent_gym_change
  before update of gym_id on public.playlist_item_contents
  for each row execute function private.prevent_gym_change();

-- -----------------------------------------------------------------------------
-- 3. Acesso: igual aos itens de playlist (editor+). Um vínculo não troca de
--    bloco nem de conteúdo; só posição e ligado/desligado mudam.
-- -----------------------------------------------------------------------------
grant select, insert, delete on public.playlist_item_contents to authenticated;
grant update (position, is_enabled) on public.playlist_item_contents to authenticated;

alter table public.playlist_item_contents enable row level security;

create policy playlist_item_contents_select on public.playlist_item_contents
  for select to authenticated
  using ((select private.is_super_admin()) or gym_id in (select private.my_gym_ids('editor')));

create policy playlist_item_contents_insert on public.playlist_item_contents
  for insert to authenticated
  with check ((select private.is_super_admin()) or gym_id in (select private.my_gym_ids('editor')));

create policy playlist_item_contents_update on public.playlist_item_contents
  for update to authenticated
  using ((select private.is_super_admin()) or gym_id in (select private.my_gym_ids('editor')))
  with check ((select private.is_super_admin()) or gym_id in (select private.my_gym_ids('editor')));

create policy playlist_item_contents_delete on public.playlist_item_contents
  for delete to authenticated
  using ((select private.is_super_admin()) or gym_id in (select private.my_gym_ids('editor')));

-- -----------------------------------------------------------------------------
-- 4. Mudanças avisam as TVs (mesmo mecanismo da migration 0004)
-- -----------------------------------------------------------------------------
create trigger playlist_item_contents_bump_ins after insert on public.playlist_item_contents
  referencing new table as new_rows
  for each statement execute function private.bump_from_new_rows();
create trigger playlist_item_contents_bump_upd after update on public.playlist_item_contents
  referencing new table as new_rows
  for each statement execute function private.bump_from_new_rows();
create trigger playlist_item_contents_bump_del after delete on public.playlist_item_contents
  referencing old table as old_rows
  for each statement execute function private.bump_from_old_rows();

-- -----------------------------------------------------------------------------
-- 5. Funções do painel (security invoker: RLS se aplica)
-- -----------------------------------------------------------------------------

-- Cria um roteiro com seus blocos numa transação só (modelo pronto).
create or replace function public.create_playlist_with_blocks(p_gym_id uuid, p_name text, p_blocks jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_playlist uuid;
  v_block jsonb;
  v_position integer := 0;
begin
  if jsonb_typeof(p_blocks) is distinct from 'array' or jsonb_array_length(p_blocks) > 60 then
    raise exception 'invalid_blocks' using errcode = '22023';
  end if;

  insert into public.playlists (gym_id, name)
  values (p_gym_id, btrim(p_name))
  returning id into v_playlist;

  for v_block in select value from jsonb_array_elements(p_blocks) loop
    insert into public.playlist_items (
      gym_id, playlist_id, position, title, purpose, source, source_handle,
      duration_seconds, rotation, resume
    ) values (
      p_gym_id,
      v_playlist,
      v_position,
      nullif(btrim(v_block ->> 'title'), ''),
      nullif(btrim(v_block ->> 'purpose'), ''),
      coalesce(v_block ->> 'source', 'mixed'),
      nullif(btrim(v_block ->> 'source_handle'), ''),
      (v_block ->> 'duration_seconds')::integer,
      coalesce(v_block ->> 'rotation', 'sequential'),
      coalesce((v_block ->> 'resume')::boolean, false)
    );
    v_position := v_position + 1;
  end loop;

  return v_playlist;
end;
$$;

-- Cria um conteúdo já dentro de um bloco (adição rápida no roteiro).
create or replace function public.create_block_content(p_item_id uuid, p_content jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_block public.playlist_items;
  v_content uuid;
begin
  select * into v_block from public.playlist_items where id = p_item_id;
  if v_block.id is null then
    raise exception 'block_not_found' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_content) is distinct from 'object' then
    raise exception 'invalid_content' using errcode = '22023';
  end if;

  insert into public.contents (
    gym_id, type, title, data, media_id, duration_seconds, play_full, is_active, starts_at, ends_at
  ) values (
    v_block.gym_id,
    p_content ->> 'type',
    p_content ->> 'title',
    coalesce(p_content -> 'data', '{}'::jsonb),
    nullif(p_content ->> 'media_id', '')::uuid,
    coalesce((p_content ->> 'duration_seconds')::integer, v_block.duration_seconds, 15),
    coalesce((p_content ->> 'play_full')::boolean, false),
    coalesce((p_content ->> 'is_active')::boolean, true),
    nullif(p_content ->> 'starts_at', '')::timestamptz,
    nullif(p_content ->> 'ends_at', '')::timestamptz
  )
  returning id into v_content;

  insert into public.playlist_item_contents (gym_id, item_id, content_id, position)
  values (
    v_block.gym_id,
    v_block.id,
    v_content,
    coalesce((select max(position) + 1 from public.playlist_item_contents where item_id = v_block.id), 0)
  );

  return v_content;
end;
$$;

-- Reordena os conteúdos de um bloco atomicamente.
create or replace function public.reorder_block_contents(p_item_id uuid, p_link_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_expected integer;
begin
  select count(*) into v_expected
  from public.playlist_item_contents
  where item_id = p_item_id;

  if v_expected <> coalesce(cardinality(p_link_ids), 0)
     or v_expected <> (select count(distinct x) from unnest(p_link_ids) as x) then
    raise exception 'reorder_mismatch' using errcode = 'P0001';
  end if;

  update public.playlist_item_contents pic
  set position = o.ord - 1
  from unnest(p_link_ids) with ordinality as o(id, ord)
  where pic.id = o.id
    and pic.item_id = p_item_id
    and pic.position is distinct from (o.ord - 1)::integer;
end;
$$;

revoke execute on function public.create_playlist_with_blocks(uuid, text, jsonb) from public, anon;
revoke execute on function public.create_block_content(uuid, jsonb) from public, anon;
revoke execute on function public.reorder_block_contents(uuid, uuid[]) from public, anon;
grant execute on function public.create_playlist_with_blocks(uuid, text, jsonb) to authenticated;
grant execute on function public.create_block_content(uuid, jsonb) to authenticated;
grant execute on function public.reorder_block_contents(uuid, uuid[]) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Manifesto do player com blocos
--
-- Cada item traz "contents" (todos os conteúdos válidos do bloco, em ordem) e
-- "content" (o primeiro), para TVs com a versão anterior do app continuarem
-- tocando até recarregar. Blocos sem conteúdo válido não vão para a TV.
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
  blocks as (
    select
      pi.playlist_id,
      pi.position,
      pi.id,
      jsonb_build_object(
        'id', pi.id,
        'position', pi.position,
        'duration_seconds', pi.duration_seconds,
        'title', pi.title,
        'source', pi.source,
        'source_handle', pi.source_handle,
        'rotation', pi.rotation,
        'resume', pi.resume,
        'contents', pool.contents,
        'content', pool.contents -> 0
      ) as item
    from public.playlist_items pi
    cross join lateral (
      select jsonb_agg(
        jsonb_build_object(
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
        order by pic.position, pic.created_at, pic.id
      ) as contents
      from public.playlist_item_contents pic
      join public.contents c on c.id = pic.content_id
      left join public.media_assets m on m.id = c.media_id
      where pic.item_id = pi.id
        and pic.is_enabled
        and c.is_active
        and (c.ends_at is null or c.ends_at > now())
    ) pool
    where pi.playlist_id in (select id from playlist_ids)
      and pi.is_enabled
      and pool.contents is not null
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
          select jsonb_agg(b.item order by b.position, b.id)
          from blocks b
          where b.playlist_id = p.id
        ), '[]'::jsonb)
      ))
      from public.playlists p
      where p.id in (select id from playlist_ids)
    ), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- O formato do manifesto mudou: avisa todas as TVs para buscar de novo.
do $$
begin
  perform private.bump_gym_versions(array(select id from public.gyms));
end;
$$;
