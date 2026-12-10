// @vitest-environment node
// VIBE_GITMOON_COUNT (10/12/2026): status e "Sync now" do conector GitMoon contam também os apps do Vibe Code.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { mergeSyncCandidates, vibeProjectIds } from "../../supabase/functions/_shared/gitmoonVibeFiles";

const ROOT = path.resolve(__dirname, "../..");
const A = "11111111-1111-1111-1111-111111111111";
const B = "22222222-2222-2222-2222-222222222222";
const C = "33333333-3333-3333-3333-333333333333";

describe("apps do Vibe Code no conector GitMoon", () => {
  it("ids só de checkpoints do cofre de projeto, únicos", () => {
    expect(vibeProjectIds([
      { project_repo: `cofre:${B}` },
      { project_repo: `cofre:${B.toUpperCase()}` },
      { project_repo: "kuboprotocol/app" },
      { project_repo: "cofre:5441b397" },
      { project_repo: `cofre:${C}` },
      {},
    ])).toEqual([B, C]);
  });

  it("junta generated_code + Vibe Code sem repetir, mais novos primeiro, com limite", () => {
    const html = [
      { id: A, updated_at: "2026-12-10T10:00:00Z", generated_code: "<html></html>" },
      { id: "x", updated_at: "2026-12-10T12:00:00Z", generated_code: "   " },
    ];
    const vibe = [
      { id: B, updated_at: "2026-12-10T11:00:00Z", generated_code: null },
      { id: C, updated_at: "2026-12-09T11:00:00Z", generated_code: null },
      { id: A, updated_at: "2026-12-10T10:00:00Z", generated_code: null },
    ];
    expect(mergeSyncCandidates(html, vibe, [B, C, A], 10).map((p) => p.id)).toEqual([B, A, C]);
    expect(mergeSyncCandidates(html, vibe, [B, C], 2).map((p) => p.id)).toEqual([B, A]);
    // projeto sem checkpoint do cofre e sem generated_code não conta
    expect(mergeSyncCandidates([], vibe, [B], 10).map((p) => p.id)).toEqual([B]);
  });

  it("gitmoon-sync usa os candidatos no status e no Sync now", () => {
    const src = readFileSync(path.join(ROOT, "supabase/functions/gitmoon-sync/index.ts"), "utf8");
    expect(src).toContain("syncCandidates(admin, userId, 500)");
    expect(src).toContain("syncCandidates(admin, callerUserId, limit)");
  });
});
