-- VIBE_GITMOON (10/12/2026, revisão ao vivo do Vibe Code): apps do Vibe Code também vão para o GitMoon sozinhos.
-- Antes: o gatilho projects_gitmoon_sync só disparava quando projects.generated_code mudava (apps do Chat/Builder).
-- Apps do Vibe Code guardam os arquivos no cofre (vibe_project_files) e não têm generated_code: nunca sincronizavam.
-- Agora: cada checkpoint do cofre (um por "Aplicar"/rollback, gravado DEPOIS de todos os arquivos) pede um sync do
-- projeto ao gitmoon-sync, igual ao gatilho de sempre (mesmo segredo, mesma pausa por usuário em Conectores > GitMoon).
-- Sem laço: o gitmoon-sync só escreve em gitmoon_sync. Sem duplicata: conteúdo igual = sem commit (code_sha256) e o
-- repositório é criado por nome determinístico (idempotente no GitMoon). Aditivo e idempotente.
--
-- Rollback (nada é apagado):
--   drop trigger if exists vibe_checkpoints_gitmoon_sync on public.vibe_checkpoints;

create or replace function public.gitmoon_sync_enqueue_vibe()
returns trigger language plpgsql security definer set search_path = public, vault, net as $$
declare
  secret text;
  pid uuid;
begin
  -- Só checkpoints do cofre de um projeto ("cofre:<project_id>"); GitHub e cofre sem projeto ficam como estão.
  if new.project_repo is null or new.project_repo !~* '^cofre:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return new;
  end if;
  begin
    pid := substring(new.project_repo from 7)::uuid;
    if not exists (select 1 from public.projects p where p.id = pid and p.user_id = new.user_id) then
      return new;
    end if;
    if exists (select 1 from public.gitmoon_sync_prefs s where s.user_id = new.user_id and s.auto_sync = false) then
      return new;  -- a pessoa pausou o sync automático em Conectores > GitMoon
    end if;
    select decrypted_secret into secret from vault.decrypted_secrets where name = 'gitmoon_sync_secret' limit 1;
    if secret is null then return new; end if;
    perform net.http_post(
      url := 'https://sccizjlpwezsgaxkclot.supabase.co/functions/v1/gitmoon-sync',
      body := jsonb_build_object('project_id', pid),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-gitmoon-sync-secret', secret),
      timeout_milliseconds := 30000
    );
  exception when others then
    raise warning 'gitmoon_sync_enqueue_vibe failed for %: %', new.project_repo, sqlerrm;
  end;
  return new;
end;
$$;

revoke execute on function public.gitmoon_sync_enqueue_vibe() from public, anon, authenticated;

drop trigger if exists vibe_checkpoints_gitmoon_sync on public.vibe_checkpoints;
create trigger vibe_checkpoints_gitmoon_sync
  after insert on public.vibe_checkpoints
  for each row execute function public.gitmoon_sync_enqueue_vibe();
