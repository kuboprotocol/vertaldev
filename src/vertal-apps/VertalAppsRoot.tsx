/**
 * Vertal Apps · raiz das páginas /apps/* (montada por main.tsx no lugar do App quando VITE_VERTAL_APPS_INSTALL=true).
 * Fora do App.tsx de propósito: o motor e as rotas existentes ficam intocados.
 */
import { lazy, Suspense } from "react";
import { parseAppsPath } from "@/lib/vertalApps/core";

const AppShell = lazy(() => import("./AppShell"));
const MyApps = lazy(() => import("./MyApps"));

export default function VertalAppsRoot() {
  const route = parseAppsPath(window.location.pathname);
  return (
    <Suspense fallback={<div className="min-h-[100dvh] bg-neutral-50" />}>
      {route?.kind === "app" ? <AppShell id={route.id} /> : <MyApps />}
    </Suspense>
  );
}
