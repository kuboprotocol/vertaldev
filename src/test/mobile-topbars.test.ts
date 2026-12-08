import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { builderMobileTopbarOn } from '@/components/builder/builderMobileTopbar';

// Bug 08/12/2026 (iPhone 13, 390×844): no /creative/chat a barra de cima passava da tela e "Só no chat" e os créditos
// ficavam inalcançáveis (x 396–568); no /builder o "Publicar 🚀" ficava em x 458–556 numa barra de 567 px.
describe('Barras de cima no celular', () => {
  it('chat: a barra rola na horizontal e os botões não encolhem nem quebram linha', () => {
    const src = readFileSync('src/components/vertal-chat/VertalChat.tsx', 'utf-8');
    const header = src.match(/<header data-testid="vertal-chat-header" className="([^"]+)"/)?.[1] ?? '';
    expect(header).toContain('overflow-x-auto');
    expect(header).toContain('[scrollbar-width:none]');
    expect(src).toContain("'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-medium transition'");
    expect(src).toMatch(/className="inline-flex shrink-0 items-center gap-1\.5 whitespace-nowrap rounded-full border border-border\/60[^"]*"\s+aria-label=\{`\$\{chat\.credits\} créditos/);
  });

  it('builder: flag só liga com "true"; ligada esconde selo e contador abaixo de sm, desligada = de antes', () => {
    expect(builderMobileTopbarOn('true')).toBe(true);
    expect(builderMobileTopbarOn(undefined)).toBe(false);
    expect(builderMobileTopbarOn('false')).toBe(false);
    const src = readFileSync('src/components/builder/BuilderToolbar.tsx', 'utf-8');
    expect(src.match(/builderMobileTopbarOn\(\) \? 'hidden sm:flex' : 'flex'/g)?.length).toBe(2);
    expect(src).toContain('Publicar 🚀');
    expect(readFileSync('.env.production', 'utf-8')).toMatch(/^VITE_BUILDER_MOBILE_TOPBAR=true$/m);
  });
});
