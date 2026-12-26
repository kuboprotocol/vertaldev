// Ferramentas visíveis para este usuário no layout novo (VERTAL_APP_SHELL). Reaproveita os MESMOS interruptores e
// liberações do servidor que cada tela já usa (com cache), então o menu nunca mostra algo que a tela vai recusar.
import { useMemo } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { canAccessVibePay } from '@/config/vibePayGate';
import { useSniperPayAccess } from '@/lib/sniperpay/access';
import { useVertalTradeAccess } from '@/lib/vertalTrade/client';
import { useVertalCrmAccess } from '@/lib/vertalCrm/client';
import { useVertalProspectorAccess } from '@/lib/vertalProspector/client';
import { useVertalGrowthAccess } from '@/lib/vertalGrowth/client';
import { useVertalCodeAiAccess } from '@/lib/vertalCodeAi/access';
import { useLoucaAccess } from '@/lib/louca/client';
import { usePicuchoAccess } from '@/lib/picucho/client';
import { useAgentKitAccess } from '@/lib/agentKit/client';
import { SHELL_FUNCTIONS, visibleFunctions, type ShellFunction, type ShellGate } from '@/lib/vertalShell/functions';

export function useShellFunctions(): ShellFunction[] {
  const { user } = useAuth();
  const sniperpay = useSniperPayAccess();
  const trade = useVertalTradeAccess();
  const crm = useVertalCrmAccess();
  const prospector = useVertalProspectorAccess();
  const growth = useVertalGrowthAccess();
  const codeAi = useVertalCodeAiAccess();
  const louca = useLoucaAccess().access;
  const picucho = usePicuchoAccess();
  const agentKit = useAgentKitAccess().access;
  const email = user?.email ?? null;

  return useMemo(() => {
    const gates: Record<ShellGate, boolean> = {
      vibePay: canAccessVibePay(email),
      sniperpay: sniperpay.state === 'enabled',
      trade: trade === 'allowed',
      crm: crm === 'allowed',
      prospector: prospector === 'allowed',
      growth: growth === 'allowed',
      codeAi: codeAi === 'allowed',
      louca: louca === 'allowed',
      picucho: picucho === 'allowed',
      agentKit: agentKit === 'allowed',
    };
    return visibleFunctions(SHELL_FUNCTIONS, gates);
  }, [email, sniperpay.state, trade, crm, prospector, growth, codeAi, louca, picucho, agentKit]);
}
