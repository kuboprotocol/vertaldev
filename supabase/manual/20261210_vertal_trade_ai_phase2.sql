-- Vertal Trade AI · Fase 2 (PROPOSTO — NÃO APLICADO; acompanha o PR rascunho da Fase 2).
-- Fica em supabase/manual/ de propósito (a integração do Supabase aplica supabase/migrations/ no merge).
-- Puramente aditivo: só CREATE ... IF NOT EXISTS; não altera nem apaga nada (nem as tabelas da Fase 1).
-- Por que uma tabela nova: o endereço Nervos ckt1... (formato full, RFC 0021) passa de 64 caracteres, limite da coluna
-- address de public.trade_wallet_links (Fase 1). Stellar (G..., 56 caracteres) continua em trade_wallet_links.
-- Nenhuma chave/semente é guardada. RLS: o cliente só LÊ as próprias linhas; escrita só service role.

begin;

create table if not exists public.trade_wallet_addresses (
  user_id uuid not null references auth.users(id) on delete cascade,
  family text not null check (family in ('ckb')),
  address text not null check (length(address) between 40 and 200 and address like 'ckt1%'),
  wallet text not null check (wallet in ('joyid')),
  connected_at timestamptz not null default now(),
  primary key (user_id, family)
);

alter table public.trade_wallet_addresses enable row level security;
revoke all on public.trade_wallet_addresses from anon;
drop policy if exists trade_wallet_addresses_own_read on public.trade_wallet_addresses;
create policy trade_wallet_addresses_own_read on public.trade_wallet_addresses for select to authenticated using (user_id = auth.uid());

commit;
