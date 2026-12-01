-- Storage split: `uploads` becomes PRIVATE; embeddable media moves to the new PUBLIC `public-assets` bucket.
--
-- * public-assets: images and videos meant to be embedded in published apps or shown as generated media
--   (Vibe Code image/video attachments, chat images, ebook covers, Video Studio clips). Public read by URL,
--   image/video MIME types only (no SVG/HTML), 50 MB cap. Writes only into the caller's own folder
--   (<auth.uid()>/...). No anon/other-user listing: the SELECT policy is owner-only (public URLs bypass RLS).
-- * uploads: documents, spreadsheets, audio, archives, chat attachments. Private, served with signed URLs.
--   Its existing owner-only policies (select/insert/update/delete on <auth.uid()>/...) stay as they are.
--
-- Existing embeddable files referenced by stored data were copied (not moved) to public-assets with the same
-- path, and the stored references rewritten, before this migration ran. Nothing is deleted here.
-- Idempotent: safe to run again.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'public-assets', 'public-assets', true, 52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm']
)
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "public-assets: owner insert" on storage.objects;
create policy "public-assets: owner insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'public-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "public-assets: owner select" on storage.objects;
create policy "public-assets: owner select" on storage.objects
  for select to authenticated
  using (bucket_id = 'public-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "public-assets: owner delete" on storage.objects;
create policy "public-assets: owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'public-assets' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Close the public read path of `uploads` (unauthenticated /object/public/uploads/... now fails).
update storage.buckets set public = false where id = 'uploads';
