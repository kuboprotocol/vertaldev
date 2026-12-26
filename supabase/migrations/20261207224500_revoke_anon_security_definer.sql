-- Aprovado pelo Laércio em 2026-12-08 09:14 BRT ("Bora arrumar essas pendências"); aplicado em produção pela integração do Supabase no merge.
--
-- Tira o EXECUTE de anon (e de PUBLIC, por onde o anon herda) das 11 funções SECURITY DEFINER que o anon
-- ainda podia chamar pela API REST (/rest/v1/rpc/...). Conferido em 2026-12-07 antes de escrever:
--  * crm_can_read / crm_can_read_path / crm_can_write / crm_can_write_path / crm_is_admin / crm_is_admin_path /
--    crm_role: usadas só nas políticas RLS das tabelas crm_* e de storage.objects (crm_attachments), TODAS
--    "to authenticated". Nenhum rpc() no site nem nas edge functions. authenticated e service_role continuam.
--  * gitmoon_sync_enqueue / vertal_first_app_enqueue: funções de GATILHO. O gatilho não confere EXECUTE de quem
--    grava, então revogar de todos os papéis de cliente não muda nada no funcionamento.
--  * record_affiliate_event: só chamada pela edge function record-affiliate-event com a service role.
--  * record_shortlink_view: nenhum chamador no repo (shortlinks desativados em 2026-11-26). Se voltar a existir uma
--    página pública de shortlink que chame direto, re-conceder ao anon.
-- Reversível: conceder de novo o EXECUTE ao papel anon (comando grant).

revoke execute on function public.crm_can_read(uuid) from public, anon;
revoke execute on function public.crm_can_read_path(text) from public, anon;
revoke execute on function public.crm_can_write(uuid) from public, anon;
revoke execute on function public.crm_can_write_path(text) from public, anon;
revoke execute on function public.crm_is_admin(uuid) from public, anon;
revoke execute on function public.crm_is_admin_path(text) from public, anon;
revoke execute on function public.crm_role(uuid) from public, anon;
grant execute on function public.crm_can_read(uuid) to authenticated, service_role;
grant execute on function public.crm_can_read_path(text) to authenticated, service_role;
grant execute on function public.crm_can_write(uuid) to authenticated, service_role;
grant execute on function public.crm_can_write_path(text) to authenticated, service_role;
grant execute on function public.crm_is_admin(uuid) to authenticated, service_role;
grant execute on function public.crm_is_admin_path(text) to authenticated, service_role;
grant execute on function public.crm_role(uuid) to authenticated, service_role;

revoke execute on function public.gitmoon_sync_enqueue() from public, anon, authenticated;
revoke execute on function public.vertal_first_app_enqueue() from public, anon, authenticated;

revoke execute on function public.record_affiliate_event(text, text, inet, text, text, uuid, jsonb) from public, anon;
grant execute on function public.record_affiliate_event(text, text, inet, text, text, uuid, jsonb) to authenticated, service_role;

revoke execute on function public.record_shortlink_view(uuid, inet, text) from public, anon;
grant execute on function public.record_shortlink_view(uuid, inet, text) to authenticated, service_role;
