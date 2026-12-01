-- Restore public.api_credentials_safe (missing in production).
--
-- The front end (ConnectorSetupPage, ConnectorDetailPage, useDonaMariaPix) reads connector status
-- from this view; without it every api-key connector always showed "Not connected".
-- Additive: creates the view only. No secret columns: ciphertext, iv and tag are NOT exposed.
-- security_invoker = on, so the base table's RLS applies, plus an explicit owner-only filter
-- (same shape as github_connections_safe).
CREATE OR REPLACE VIEW public.api_credentials_safe
WITH (security_invoker = on) AS
SELECT id, user_id, connector_slug, masked_hint, created_at, updated_at
FROM public.api_credentials
WHERE auth.uid() = user_id;

REVOKE ALL ON public.api_credentials_safe FROM PUBLIC;
REVOKE ALL ON public.api_credentials_safe FROM anon;
GRANT SELECT ON public.api_credentials_safe TO authenticated;
GRANT SELECT ON public.api_credentials_safe TO service_role;
