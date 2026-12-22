-- Publicar jogo no GitMoon Action: a chave do executor (x-vertal-game-runner-key) fica no Supabase Vault,
-- porque o projeto está no teto de 100 segredos das Edge Functions.
--   game_publish_runner_key  chave aleatória (32+ caracteres); a mesma do segredo GAME_PUBLISH_RUNNER_KEY do motor.
--                            Inserida fora do repositório (vault.create_secret); sem ela, só o executor do GitHub entra.
create or replace function public.get_game_publish_config()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'enabled', (select decrypted_secret from vault.decrypted_secrets
                where name = 'game_publish_enabled' order by created_at desc limit 1),
    'user_ids', (select decrypted_secret from vault.decrypted_secrets
                 where name = 'game_publish_user_ids' order by created_at desc limit 1),
    'github_token', (select decrypted_secret from vault.decrypted_secrets
                     where name = 'game_publish_github_token' order by created_at desc limit 1),
    'runner_key', (select decrypted_secret from vault.decrypted_secrets
                   where name = 'game_publish_runner_key' order by created_at desc limit 1)
  );
$$;

revoke all on function public.get_game_publish_config() from public;
revoke all on function public.get_game_publish_config() from anon;
revoke all on function public.get_game_publish_config() from authenticated;
grant execute on function public.get_game_publish_config() to service_role;
