-- Publicar jogo · Android (APK de depuração + AAB sem assinatura). Aditiva: só amplia a lista de provedores aceitos
-- em game_publish_jobs ('itch','steam','desktop' → + 'android'). Nenhuma linha muda, nada é apagado.
alter table public.game_publish_jobs drop constraint if exists game_publish_jobs_provider_check;
alter table public.game_publish_jobs add constraint game_publish_jobs_provider_check check (provider in ('itch', 'steam', 'desktop', 'android'));
