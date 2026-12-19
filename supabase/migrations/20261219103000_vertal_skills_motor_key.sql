-- VERTAL_SKILLS_MOTOR: chave do app "vertaldev" no Motor Vertal de Skills (Worker vertal-skills).
-- O valor fica no Supabase Vault (segredo `vertal_skills_motor_key`, gravado fora do repositório) e só a service role lê.
create or replace function public.get_vertal_skills_motor_key()
returns text
language sql
security definer
set search_path = public, vault
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'vertal_skills_motor_key' limit 1;
$$;
revoke all on function public.get_vertal_skills_motor_key() from public, anon, authenticated;
grant execute on function public.get_vertal_skills_motor_key() to service_role;
