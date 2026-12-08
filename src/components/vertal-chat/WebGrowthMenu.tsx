// WEB_GROWTH: seção "Crescer na internet" no menu "+" do compositor do Vertal Chat.
// Só aparece para a conta liberada (o servidor responde 404 para as outras, e aí nada é mostrado).
// Tocar num item só PREENCHE a caixa de mensagem; a tela completa abre em /crescer.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { growthUiLang, isWebGrowthBuildEnabled, loadGrowthAccess, WEB_GROWTH_ROUTE, type GrowthAccess } from '@/lib/webGrowth/client';
import { GROWTH_UI } from '@/lib/webGrowth/i18n';

const FILL = {
  pt: { radar: 'Crescer na internet: rode o radar no meu nicho', drafts: 'Crescer na internet: escreva 3 rascunhos de post para o X com fontes', report: 'Crescer na internet: relatório de hoje', setup: 'Crescer na internet: quero configurar meu nicho' },
  en: { radar: 'Grow online: run the radar on my niche', drafts: 'Grow online: write 3 sourced X post drafts', report: 'Grow online: today’s report', setup: 'Grow online: set up my niche' },
  es: { radar: 'Crecer en internet: corre el radar en mi nicho', drafts: 'Crecer en internet: escribe 3 borradores para X con fuentes', report: 'Crecer en internet: informe de hoy', setup: 'Crecer en internet: configurar mi nicho' },
} as const;

export function WebGrowthMenuItems({ onPick }: { onPick: (text: string) => void }) {
  const [access, setAccess] = useState<GrowthAccess | null>(null);
  useEffect(() => {
    let alive = true;
    void loadGrowthAccess().then((a) => { if (alive) setAccess(a); });
    return () => { alive = false; };
  }, []);
  if (!access) return null;
  const lang = growthUiLang();
  const f = FILL[lang];
  const t = GROWTH_UI[lang];
  const item = 'w-full rounded-lg px-2.5 py-1.5 text-left text-sm hover:bg-secondary';
  return (
    <div data-testid="web-growth-menu">
      <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{t.title}</p>
      <ul>
        {access.configured ? (
          <>
            <li><button type="button" role="menuitem" className={item} onClick={() => onPick(f.radar)}>{t.radar}</button></li>
            <li><button type="button" role="menuitem" className={item} onClick={() => onPick(f.drafts)}>{t.makeDrafts}</button></li>
            <li><button type="button" role="menuitem" className={item} onClick={() => onPick(f.report)}>{t.report}</button></li>
          </>
        ) : (
          <li><button type="button" role="menuitem" className={item} onClick={() => onPick(f.setup)}>{t.setup}</button></li>
        )}
        {isWebGrowthBuildEnabled() && <li><Link role="menuitem" className={`${item} block text-muted-foreground`} to={WEB_GROWTH_ROUTE}>{t.title} →</Link></li>}
      </ul>
    </div>
  );
}
