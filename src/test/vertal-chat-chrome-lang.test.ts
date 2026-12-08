import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chatDisclaimerText, chatLiveHeader } from '@/components/vertal-chat/chatChromeLang';
import { kindLabel } from '@/lib/chatAgent/chatCardLang';
import { KIND_LABEL } from '@/lib/chatAgent/artifacts';

// Bug 08/12/2026: numa conversa em inglês o cabeçalho do painel do app dizia "Aplicativo" e o aviso
// "O Vertal Chat pode errar…" ficava em português.
describe('Vertal Chat · cabeçalho do painel e aviso no idioma da conversa', () => {
  it('aviso segue o idioma; null/pt = texto de sempre', () => {
    expect(chatDisclaimerText(null)).toBe('O Vertal Chat pode errar. Cada criação usa os créditos da ferramenta correspondente.');
    expect(chatDisclaimerText('pt')).toBe(chatDisclaimerText(null));
    expect(chatDisclaimerText('en')).toMatch(/^Vertal Chat can make mistakes\./);
    expect(chatDisclaimerText('es')).toMatch(/^Vertal Chat puede equivocarse\./);
  });

  it('cabeçalho "Aplicativo" vira App/Aplicación; outros tipos ficam como sempre', () => {
    expect(kindLabel('app', KIND_LABEL.app, 'en')).toBe('App');
    expect(kindLabel('app', KIND_LABEL.app, 'es')).toBe('Aplicación');
    expect(kindLabel('app', KIND_LABEL.app, null)).toBe('Aplicativo');
    expect(kindLabel('doc', KIND_LABEL.doc, 'en')).toBe(KIND_LABEL.doc);
  });

  it('VertalChat usa os textos no idioma da conversa (sem texto fixo em português)', () => {
    const src = readFileSync('src/components/vertal-chat/VertalChat.tsx', 'utf-8');
    expect(src).not.toContain("'O Vertal Chat pode errar.");
    expect(src).toContain('chatDisclaimerText(chromeLang)');
    expect(src).toContain('kindLabel(openArtifact.kind, KIND_LABEL[openArtifact.kind], chromeLang)');
    expect(src).not.toMatch(/openArtifact \? KIND_LABEL\[openArtifact\.kind\] :/);
  });

  it('cabeçalho do app em construção ("Construindo aplicativo…" / "Prévia ao vivo") segue o idioma; null/pt = de sempre', () => {
    expect(chatLiveHeader(null)).toEqual({ title: 'Construindo aplicativo…', hint: 'Prévia ao vivo', artifact: 'Artefato' });
    expect(chatLiveHeader('pt')).toEqual(chatLiveHeader(null));
    expect(chatLiveHeader('en')).toEqual({ title: 'Building app…', hint: 'Live preview', artifact: 'Artifact' });
    expect(chatLiveHeader('es').hint).toBe('Vista previa en vivo');
    const src = readFileSync('src/components/vertal-chat/VertalChat.tsx', 'utf-8');
    expect(src).not.toContain("'Construindo aplicativo…'");
    expect(src).not.toContain("? 'Prévia ao vivo'");
    expect(src).toContain('chatLiveHeader(chromeLang).title');
    expect(src).toContain('chatLiveHeader(chromeLang).hint');
  });
});
