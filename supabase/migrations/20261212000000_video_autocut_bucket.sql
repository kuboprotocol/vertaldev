-- Vertal AI · Autocut (VERTAL_AUTOCUT): bucket privado próprio para o vídeo bruto do celular e o vídeo editado.
-- Vídeo de celular de 1 min passa fácil dos 50 MB dos outros buckets; aqui o limite é 200 MB (o teto global do projeto).
-- Aditiva: bucket novo + políticas novas (cada conta só lê/grava na própria pasta {user_id}/…). Nada existente muda.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('video-autocut', 'video-autocut', false, 209715200,
        array['video/mp4', 'video/quicktime', 'video/webm', 'video/x-matroska', 'video/3gpp', 'video/x-m4v'])
on conflict (id) do nothing;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'video_autocut_own_insert') then
    create policy video_autocut_own_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'video-autocut' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'video_autocut_own_select') then
    create policy video_autocut_own_select on storage.objects for select to authenticated
      using (bucket_id = 'video-autocut' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'video_autocut_own_delete') then
    create policy video_autocut_own_delete on storage.objects for delete to authenticated
      using (bucket_id = 'video-autocut' and (storage.foldername(name))[1] = auth.uid()::text);
  end if;
end $$;

-- Configuração no Supabase Vault (o projeto está acima do teto de segredos das Edge Functions). Nomes (inseridos à mão
-- no SQL editor com vault.create_secret, nunca no repositório):
--   video_autocut_enabled   'false' desliga tudo
--   video_autocut_user_ids  uuids separados por vírgula; vazio = só a conta do Laércio; '*' = todos (decisão dele)
--   video_autocut_url       https://kuboprotocol--vertal-autocut-web.us-east.modal.run
--   video_autocut_token     Bearer do motor (segredo Modal vertal-autocut-auth)
-- Segredo avulso ou chave no VERTAL_GPU_CONFIG com o nome VERTAL_AUTOCUT_* vence o Vault.
create or replace function public.get_video_autocut_config()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'enabled', (select decrypted_secret from vault.decrypted_secrets where name = 'video_autocut_enabled' order by created_at desc limit 1),
    'user_ids', (select decrypted_secret from vault.decrypted_secrets where name = 'video_autocut_user_ids' order by created_at desc limit 1),
    'url', (select decrypted_secret from vault.decrypted_secrets where name = 'video_autocut_url' order by created_at desc limit 1),
    'token', (select decrypted_secret from vault.decrypted_secrets where name = 'video_autocut_token' order by created_at desc limit 1)
  );
$$;

revoke all on function public.get_video_autocut_config() from public;
revoke all on function public.get_video_autocut_config() from anon;
revoke all on function public.get_video_autocut_config() from authenticated;
grant execute on function public.get_video_autocut_config() to service_role;
