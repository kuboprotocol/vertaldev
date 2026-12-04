-- PROPOSTO, NÃO APLICADO. Rodar à mão, uma vez, só se o domínio não aparecer em Mine
-- depois que este PR estiver no ar (a sincronização com a Entri pode cobrir sozinha).
--
-- vertalcompany.com foi comprado pelo fluxo Entri Sell → GoDaddy em 2026-12-04, antes de
-- o app mandar userId para a Entri. O evento onSuccess se perdeu (a janela da GoDaddy
-- fechou em branco e o "Finish" recarregou /domains), então a linha nunca foi gravada.
-- Insere só se ainda não existir. Status 'pending': o resto do sistema confirma depois.

insert into public.kubo_domains (user_id, domain_name, tld, source, status, credits_spent, metadata)
select u.id, 'vertalcompany.com', 'com', 'purchase', 'pending', 0,
       jsonb_build_object('via', 'entri', 'registrar', 'godaddy', 'backfill', '2026-12-04')
  from auth.users u
 where lower(u.email) = 'kuboprotocol@gmail.com'
on conflict (user_id, domain_name) do nothing;
