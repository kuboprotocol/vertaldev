-- Vertal Game Kit · rollout para todos (2026-12-10). Cotas diárias por usuário (e por jogo publicado) para o que
-- custa caro: falas gravadas, imagens, tema, builds de PC/Android/Steam/itch, publicação web, escritas online.
-- Aditiva: uma tabela nova + uma função. RLS ligado e SEM policies (anon/authenticated não leem nem escrevem);
-- a função é SECURITY DEFINER e só o service role pode executar.
-- Ver docs/VERTAL-GAME-KIT.md (rollout) e docs/PUBLICAR-JOGO.md.

create table if not exists public.vgk_daily_usage (
  subject_id uuid not null,            -- usuário (ou projeto, nas escritas online de jogo publicado)
  feature text not null check (char_length(feature) between 1 and 40),
  day date not null default (now() at time zone 'utc')::date,
  used integer not null default 0 check (used >= 0),
  updated_at timestamptz not null default now(),
  primary key (subject_id, feature, day)
);
alter table public.vgk_daily_usage enable row level security;
revoke all on public.vgk_daily_usage from anon, authenticated;

-- Pede _want unidades de _feature hoje (UTC) com teto _limit. Devolve quantas foram concedidas (0.._want).
-- _want negativo devolve (reembolso de algo que falhou), nunca abaixo de 0.
create or replace function public.vgk_quota_take(_subject uuid, _feature text, _want integer, _limit integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _day date := (now() at time zone 'utc')::date;
  _used integer;
  _grant integer;
begin
  if _subject is null or _feature is null or _want is null or _want = 0 then return 0; end if;
  insert into public.vgk_daily_usage (subject_id, feature, day, used) values (_subject, _feature, _day, 0)
    on conflict (subject_id, feature, day) do nothing;
  select used into _used from public.vgk_daily_usage where subject_id = _subject and feature = _feature and day = _day for update;
  if _want < 0 then
    _grant := greatest(_want, -_used);
  else
    _grant := least(_want, greatest(coalesce(_limit, 0) - _used, 0));
  end if;
  update public.vgk_daily_usage set used = used + _grant, updated_at = now() where subject_id = _subject and feature = _feature and day = _day;
  delete from public.vgk_daily_usage where day < _day - 14;
  return _grant;
end;
$$;
revoke execute on function public.vgk_quota_take(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.vgk_quota_take(uuid, text, integer, integer) to service_role;
