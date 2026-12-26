// @vitest-environment node
// VIBE_HEALTH (10/12/2026): revisão ao vivo do Vibe Code na conta do Laércio.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { vibeReplyTense } from "../../supabase/functions/_shared/vibeReplyTense";
import * as guard from "../../scripts/vertal-code-ai/engine-guard.mjs";

const ROOT = path.resolve(__dirname, "../..");
const read = (f: string) => readFileSync(path.join(ROOT, f), "utf8");
const list = "Preparei 17 arquivo(s) para você revisar: `package.json`, `index.html`. Toque numa caixinha de código para abrir o arquivo; quando estiver bom, aplique as alterações.";

describe("vibeReplyTense: arquivos prontos → sem promessa de próxima volta", () => {
  it("caso real 1 (landing Pão Quente): tira 'Primeiro o plano…; na próxima volta entrego o código completo.'", () => {
    const r = vibeReplyTense(`Vou montar a landing da Pão Quente com hero, cardápio de 4 itens, horário e um botão fixo de WhatsApp. Primeiro o plano dos arquivos; na próxima volta entrego o código completo.\n\n${list}`, { filesReady: true });
    expect(r).toBe(`Vou montar a landing da Pão Quente com hero, cardápio de 4 itens, horário e um botão fixo de WhatsApp.\n\n${list}`);
  });
  it("caso real 2 (app com login): tira 'Próximo passo: você conecta o Supabase e eu gero os arquivos.'", () => {
    const r = vibeReplyTense(`Vou montar um app de tarefas com login por e-mail e senha usando o Supabase (auth + tabela com RLS), no tema Hedgerow. Próximo passo: você conecta o Supabase e eu gero os arquivos.\n\n${list}`, { filesReady: true });
    expect(r.split("\n\n")[0]).toBe("Vou montar um app de tarefas com login por e-mail e senha usando o Supabase (auth + tabela com RLS), no tema Hedgerow.");
  });
  it("caso real 3 (L2): tira o 'Confirma esse foco?' solto no fim do resumo", () => {
    const r = vibeReplyTense(`Entendi: você quer uma L2 OP Stack chamada Hark Smoke Chat. Vou construir um painel web pronto para você rodar. Confirma esse foco?\n\n${list}\n\nPara a aplicação funcionar, falta só uma coisa:\n- Web3`, { filesReady: true });
    expect(r).not.toContain("Confirma esse foco?");
    expect(r).toContain("Para a aplicação funcionar");
    expect(r.startsWith("Entendi: você quer uma L2 OP Stack chamada Hark Smoke Chat.")).toBe(true);
  });
  it("inglês e espanhol", () => {
    expect(vibeReplyTense(`I'll build the bakery page. In the next turn I'll deliver the full code.\n\nI prepared 3 file(s)`, { filesReady: true })).toBe("I'll build the bakery page.\n\nI prepared 3 file(s)");
    expect(vibeReplyTense(`Haré la página. En la próxima vuelta entrego el código completo.\n\nPreparé 3 archivo(s)`, { filesReady: true })).toBe("Haré la página.\n\nPreparé 3 archivo(s)");
  });
  it("nada muda: sem arquivos nesta rodada, perguntas de verdade, resumo sem promessa, tudo seria apagado", () => {
    const q = "Na próxima volta entrego o código. Confirma esse foco?";
    expect(vibeReplyTense(q, { filesReady: false })).toBe(q);
    const real = `Vou montar.\n\n${list}\n\nAntes de seguir, preciso saber: qual o número do WhatsApp?`;
    expect(vibeReplyTense(real, { filesReady: true })).toBe(real);
    const plain = `Troco o acento pêssego por um verde claro e crio a seção de depoimentos.\n\n${list}`;
    expect(vibeReplyTense(plain, { filesReady: true })).toBe(plain);
    const only = `Primeiro o plano dos arquivos.\n\n${list}`;
    expect(vibeReplyTense(only, { filesReady: true })).toBe(list);
    expect(vibeReplyTense("", { filesReady: true })).toBe("");
  });
});

describe("Vibe Code: checkpoints do projeto e Live Preview", () => {
  it("Checkpoints filtrados pelo cofre do projeto e rollback com o projeto", () => {
    const layout = read("src/components/vibe-code/VibeCodeLayout.tsx");
    expect(layout).toContain("<VibeCheckpointTimeline projectRepo={projectId ? `cofre:${projectId}` : undefined} projectId={projectId || undefined} />");
    expect(layout).not.toContain("<VibeCheckpointTimeline projectRepo={undefined} />");
    const tl = read("src/components/vibe-code/VibeCheckpointTimeline.tsx");
    expect(tl).toContain("revertCheckpointId: checkpoint.id, ...(projectId ? { projectId } : {})");
    expect(tl).toContain('query.eq("project_repo", projectRepo)');
    // o rótulo do cofre no servidor é o mesmo "cofre:<projeto>"
    expect(read("supabase/functions/vibe-code-agent/index.ts")).toContain("label: `cofre:${projectId ?? userId}`");
  });
  it("Live Preview com altura mínima", () => {
    expect(read("src/components/vibe-code/VibeCodeLayout.tsx")).toContain('className="flex-1 flex flex-col min-h-[480px]"');
  });
  it("motor: as 2 linhas da resposta são novas e marcadas", () => {
    const lines = read("supabase/functions/vibe-code-agent/index.ts").split("\n").filter((l) => /vibeReplyTense/.test(l));
    expect(lines.length).toBe(2);
    for (const l of lines) expect(l).toMatch(/VIBE_HEALTH/);
  });
});

describe("engine guard", () => {
  it("só as linhas VIBE_HEALTH entram; outra mudança nesses arquivos ainda falha", () => {
    const other = [
      "src/components/vibe-code/VibeCodeLayout.tsx: linha existente removida/alterada: const x = 1;",
      "supabase/functions/vibe-code-agent/index.ts: linha nova fora do conector: const y = 2;",
    ];
    expect(guard.vibeHealthAllow([...other], null)).toEqual(other);
    let res: { violations: string[] } | null = null;
    try {
      res = guard.checkEngine("origin/main");
    } catch {
      return; // checkout raso sem origin/main
    }
    expect(res!.violations).toEqual([]);
  });
});

describe("Live Preview: aba Rede fechada não ocupa espaço", () => {
  it("TabsContent da Rede some quando inativa (a classe flex vencia o hidden do Radix)", () => {
    expect(read("src/components/vibe-code/VibeCodeLayout.tsx")).toContain('justify-center data-[state=inactive]:hidden">');
  });
});
