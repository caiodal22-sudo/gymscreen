-- =============================================================================
-- GymScreen — 0001: esquema principal (multi-tenant)
--
-- Cada academia (gym) é um tenant. Toda tabela de dados do cliente carrega
-- gym_id e as referências entre tabelas usam chaves compostas (id, gym_id),
-- o que impede, no próprio banco, que uma playlist de uma academia aponte
-- para conteúdo de outra — mesmo que alguém descubra o UUID.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- Esquema interno: não é exposto pela API (PostgREST expõe apenas "public").
create schema if not exists private;
revoke all on schema private from public;
-- Políticas RLS chamam funções deste esquema com o papel de quem consulta.
grant usage on schema private to anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Tipos
-- -----------------------------------------------------------------------------
-- A ordem importa: permite comparar papéis com >= (owner > admin > editor).
create type public.member_role as enum ('editor', 'admin', 'owner');

-- -----------------------------------------------------------------------------
-- Funções utilitárias de trigger
-- -----------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Preenche created_by com o usuário autenticado (ignora o que o cliente mandar).
create or replace function private.set_created_by()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_by := coalesce(auth.uid(), new.created_by);
  return new;
end;
$$;

-- Um registro nunca muda de academia.
create or replace function private.prevent_gym_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.gym_id is distinct from old.gym_id then
    raise exception 'gym_id é imutável' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function private.slugify(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(
    trim(both '-' from regexp_replace(
      translate(
        lower(coalesce(p_text, '')),
        'áàâãäåéèêëíìîïóòôõöúùûüçñ',
        'aaaaaaeeeeiiiiooooouuuucn'
      ),
      '[^a-z0-9]+', '-', 'g'
    )),
    50
  );
$$;

-- Validação estrutural do campo "data" de cada tipo de conteúdo.
-- A validação completa (formatos, limites) também acontece no front-end (zod).
create or replace function private.content_data_is_valid(p_type text, p_data jsonb, p_media_id uuid)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_type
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
-- Perfis (1:1 com auth.users)
-- -----------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  full_name text check (full_name is null or char_length(full_name) <= 120),
  is_super_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is 'Dados públicos do usuário. is_super_admin só pode ser alterado pelo dono do banco.';

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    nullif(left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create or replace function private.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function private.handle_user_email_change();

-- -----------------------------------------------------------------------------
-- Academias (tenants)
-- -----------------------------------------------------------------------------
create table public.gyms (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  slug text not null unique
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 60),
  timezone text not null default 'America/Sao_Paulo',
  brand_color text not null default '#F2B705' check (brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  logo_path text check (logo_path is null or char_length(logo_path) <= 300),
  player_settings jsonb not null default '{"show_clock": true, "show_logo": true}'::jsonb
    check (jsonb_typeof(player_settings) = 'object'),
  plan text not null default 'trial' check (plan in ('trial', 'basic', 'pro', 'network')),
  max_screens integer not null default 2 check (max_screens between 0 and 500),
  trial_ends_at timestamptz default (now() + interval '14 days'),
  content_version bigint not null default 1,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (logo_path is null or logo_path like id::text || '/%')
);

comment on column public.gyms.content_version is
  'Incrementado a cada mudança que afeta o que as TVs exibem. O player compara com a versão do manifesto em cache.';

create or replace function private.validate_gym()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'Fuso horário inválido: %', new.timezone using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger gyms_validate
  before insert or update of timezone on public.gyms
  for each row execute function private.validate_gym();

create trigger gyms_set_updated_at
  before update on public.gyms
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Membros e convites
-- -----------------------------------------------------------------------------
create table public.gym_members (
  gym_id uuid not null references public.gyms (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.member_role not null default 'editor',
  created_at timestamptz not null default now(),
  primary key (gym_id, user_id)
);

create index gym_members_user_id_idx on public.gym_members (user_id);

create table public.gym_invites (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  email text not null check (email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  role public.member_role not null default 'editor' check (role <> 'owner'),
  token text not null unique default encode(extensions.gen_random_bytes(24), 'hex'),
  invited_by uuid references public.profiles (id) on delete set null,
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index gym_invites_gym_id_idx on public.gym_invites (gym_id);
create unique index gym_invites_pending_email_idx
  on public.gym_invites (gym_id, lower(email))
  where accepted_at is null;

-- -----------------------------------------------------------------------------
-- Playlists (criada antes de screens por causa da playlist padrão)
-- -----------------------------------------------------------------------------
create table public.playlists (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text check (description is null or char_length(description) <= 500),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, gym_id)
);

create index playlists_gym_id_idx on public.playlists (gym_id);

-- -----------------------------------------------------------------------------
-- Televisores (players)
-- -----------------------------------------------------------------------------
create table public.screens (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  location text check (location is null or char_length(location) <= 120),
  default_playlist_id uuid,
  is_active boolean not null default true,
  paired_at timestamptz not null default now(),
  last_seen_at timestamptz,
  player_status jsonb not null default '{}'::jsonb,
  pending_command text check (pending_command in ('reload', 'identify')),
  pending_command_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, gym_id),
  foreign key (default_playlist_id, gym_id)
    references public.playlists (id, gym_id) on delete set null (default_playlist_id)
);

create index screens_gym_id_idx on public.screens (gym_id);

-- Credenciais do aparelho: fora do esquema público, sem acesso de clientes.
create table private.screen_credentials (
  screen_id uuid primary key references public.screens (id) on delete cascade,
  secret_hash bytea not null unique,
  rotated_at timestamptz not null default now()
);

-- Pedidos de pareamento feitos pela TV (código de 6 caracteres na tela).
create table private.pairing_requests (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$'),
  secret_hash bytea not null unique,
  device_info jsonb not null default '{}'::jsonb,
  client_ip text,
  screen_id uuid references public.screens (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '15 minutes'),
  paired_at timestamptz
);

create index pairing_requests_created_at_idx on private.pairing_requests (created_at);
create index pairing_requests_client_ip_idx on private.pairing_requests (client_ip, created_at);

-- -----------------------------------------------------------------------------
-- Biblioteca de mídia (arquivos no Supabase Storage, bucket "media")
-- -----------------------------------------------------------------------------
create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  kind text not null check (kind in ('image', 'video')),
  storage_path text not null unique check (char_length(storage_path) <= 300),
  thumbnail_path text check (thumbnail_path is null or char_length(thumbnail_path) <= 300),
  original_name text check (original_name is null or char_length(original_name) <= 255),
  mime_type text not null check (mime_type in (
    'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm'
  )),
  size_bytes bigint not null check (size_bytes >= 0),
  width integer check (width is null or width > 0),
  height integer check (height is null or height > 0),
  duration_seconds numeric(10, 2) check (duration_seconds is null or duration_seconds >= 0),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, gym_id),
  -- O arquivo precisa estar na pasta da própria academia.
  check (storage_path like gym_id::text || '/%'),
  check (thumbnail_path is null or thumbnail_path like gym_id::text || '/%'),
  check ((kind = 'image') = (mime_type like 'image/%'))
);

create index media_assets_gym_id_idx on public.media_assets (gym_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Conteúdos
-- -----------------------------------------------------------------------------
create table public.contents (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  type text not null check (type in (
    'image', 'video', 'youtube', 'announcement', 'promotion', 'quote', 'qrcode'
  )),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  media_id uuid,
  duration_seconds integer not null default 15 check (duration_seconds between 3 and 7200),
  play_full boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, gym_id),
  foreign key (media_id, gym_id) references public.media_assets (id, gym_id) on delete restrict,
  check (ends_at is null or starts_at is null or ends_at > starts_at),
  check (not play_full or type in ('video', 'youtube')),
  check (private.content_data_is_valid(type, data, media_id))
);

create index contents_gym_id_idx on public.contents (gym_id, created_at desc);
create index contents_media_id_idx on public.contents (media_id) where media_id is not null;

-- -----------------------------------------------------------------------------
-- Itens de playlist
-- -----------------------------------------------------------------------------
create table public.playlist_items (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  playlist_id uuid not null,
  content_id uuid not null,
  position integer not null default 0 check (position >= 0),
  duration_seconds integer check (duration_seconds is null or duration_seconds between 3 and 7200),
  is_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  foreign key (playlist_id, gym_id) references public.playlists (id, gym_id) on delete cascade,
  foreign key (content_id, gym_id) references public.contents (id, gym_id) on delete cascade
);

create index playlist_items_playlist_idx on public.playlist_items (playlist_id, position);
create index playlist_items_content_idx on public.playlist_items (content_id);
create index playlist_items_gym_idx on public.playlist_items (gym_id);

-- -----------------------------------------------------------------------------
-- Programação por horário
--
-- Regra: em um instante, para uma TV, vale a regra ativa de maior prioridade
-- (empate: a específica da TV vence a regra "todas as TVs"; depois a mais
-- recente). Sem regra ativa, toca a playlist padrão da TV.
-- end_time <= start_time significa janela que atravessa a meia-noite.
-- -----------------------------------------------------------------------------
create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  playlist_id uuid not null,
  screen_id uuid,
  name text check (name is null or char_length(name) <= 120),
  days_of_week smallint[] not null default '{0,1,2,3,4,5,6}'
    check (cardinality(days_of_week) between 1 and 7 and days_of_week <@ '{0,1,2,3,4,5,6}'::smallint[]),
  start_time time not null default '00:00',
  end_time time not null default '24:00',
  starts_on date,
  ends_on date,
  priority smallint not null default 0 check (priority between 0 and 100),
  is_active boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (start_time <> end_time),
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  foreign key (playlist_id, gym_id) references public.playlists (id, gym_id) on delete cascade,
  foreign key (screen_id, gym_id) references public.screens (id, gym_id) on delete cascade
);

create index schedules_gym_id_idx on public.schedules (gym_id);
create index schedules_playlist_idx on public.schedules (playlist_id);
create index schedules_screen_idx on public.schedules (screen_id) where screen_id is not null;

-- -----------------------------------------------------------------------------
-- Registro de exibições (estatísticas e relatórios)
-- Sem FK para contents: o histórico sobrevive à exclusão do conteúdo.
-- -----------------------------------------------------------------------------
create table public.play_logs (
  id bigint generated always as identity primary key,
  gym_id uuid not null references public.gyms (id) on delete cascade,
  screen_id uuid references public.screens (id) on delete set null,
  content_id uuid,
  playlist_id uuid,
  content_type text,
  content_title text,
  client_event_id uuid not null,
  started_at timestamptz not null,
  duration_ms integer not null check (duration_ms between 0 and 86400000),
  completed boolean not null default true,
  created_at timestamptz not null default now(),
  unique (gym_id, client_event_id)
);

create index play_logs_gym_started_idx on public.play_logs (gym_id, started_at desc);
create index play_logs_screen_started_idx on public.play_logs (screen_id, started_at desc);

-- -----------------------------------------------------------------------------
-- Triggers comuns
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['playlists', 'screens', 'contents', 'schedules'] loop
    execute format(
      'create trigger %1$s_set_updated_at before update on public.%1$s
         for each row execute function private.set_updated_at()', t);
  end loop;

  foreach t in array array['gyms', 'playlists', 'screens', 'media_assets', 'contents', 'schedules'] loop
    execute format(
      'create trigger %1$s_set_created_by before insert on public.%1$s
         for each row execute function private.set_created_by()', t);
  end loop;

  foreach t in array array[
    'gym_invites', 'playlists', 'screens', 'media_assets', 'contents',
    'playlist_items', 'schedules', 'play_logs'
  ] loop
    execute format(
      'create trigger %1$s_prevent_gym_change before update of gym_id on public.%1$s
         for each row execute function private.prevent_gym_change()', t);
  end loop;
end;
$$;
