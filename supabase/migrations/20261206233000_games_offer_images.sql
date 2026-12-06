-- Games (offerwall): pictures served through vertal.dev (no network host in the browser).
--
-- games-offerwall-offers stores an opaque id (first 32 hex of sha-256 of the image URL) for each
-- allowed offer image; the vertal.dev Worker (worker/gamesImageRoutes.ts) reads the URL by id with
-- the service role and serves the picture from https://vertal.dev/api/games/img/<id>.
-- Server only: RLS on, no policies, no grants to anon/authenticated. Rows hold public picture URLs
-- (no user data). last_seen_at lets old rows be pruned later.
CREATE TABLE IF NOT EXISTS public.games_offer_images (
  id text PRIMARY KEY CHECK (id ~ '^[a-f0-9]{32}$'),
  url text NOT NULL CHECK (url ~ '^https://' AND length(url) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.games_offer_images ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.games_offer_images FROM PUBLIC;
REVOKE ALL ON TABLE public.games_offer_images FROM anon;
REVOKE ALL ON TABLE public.games_offer_images FROM authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.games_offer_images TO service_role;

COMMENT ON TABLE public.games_offer_images IS
  'Games offer pictures: opaque id -> source image URL. Service role only (edge function games-offerwall-offers writes, vertal.dev Worker reads).';
