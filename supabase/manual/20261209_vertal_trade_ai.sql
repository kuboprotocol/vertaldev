-- Vertal Trade AI · Fase 1 (PROPOSTO — NÃO APLICADO).
-- Fica em supabase/manual/ de propósito: a integração GitHub do Supabase aplica em produção qualquer arquivo novo em
-- supabase/migrations/ assim que entra no main. Aplicar só com o OK do Laércio (SQL editor ou Management API).
-- Puramente aditivo: só CREATE ... IF NOT EXISTS; não altera nem apaga nada existente. Carteira EVM continua em
-- public.vertal_wallet_connections (reaproveitada, sem alteração); carteiras não-EVM (Solana) em trade_wallet_links.
-- Dinheiro: unidades-base em numeric(78,0) (cabe uint256) e USD em numeric(20,8). Nenhuma chave/semente é guardada.
-- RLS ligado em tudo; o cliente só LÊ as próprias linhas; toda escrita é do service role (edge function).
-- Nomes conferidos em produção em 08/12/2026: nenhum colide com tabela existente.

begin;

create table if not exists public.trade_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  risk_profile text not null default 'conservative' check (risk_profile in ('conservative','moderate')),
  max_trade_usd numeric(20,8),
  daily_limit_usd numeric(20,8),
  terms_accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.trade_wallet_links (
  user_id uuid not null references auth.users(id) on delete cascade,
  family text not null check (family in ('solana','stellar','ckb')),
  address text not null check (length(address) between 32 and 64),
  wallet text not null check (wallet in ('phantom','solflare','freighter','joyid')),
  connected_at timestamptz not null default now(),
  primary key (user_id, family)
);

create table if not exists public.supported_chains (
  key text primary key,
  name text not null,
  family text not null,
  testnet boolean not null,
  enabled boolean not null default false,
  phase smallint not null,
  explorer text,
  created_at timestamptz not null default now()
);

insert into public.supported_chains (key, name, family, testnet, enabled, phase, explorer) values
  ('solana-devnet','Solana Devnet','solana',true,true,1,'https://explorer.solana.com/?cluster=devnet'),
  ('base-sepolia','Base Sepolia','evm',true,true,1,'https://sepolia.basescan.org'),
  ('stellar-testnet','Stellar Testnet','stellar',true,false,2,'https://stellar.expert/explorer/testnet'),
  ('boba-sepolia','Boba Sepolia','evm',true,false,2,'https://testnet.bobascan.com'),
  ('nervos-testnet','Nervos CKB Testnet','ckb',true,false,2,'https://pudge.explorer.nervos.org'),
  ('shibarium-puppynet','Shibarium Puppynet','evm',true,false,2,'https://puppyscan.shib.io')
on conflict (key) do nothing;

create table if not exists public.supported_assets (
  id bigserial primary key,
  chain_key text not null references public.supported_chains(key),
  symbol text not null,
  address text, -- mint/contrato; null = nativo
  decimals smallint not null check (decimals between 0 and 36),
  enabled boolean not null default true,
  unique (chain_key, symbol)
);

create table if not exists public.market_quotes (
  id bigserial primary key,
  symbol text not null,
  source text not null check (source in ('coingecko','coinmarketcap','kraken','jupiter','uniswap','merged')),
  price_usd numeric(30,12) not null check (price_usd > 0),
  divergence_bps numeric(12,4),
  captured_at timestamptz not null default now()
);
create index if not exists market_quotes_symbol_time on public.market_quotes (symbol, captured_at desc);

create table if not exists public.trade_proposals (
  id text primary key check (id ~ '^tp_[A-Za-z0-9]{8,40}$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key text not null,
  chain text not null references public.supported_chains(key),
  venue text not null,
  side text not null check (side in ('buy','sell')),
  asset text not null,
  amount_in text not null,
  amount_in_base numeric(78,0) not null check (amount_in_base >= 0),
  expected_out_base numeric(78,0) not null check (expected_out_base >= 0),
  min_out_base numeric(78,0) not null check (min_out_base >= 0),
  slippage_bps integer not null check (slippage_bps between 1 and 500),
  trade_value_usd numeric(20,8) not null check (trade_value_usd >= 0),
  costs jsonb not null,
  risk jsonb not null default '{}'::jsonb,
  simulation jsonb not null default '{}'::jsonb,
  unsigned_txs jsonb not null default '[]'::jsonb,
  fingerprint text not null default '',
  source text not null default 'manual' check (source in ('manual','agent')),
  signal_id text,
  state text not null check (state in ('awaiting_approval','approved','submitted','confirmed','failed','cancelled','rejected','expired')),
  approval_nonce text, -- HMAC do nonce de uso único; nunca o nonce em si
  tx_hash text,
  owner text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);
create unique index if not exists trade_proposals_tx_hash_uniq on public.trade_proposals (tx_hash) where tx_hash is not null;
create index if not exists trade_proposals_user_time on public.trade_proposals (user_id, created_at desc);

create table if not exists public.trade_approvals (
  id bigserial primary key,
  proposal_id text not null unique references public.trade_proposals(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  ack_trade_value_usd numeric(20,8) not null,
  ack_total_cost_usd numeric(20,8) not null,
  approved_at timestamptz not null default now()
);

create table if not exists public.trade_transactions (
  id bigserial primary key,
  proposal_id text not null references public.trade_proposals(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  tx_hash text not null unique, -- anti-replay: um hash só vale uma vez
  status text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.trade_events (
  id bigserial primary key,
  proposal_id text references public.trade_proposals(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  step text not null,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists trade_events_user_time on public.trade_events (user_id, created_at desc);

create table if not exists public.trade_fees (
  id bigserial primary key,
  proposal_id text not null unique references public.trade_proposals(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  chain text not null,
  asset text not null,
  traded_base numeric(78,0) not null check (traded_base >= 0),
  fee_base numeric(78,0) not null check (fee_base >= 0),
  fee_bps integer not null check (fee_bps between 0 and 100),
  fee_usd numeric(20,8) not null default 0,
  status text not null check (status in ('recorded_not_collected','waived_failed','collected')),
  created_at timestamptz not null default now(),
  -- taxa nunca em operação que falhou
  check (status <> 'waived_failed' or fee_base = 0)
);

create table if not exists public.portfolio_snapshots (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  chain text not null,
  address text not null,
  holdings jsonb not null,
  value_usd numeric(20,8),
  captured_at timestamptz not null default now()
);

create table if not exists public.risk_assessments (
  id bigserial primary key,
  proposal_id text references public.trade_proposals(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  allowed boolean not null,
  vetoes text[] not null default '{}',
  warnings text[] not null default '{}',
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.security_events (
  id bigserial primary key,
  user_id uuid references auth.users(id) on delete set null,
  kind text not null,
  severity text not null check (severity in ('info','warn','critical')),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.provider_registry (
  key text primary key,
  kind text not null check (kind in ('price','orderbook','dex','rpc','sentiment','prediction_data')),
  enabled boolean not null default false,
  notes text
);
insert into public.provider_registry (key, kind, enabled, notes) values
  ('coingecko','price',true,'COINGECKO_API_KEY ou VERTAL_TRADE_COINGECKO_KEY'),
  ('coinmarketcap','price',true,'COINMARKETCAP_API_KEY ou VERTAL_TRADE_CMC_KEY'),
  ('kraken','orderbook',true,'API pública'),
  ('jupiter','dex',true,'cotação de referência (mainnet)'),
  ('uniswap-v3-base-sepolia','dex',true,'QuoterV2/SwapRouter02 oficiais'),
  ('polymarket-data','prediction_data',false,'só leitura; VERTAL_TRADE_POLYMARKET_DATA')
on conflict (key) do nothing;

-- RLS: leitura só das próprias linhas; escrita só service role.
alter table public.trade_users enable row level security;
alter table public.trade_wallet_links enable row level security;
alter table public.supported_chains enable row level security;
alter table public.supported_assets enable row level security;
alter table public.market_quotes enable row level security;
alter table public.trade_proposals enable row level security;
alter table public.trade_approvals enable row level security;
alter table public.trade_transactions enable row level security;
alter table public.trade_events enable row level security;
alter table public.trade_fees enable row level security;
alter table public.portfolio_snapshots enable row level security;
alter table public.risk_assessments enable row level security;
alter table public.security_events enable row level security;
alter table public.provider_registry enable row level security;

revoke all on public.trade_users, public.trade_wallet_links, public.supported_chains, public.supported_assets, public.market_quotes,
  public.trade_proposals, public.trade_approvals, public.trade_transactions, public.trade_events, public.trade_fees,
  public.portfolio_snapshots, public.risk_assessments, public.security_events, public.provider_registry from anon;

do $$
declare t text;
begin
  foreach t in array array['trade_users','trade_wallet_links','trade_proposals','trade_approvals','trade_transactions','trade_events','trade_fees','portfolio_snapshots','risk_assessments'] loop
    execute format('drop policy if exists %I on public.%I', t || '_own_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (user_id = auth.uid())', t || '_own_read', t);
  end loop;
end $$;

drop policy if exists supported_chains_read on public.supported_chains;
create policy supported_chains_read on public.supported_chains for select to authenticated using (true);
drop policy if exists supported_assets_read on public.supported_assets;
create policy supported_assets_read on public.supported_assets for select to authenticated using (true);
-- market_quotes, security_events, provider_registry: sem política para clientes (só service role).

commit;
