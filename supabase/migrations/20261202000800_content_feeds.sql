-- =============================================================================
-- GymScreen — Fontes automáticas
--
-- Um bloco do roteiro pode seguir fontes que se atualizam sozinhas:
--   youtube              canal ou playlist do YouTube (feed público, sem chave)
--   instagram_posts      posts e reels do Instagram da academia
--   instagram_stories    stories do Instagram da academia (saem após 24 h)
--   instagram_athletes   posts da academia que citam atletas (@) na legenda
--
-- A sincronização roda na edge function sync-feeds (agendada e pelo botão
-- "Atualizar agora"). Cada item vira um conteúdo comum, ligado ao bloco, com
-- feed_id + external_id para não duplicar. A mídia do Instagram é copiada
-- para o Storage da academia, porque as URLs da Meta expiram.
--
-- O token do Instagram fica em private.integration_tokens, fora da API.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Conteúdos: moldura e dados do post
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
    )
    -- Moldura para mídia vertical de redes sociais.
    and (
      coalesce(jsonb_typeof(p_data -> 'frame'), 'null') = 'null'
      or (p_data ->> 'frame') in ('instagram', 'athlete')
    )
    and char_length(coalesce(p_data ->> 'caption', '')) <= 2200
    and (
      coalesce(jsonb_typeof(p_data -> 'permalink'), 'null') = 'null'
      or (
        (p_data ->> 'permalink') ~* '^https://[^[:space:]]+$'
        and char_length(p_data ->> 'permalink') <= 2048
      )
    )
    and (
      coalesce(jsonb_typeof(p_data -> 'mentions'), 'null') = 'null'
      or (
        jsonb_typeof(p_data -> 'mentions') = 'array'
        and jsonb_array_length(p_data -> 'mentions') <= 20
      )
    );
$$;

-- -----------------------------------------------------------------------------
-- 2. Integração com o Instagram (uma conta por academia)
-- -----------------------------------------------------------------------------
create table public.gym_integrations (
  gym_id uuid not null references public.gyms (id) on delete cascade,
  provider text not null check (provider in ('instagram')),
  status text not null default 'connected' check (status in ('connected', 'error')),
  account_id text not null check (char_length(account_id) <= 64),
  account_username text check (account_username is null or char_length(account_username) <= 64),
  account_name text check (account_name is null or char_length(account_name) <= 200),
  page_name text check (page_name is null or char_length(page_name) <= 200),
  connected_by uuid references public.profiles (id) on delete set null,
  connected_at timestamptz not null default now(),
  last_error text check (last_error is null or char_length(last_error) <= 500),
  updated_at timestamptz not null default now(),
  primary key (gym_id, provider)
);

comment on table public.gym_integrations is 'Contas externas conectadas. O token fica em private.integration_tokens.';

create table private.integration_tokens (
  gym_id uuid not null,
  provider text not null,
  access_token text not null,
  expires_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (gym_id, provider),
  foreign key (gym_id, provider) references public.gym_integrations (gym_id, provider) on delete cascade
);

revoke all on private.integration_tokens from public, anon, authenticated;
alter table private.integration_tokens enable row level security;

alter table public.gym_integrations enable row level security;
grant select on public.gym_integrations to authenticated;

create policy gym_integrations_select on public.gym_integrations
  for select to authenticated
  using ((select private.is_super_admin()) or gym_id in (select private.my_gym_ids('editor')));

-- -----------------------------------------------------------------------------
-- 3. Fontes automáticas dos blocos
-- -----------------------------------------------------------------------------
create or replace function private.feed_config_is_valid(p_kind text, p_config jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_config) = 'object'
    and pg_column_size(p_config) <= 8192
    and case p_kind
      when 'youtube' then
        coalesce(p_config ->> 'playlist_id', '') ~ '^[A-Za-z0-9_-]{10,64}$'
        or coalesce(p_config ->> 'channel_id', '') ~ '^UC[A-Za-z0-9_-]{22}$'
      when 'instagram_athletes' then
        (coalesce(jsonb_typeof(p_config -> 'include'), 'null') = 'null'
          or (jsonb_typeof(p_config -> 'include') = 'array' and jsonb_array_length(p_config -> 'include') <= 200))
        and (coalesce(jsonb_typeof(p_config -> 'exclude'), 'null') = 'null'
          or (jsonb_typeof(p_config -> 'exclude') = 'array' and jsonb_array_length(p_config -> 'exclude') <= 200))
      when 'instagram_posts' then true
      when 'instagram_stories' then true
      else false
    end;
$$;

create table public.block_feeds (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  item_id uuid not null,
  kind text not null check (kind in ('youtube', 'instagram_posts', 'instagram_stories', 'instagram_athletes')),
  config jsonb not null default '{}'::jsonb,
  max_items integer not null default 10 check (max_items between 1 and 50),
  is_enabled boolean not null default true,
  last_synced_at timestamptz,
  last_status text not null default 'pending' check (last_status in ('pending', 'ok', 'error')),
  last_error text check (last_error is null or char_length(last_error) <= 500),
  last_count integer check (last_count is null or last_count >= 0),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, gym_id),
  foreign key (item_id, gym_id) references public.playlist_items (id, gym_id) on delete cascade,
  check (private.feed_config_is_valid(kind, config))
);

create index block_feeds_item_idx on public.block_feeds (item_id);
create index block_feeds_gym_idx on public.block_feeds (gym_id);

create trigger block_feeds_set_created_by before insert on public.block_feeds
  for each row execute function private.set_created_by();
create trigger block_feeds_prevent_gym_change before update of gym_id on public.block_feeds
  for each row execute function private.prevent_gym_change();

alter table public.block_feeds enable row level security;
-- Status e erros são escritos só pela sincronização (service_role).
grant select, delete on public.block_feeds to authenticated;
grant insert (gym_id, item_id, kind, config, max_items, is_enabled) on public.block_feeds to authenticated;
grant update (config, max_items, is_enabled) on public.block_feeds to authenticated;

create policy block_feeds_select on public.block_feeds
  for select to authenticated
  using ((select private.is_super_admin()) or gym_id in (select private.my_gym_ids('editor')));
create policy block_feeds_insert on public.block_feeds
  for insert to authenticated
  with check ((select private.is_super_admin()) or gym_id in (select private.my_gym_ids('editor')));
create policy block_feeds_update on public.block_feeds
  for update to authenticated
  using ((select private.is_super_admin()) or gym_id in (select private.my_gym_ids('editor')))
  with check ((select private.is_super_admin()) or gym_id in (select private.my_gym_ids('editor')));
create policy block_feeds_delete on public.block_feeds
  for delete to authenticated
  using ((select private.is_super_admin()) or gym_id in (select private.my_gym_ids('editor')));

-- Conteúdos e mídias criados por uma fonte
alter table public.contents
  add column feed_id uuid,
  add column external_id text check (external_id is null or char_length(external_id) <= 200),
  add column external_published_at timestamptz,
  add constraint contents_feed_fk foreign key (feed_id, gym_id) references public.block_feeds (id, gym_id) on delete cascade,
  add constraint contents_feed_external_key unique (feed_id, external_id),
  add constraint contents_feed_has_external check (feed_id is null or external_id is not null);

create index contents_feed_idx on public.contents (feed_id) where feed_id is not null;

comment on column public.contents.feed_id is 'Fonte automática que criou o conteúdo. Some junto com a fonte.';

alter table public.media_assets
  add column origin text not null default 'upload' check (origin in ('upload', 'feed'));

comment on column public.media_assets.origin is 'feed: cópia feita pela sincronização; apagada quando nenhum conteúdo usa.';

-- O cliente não escolhe a origem nem cria conteúdo "de fonte".
create or replace function private.protect_feed_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('request.jwt.claims', true), '') <> ''
     and coalesce((current_setting('request.jwt.claims', true))::jsonb ->> 'role', '') = 'authenticated' then
    if tg_table_name = 'contents' then
      if tg_op = 'INSERT' then
        new.feed_id := null;
        new.external_id := null;
        new.external_published_at := null;
      else
        new.feed_id := old.feed_id;
        new.external_id := old.external_id;
        new.external_published_at := old.external_published_at;
      end if;
    elsif tg_table_name = 'media_assets' then
      new.origin := case when tg_op = 'INSERT' then 'upload' else old.origin end;
    end if;
  end if;
  return new;
end;
$$;

create trigger contents_protect_feed_columns before insert or update on public.contents
  for each row execute function private.protect_feed_columns();
create trigger media_assets_protect_origin before insert or update on public.media_assets
  for each row execute function private.protect_feed_columns();

-- Mudança de fonte avisa as TVs (o conteúdo novo também avisa, pela 0004/0007).
create trigger block_feeds_bump_del after delete on public.block_feeds
  referencing old table as old_rows
  for each statement execute function private.bump_from_old_rows();

-- -----------------------------------------------------------------------------
-- 4. Funções
-- -----------------------------------------------------------------------------

-- Painel: desconectar o Instagram (admin). Fontes do Instagram ficam, sem atualizar.
create or replace function public.disconnect_integration(p_gym_id uuid, p_provider text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.has_gym_role(p_gym_id, 'admin') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from public.gym_integrations where gym_id = p_gym_id and provider = p_provider;
end;
$$;

-- Sincronização (service_role): token da conta conectada.
create or replace function public.feed_worker_integration(p_gym_id uuid, p_provider text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'account_id', i.account_id,
    'account_username', i.account_username,
    'access_token', t.access_token,
    'expires_at', t.expires_at
  )
  from public.gym_integrations i
  join private.integration_tokens t on t.gym_id = i.gym_id and t.provider = i.provider
  where i.gym_id = p_gym_id and i.provider = p_provider;
$$;

-- Conexão (service_role): grava a conta e o token depois do login na Meta.
create or replace function public.feed_worker_save_integration(
  p_gym_id uuid,
  p_provider text,
  p_user_id uuid,
  p_account jsonb,
  p_access_token text,
  p_expires_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_access_token is null or char_length(p_access_token) < 20 then
    raise exception 'invalid_token' using errcode = '22023';
  end if;

  insert into public.gym_integrations (
    gym_id, provider, status, account_id, account_username, account_name, page_name, connected_by, connected_at, last_error, updated_at
  ) values (
    p_gym_id, p_provider, 'connected', p_account ->> 'account_id', p_account ->> 'username', p_account ->> 'name',
    p_account ->> 'page_name', p_user_id, now(), null, now()
  )
  on conflict (gym_id, provider) do update set
    status = 'connected',
    account_id = excluded.account_id,
    account_username = excluded.account_username,
    account_name = excluded.account_name,
    page_name = excluded.page_name,
    connected_by = excluded.connected_by,
    connected_at = now(),
    last_error = null,
    updated_at = now();

  insert into private.integration_tokens (gym_id, provider, access_token, expires_at, updated_at)
  values (p_gym_id, p_provider, p_access_token, p_expires_at, now())
  on conflict (gym_id, provider) do update set
    access_token = excluded.access_token,
    expires_at = excluded.expires_at,
    updated_at = now();
end;
$$;

-- Sincronização (service_role): registra falha da conta (ex.: token revogado).
create or replace function public.feed_worker_integration_error(p_gym_id uuid, p_provider text, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.gym_integrations
  set status = case when p_error is null then 'connected' else 'error' end,
      last_error = left(p_error, 500),
      updated_at = now()
  where gym_id = p_gym_id and provider = p_provider;
$$;

-- Sincronização (service_role): cria o conteúdo da fonte já no fim do bloco.
create or replace function public.feed_worker_create_content(p_feed_id uuid, p_content jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_feed public.block_feeds;
  v_id uuid;
begin
  select * into v_feed from public.block_feeds where id = p_feed_id;
  if v_feed.id is null then
    raise exception 'feed_not_found' using errcode = 'P0002';
  end if;

  insert into public.contents (
    gym_id, type, title, data, media_id, duration_seconds, ends_at, feed_id, external_id, external_published_at
  ) values (
    v_feed.gym_id,
    p_content ->> 'type',
    p_content ->> 'title',
    coalesce(p_content -> 'data', '{}'::jsonb),
    nullif(p_content ->> 'media_id', '')::uuid,
    coalesce((p_content ->> 'duration_seconds')::integer, 15),
    nullif(p_content ->> 'ends_at', '')::timestamptz,
    v_feed.id,
    p_content ->> 'external_id',
    nullif(p_content ->> 'external_published_at', '')::timestamptz
  )
  returning id into v_id;

  insert into public.playlist_item_contents (gym_id, item_id, content_id, position)
  values (
    v_feed.gym_id,
    v_feed.item_id,
    v_id,
    coalesce((select max(position) + 1 from public.playlist_item_contents where item_id = v_feed.item_id), 0)
  );
  return v_id;
end;
$$;

-- Sincronização (service_role): cópias de mídia que nenhum conteúdo usa mais.
create or replace function public.feed_worker_orphan_media(p_gym_id uuid)
returns table (id uuid, storage_path text)
language sql
stable
security definer
set search_path = ''
as $$
  select m.id, m.storage_path
  from public.media_assets m
  where m.gym_id = p_gym_id
    and m.origin = 'feed'
    and not exists (select 1 from public.contents c where c.media_id = m.id);
$$;

revoke execute on function public.disconnect_integration(uuid, text) from public, anon;
grant execute on function public.disconnect_integration(uuid, text) to authenticated;

revoke execute on function public.feed_worker_integration(uuid, text) from public, anon, authenticated;
revoke execute on function public.feed_worker_save_integration(uuid, text, uuid, jsonb, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.feed_worker_integration_error(uuid, text, text) from public, anon, authenticated;
grant execute on function public.feed_worker_integration(uuid, text) to service_role;
grant execute on function public.feed_worker_save_integration(uuid, text, uuid, jsonb, text, timestamptz) to service_role;
grant execute on function public.feed_worker_integration_error(uuid, text, text) to service_role;
revoke execute on function public.feed_worker_create_content(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.feed_worker_orphan_media(uuid) from public, anon, authenticated;
grant execute on function public.feed_worker_create_content(uuid, jsonb) to service_role;
grant execute on function public.feed_worker_orphan_media(uuid) to service_role;

-- -----------------------------------------------------------------------------
-- 5. Permissões das funções internas
--
-- A 0002 tirou o EXECUTE público das funções de private. A sincronização
-- (service_role) grava conteúdos e mídias, então precisa executar as funções
-- usadas nas validações e nos gatilhos dessas tabelas.
-- -----------------------------------------------------------------------------
revoke all on function private.content_extras_are_valid(jsonb) from public;
revoke all on function private.feed_config_is_valid(text, jsonb) from public;
revoke all on function private.protect_feed_columns() from public;

grant execute on function private.content_extras_are_valid(jsonb) to authenticated, service_role;
grant execute on function private.feed_config_is_valid(text, jsonb) to authenticated, service_role;
grant execute on function private.protect_feed_columns() to authenticated, service_role;
grant execute on function private.content_data_is_valid(text, jsonb, uuid) to service_role;
grant execute on function private.set_created_by() to service_role;
grant execute on function private.set_updated_at() to service_role;
grant execute on function private.prevent_gym_change() to service_role;
