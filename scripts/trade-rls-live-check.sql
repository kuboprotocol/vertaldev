-- Vertal Trade AI · catálogo do RLS das tabelas trade_* (só SELECT). Esperado: rls=true, anon sem privilégio nenhum,
-- nenhuma política de escrita (insert/update/delete/all) e leituras só com user_id = auth.uid().
select c.relname as tabela,
       c.relrowsecurity as rls,
       has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert') as anon_tem_acesso,
       has_table_privilege('authenticated', c.oid, 'insert') as auth_insert_priv,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.cmd <> 'SELECT') as politicas_escrita,
       (select string_agg(p.qual, ' | ') from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and p.cmd = 'SELECT') as leitura
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'trade\_%'
order by 1;
