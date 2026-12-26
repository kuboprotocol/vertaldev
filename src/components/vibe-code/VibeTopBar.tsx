import { APP_NAME } from '@/config/brand'
import { Download, Monitor, Laptop, Tablet, Smartphone, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { VibeCreditMeter } from "./VibeCreditMeter";
import { VertalCodeAiEntryButton } from "@/components/vertal-code-ai/VertalCodeAiEntryButton";
import { useVibeUiT } from "@/lib/vibeUiText"; // VIBE_UI_I18N: rótulos no idioma do usuário
import { AgentKitSlot } from "@/components/agent-kit/AgentKitSlot"; // VERTAL Code AI · Agent Kit (desligado sem VITE_VERTAL_AGENT_KIT)

export function VibeTopBar() {
  const vibeUiT = useVibeUiT(); // VIBE_UI_I18N
  const handleDownload = () => {
    toast(`Download ${APP_NAME}`, {
      description: vibeUiT.downloadDescription, // VIBE_UI_I18N
      action: {
        label: vibeUiT.downloadAction, // VIBE_UI_I18N
        onClick: () => window.open('https://vertal.dev/download', '_blank'),
      },
    });
  };

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-border/40 bg-background/60 px-4 backdrop-blur-xl md:px-6">
      <div className="flex min-w-0 items-center gap-4">
        <div className="flex min-w-0 items-center gap-2 text-sm font-medium">
          <span className="hidden text-muted-foreground sm:inline">{vibeUiT.projects}</span>
          <span className="hidden text-muted-foreground sm:inline">/</span>
          <span className="truncate text-foreground">kubovibe</span>
          <Badge variant="outline" className="ml-2 hidden border-primary/20 bg-primary/5 text-primary sm:inline-flex">
            v0.1.0-alpha
          </Badge>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        {/* VERTAL Code AI: não renderiza nada com VITE_VERTAL_CODE_AI desligado (padrão). */}
        <VertalCodeAiEntryButton from="vibe" />
        <AgentKitSlot from="vibe" />{/* VERTAL Code AI · Agent Kit: botão Criar agente no Vibe Code; não renderiza nada desligado */}
        <VibeCreditMeter />

        <div className="hidden items-center gap-1 rounded-full border border-border/60 bg-background/40 p-1 md:flex">
          <Button variant="ghost" size="icon" className="h-7 w-7 rounded-full text-muted-foreground">
            <Monitor className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7 rounded-full text-muted-foreground">
            <Laptop className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7 rounded-full text-muted-foreground">
            <Tablet className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-7 w-7 rounded-full text-muted-foreground">
            <Smartphone className="h-3.5 w-3.5" />
          </Button>
        </div>

        <Button 
          variant="outline" 
          size="sm" 
          className="h-8 gap-2 border-primary/20 hover:bg-primary/5"
          onClick={handleDownload}
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{vibeUiT.downloadApp}</span>
          <span className="sm:hidden text-[10px]">App</span>
        </Button>

        <Button size="sm" className="h-8 gap-2 bg-primary text-primary-foreground shadow-[0_0_15px_rgba(201,148,26,0.2)]">
          <ExternalLink className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{vibeUiT.visitLive}</span>
        </Button>
      </div>
    </header>
  );
}
