-- Vertal Trade AI · Fase 7 · NÃO APLICADO. Rodar só com o OK do Laércio, depois do merge do PR da Fase 7.
-- Aditivo: uma tabela nova (recibos da taxa conferidos na rede) + 6 redes de teste desligadas em supported_chains.
-- Não mexe em nenhuma tabela existente. Sem dado sensível: só endereços públicos, hashes de transação e valores.

-- 1) Redes de teste da Fase 7 (trade_proposals.chain referencia supported_chains.key). Todas DESLIGADAS.
insert into public.supported_chains (key, name, family, testnet, enabled, phase, explorer) values
  ('polygon-amoy','Polygon Amoy','evm',true,false,7,'https://amoy.polygonscan.com'),
  ('linea-sepolia','Linea Sepolia','evm',true,false,7,'https://sepolia.lineascan.build'),
  ('celo-sepolia','Celo Sepolia','evm',true,false,7,'https://celo-sepolia.blockscout.com'),
  ('mantle-sepolia','Mantle Sepolia','evm',true,false,7,'https://sepolia.mantlescan.xyz'),
  ('gnosis-chiado','Gnosis Chiado','evm',true,false,7,'https://gnosis-chiado.blockscout.com'),
  ('kaia-kairos','Kaia Kairos','evm',true,false,7,'https://kairos.kaiascan.io')
on conflict (key) do nothing;

-- 2) Recibos da taxa: uma linha por operação com a perna da taxa (proposal_id = id da proposta, ou "sol:<assinatura>"
--    para a troca da devnet da Fase 6). status: verified | pending | mismatch | unverifiable | failed_tx.
create table if not exists public.trade_fee_receipts (
  proposal_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  chain text not null,
  asset text not null,
  recipient text not null check (length(recipient) between 20 and 120),
  tx_hash text not null check (length(tx_hash) between 40 and 100),
  fee_base numeric(78,0) not null check (fee_base >= 0),
  decimals smallint not null check (decimals between 0 and 30),
  fee_usd numeric(20,8) not null default 0,
  status text not null check (status in ('verified','pending','mismatch','unverifiable','failed_tx')),
  method text not null,
  observed_base numeric(78,0),
  reason text,
  checked_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists trade_fee_receipts_user_idx on public.trade_fee_receipts (user_id, created_at desc);
create index if not exists trade_fee_receipts_chain_idx on public.trade_fee_receipts (chain, asset, status);

alter table public.trade_fee_receipts enable row level security;
revoke all on public.trade_fee_receipts from anon;
revoke insert, update, delete on public.trade_fee_receipts from authenticated;

-- cada conta lê só os próprios recibos; gravação só pela edge function (service role). O painel admin lê pela edge
-- function depois de três portões (flag + is_admin + lista própria), nunca direto do navegador.
drop policy if exists trade_fee_receipts_own_read on public.trade_fee_receipts;
create policy trade_fee_receipts_own_read on public.trade_fee_receipts for select to authenticated using (user_id = auth.uid());

-- Rollback (se precisar):
--   drop table if exists public.trade_fee_receipts;
--   delete from public.supported_chains where phase = 7 and key in ('polygon-amoy','linea-sepolia','celo-sepolia','mantle-sepolia','gnosis-chiado','kaia-kairos')
--     and not exists (select 1 from public.trade_proposals p where p.chain = supported_chains.key);
