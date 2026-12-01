import { ChevronDown } from "lucide-react";
import { installGuideCopy } from "@/lib/vertalNodeInstallGuide";

/**
 * "Como instalar no Android": o que o navegador e o Google Play Protect mostram ao instalar o APK
 * do Vertal Node fora do Google Play. Fechado por padrão, abre num toque.
 */
export default function VertalNodeInstallGuide({ partner }: { partner?: string | null }) {
  const copy = installGuideCopy(partner);
  return (
    <details
      lang="pt-BR"
      className="group rounded-xl border border-border/60 bg-background/40 p-3"
      data-testid="vertal-node-install-guide"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-medium text-foreground [&::-webkit-details-marker]:hidden">
        {copy.title}
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-3 space-y-4 text-xs leading-relaxed text-muted-foreground">
        <p>{copy.intro}</p>
        {copy.sections.map((s) => (
          <section key={s.id} className="space-y-2" data-testid={`vertal-node-install-guide-${s.id}`}>
            <h4 className="text-sm font-medium text-foreground">{s.title}</h4>
            {s.paragraphs?.map((p) => <p key={p}>{p}</p>)}
            {s.steps && (
              <ol className="list-decimal space-y-1 pl-5">
                {s.steps.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ol>
            )}
            {s.bullets && (
              <ul className="list-disc space-y-1 pl-5">
                {s.bullets.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            )}
            {s.notes?.map((n) => (
              <p key={n} className="text-foreground">
                {n}
              </p>
            ))}
          </section>
        ))}
      </div>
    </details>
  );
}
