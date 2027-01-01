import { describe, expect, it, vi } from "vitest";
import { bundleProject } from "@/lib/vibePreview/bundle";

describe("Preview: entrada que não existe", () => {
  it("falha com o nome do arquivo em vez de montar uma tela branca", async () => {
    const esbuild = { initialize: vi.fn(), build: vi.fn() };
    await expect(bundleProject([{ path: "index.html", content: "" }], ["src/main.tsx"], esbuild as never)).rejects.toThrow("src/main.tsx");
    expect(esbuild.build).not.toHaveBeenCalled();
  });
});
