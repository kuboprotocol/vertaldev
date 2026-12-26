// Vertal Dev · Skills Vertal: páginas públicas da documentação (en + pt-BR).
import { describe, expect, it } from "vitest";
import { SKILLS_CATALOG_NOTICE_URL, SKILLS_DOCS, SKILLS_DOCS_PATHS, isSkillsDocsSeoEnabled } from "../config/skillsCatalogDocs";
import { renderSkillsDocsPage, renderSkillsDocsPages, skillsDocsFile, skillsDocsUrls } from "../../vite-plugins/skillsCatalogDocs";
import { DESCRIPTION_MAX, DOCS_OVERVIEW, TITLE_MAX } from "../config/seo";
import { sitemapUrls, staticSeoPagePaths } from "../../vite-plugins/seo";

describe("Skills Vertal · documentação", () => {
  it("en (x-default) e pt-BR com caminhos estáveis, arquivos .html, sitemap e lista da /docs", () => {
    expect(SKILLS_DOCS_PATHS).toEqual({ en: "/docs/vertal-skills", "pt-BR": "/docs/skills-vertal" });
    expect([...renderSkillsDocsPages({ origin: "https://vertal.dev" }).keys()]).toEqual(["docs/vertal-skills.html", "docs/skills-vertal.html"]);
    expect(skillsDocsUrls("https://vertal.dev")).toEqual(["https://vertal.dev/docs/vertal-skills", "https://vertal.dev/docs/skills-vertal"]);
    expect(skillsDocsFile(SKILLS_DOCS[1])).toBe("docs/skills-vertal.html");
    expect(staticSeoPagePaths()).toEqual(expect.arrayContaining(["/docs/vertal-skills", "/docs/skills-vertal"]));
    expect(sitemapUrls("https://vertal.dev")).toEqual(expect.arrayContaining(["https://vertal.dev/docs/skills-vertal"]));
    expect(DOCS_OVERVIEW.some((d) => d.id === "vertal-skills")).toBe(true);
    expect(isSkillsDocsSeoEnabled({})).toBe(true);
    expect(isSkillsDocsSeoEnabled({ VERTAL_SKILLS_DOCS_SEO: "false" })).toBe(false);
  });
  it("texto inteiro no HTML, canonical, hreflang, JSON-LD, NOTICE e namespaces", () => {
    for (const c of SKILLS_DOCS) {
      const html = renderSkillsDocsPage(c, { origin: "https://vertal.dev" });
      expect(html).toContain(`<link rel="canonical" href="https://vertal.dev${c.path}" />`);
      expect(html).toContain('hreflang="x-default" href="https://vertal.dev/docs/vertal-skills"');
      expect(html).toContain('"@type":"FAQPage"');
      expect(html).toContain(SKILLS_CATALOG_NOTICE_URL);
      expect(html).toContain("<code>vertal.*</code>");
      expect(html).toContain("<code>skill.obra.test-driven-development</code>");
      for (const app of ["Vertal Chat", "Vibe Code", "LOUCA", "MABUX", "Picucho"]) expect(html).toContain(app);
      expect(html).not.toMatch(/<script src=/);
      expect(c.description.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
      const title = /<title>(.*?)<\/title>/.exec(html)![1];
      expect(title.length).toBeLessThanOrEqual(TITLE_MAX);
    }
    const pt = renderSkillsDocsPage(SKILLS_DOCS[1]);
    for (const t of ["5.000", "1.000", "3.515", "1.485", "162", "Sem promessa vazia", "grátis", "no máximo 3"]) expect(pt).toContain(t);
  });
  it("sem preço novo e sem promessa: nada de valores em créditos ou dinheiro, nada de 'para sempre'", () => {
    const all = JSON.stringify(SKILLS_DOCS);
    expect(all).not.toMatch(/US\$|R\$|\$\d|\d+\s*(créditos|credits)\b/i);
    expect(all).not.toMatch(/forever|para sempre|unlimited|ilimitad/i);
  });
});
