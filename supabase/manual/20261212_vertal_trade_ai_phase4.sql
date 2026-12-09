-- Vertal Trade AI · Fase 4 (PROPOSTO — NÃO APLICADO; acompanha o PR rascunho da Fase 4).
-- Fica em supabase/manual/ de propósito (a integração do Supabase aplica supabase/migrations/ no merge).
-- Puramente aditivo: só CREATE ... IF NOT EXISTS; não altera nem apaga nada das Fases 1, 2 e 3.
-- Uma tabela: o HISTÓRICO VERIFICÁVEL (cadeia de hashes por usuário) dos resultados simulados (paper) e de testnet.
-- O laboratório de robustez reaproveita trade_backtest_runs (Fase 3) com settings.kind = 'robustness'.
-- "at", "prev_hash" e "hash" são TEXTO de propósito: o hash é calculado sobre o texto exato; timestamptz mudaria o formato.
-- RLS: o cliente só LÊ as próprias linhas; escrita só service role (edge function). Sem UPDATE/DELETE para ninguém além do service role.

create table if not exists public.trade_track_record (
  user_id uuid not null references auth.users(id) on delete cascade,
  seq integer not null check (seq >= 1),
  kind text not null check (kind in ('paper_fill', 'testnet_trade')),
  ref_id text not null,
  at text not null,
  payload jsonb not null,
  prev_hash text not null check (prev_hash ~ '^[0-9a-f]{64}$'),
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),
  recorded_at timestamptz not null default now(),
  primary key (user_id, seq),
  unique (user_id, kind, ref_id)
);
create index if not exists trade_track_record_hash_idx on public.trade_track_record (hash);

alter table public.trade_track_record enable row level security;
revoke all on public.trade_track_record from anon;
revoke insert, update, delete on public.trade_track_record from authenticated;

drop policy if exists trade_track_record_own_read on public.trade_track_record;
create policy trade_track_record_own_read on public.trade_track_record for select to authenticated using (user_id = auth.uid());
