import VibeCodeLayout from "@/components/vibe-code/VibeCodeLayout";
import { LoucaBackBar } from "@/components/louca/LoucaBackBar"; // LOUCA → Vibe Code: "Voltar pra LOUCA" só quando veio da LOUCA

export default function VibeCodePage() {
  return (
    <>
      <VibeCodeLayout />
      <LoucaBackBar />
    </>
  );
}
