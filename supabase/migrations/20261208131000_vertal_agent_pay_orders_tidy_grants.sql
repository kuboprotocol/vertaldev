-- Aprovado pelo Laércio em 2026-12-08 09:59 BRT ("arrume todas as pendências"). Só revoga privilégios; nada é apagado.
--
-- vertal_agent_pay_orders herdou os privilégios padrão do schema public: anon e authenticated tinham TRUNCATE,
-- REFERENCES e TRIGGER (TRUNCATE ignora RLS). O cliente só precisa de SELECT (authenticated, política "select_own");
-- o servidor escreve com a service role. anon não tem política nesta tabela, então o SELECT dele também sai.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.vertal_agent_pay_orders FROM anon, authenticated;
REVOKE SELECT ON public.vertal_agent_pay_orders FROM anon;
