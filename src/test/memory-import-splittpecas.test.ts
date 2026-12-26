// Vertal Dev · Importar memória — regressão do import da memória da Splittpecas (2026-12-07).
// Bugs: 1) os tópicos de "## Trabalho" foram parar em Habilidades (um tópico "- Stack: …" virava título e levava o
// resto da seção junto); 2) um tópico longo virou dois itens no meio da frase, em "(máx." / "1 a cada 30 min…".
import { describe, expect, it } from "vitest";
import {
  MEMORY_IMPORT_LIMITS,
  headingSection,
  sanitizeImportText,
  splitLongItem,
} from "../../supabase/functions/_shared/memoryImport/core";

const CAPACITOR_LINE =
  "App Android via Capacitor (pacote proposto com.splittpecas.app): versão 1.0.3 / versionCode 12 com área de Jogos e anúncio intersticial AdMob só ao sair dos Jogos (máx. 1 a cada 30 min e 2 por dia, nunca em login, carrinho ou pagamento). AAB/APK assinados já gerados; ainda não publicado na Play Store nem na App Store.";

const FIXTURE = `## Quem você é
- Splittpecas: marketplace de autopeças de São Paulo, domínio splittpecas.com.br.
- Parceria entre Laércio Borges e Erik Aguiar; a TI é tocada pela Vertal Company.
## Trabalho
- Stack: TanStack Start, Supabase, Asaas e Lalamove.
- Vende autopeças para oficinas e motoristas, com busca por peça ou código OEM.
- Pagamentos via Asaas (Pix e cartão) e entrega via Lalamove.
- Agente de IA PitStop ajuda a achar a peça certa.
## Projetos
- ${CAPACITOR_LINE}
- Site em produção em https://splittpecas.com.br.
## Preferências
- Nome sempre "Splittpecas", sem ç.
- Visual escuro e premium, sem cara de IA.
## Divulgação
- Posts no X e no Telegram com #Splittpecas.
`;

describe("Importar memória: regressão Splittpecas", () => {
  it("títulos em pt caem na seção certa", () => {
    for (const [h, s] of [
      ["## Trabalho", "work"], ["## Seu trabalho", "work"], ["## Meu trabalho", "work"], ["## Work", "work"],
      ["Trabalho", "work"], ["Seu trabalho", "work"], ["**Trabalho**", "work"],
      ["## Quem você é", "who"], ["Quem você é", "who"], ["## Preferências", "preferences"], ["Preferências", "preferences"],
      ["## Divulgação", "other"], ["## Qualquer coisa", "other"],
    ] as const) expect(headingSection(h), h).toBe(s);
  });

  it("bug 1: tópico '- Stack: …' debaixo de '## Trabalho' fica em Trabalho e não leva a seção para Habilidades", () => {
    const r = sanitizeImportText("## Trabalho\n- Stack: React e Supabase\n- Entrega via Lalamove.\n- **Tecnologias:** Tailwind\n## Preferências\n- Tom direto.");
    expect(r.sections.work).toEqual(["Stack: React e Supabase", "Entrega via Lalamove.", "Tecnologias: Tailwind"]);
    expect(r.sections.skills).toEqual([]);
    expect(r.sections.preferences).toEqual(["Tom direto."]);
  });

  it("sem título em bloco, '**Trabalho:** …' e 'Projetos: …' continuam valendo como título", () => {
    const r = sanitizeImportText("**Quem eu sou:** Laércio\n- **Trabalho:** fundador da Vertal\n- Stack: React");
    expect(r.sections.who).toEqual(["Laércio"]);
    expect(r.sections.skills).toEqual(["React"]);
    expect(r.sections.work).toEqual(["fundador da Vertal"]);
  });

  it("bug 2: número no meio da frase (depois de 'máx.') não abre item novo; um tópico = um item", () => {
    expect(CAPACITOR_LINE.length).toBeGreaterThan(300);
    const r = sanitizeImportText(`## Projetos\n- ${CAPACITOR_LINE}`);
    expect(r.sections.projects).toEqual([CAPACITOR_LINE]);
  });

  it("splitLongItem só quebra em fim de frase de verdade, fora de parênteses e sem abreviação", () => {
    expect(splitLongItem(CAPACITOR_LINE)).toEqual([CAPACITOR_LINE]);
    const a = "Primeira frase bem comprida com detalhes (ex. React, máx. 2 por dia). ".repeat(4).trim();
    const b = "Segunda frase. ".repeat(3).trim();
    const parts = splitLongItem(`${a} ${b}`, 300);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) {
      expect(p.length).toBeLessThanOrEqual(300);
      expect(p).not.toMatch(/^\d/);
      expect(p).not.toMatch(/\((?:ex|máx)\.$/);
    }
    expect(parts.join(" ")).toBe(`${a} ${b}`);
  });

  it("fixture inteiro: um item por tópico, cada um na sua seção", () => {
    const r = sanitizeImportText(FIXTURE);
    const bullets = FIXTURE.split("\n").filter((l) => l.startsWith("- ")).length;
    expect(r.items).toBe(bullets);
    expect(r.dropped).toBe(0);
    expect(r.sections.who).toHaveLength(2);
    expect(r.sections.work).toEqual([
      "Stack: TanStack Start, Supabase, Asaas e Lalamove.",
      "Vende autopeças para oficinas e motoristas, com busca por peça ou código OEM.",
      "Pagamentos via Asaas (Pix e cartão) e entrega via Lalamove.",
      "Agente de IA PitStop ajuda a achar a peça certa.",
    ]);
    expect(r.sections.skills).toEqual([]);
    expect(r.sections.projects).toEqual([CAPACITOR_LINE, "Site em produção em https://splittpecas.com.br."]);
    expect(r.sections.preferences).toHaveLength(2);
    expect(r.sections.other).toEqual(["Posts no X e no Telegram com #Splittpecas."]);
    for (const s of Object.values(r.sections)) for (const i of s) expect(i.length).toBeLessThanOrEqual(MEMORY_IMPORT_LIMITS.itemChars);
  });
});
