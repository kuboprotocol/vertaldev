// Lê o client id do GitLab do Vertal Fluxos (supabase/functions/_shared/fluxosApps.ts) para o teste conferir que é o mesmo.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const src = readFileSync(fileURLToPath(new URL("../../supabase/functions/_shared/fluxosApps.ts", import.meta.url)), "utf8");
export const GITLAB_CLIENT_ID = /GITLAB:\s*"([0-9a-f]+)"/.exec(src)?.[1] ?? "";
