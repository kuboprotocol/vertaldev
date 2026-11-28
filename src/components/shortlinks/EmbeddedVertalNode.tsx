import { useMemo } from "react";
import VertalNodeCard from "@/components/shortlinks/VertalNodeCard";
import { getEmbeddedNodeBridge } from "@/lib/vertalNodeEmbedded";

/**
 * Vertal Node dentro do app nativo do Vertal Dev (Android Capacitor / Electron): o card com o botão
 * ATIVAR que liga o SDK embutido sem sair do app. Não renderiza nada na web, no iOS, com o flag
 * VITE_VERTAL_NODE_EMBEDDED_SDK desligado (padrão) ou num build nativo sem o plugin.
 */
export default function EmbeddedVertalNode() {
  const bridge = useMemo(() => getEmbeddedNodeBridge(), []);
  if (!bridge) return null;
  return (
    <div data-testid="embedded-vertal-node">
      <VertalNodeCard embedded={bridge} />
    </div>
  );
}
