import { APP_PERMISSIONS, type AppPermission, type AppPermissions } from "@/lib/vertalApps/core";
import type { appsT } from "@/lib/vertalApps/i18n";

type T = ReturnType<typeof appsT>;

/** Cartão de permissões: tudo desligado por padrão, cada item com uma linha dizendo o que libera. */
export function PermissionsList({ perms, onChange, t, disabled }: { perms: AppPermissions; onChange: (next: AppPermissions) => void; t: T; disabled?: boolean }) {
  return (
    <div className="divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white" data-testid="vertal-apps-permissions">
      {APP_PERMISSIONS.map((k: AppPermission) => {
        const on = perms[k];
        const label = t[`perm_${k}` as keyof T] as string;
        const desc = t[`perm_${k}_d` as keyof T] as string;
        return (
          <label key={k} className="flex cursor-pointer items-start gap-3 px-4 py-3">
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-medium text-neutral-900">{label}</span>
              <span className="block text-[13px] leading-snug text-neutral-500">{desc}</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={on}
              aria-label={label}
              disabled={disabled}
              data-perm={k}
              onClick={() => onChange({ ...perms, [k]: !on })}
              className={`mt-0.5 inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors ${on ? "bg-neutral-900" : "bg-neutral-300"} disabled:opacity-50`}
            >
              <span className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${on ? "translate-x-[18px]" : "translate-x-0.5"}`} />
            </button>
          </label>
        );
      })}
    </div>
  );
}
