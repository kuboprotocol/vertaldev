/** Vertal Apps · "Meus apps instalados" (/apps/): o que está neste aparelho, permissões de cada um e remover. */
import { useMemo, useState } from "react";
import { appBase, APP_PERMISSIONS, readRegistry, removeInstalled, type InstalledApp } from "@/lib/vertalApps/core";
import { deleteAppFromDevice } from "@/lib/vertalApps/snapshot";
import { appsT, deviceAppsLang } from "@/lib/vertalApps/i18n";
import { AppBadge } from "./AppShell";

export default function MyApps() {
  const t = appsT(useMemo(deviceAppsLang, []));
  const [apps, setApps] = useState<InstalledApp[]>(() => readRegistry(localStorage));
  const [note, setNote] = useState<string | null>(null);

  const remove = async (id: string) => {
    if (!window.confirm(t.removeConfirm)) return;
    await deleteAppFromDevice(id);
    setApps(removeInstalled(localStorage, id));
    setNote(t.removedOsHint);
  };

  return (
    <div className="min-h-[100dvh] bg-neutral-50 px-5 py-10 font-sans text-neutral-900" data-testid="vertal-my-apps">
      <div className="mx-auto max-w-lg">
        <h1 className="text-[24px] font-semibold tracking-tight">{t.myApps}</h1>
        <p className="mt-1 text-[14px] text-neutral-500">{t.safety}</p>
        {note && <p role="status" className="mt-4 rounded-lg border border-neutral-200 bg-white px-4 py-3 text-[14px] text-neutral-700">{note}</p>}
        {apps.length === 0 ? (
          <p className="mt-8 text-[15px] text-neutral-500">{t.myAppsEmpty}</p>
        ) : (
          <ul className="mt-6 divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
            {apps.map((a) => {
              const on = APP_PERMISSIONS.filter((k) => a.permissions[k]).map((k) => t[`perm_${k}` as const]);
              return (
                <li key={a.id} className="px-4 py-4">
                  <AppBadge id={a.id} name={a.name} version={a.version} color={a.color} />
                  <p className="mt-2 text-[13px] text-neutral-500">
                    {t.permissions}: {on.length ? on.join(", ") : "—"}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <a href={appBase(a.id)} className="rounded-lg bg-neutral-900 px-4 py-2 text-[14px] font-medium text-white">{t.open}</a>
                    <a href={`${appBase(a.id)}?menu=1`} className="rounded-lg border border-neutral-300 px-4 py-2 text-[14px] text-neutral-900">{t.permissions}</a>
                    <button type="button" onClick={() => void remove(a.id)} className="rounded-lg border border-red-200 px-4 py-2 text-[14px] text-red-700">{t.remove}</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <a href="/" className="mt-8 inline-block text-[14px] font-medium text-neutral-900 underline underline-offset-4">{t.backToVertal}</a>
      </div>
    </div>
  );
}
