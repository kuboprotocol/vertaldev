-- Games (offerwall): read the placement settings from Supabase Vault.
--
-- The project is at its edge-function secret limit (100), so the placement secret, public key and
-- on/off flag are stored in Vault under the names below (inserted by hand in the SQL editor, never
-- in the repo). Edge env vars, when set, still win (see _shared/gamesOfferwallConfig.ts).
--   games_offerwall_secret      placement secret key (HMAC + X-Api-Key)
--   games_offerwall_public_key  placement public key (32 hex)
--   games_offerwall_enabled     'true' to turn the functions on
-- Only the service role (used inside the games-offerwall-* edge functions) may call this function.
CREATE OR REPLACE FUNCTION public.get_games_offerwall_config()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'secret', (SELECT decrypted_secret FROM vault.decrypted_secrets
               WHERE name = 'games_offerwall_secret' ORDER BY created_at DESC LIMIT 1),
    'public_key', (SELECT decrypted_secret FROM vault.decrypted_secrets
                   WHERE name = 'games_offerwall_public_key' ORDER BY created_at DESC LIMIT 1),
    'enabled', (SELECT decrypted_secret FROM vault.decrypted_secrets
                WHERE name = 'games_offerwall_enabled' ORDER BY created_at DESC LIMIT 1)
  );
$$;

REVOKE ALL ON FUNCTION public.get_games_offerwall_config() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_games_offerwall_config() FROM anon;
REVOKE ALL ON FUNCTION public.get_games_offerwall_config() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.get_games_offerwall_config() TO service_role;
