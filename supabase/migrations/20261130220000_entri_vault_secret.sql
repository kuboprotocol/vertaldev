-- Entri Sell: read the Entri client secret from Supabase Vault.
--
-- The project is at its edge-function secret limit, so the secret is stored in Vault under
-- the name 'entri_client_secret' (inserted by hand in the SQL editor, never in the repo).
-- Only the service role (used inside the entri-token edge function) may call this function.
CREATE OR REPLACE FUNCTION public.get_entri_client_secret()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT decrypted_secret
  FROM vault.decrypted_secrets
  WHERE name = 'entri_client_secret'
  ORDER BY created_at DESC
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_entri_client_secret() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_entri_client_secret() FROM anon;
REVOKE ALL ON FUNCTION public.get_entri_client_secret() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.get_entri_client_secret() TO service_role;
