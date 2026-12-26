// MARKETING_SQUAD: seção "Esquadrão de Marketing" no menu "+" do compositor do Vertal Chat.
// Só aparece para a conta liberada (o servidor responde 404 para as outras, e aí nada é mostrado).
// Tocar num item só PREENCHE a caixa de mensagem (o usuário completa e envia); nada roda sozinho.
// Cada agente mostra o preço (créditos, da config do servidor); o total aparece no cartão de aprovação antes de rodar.
import { useEffect, useState } from 'react';
import { creditsText, loadSquadAccess, squadAgentFill, squadUiLang, type SquadCatalogItem } from '@/lib/marketingSquad/runSquad';
import { SQUAD_NAME, type SquadLang } from '../../../supabase/functions/_shared/marketingSquad/core';

const TEXT: Record<SquadLang, { full: string; fullFill: string; menu: string; menuFill: string; agents: string; limited: string }> = {
  pt: { full: 'Campanha completa', fullFill: 'Esquadrão de Marketing: monte uma campanha para ', menu: 'Ver os 15 agentes', menuFill: 'Esquadrão de Marketing', agents: 'Chamar um agente', limited: 'com limites' },
  en: { full: 'Full campaign', fullFill: 'Marketing Squad: build a campaign for ', menu: 'See the 15 agents', menuFill: 'Marketing Squad', agents: 'Call one agent', limited: 'with limits' },
  es: { full: 'Campaña completa', fullFill: 'Escuadrón de Marketing: arma una campaña para ', menu: 'Ver los 15 agentes', menuFill: 'Escuadrón de Marketing', agents: 'Llamar a un agente', limited: 'con límites' },
};

function useMarketingSquadCatalog(): SquadCatalogItem[] | null {
  const [catalog, setCatalog] = useState<SquadCatalogItem[] | null>(null);
  useEffect(() => {
    let alive = true;
    void loadSquadAccess(squadUiLang()).then((c) => { if (alive) setCatalog(c); });
    return () => { alive = false; };
  }, []);
  return catalog;
}

export function MarketingSquadMenuItems({ onPick }: { onPick: (text: string) => void }) {
  const catalog = useMarketingSquadCatalog();
  const [open, setOpen] = useState(false);
  if (!catalog?.length) return null;
  const lang = squadUiLang();
  const t = TEXT[lang];
  const item = 'w-full rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-secondary';
  return (
    <div data-testid="marketing-squad-menu">
      <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{SQUAD_NAME[lang]}</p>
      <ul>
        <li><button type="button" role="menuitem" className={item} onClick={() => onPick(t.fullFill)}>{t.full}</button></li>
        <li><button type="button" role="menuitem" className={item} onClick={() => onPick(t.menuFill)}>{t.menu}</button></li>
        <li>
          <button type="button" role="menuitem" aria-expanded={open} className={`${item} text-muted-foreground`} onClick={() => setOpen((v) => !v)}>
            {t.agents} {open ? '−' : '+'}
          </button>
        </li>
        {open && catalog.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              role="menuitem"
              title={a.role}
              className={`${item} pl-5`}
              onClick={() => onPick(squadAgentFill(lang, a.name))}
            >
              {a.name}
              {a.status === 'partial' && <span className="ml-1.5 text-[11px] text-muted-foreground">· {t.limited}</span>}
              {typeof a.credits === 'number' && <span className="ml-1.5 text-[11px] text-muted-foreground" data-testid="squad-agent-price">· {creditsText(a.credits, lang)}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
