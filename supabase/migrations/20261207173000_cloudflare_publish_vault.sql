-- Idempotent: production already has this function (created by hand 2026-12-02); this file records it in history.
-- cloudflare-publish: read the platform Cloudflare credentials from Supabase Vault.
--
-- The project is at its edge-function secret limit, so the token and account id live in Vault
-- under 'cloudflare_api_token' and 'cloudflare_account_id' (inserted by hand, never in the repo).
-- Edge env CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID still win when set.
-- Only the service role (used inside the cloudflare-publish edge function) may call this.
CREATE OR REPLACE FUNCTION public.get_cloudflare_publish_config()
RETURNS TABLE (api_token text, account_id text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cloudflare_api_token' ORDER BY created_at DESC LIMIT 1),
    (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cloudflare_account_id' ORDER BY created_at DESC LIMIT 1);
$$;

REVOKE ALL ON FUNCTION public.get_cloudflare_publish_config() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_cloudflare_publish_config() FROM anon;
REVOKE ALL ON FUNCTION public.get_cloudflare_publish_config() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.get_cloudflare_publish_config() TO service_role;
