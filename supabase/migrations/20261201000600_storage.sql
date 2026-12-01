-- =============================================================================
-- GymScreen — 0006: Supabase Storage
--
-- Bucket "media" público para leitura: as TVs baixam e guardam em cache sem
-- precisar de URLs assinadas (que expiram e quebrariam o modo offline).
-- Os caminhos têm o formato <gym_id>/<uuid>.<ext> — impossíveis de adivinhar.
-- Escrita, alteração e exclusão: apenas editor+ da academia dona da pasta.
--
-- Limite por arquivo: 200 MB aqui; no plano Free do Supabase o limite global
-- é 50 MB (ajuste em Storage > Settings no plano Pro).
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media',
  'media',
  true,
  209715200,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create or replace function private.storage_gym_id(p_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_first text := split_part(coalesce(p_name, ''), '/', 1);
begin
  if v_first ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return v_first::uuid;
  end if;
  return null;
end;
$$;

revoke all on function private.storage_gym_id(text) from public;
grant execute on function private.storage_gym_id(text) to authenticated;

create policy "media: equipe lista arquivos da academia"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'media'
    and (
      (select private.is_super_admin())
      or private.storage_gym_id(name) in (select private.my_gym_ids('editor'))
    )
  );

create policy "media: editor envia para a pasta da academia"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'media'
    and (
      (select private.is_super_admin())
      or private.storage_gym_id(name) in (select private.my_gym_ids('editor'))
    )
  );

create policy "media: editor substitui arquivos da academia"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'media'
    and (
      (select private.is_super_admin())
      or private.storage_gym_id(name) in (select private.my_gym_ids('editor'))
    )
  )
  with check (
    bucket_id = 'media'
    and (
      (select private.is_super_admin())
      or private.storage_gym_id(name) in (select private.my_gym_ids('editor'))
    )
  );

create policy "media: editor exclui arquivos da academia"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'media'
    and (
      (select private.is_super_admin())
      or private.storage_gym_id(name) in (select private.my_gym_ids('editor'))
    )
  );
