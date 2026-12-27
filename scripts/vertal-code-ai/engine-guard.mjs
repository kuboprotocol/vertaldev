// Guarda do VERTAL Code AI: prova que ESTE branch não altera o motor existente
// (Vibe Code, sistemas de jogos, código e design). Compara com o ponto em que o branch
// saiu da base (git merge-base), então mudanças de OUTROS PRs no main não interferem.
//
//   node scripts/vertal-code-ai/engine-guard.mjs                 # base = origin/main
//   node scripts/vertal-code-ai/engine-guard.mjs --base origin/x
//
// Regras: nenhum arquivo protegido pode mudar, exceto os de FLAGGED, e nesses só podem
// ENTRAR linhas do VERTAL Code AI (nenhuma linha existente removida ou alterada).
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** Pastas e arquivos protegidos (motor do Vibe Code + sistemas de jogos, código e design). */
export const PROTECTED = [
  // Motor do Vibe Code (agente, roteamento de modelos, plano, revisão, memória)
  'supabase/functions/vibe-code-agent',
  'supabase/functions/vibe-agents',
  'supabase/functions/generate-code',
  'supabase/functions/creative-router',
  'supabase/functions/agent-chat',
  'supabase/functions/_shared/vibeAgentCore.ts',
  'supabase/functions/_shared/vibeAgentsConfig.ts',
  'supabase/functions/_shared/vibePayGate.ts',
  'supabase/functions/_shared/vibePlanPrompts.ts',
  'supabase/functions/_shared/vibePlandexEngine.ts',
  'supabase/functions/_shared/vibeRecord.ts',
  'supabase/functions/_shared/vibeReviewEngine.ts',
  'supabase/functions/_shared/vibeReviewPrompts.ts',
  'supabase/functions/_shared/vibeTaskGraph.ts',
  'supabase/functions/_shared/modelRouter.ts',
  'supabase/functions/_shared/llm.ts',
  'supabase/functions/_shared/aiGateway.ts',
  'supabase/functions/_shared/aiGatewayStore.ts',
  'supabase/functions/_shared/chatOrchestrator.ts',
  'supabase/functions/_shared/chatAgent.ts',
  'supabase/functions/_shared/chatBrain.ts',
  'supabase/functions/_shared/chatDelegate.ts',
  'supabase/functions/_shared/chatPlan.ts',
  'supabase/functions/_shared/deepseekRouter.ts',
  'supabase/functions/_shared/complexity.ts',
  'supabase/functions/_shared/primeMemory.ts',
  'src/lib/vibePlan',
  'src/lib/vibeReview',
  'src/lib/chatAgent',
  'src/lib/vibeCodeAgentTypes.ts',
  'src/lib/vibeCodeFiles.ts',
  'src/lib/builderTurn.ts',
  'src/components/vibe-code',
  // Sistema de jogos
  'supabase/functions/create-game',
  'supabase/functions/update-game',
  'supabase/functions/game-ai-architect',
  'supabase/functions/game-npc-ai',
  'src/game',
  'src/components/builder',
  '.agents/skills',
  // Sistema de design
  'supabase/functions/creative-design',
  'supabase/functions/_shared/designIntelligence.ts',
  'src/components/ui',
  'src/index.css',
  'tailwind.config.ts',
  'src/config/brand.ts',
];

/** Arquivos compartilhados que o VERTAL Code AI pode tocar: só linhas novas, atrás do interruptor. */
export const FLAGGED = ['src/App.tsx', 'src/components/vertal-chat/VertalChat.tsx', 'src/components/vibe-code/VibeTopBar.tsx', 'src/pages/BuilderPage.tsx'];

/** Toda linha adicionada nos FLAGGED precisa ser do VERTAL Code AI. */
// Vertal Prospector (módulo do VERTAL Code AI) também pode entrar nos FLAGGED, só atrás do próprio interruptor.
// Vertal Growth Team (equipe de crescimento do VERTAL Code AI) idem, atrás do próprio interruptor.
// Vertal CRM (conector próprio do Vertal) idem, atrás de VITE_VERTAL_CRM / VERTAL_CRM_ENABLED.
// Vertal Mail (caixa profissional + Gmail/Outlook → CRM) idem, atrás de VITE_VERTAL_MAILBOX / VERTAL_MAILBOX.
export const VCA_LINE = /VertalCodeAi|VertalCodeAI|VERTAL_CODE_AI|VERTAL Code AI|VertalProspector|vertalProspector|VERTAL_PROSPECTOR|VertalGrowth|vertalGrowth|VERTAL_GROWTH|VertalCrm|vertalCrm|VERTAL_CRM|VertalMail|vertalMail|VERTAL_MAILBOX/;

/**
 * Conector Vertal AI (VERTAL_AI_CONNECTOR_ENABLED, desligado por padrão): pontos do motor que ele precisa tocar.
 * Mesma regra dos FLAGGED: só linhas NOVAS (nenhuma existente removida/alterada) e toda linha nova tem que ser
 * do conector (VERTAL_AI_LINE). Lista fechada; cada linha está listada no PR e coberta por
 * src/test/vertal-ai-connector.test.ts ("engine guard").
 */
export const CONNECTOR_FLAGGED = [
  'supabase/functions/vibe-code-agent/index.ts',
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/chatAgent.ts',
  'src/lib/chatAgent/vibeBridge.ts',
  'src/lib/vibeCodeAgentTypes.ts',
  'src/components/vibe-code/VibeCodeAgentChat.tsx',
  // Cartão "Ativar Vertal AI" no Vertal Chat (também é FLAGGED do VERTAL Code AI: vale a linha de qualquer um dos dois).
  'src/components/vertal-chat/VertalChat.tsx',
];
export const VERTAL_AI_LINE = /vertalAi|VertalAi|VERTAL_AI|vertal_ai|Vertal AI/;

/**
 * Vertal Hallmark Design (VERTAL_HALLMARK_DESIGN_ENABLED, desligado por padrão; ver docs/VERTAL-HALLMARK-DESIGN.md).
 * Mesma regra: só linhas NOVAS no motor, e toda linha nova tem que ser do guia (VERTAL_HALLMARK_DESIGN_LINE).
 * Lista fechada; coberta por src/test/vertal-hallmark-design.test.ts ("engine guard").
 */
export const VERTAL_HALLMARK_DESIGN_FLAGGED = ['supabase/functions/vibe-code-agent/index.ts', 'supabase/functions/generate-code/index.ts'];
export const VERTAL_HALLMARK_DESIGN_LINE = /vertalHallmarkDesign|VertalHallmarkDesign|VERTAL_HALLMARK_DESIGN/;

/**
 * Busca de documentação na web do Vibe Code (VERTAL_VIBE_WEB_SEARCH_ENABLED, desligada por padrão).
 * Mesma regra: só linhas NOVAS no motor, e toda linha nova tem que ser da busca (VIBE_WEB_LINE).
 * Lista fechada; coberta por src/test/vibe-web-docs.test.ts ("engine guard").
 */
export const VIBE_WEB_FLAGGED = ['supabase/functions/vibe-code-agent/index.ts'];
export const VIBE_WEB_LINE = /vibeWebDocs|VibeWebDocs|VIBE_WEB_SEARCH/;

/**
 * VIBE_GAME_KIT (09/12/2026, pedido do Laércio: jogo 3D profissional pelo Vertal Chat/Vibe Code): o Vibe Code entrega o motor
 * templates/vibe-game-3d e o modelo escreve só os dados do jogo; o Vertal Chat manda pedido de jogo 3D ao Vibe Code.
 * Flag VERTAL_VIBE_GAME_KIT_* (vazio = só a conta do Laércio). Só linhas NOVAS nestes arquivos, todas com o marcador.
 * Coberta por src/test/vibe-game-kit.test.ts ("engine guard").
 */
export const VIBE_GAME_KIT_FLAGGED = [
  'supabase/functions/vibe-code-agent/index.ts',
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/chatAgent.ts',
];
export const VIBE_GAME_KIT_LINE = /VIBE_GAME_KIT/;
export function vibeGameKitAllow(violations, mergeBase) {
  if (!mergeBase) return violations;
  const own = new Map();
  for (const f of VIBE_GAME_KIT_FLAGGED) {
    const set = new Set();
    let diff = '';
    try { diff = git(['diff', '-U0', mergeBase, '--', f]); } catch { diff = ''; }
    for (const l of diff.split('\n')) {
      if (l.startsWith('+') && !l.startsWith('+++') && VIBE_GAME_KIT_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
    }
    own.set(f, set);
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && VIBE_GAME_KIT_FLAGGED.includes(whole[1])) {
      const f = whole[1];
      const out = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) out.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !VIBE_GAME_KIT_LINE.test(l)) out.push(`${f}: linha nova fora do Vertal Game Kit 3D: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...out);
      continue;
    }
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && own.get(m[1])?.has(m[2])) violations.splice(i, 1);
  }
  return violations;
}

const git = (args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

export const isProtected = (f) => PROTECTED.some((p) => f === p || f.startsWith(`${p}/`));

/** Lista violações (vazia = motor intacto). Lança se o git não achar a base. */
export function checkEngine(base = 'origin/main') {
  const mergeBase = git(['merge-base', 'HEAD', base]).trim();
  // Inclui o que ainda não foi commitado (diff da base até a árvore de trabalho).
  const changed = git(['diff', '--name-only', mergeBase]).split('\n').filter(Boolean);
  const violations = [];
  for (const f of changed) {
    const connector = CONNECTOR_FLAGGED.includes(f);
    const vibeWeb = VIBE_WEB_FLAGGED.includes(f);
    const hallmark = VERTAL_HALLMARK_DESIGN_FLAGGED.includes(f);
    const flagged = FLAGGED.includes(f) || connector || vibeWeb || hallmark;
    if (!flagged && !isProtected(f)) continue;
    if (!flagged) {
      violations.push(`arquivo do motor alterado: ${f}`);
      continue;
    }
    const diff = git(['diff', '-U0', mergeBase, '--', f]).split('\n');
    for (const l of diff) {
      if (l.startsWith('+++') || l.startsWith('---')) continue;
      if (l.startsWith('-')) violations.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
      else if (l.startsWith('+') && l.slice(1).trim() && !((connector && VERTAL_AI_LINE.test(l)) || (vibeWeb && VIBE_WEB_LINE.test(l)) || (hallmark && VERTAL_HALLMARK_DESIGN_LINE.test(l)) || (FLAGGED.includes(f) && VCA_LINE.test(l)))) violations.push(`${f}: linha nova fora do ${connector || vibeWeb || hallmark ? 'conector Vertal AI / busca na web do Vibe Code / design Hallmark' : 'VERTAL Code AI'}: ${l.slice(1).trim().slice(0, 120)}`);
    }
  }
  vertalKarpathyRulesAllow(violations); // VERTAL_KARPATHY_RULES: its own new lines in its closed list (see above)
  vibePatchEditAllow(violations); // VIBE_PATCH_EDIT: its own new lines in its closed list (see below)
  autoContinueAllow(violations); // AUTO_CONTINUE: its own new lines in its closed list (see below)
  chatFilesAllow(violations, mergeBase); // CHAT_FILES: Vertal Chat · Arquivos, its own new lines in its closed list (see below)
  sniperpayAllow(violations); // SNIPERPAY: conector nativo SniperPay, só as próprias linhas novas na lista fechada (ver abaixo)
  vibeFastAllow(violations); // VIBE_FAST: Vibe Code rápido, só as próprias linhas novas na lista fechada (ver abaixo)
  uploadsPrivateAllow(violations); // UPLOADS_PRIVATE: bucket uploads privado, só as 2 linhas da lista fechada (ver abaixo)
  vibeFilesAllow(violations); // VIBE_FILES: "+" do Vibe Code (anexos), só as próprias linhas novas na lista fechada (ver abaixo)
  vibeProjectBindAllow(violations); // VIBE_PROJECT_BIND: projeto da conversa + app salvo como ponto de partida (ver abaixo)
  vibeInstantPreviewAllow(violations, mergeBase); // VIBE_INSTANT_PREVIEW: preview no navegador na aba Preview (ver abaixo)
  dnsToolsAllow(violations, mergeBase); // DNS_TOOLS: DNS do cliente no Vertal Chat/Vertal Code, só as próprias linhas novas (ver abaixo)
  domainBuyAllow(violations, mergeBase); // DOMAIN_BUY: "compro o domínio pra você", só as próprias linhas novas (ver abaixo)
  memoryImportAllow(violations); // MEMORY_IMPORT: Importar memória (Configurações → Memória), só as próprias linhas novas (ver abaixo)
  agentPayAllow(violations, mergeBase); // AGENT_PAY: Vertal Agent Pay (pedido + "Pagar"), só as próprias linhas novas (ver abaixo)
  speedFixAllow(violations, mergeBase); // SPEED_FIX: velocidade (diagnóstico da saída vazia do chat, flash sem raciocínio no Vibe Code), só as próprias linhas novas (ver abaixo)
  vibeStrictIntegrationsAllow(violations); // VIBE_STRICT_INTEGRATIONS: só pede integração que o app precisa, só as próprias linhas novas (ver abaixo)
  vibeContinuityAllow(violations); // VIBE_CONTINUITY: arquivos preparados não somem + chat continua no mesmo projeto + variáveis do app, só as próprias linhas novas (ver abaixo)
  vibeEnvTemplateAllow(violations, mergeBase); // VIBE_ENV_TEMPLATE: .env.example sem valor pode entrar + caminho proibido não derruba a entrega (ver abaixo)
  vertalSingAllow(violations, mergeBase); // VERTAL_SING: desenho/foto cantando (ferramenta sing + artefato de vídeo), só as próprias linhas novas (ver abaixo)
  marketingSquadAllow(violations, mergeBase); // MARKETING_SQUAD: Esquadrão de Marketing (ferramenta squad + menu "+"), só as próprias linhas novas (ver abaixo)
  webGrowthAllow(violations, mergeBase); // WEB_GROWTH: Crescer na internet (ferramenta web_growth + menu "+" + rota /crescer), só as próprias linhas novas (ver abaixo)
  vibeGameKitAllow(violations, mergeBase); // VIBE_GAME_KIT: Vertal Game Kit 3D (motor de jogo 3D pronto no Vibe Code + regra do Vertal Chat), só as próprias linhas novas (ver abaixo)
  navHumanCheckAllow(violations, mergeBase); // NAV_HUMAN_CHECK: caixinha "Não sou um robô" no Navigator, só a rota da flag (ver abaixo)
  navLoginCardAllow(violations, mergeBase); // NAV_LOGIN_CARD: login no cartão seguro em vez de parar, só as próprias linhas novas (ver abaixo)
  mediaV2Allow(violations); // MEDIA_V2: fotos e vídeos nos chats (proporção, editar foto, cartão), só as próprias linhas novas (ver abaixo)
  vibeApplyBarAllow(violations); // VIBE_APPLY_BAR: barra "Aplicar alterações" no idioma do usuário, só as próprias linhas (ver abaixo)
  vibeHandoffProjectAllow(violations); // VIBE_HANDOFF_PROJECT: conversa do Vertal Chat com projeto próprio, só as próprias linhas novas (ver abaixo)
  vibeHealthAllow(violations, mergeBase); // VIBE_HEALTH: correções da revisão do Vibe Code (resposta, checkpoints, Live Preview), só as próprias linhas (ver abaixo)
  vibeUiI18nAllow(violations, mergeBase); // VIBE_UI_I18N: rótulos da tela do Vibe Code em pt/en/es, só as próprias linhas (ver abaixo)
  vibeRollbackAllow(violations, mergeBase); // VIBE_ROLLBACK: rollback do cofre volta o checkpoint inteiro, só as próprias linhas (ver abaixo)
  vibeGhRollbackAllow(violations, mergeBase); // VIBE_GH_ROLLBACK: rollback no GitHub volta o checkpoint inteiro, só as próprias linhas novas (ver abaixo)
  vertalStackAllow(violations, mergeBase); // VERTAL_STACK: stack pela necessidade (Chat + Vibe Code), só as próprias linhas novas (ver abaixo)
  vertalDanceChatAllow(violations, mergeBase); // VERTAL_DANCE_CHAT: ferramentas dance/cinema dos agentes, só as próprias linhas novas (ver abaixo)
  vertalAutocutAllow(violations, mergeBase); // VERTAL_AUTOCUT: ferramenta video_autocut dos agentes, só as próprias linhas novas (ver abaixo)
  gameAgentsAllow(violations, mergeBase); // GAME_AGENTS: agente de jogos compartilhado (tool gamekit + ferramenta game_agent), só as próprias linhas novas (ver abaixo)
  notebookSkillsAllow(violations); // NOTEBOOK_SKILLS: chat → Notebook → skills, só as próprias linhas novas (ver abaixo)
  projectRecipesAllow(violations); // PROJECT_RECIPES: 20 receitas de projeto como DADOS do agente (Chat + Vibe Code), só as próprias linhas novas (ver abaixo)
  universalInputAllow(violations); // UNIVERSAL_INPUT: rota /admin/conectores do Input Universal, só as próprias linhas novas (ver abaixo)
  provisioningAllow(violations); // PROVISIONING: ferramenta provision do Vertal Chat (cartão antes; Cofre do usuário), só as próprias linhas novas (ver abaixo)
  chatMusicFixAllow(violations, mergeBase); // CHAT_MUSIC_FIX: pedido de música vira a ação music (nunca só promessa), só as próprias linhas novas (ver abaixo)
  agentLongRunAllow(violations, mergeBase); // LONG_RUN/GITMOON_REPOS/CHAT_LANG_LOCK/API_HOST_FIX: agente até 2000 passos + repo no GitMoon + idioma, só as próprias linhas novas (ver abaixo)
  universalInputAgentAllow(violations); // UNIVERSAL_INPUT_AGENT: Input Universal como ferramenta do agente Vertal AI (Chat + Vibe Code), só as próprias linhas novas (ver abaixo)
  socialReadyAllow(violations); // SOCIAL_READY: estado real da postagem automática no X como regra do Vertal Chat, só as próprias linhas novas (ver abaixo)
  automacoesAllow(violations); // NEGOCIO_AUTOMACOES: automações do negócio como regra do Vertal Chat, só as próprias linhas novas (ver abaixo)
  whatsappNegocioAllow(violations); // WHATSAPP_NEGOCIO: WhatsApp Business do próprio cliente como regra do Vertal Chat, só as próprias linhas novas (ver abaixo)
  vertalAppShellAllow(violations); // VERTAL_APP_SHELL: layout novo do Vertal Dev (Chat como tela principal + menu do perfil), só as próprias linhas novas (ver abaixo)
  youtubeWatchAllow(violations); // YOUTUBE_WATCH: o Vertal Chat assiste vídeos do YouTube pelo link (web_read → Gemini), só as próprias linhas novas (ver abaixo)
  socialBrowserAllow(violations); // SOCIAL_BROWSER: série de posts pelo navegador do próprio usuário (login no cartão do Navigator), só as próprias linhas novas (ver abaixo)
  ebookPagesAllow(violations, mergeBase); // EBOOK_PAGES: e-book do Vertal Chat com o número de páginas pedido (escrito em etapas), só as próprias linhas novas (ver abaixo)
  bgTasksAllow(violations, mergeBase); // BG_TASKS: Vertal Chat e Vibe Code seguem no servidor quando a pessoa sai da tela, só as próprias linhas novas (ver abaixo)
  return { mergeBase, changed, violations };
}

/**
 * Vertal Karpathy Rules (VERTAL_KARPATHY_RULES_ENABLED, off by default; see docs/VERTAL-KARPATHY-RULES.md).
 * Same rule: only NEW lines in the engine, and every new line in these files must be the rules' own
 * (VERTAL_KARPATHY_RULES_LINE). Closed list; covered by src/test/vertal-karpathy-rules.test.ts ("engine guard").
 * Applied by vertalKarpathyRulesAllow() at the end of checkEngine above (added lines only, so no existing line of
 * this guard changes): it only drops "new line" violations of these files whose text is a rules line;
 * removed/changed lines and any other file still fail.
 */
export const VERTAL_KARPATHY_RULES_FLAGGED = ['supabase/functions/vibe-code-agent/index.ts', 'supabase/functions/generate-code/index.ts'];
export const VERTAL_KARPATHY_RULES_LINE = /vertalKarpathyRules|VertalKarpathyRules|VERTAL_KARPATHY_RULES/;
export function vertalKarpathyRulesAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora do [^:]*: (.*)$/.exec(violations[i]);
    if (m && VERTAL_KARPATHY_RULES_FLAGGED.includes(m[1]) && VERTAL_KARPATHY_RULES_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Vibe Code · edição por trechos (VERTAL_VIBE_PATCH_EDIT_ENABLED, desligada por padrão; ver docs/VIBE-CODE-EDICAO-POR-TRECHOS.md).
 * Mesma regra: só linhas NOVAS no motor, e toda linha nova nestes arquivos tem que ser do modo (VIBE_PATCH_EDIT_LINE).
 * Lista fechada; coberta por src/test/vibe-patch-edit.test.ts ("engine guard"). Aplicada por vibePatchEditAllow() no fim
 * de checkEngine (só linhas adicionadas): remove apenas violações de "linha nova" destes arquivos cujo texto é do modo;
 * linhas existentes removidas/alteradas e qualquer outro arquivo continuam falhando.
 */
export const VIBE_PATCH_EDIT_FLAGGED = ['supabase/functions/vibe-code-agent/index.ts'];
export const VIBE_PATCH_EDIT_LINE = /vibePatchEdit|VibePatchEdit|VIBE_PATCH_EDIT/;
export function vibePatchEditAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora do [^:]*: (.*)$/.exec(violations[i]);
    if (m && VIBE_PATCH_EDIT_FLAGGED.includes(m[1]) && VIBE_PATCH_EDIT_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Vertal Chat / Vibe Code auto-continue (VERTAL_CHAT_AUTOCONTINUE_*, on only for the allowlist; see
 * docs/VERTAL-CHAT-AUTOCONTINUE.md). Same rule: only NEW lines in the engine, and every new line in these
 * files must be the feature's own (AUTO_CONTINUE_LINE). Closed list; covered by
 * src/test/vertal-chat-autocontinue.test.ts ("engine guard").
 */
export const AUTO_CONTINUE_FLAGGED = ['supabase/functions/vibe-code-agent/index.ts', 'supabase/functions/creative-router/index.ts', 'supabase/functions/_shared/chatAgent.ts'];
export const AUTO_CONTINUE_LINE = /AUTO_CONTINUE|autoContinue|AutoContinue|auto_continue/;
export function autoContinueAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora do [^:]*: (.*)$/.exec(violations[i]);
    if (m && AUTO_CONTINUE_FLAGGED.includes(m[1]) && AUTO_CONTINUE_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Vertal Chat · Arquivos (VERTAL_CHAT_FILES_*, on only for the allowlist; see docs/VERTAL-CHAT-ARQUIVOS.md).
 * Same rule: only NEW lines in the engine, and every new line in these files must be the feature's own
 * (CHAT_FILES_LINE). Closed list; covered by src/test/vertal-chat-files.test.ts ("engine guard").
 * src/lib/chatAgent/runAction.ts is protected but in no other flagged list, so checkEngine reports it as
 * "arquivo do motor alterado"; here that file is re-checked line by line with the same rule.
 */
export const CHAT_FILES_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/chatAgent.ts',
  'src/lib/chatAgent/runAction.ts',
  'src/components/vertal-chat/VertalChat.tsx',
];
export const CHAT_FILES_LINE = /CHAT_FILES|chatFiles|ChatFiles|chat_files/;
export function chatFilesAllow(violations, mergeBase) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora do [^:]*: (.*)$/.exec(violations[i]);
    if (m && CHAT_FILES_FLAGGED.includes(m[1]) && CHAT_FILES_LINE.test(m[2])) {
      violations.splice(i, 1);
      continue;
    }
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && CHAT_FILES_FLAGGED.includes(whole[1]) && mergeBase) {
      const f = whole[1];
      const own = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) own.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !CHAT_FILES_LINE.test(l)) own.push(`${f}: linha nova fora do Vertal Chat · Arquivos: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...own);
    }
  }
  return violations;
}

/**
 * Conector nativo SniperPay (VERTAL_SNIPERPAY_ENABLED, desligado por padrão; ver docs/MARIA-PAY-CONECTOR.md).
 * Mesma regra: só linhas NOVAS no motor, e toda linha nova nestes arquivos tem que ser do conector
 * (SNIPERPAY_LINE). Lista fechada; coberta por src/test/sniperpay-connector.test.ts ("engine guard").
 */
export const SNIPERPAY_FLAGGED = [
  'supabase/functions/vibe-code-agent/index.ts',
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/chatAgent.ts',
];
export const SNIPERPAY_LINE = /SNIPERPAY|sniperpay|SniperPay/;
export function sniperpayAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora do [^:]*: (.*)$/.exec(violations[i]);
    if (m && SNIPERPAY_FLAGGED.includes(m[1]) && SNIPERPAY_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Vibe Code rápido (VERTAL_VIBE_FAST_ENABLED, desligado por padrão; ver docs/VIBE-CODE-VELOCIDADE.md).
 * Mesma regra: só linhas NOVAS no motor, e toda linha nova tem que ser do modo (VIBE_FAST_LINE).
 * Lista fechada; coberta por src/test/vibe-fast-build.test.ts ("engine guard").
 */
export const VIBE_FAST_FLAGGED = ['supabase/functions/vibe-code-agent/index.ts'];
export const VIBE_FAST_LINE = /VIBE_FAST|vibeFast|VibeFast/;
export function vibeFastAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora do [^:]*: (.*)$/.exec(violations[i]);
    if (m && VIBE_FAST_FLAGGED.includes(m[1]) && VIBE_FAST_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Bucket `uploads` privado (2026-12-01, aprovado pelo Laércio: "Libera as 2 linhas"). Exceção estreita, lista
 * fechada de EXATAMENTE duas linhas, cada uma marcada com UPLOADS_PRIVATE:
 *  - creative-router/index.ts: a imagem gerada no chat vai para o bucket público `public-assets`
 *    (troca a linha `const storage = supaAdmin().storage.from("uploads");` do rehostChatImage);
 *  - BuilderPage.tsx: uma linha nova que renova os links assinados de arquivos privados ao abrir o projeto.
 * Nada mais nesses arquivos é liberado. Coberta por src/test/uploads-private-links.test.ts ("engine guard").
 */
export const UPLOADS_PRIVATE_ADDED = {
  'supabase/functions/creative-router/index.ts': 'const storage = supaAdmin().storage.from("public-assets"); // UPLOADS_PRIVATE: generated chat images are public media (bucket public-assets)',
  'src/pages/BuilderPage.tsx': "void import('@/lib/uploadsLinks').then(({ resignUploadsLinks }) => resignUploadsLinks((data.messages as Msg[]) || [])).then((m) => setMessages((cur) => (cur === data.messages && m !== cur ? m : cur))).catch(() => undefined) // UPLOADS_PRIVATE: refresh signed links of private files",
};
export const UPLOADS_PRIVATE_REMOVED = {
  'supabase/functions/creative-router/index.ts': 'const storage = supaAdmin().storage.from("uploads");',
};
export function uploadsPrivateAllow(violations) {
  const allowed = new Set([
    ...Object.entries(UPLOADS_PRIVATE_ADDED).map(([f, l]) => `nova|${f}|${l.slice(0, 120)}`),
    ...Object.entries(UPLOADS_PRIVATE_REMOVED).map(([f, l]) => `removida|${f}|${l.slice(0, 120)}`),
  ]);
  const used = new Set();
  for (let i = violations.length - 1; i >= 0; i--) {
    const add = /^(.+?): linha nova fora do [^:]*: (.*)$/.exec(violations[i]);
    const rem = /^(.+?): linha existente removida\/alterada: (.*)$/.exec(violations[i]);
    const key = add ? `nova|${add[1]}|${add[2]}` : rem ? `removida|${rem[1]}|${rem[2]}` : null;
    if (key && allowed.has(key) && !used.has(key)) {
      used.add(key);
      violations.splice(i, 1);
    }
  }
  return violations;
}

/**
 * Vibe Code · Arquivos (VERTAL_VIBE_FILES_*, ligado só para a allowlist; ver docs/VIBE-CODE-ARQUIVOS.md).
 * Mesma regra: só linhas NOVAS no motor, e toda linha nova nestes arquivos tem que ser do recurso (VIBE_FILES_LINE).
 * Lista fechada; coberta por src/test/vibe-code-files-attach.test.ts ("engine guard").
 */
export const VIBE_FILES_FLAGGED = ['supabase/functions/vibe-code-agent/index.ts', 'src/components/vibe-code/VibeCodeAgentChat.tsx'];
export const VIBE_FILES_LINE = /VIBE_FILES|vibeFiles|VibeFiles|vibe_files/;
export function vibeFilesAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora do [^:]*: (.*)$/.exec(violations[i]);
    if (m && VIBE_FILES_FLAGGED.includes(m[1]) && VIBE_FILES_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Vibe Code · projeto da conversa + app salvo como ponto de partida (VERTAL_VIBE_PROJECT_BIND_*, 2026-12-05,
 * aprovado pelo Laércio: "Sim e arrume a causa também"; ver docs/VIBE-CODE-PROJETO-E-PREVIEW.md).
 * Novas linhas do motor só com a marca VIBE_PROJECT_BIND, e UMA linha existente trocada (lista fechada):
 * a condição do ponto de partida, que antes só valia para pedidos vindos do Vertal Chat.
 * Coberta por src/test/vibe-project-binding.test.ts ("engine guard").
 */
export const VIBE_PROJECT_BIND_FLAGGED = ['supabase/functions/vibe-code-agent/index.ts'];
export const VIBE_PROJECT_BIND_LINE = /VIBE_PROJECT_BIND|vibeProjectBind|projectBind|adoptConversationProject|shouldSeedFromProjectApp/;
export const VIBE_PROJECT_BIND_REMOVED = {
  'supabase/functions/vibe-code-agent/index.ts': 'const chatAppSeed = origin === "vertal_chat" && projectId && !tree.length',
};
export function vibeProjectBindAllow(violations) {
  const usedRemoved = new Set();
  for (let i = violations.length - 1; i >= 0; i--) {
    const add = /^(.+?): linha nova fora do [^:]*: (.*)$/.exec(violations[i]);
    if (add && VIBE_PROJECT_BIND_FLAGGED.includes(add[1]) && VIBE_PROJECT_BIND_LINE.test(add[2])) {
      violations.splice(i, 1);
      continue;
    }
    const rem = /^(.+?): linha existente removida\/alterada: (.*)$/.exec(violations[i]);
    if (rem && VIBE_PROJECT_BIND_REMOVED[rem[1]] && VIBE_PROJECT_BIND_REMOVED[rem[1]].slice(0, 120) === rem[2] && !usedRemoved.has(rem[1])) {
      usedRemoved.add(rem[1]);
      violations.splice(i, 1);
    }
  }
  return violations;
}

/**
 * Vibe Code · Preview instantâneo (VITE_VIBE_INSTANT_PREVIEW, só a allowlist; ver docs/VIBE-CODE-PROJETO-E-PREVIEW.md).
 * Mesma regra: nestes dois arquivos do Vibe Code só ENTRAM linhas novas, todas marcadas (VIBE_INSTANT_PREVIEW_LINE);
 * nenhuma linha existente sai ou muda. Coberta por src/test/vibe-instant-preview.test.ts ("engine guard").
 */
export const VIBE_INSTANT_PREVIEW_FLAGGED = ['src/components/vibe-code/VibeCodeLayout.tsx', 'src/components/vibe-code/VibeLivePreview.tsx'];
export const VIBE_INSTANT_PREVIEW_LINE = /VIBE_INSTANT_PREVIEW|vibeInstantPreview|VibeInstantPreview/;
export function vibeInstantPreviewAllow(violations, mergeBase) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (!whole || !VIBE_INSTANT_PREVIEW_FLAGGED.includes(whole[1]) || !mergeBase) continue;
    const f = whole[1];
    const own = [];
    for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
      if (l.startsWith('+++') || l.startsWith('---')) continue;
      if (l.startsWith('-')) own.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
      else if (l.startsWith('+') && l.slice(1).trim() && !VIBE_INSTANT_PREVIEW_LINE.test(l)) own.push(`${f}: linha nova fora do Preview instantâneo: ${l.slice(1).trim().slice(0, 120)}`);
    }
    violations.splice(i, 1, ...own);
  }
  return violations;
}

/**
 * DNS do cliente no Vertal Chat e no Vertal Code (VERTAL_CHAT_DNS_TOOLS_* / VERTAL_CODE_DNS_TOOLS_*, desligados por
 * padrão; ver docs/VERTAL-CHAT-DNS.md). Mesma regra: só linhas NOVAS no motor, e toda linha nova nestes arquivos
 * tem que ser do DNS (DNS_TOOLS_LINE: a lógica fica em supabase/functions/_shared/vertalDns e src/lib/vertalDns;
 * no motor entra só uma linha por ponto de ligação). Lista fechada; coberta por src/test/vertal-dns-tools.test.ts.
 */
export const DNS_TOOLS_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/chatAgent.ts',
  'supabase/functions/vibe-code-agent/index.ts',
  'src/lib/chatAgent/runAction.ts',
];
export const DNS_TOOLS_LINE = /DNS_TOOLS|vertalDns|[dD]ns[A-Z]|['"]dns['"]|\.dns\b|\bdns[?:]/;
export function dnsToolsAllow(violations, mergeBase) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora do [^:]*: (.*)$/.exec(violations[i]);
    if (m && DNS_TOOLS_FLAGGED.includes(m[1]) && DNS_TOOLS_LINE.test(m[2])) {
      violations.splice(i, 1);
      continue;
    }
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && DNS_TOOLS_FLAGGED.includes(whole[1]) && mergeBase) {
      const f = whole[1];
      const own = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) own.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !DNS_TOOLS_LINE.test(l)) own.push(`${f}: linha nova fora do DNS do cliente: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...own);
    }
  }
  return violations;
}

/**
 * Compra de domínio "compro pra você" no Vertal Chat, Vibe Code e /builder (VERTAL_DOMAIN_BUY_*, desligado por padrão;
 * ver docs/VERTAL-COMPRA-DE-DOMINIO.md). Mesma regra: só linhas NOVAS no motor, e toda linha nova nestes arquivos tem que
 * ser da compra de domínio (DOMAIN_BUY_LINE). A lógica fica em supabase/functions/_shared/vertalDomainBuy,
 * src/lib/domainBuy e src/components/domain-buy; no motor entra uma linha por ponto de ligação.
 * Lista fechada; coberta por src/test/vertal-domain-buy.test.ts ("engine guard").
 */
export const DOMAIN_BUY_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/vibe-code-agent/index.ts',
  'supabase/functions/generate-code/index.ts',
  'src/lib/chatAgent/runAction.ts',
  'src/components/vertal-chat/VertalChat.tsx',
  'src/components/vibe-code/VibeCodeAgentChat.tsx',
];
export const DOMAIN_BUY_LINE = /DOMAIN_BUY|domainBuy|DomainBuy|vertalDomainBuy/;
export function domainBuyAllow(violations, mergeBase) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && DOMAIN_BUY_FLAGGED.includes(m[1]) && DOMAIN_BUY_LINE.test(m[2])) {
      violations.splice(i, 1);
      continue;
    }
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && DOMAIN_BUY_FLAGGED.includes(whole[1]) && mergeBase) {
      const f = whole[1];
      const own = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) own.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !DOMAIN_BUY_LINE.test(l)) own.push(`${f}: linha nova fora da compra de domínio: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...own);
    }
  }
  return violations;
}

/**
 * Importar memória (VERTAL_MEMORY_IMPORT_*, só a allowlist; ver docs/VERTAL-IMPORTAR-MEMORIA.md).
 * Mesma regra: só linhas NOVAS no motor, e toda linha nova nestes arquivos tem que ser do recurso (MEMORY_IMPORT_LINE).
 * Lista fechada; coberta por src/test/memory-import-engine.test.ts ("engine guard"). Aplicada por memoryImportAllow() no
 * fim de checkEngine: remove só violações de "linha nova" destes arquivos cujo texto é do recurso; linhas existentes
 * removidas/alteradas e qualquer outro arquivo continuam falhando.
 */
export const MEMORY_IMPORT_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/vibe-code-agent/index.ts',
  'src/App.tsx',
];
export const MEMORY_IMPORT_LINE = /MEMORY_IMPORT|memoryImport|MemoryImport/;
export function memoryImportAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora do [^:]*: (.*)$/.exec(violations[i]);
    if (m && MEMORY_IMPORT_FLAGGED.includes(m[1]) && MEMORY_IMPORT_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Vertal Chat ↔ Notebook · Skills (VERTAL_NOTEBOOK_SKILLS_*; ver docs/VERTAL-CHAT-NOTEBOOK-SKILLS.md): o chat grava no
 * Notebook o que cria e usa as skills como DADOS. A lógica fica em supabase/functions/_shared/notebookSkills e
 * src/lib/notebook; no motor entram só linhas NOVAS do creative-router marcadas NOTEBOOK_SKILLS (import, rota, campo do
 * contexto e a mensagem de DADOS). Lista fechada; coberta por src/test/notebook-skills-engine.test.ts ("engine guard").
 */
export const NOTEBOOK_SKILLS_FLAGGED = ['supabase/functions/creative-router/index.ts'];
export const NOTEBOOK_SKILLS_LINE = /NOTEBOOK_SKILLS|notebookSkills|NotebookSkills/;
export function notebookSkillsAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && NOTEBOOK_SKILLS_FLAGGED.includes(m[1]) && NOTEBOOK_SKILLS_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Vertal Agent Pay (VERTAL_AGENT_PAY_*, desligado por padrão; ver docs/VERTAL-AGENT-PAY.md): o agente do Vertal Chat e do
 * Vibe Code propõe um pedido e o cliente paga com um toque. Mesma regra: só linhas NOVAS no motor, e toda linha nova
 * nestes arquivos tem que ser do Agent Pay (AGENT_PAY_LINE). A lógica fica em supabase/functions/_shared/vertalAgentPay,
 * src/lib/agentPay e src/components/agent-pay; no motor entra uma linha por ponto de ligação.
 * Lista fechada; coberta por src/test/vertal-agent-pay.test.ts ("engine guard").
 */
export const AGENT_PAY_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/vibe-code-agent/index.ts',
  'src/lib/chatAgent/runAction.ts',
  'src/components/vertal-chat/VertalChat.tsx',
  'src/components/vibe-code/VibeCodeAgentChat.tsx',
];
export const AGENT_PAY_LINE = /AGENT_PAY|agentPay|AgentPay|vertalAgentPay/;
export function agentPayAllow(violations, mergeBase) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && AGENT_PAY_FLAGGED.includes(m[1]) && AGENT_PAY_LINE.test(m[2])) {
      violations.splice(i, 1);
      continue;
    }
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && AGENT_PAY_FLAGGED.includes(whole[1]) && mergeBase) {
      const f = whole[1];
      const own = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) own.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !AGENT_PAY_LINE.test(l)) own.push(`${f}: linha nova fora do Agent Pay: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...own);
    }
  }
  return violations;
}

/**
 * SPEED_FIX (07/12/2026, "Deixe o agente mais rápido"): diagnóstico opcional da saída vazia do Vertal Chat (onDiag no
 * aiGateway + log no creative-router) e tier flash sem raciocínio no loop antigo do Vibe Code (VERTAL_VIBE_FAST_FLASH_CHAT,
 * desligado por padrão). Mesma regra: só linhas NOVAS nestes arquivos, e toda linha nova tem o marcador SPEED_FIX.
 * Lista fechada; coberta por src/test/speed-fix-engine-guard.test.ts ("engine guard").
 */
export const SPEED_FIX_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/aiGateway.ts',
  'supabase/functions/vibe-code-agent/index.ts',
];
export const SPEED_FIX_LINE = /SPEED_FIX/;
export function speedFixAllow(violations, mergeBase) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora do [^:]*: (.*)$/.exec(violations[i]);
    if (m && SPEED_FIX_FLAGGED.includes(m[1]) && SPEED_FIX_LINE.test(m[2])) {
      violations.splice(i, 1);
      continue;
    }
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && SPEED_FIX_FLAGGED.includes(whole[1]) && mergeBase) {
      const f = whole[1];
      const own = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) own.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !SPEED_FIX_LINE.test(l)) own.push(`${f}: linha nova fora do SPEED_FIX: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...own);
    }
  }
  return violations;
}

/**
 * VIBE_STRICT_INTEGRATIONS (07/12/2026): landing de padaria pedia Maria Pay e Twilio sem motivo. Filtro atrás da
 * flag VERTAL_VIBE_STRICT_INTEGRATIONS (sem valor = só a conta do Laércio). Só linhas NOVAS no vibe-code-agent com o
 * marcador VIBE_STRICT_INTEGRATIONS. Lista fechada; coberta por src/test/vibe-strict-integrations.test.ts.
 */
export const VIBE_STRICT_INTEGRATIONS_FLAGGED = ['supabase/functions/vibe-code-agent/index.ts'];
export const VIBE_STRICT_INTEGRATIONS_LINE = /VIBE_STRICT_INTEGRATIONS/;
export function vibeStrictIntegrationsAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora do [^:]*: (.*)$/.exec(violations[i]);
    if (m && VIBE_STRICT_INTEGRATIONS_FLAGGED.includes(m[1]) && VIBE_STRICT_INTEGRATIONS_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * VIBE_CONTINUITY (07/12/2026, "o chat que está implantando mais demora e perde o que está implementando"): arquivos
 * preparados e não aplicados viram ponto de partida do pedido seguinte, pedido do chat sem conversa continua na conversa
 * do Vibe Code que o mesmo chat abriu, e variáveis públicas do app vão para .env.example (kill switches
 * VERTAL_VIBE_STAGED_CARRY / VERTAL_CHAT_HANDOFF_REUSE / VERTAL_VIBE_ENV_WIRING, ligados por padrão). Só linhas NOVAS no
 * vibe-code-agent com o marcador VIBE_CONTINUITY. Lista fechada; coberta por src/test/vibe-continuity.test.ts.
 */
export const VIBE_CONTINUITY_FLAGGED = ['supabase/functions/vibe-code-agent/index.ts'];
export const VIBE_CONTINUITY_LINE = /VIBE_CONTINUITY/;
export function vibeContinuityAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora do [^:]*: (.*)$/.exec(violations[i]);
    if (m && VIBE_CONTINUITY_FLAGGED.includes(m[1]) && VIBE_CONTINUITY_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * VIBE_ENV_TEMPLATE (07/12/2026, SunkAI "Está dando erro ao pedir para criar um desenho cantando"): o próprio agente
 * entregava `.env.example` (PR #496) e o caminho era recusado → "arquivo_recusado:.env.example" derrubava o pedido
 * inteiro a cada volta. Agora: modelo de variáveis SEM valor pode entrar (vibeAgentCore) e, no "Aplicar", um caminho
 * proibido fica de fora com aviso em vez de parar tudo (vibe-code-agent). Só linhas NOVAS, todas com o marcador.
 * Coberta por src/test/vibe-env-template.test.ts ("engine guard").
 */
export const VIBE_ENV_TEMPLATE_FLAGGED = ['supabase/functions/_shared/vibeAgentCore.ts', 'supabase/functions/vibe-code-agent/index.ts'];
export const VIBE_ENV_TEMPLATE_LINE = /VIBE_ENV_TEMPLATE/;
export function vibeEnvTemplateAllow(violations, mergeBase) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora do [^:]*: (.*)$/.exec(violations[i]);
    if (m && VIBE_ENV_TEMPLATE_FLAGGED.includes(m[1]) && VIBE_ENV_TEMPLATE_LINE.test(m[2])) violations.splice(i, 1);
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (!whole || !VIBE_ENV_TEMPLATE_FLAGGED.includes(whole[1]) || !mergeBase) continue;
    const f = whole[1];
    const own = [];
    for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
      if (l.startsWith('+++') || l.startsWith('---')) continue;
      if (l.startsWith('-')) own.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
      else if (l.startsWith('+') && l.slice(1).trim() && !VIBE_ENV_TEMPLATE_LINE.test(l)) own.push(`${f}: linha nova fora do modelo .env: ${l.slice(1).trim().slice(0, 120)}`);
    }
    violations.splice(i, 1, ...own);
  }
  return violations;
}

/**
 * VERTAL_SING (08/12/2026, aprovado pelo Laércio 00:25 "Sim"): "crie um desenho cantando" no Vertal Chat vira vídeo com
 * voz cantada e boca sincronizada (ferramenta sing + artefato de vídeo). A lógica fica em supabase/functions/_shared/singing,
 * src/lib/vertalSing e creative-video/sing.ts; no motor entra uma linha por ponto de ligação, todas com o marcador.
 * Nenhuma linha existente sai ou muda. Compara a linha INTEIRA (o texto da violação é cortado em 120 caracteres).
 * Coberta por src/test/vertal-sing.test.ts ("engine guard").
 */
export const VERTAL_SING_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/chatAgent.ts',
  'src/lib/chatAgent/runAction.ts',
  'src/lib/chatAgent/artifacts.ts',
];
export const VERTAL_SING_LINE = /VERTAL_SING|vertalSing|VertalSing/;
export function vertalSingAllow(violations, mergeBase) {
  if (!mergeBase) return violations;
  const own = new Map();
  for (const f of VERTAL_SING_FLAGGED) {
    const set = new Set();
    let diff = '';
    try { diff = git(['diff', '-U0', mergeBase, '--', f]); } catch { diff = ''; }
    for (const l of diff.split('\n')) {
      if (l.startsWith('+') && !l.startsWith('+++') && VERTAL_SING_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
    }
    own.set(f, set);
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && VERTAL_SING_FLAGGED.includes(whole[1])) {
      const f = whole[1];
      const out = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) out.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !VERTAL_SING_LINE.test(l)) out.push(`${f}: linha nova fora do Vertal Cantar: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...out);
      continue;
    }
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && own.get(m[1])?.has(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Esquadrão de Marketing (MARKETING_SQUAD; flag VERTAL_MARKETING_SQUAD_*, ligado só na conta do Laércio; ver docs/MARKETING-SQUAD.md).
 * Mesma regra: só linhas NOVAS nestes arquivos, e toda linha nova tem a marca do esquadrão. Lista fechada, coberta por
 * src/test/marketing-squad.test.ts ("engine guard"). Roda depois do vertalSingAllow: tira só as violações "linha nova" destes
 * arquivos cujo texto é uma linha do esquadrão; linha existente removida/alterada e qualquer outro arquivo continuam falhando.
 */
export const MARKETING_SQUAD_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/chatAgent.ts',
  'src/lib/chatAgent/runAction.ts',
  'src/components/vertal-chat/VertalChat.tsx',
];
export const MARKETING_SQUAD_LINE = /MARKETING_SQUAD|marketingSquad|MarketingSquad|marketing_squad/;
export function marketingSquadAllow(violations, mergeBase) {
  if (!mergeBase) return violations;
  const own = new Map();
  for (const f of MARKETING_SQUAD_FLAGGED) {
    const set = new Set();
    let diff = '';
    try { diff = git(['diff', '-U0', mergeBase, '--', f]); } catch { diff = ''; }
    for (const l of diff.split('\n')) {
      if (l.startsWith('+') && !l.startsWith('+++') && MARKETING_SQUAD_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
    }
    own.set(f, set);
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && MARKETING_SQUAD_FLAGGED.includes(whole[1])) {
      const f = whole[1];
      const out = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) out.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !MARKETING_SQUAD_LINE.test(l)) out.push(`${f}: linha nova fora do Esquadrão de Marketing: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...out);
      continue;
    }
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && own.get(m[1])?.has(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Crescer na internet (WEB_GROWTH; flag VERTAL_WEB_GROWTH_*, desligada por padrão; ver docs/VERTAL-WEB-GROWTH.md).
 * Mesma regra: só linhas NOVAS nestes arquivos, e toda linha nova tem a marca WEB_GROWTH. Lista fechada, coberta por
 * src/test/web-growth.test.ts ("engine guard"). Roda depois do marketingSquadAllow: tira só as violações "linha nova"
 * destes arquivos cujo texto é uma linha do Crescer na internet; linha existente removida/alterada e qualquer outro
 * arquivo continuam falhando.
 */
export const WEB_GROWTH_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/chatAgent.ts',
  'src/lib/chatAgent/runAction.ts',
  'src/components/vertal-chat/VertalChat.tsx',
  'src/App.tsx',
];
export const WEB_GROWTH_LINE = /WEB_GROWTH|webGrowth|WebGrowth|web_growth/;
export function webGrowthAllow(violations, mergeBase) {
  if (!mergeBase) return violations;
  const own = new Map();
  for (const f of WEB_GROWTH_FLAGGED) {
    const set = new Set();
    let diff = '';
    try { diff = git(['diff', '-U0', mergeBase, '--', f]); } catch { diff = ''; }
    for (const l of diff.split('\n')) {
      if (l.startsWith('+') && !l.startsWith('+++') && WEB_GROWTH_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
    }
    own.set(f, set);
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && WEB_GROWTH_FLAGGED.includes(whole[1])) {
      const f = whole[1];
      const out = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) out.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !WEB_GROWTH_LINE.test(l)) out.push(`${f}: linha nova fora do Crescer na internet: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...out);
      continue;
    }
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && own.get(m[1])?.has(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * NAV_HUMAN_CHECK (08/12/2026, pedido do Laércio): no Vertal Navigator, a caixinha "Não sou um robô" / "Verify you are
 * human" (Turnstile, reCAPTCHA v2, hCaptcha) recebe 1 clique humano (máx. 3 por página); quebra-cabeça = devolve ao usuário.
 * A lógica fica em infra/vertal-browser/navd_humancheck.py, _shared/navHumanCheck.ts e worker/navHumanCheck.ts; no motor
 * entram só 2 linhas no creative-router (import + rota "nav_human_check_access" que só lê a flag). Nenhuma linha existente
 * sai ou muda. Coberta por src/test/nav-human-check.test.ts ("engine guard").
 */
export const NAV_HUMAN_CHECK_FLAGGED = ['supabase/functions/creative-router/index.ts'];
export const NAV_HUMAN_CHECK_LINE = /NAV_HUMAN_CHECK|navHumanCheck|nav_human_check/;
export function navHumanCheckAllow(violations, mergeBase) {
  if (!mergeBase) return violations;
  const own = new Map();
  for (const f of NAV_HUMAN_CHECK_FLAGGED) {
    const set = new Set();
    let diff = '';
    try { diff = git(['diff', '-U0', mergeBase, '--', f]); } catch { diff = ''; }
    for (const l of diff.split('\n')) {
      if (l.startsWith('+') && !l.startsWith('+++') && NAV_HUMAN_CHECK_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
    }
    own.set(f, set);
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && NAV_HUMAN_CHECK_FLAGGED.includes(whole[1])) {
      const f = whole[1];
      const out = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) out.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !NAV_HUMAN_CHECK_LINE.test(l)) out.push(`${f}: linha nova fora da verificação humana: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...out);
      continue;
    }
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && own.get(m[1])?.has(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * NAV_LOGIN_CARD (09/12/2026, pedido + OK do Laércio): no Vertal Navigator, tela de login abre o cartão seguro de
 * login/senha e depois o de código 2FA em vez de parar (caso X da Vertal Dev). A lógica fica em
 * infra/vertal-browser/navd_login.py, _shared/navLoginCard.ts e worker/navLoginCard.ts; no motor entram só 4 linhas no
 * creative-router (import, rota "nav_login_card_access" que só lê a flag, e a regra do chat atrás da flag). Nenhuma
 * linha existente sai ou muda. Coberta por src/test/nav-login-card.test.ts ("engine guard").
 */
export const NAV_LOGIN_CARD_FLAGGED = ['supabase/functions/creative-router/index.ts'];
export const NAV_LOGIN_CARD_LINE = /NAV_LOGIN_CARD|navLoginCard|nav_login_card|navLoginOn/;
export function navLoginCardAllow(violations, mergeBase) {
  if (!mergeBase) return violations;
  const own = new Map();
  for (const f of NAV_LOGIN_CARD_FLAGGED) {
    const set = new Set();
    let diff = '';
    try { diff = git(['diff', '-U0', mergeBase, '--', f]); } catch { diff = ''; }
    for (const l of diff.split('\n')) {
      if (l.startsWith('+') && !l.startsWith('+++') && NAV_LOGIN_CARD_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
    }
    own.set(f, set);
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && NAV_LOGIN_CARD_FLAGGED.includes(whole[1])) {
      const f = whole[1];
      const out = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) out.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !NAV_LOGIN_CARD_LINE.test(l)) out.push(`${f}: linha nova fora do login no cartão: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...out);
      continue;
    }
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && own.get(m[1])?.has(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * MEDIA_V2 (09/12/2026, pedido do Laércio: fotos e vídeos melhores em todos os chats; flag VERTAL_MEDIA_V2_*, vazio = só a
 * conta dele; ver docs/MEDIA-V2.md). Mesma regra: só linhas NOVAS nestes arquivos, todas com o marcador; a lógica fica
 * em _shared/media/ e src/lib/media/ (fora do motor). Coberta por src/test/media-v2.test.ts ("engine guard").
 */
export const MEDIA_V2_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/chatAgent.ts',
  'src/lib/chatAgent/runAction.ts',
  'src/components/vertal-chat/VertalChat.tsx',
];
export const MEDIA_V2_LINE = /MEDIA_V2|mediaV2|MediaV2/;
export function mediaV2Allow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && MEDIA_V2_FLAGGED.includes(m[1]) && MEDIA_V2_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * VIBE_APPLY_BAR (10/12/2026, pedido do Laércio): a barra das mudanças preparadas no chat do Vibe Code dizia
 * "N staged change(s) ready" / "Deploy Changes" em inglês numa tela em português. Agora os textos vêm de
 * src/lib/vibeConversationLang.ts (pt/en/es). Lista fechada: só linhas novas com o marcador, e só estas duas
 * linhas antigas podem sair. Coberta por src/test/vibe-apply-bar-preview-reset.test.ts ("engine guard").
 */
export const VIBE_APPLY_BAR_FLAGGED = ['src/components/vibe-code/VibeCodeAgentChat.tsx'];
export const VIBE_APPLY_BAR_LINE = /VIBE_APPLY_BAR/;
export const VIBE_APPLY_BAR_REPLACED = [
  "{pendingEdits.length} staged change{pendingEdits.length > 1 ? 's' : ''} ready",
  'Deploy Changes <Rocket className="h-3.5 w-3.5" />',
];
export function vibeApplyBarAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const added = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (added && VIBE_APPLY_BAR_FLAGGED.includes(added[1]) && VIBE_APPLY_BAR_LINE.test(added[2])) {
      violations.splice(i, 1);
      continue;
    }
    const removed = /^(.+?): linha existente removida\/alterada: (.*)$/.exec(violations[i]);
    if (removed && VIBE_APPLY_BAR_FLAGGED.includes(removed[1]) && VIBE_APPLY_BAR_REPLACED.includes(removed[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * VIBE_HANDOFF_PROJECT (10/12/2026, "Sim" do Laércio 12:47): conversa do Vertal Chat → Vibe Code sem projeto gravava
 * no projeto aberto no navegador. A regra mora em supabase/functions/_shared/vibeHandoffProject.ts; no motor entram
 * só linhas NOVAS com o marcador (import, campo do corpo, gancho no resolveConversation, projeto do pedido do chat).
 * Lista fechada; coberta por src/test/vibe-handoff-project.test.ts ("engine guard").
 */
export const VIBE_HANDOFF_PROJECT_FLAGGED = ['supabase/functions/vibe-code-agent/index.ts'];
export const VIBE_HANDOFF_PROJECT_LINE = /VIBE_HANDOFF_PROJECT|bindHandoffConversationProject|freshProjectForChatRequest|handoffProject/; // o texto da violação vem cortado em 120 caracteres; o teste confere o marcador na linha inteira
export function vibeHandoffProjectAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && VIBE_HANDOFF_PROJECT_FLAGGED.includes(m[1]) && VIBE_HANDOFF_PROJECT_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * VIBE_HEALTH (10/12/2026, "quero que o Vibe Code funcione direito assim como o chat"): correções achadas no teste
 * ao vivo do Vibe Code. Resposta que prometia "na próxima volta entrego" com os arquivos já prontos (a regra mora em
 * _shared/vibeReplyTense.ts; no motor entram 2 linhas novas); Checkpoints listavam os de TODOS os projetos e o
 * rollback ia sem projeto; Live Preview encolhia a uma faixa. Lista fechada: só as linhas novas abaixo e só estas
 * linhas antigas podem sair. Coberta por src/test/vibe-health.test.ts ("engine guard").
 */
export const VIBE_HEALTH_FLAGGED = [
  'supabase/functions/vibe-code-agent/index.ts',
  'src/components/vibe-code/VibeCodeLayout.tsx',
  'src/components/vibe-code/VibeCheckpointTimeline.tsx',
];
export const VIBE_HEALTH_LINE = /VIBE_HEALTH|vibeReplyTense|^<VibeCheckpointTimeline projectRepo=\{projectId \?|^<Tabs value=\{centerTab\} onValueChange=\{setCenterTab\} className="flex-1 flex flex-col min-h-\[480px\]">|^export function VibeCheckpointTimeline\(\{ projectRepo, projectId \}|^body: JSON\.stringify\(\{ revertCheckpointId: checkpoint\.id, \.\.\.\(projectId \? \{ projectId \} : \{\}\) \}\),|^<TabsContent value="network" className="mt-4 flex-1 rounded-2xl border border-dashed border-border\/40 flex items-center (?:justify-center data-\[state=inactive\]:hidden">)?/; // a violação vem cortada em 120 caracteres
export const VIBE_HEALTH_REPLACED = [
  '<Tabs value={centerTab} onValueChange={setCenterTab} className="flex-1 flex flex-col min-h-0">',
  '<VibeCheckpointTimeline projectRepo={undefined} />',
  'export function VibeCheckpointTimeline({ projectRepo }: { projectRepo?: string }) {',
  'body: JSON.stringify({ revertCheckpointId: checkpoint.id }),',
  '<TabsContent value="network" className="mt-4 flex-1 rounded-2xl border border-dashed border-border/40 flex items-center justify-center">',
];
export function vibeHealthAllow(violations, mergeBase) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && VIBE_HEALTH_FLAGGED.includes(whole[1]) && mergeBase) {
      const f = whole[1];
      const own = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        const t = l.slice(1).trim();
        if (l.startsWith('-') && !VIBE_HEALTH_REPLACED.some((r) => r === t)) own.push(`${f}: linha existente removida/alterada: ${t.slice(0, 120)}`);
        else if (l.startsWith('+') && t && !VIBE_HEALTH_LINE.test(t)) own.push(`${f}: linha nova fora da revisão do Vibe Code: ${t.slice(0, 120)}`);
      }
      violations.splice(i, 1, ...own);
      continue;
    }
    const added = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (added && VIBE_HEALTH_FLAGGED.includes(added[1]) && VIBE_HEALTH_LINE.test(added[2])) {
      violations.splice(i, 1);
      continue;
    }
    const removed = /^(.+?): linha existente removida\/alterada: (.*)$/.exec(violations[i]);
    if (removed && VIBE_HEALTH_FLAGGED.includes(removed[1]) && VIBE_HEALTH_REPLACED.some((r) => r.slice(0, 120) === removed[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * VIBE_UI_I18N (10/12/2026, "quero que o Vibe Code funcione direito assim como o chat"): a tela do Vibe Code em português
 * mostrava rótulos em inglês (Projects, Download Desktop App, Visit Live, Live Preview, Console, Network, CONNECTORS,
 * CHECKPOINTS, "Turn on/Connect/Open", "Active in Branch: main"). Os textos moram em src/lib/vibeUiText.ts (pt/en/es).
 * Lista fechada: nestes arquivos só entram linhas novas com o marcador (VIBE_UI_I18N, vibeUiT, vibeUiStrings) e só
 * estas linhas antigas (os textos fixos trocados) podem sair. Coberta por src/test/vibe-ui-i18n-guard.test.ts ("engine guard").
 */
export const VIBE_UI_I18N_FLAGGED = [
  'src/components/vibe-code/VibeTopBar.tsx',
  'src/components/vibe-code/VibeCodeLayout.tsx',
  'src/components/vibe-code/VibeConnectorPanel.tsx',
  'src/components/vibe-code/VertalAiConnectorRow.tsx',
  'src/components/vibe-code/VibeCheckpointTimeline.tsx',
  'src/components/vibe-code/VibeCodeAgentChat.tsx',
];
export const VIBE_UI_I18N_LINE = /VIBE_UI_I18N|\bvibeUiT\b|\bvibeUiStrings\(/;
export const VIBE_UI_I18N_REPLACED = [
  "<CheckCircle2 className=\"h-2.5 w-2.5\" /> {s} no cofre",
  "<KeyRound className=\"h-2.5 w-2.5\" /> Guardar {s}",
  "<KeyRound className=\"h-3.5 w-3.5\" /> Exigidos pelo seu app ({pending.length})",
  "<Link to={SECRETS_PATH}>Abrir</Link>",
  "<Link to={TARGETS[c.slug].to}>{TARGETS[c.slug].action}</Link>",
  "<TabsTrigger value=\"code\">Código</TabsTrigger>",
  "<TabsTrigger value=\"console\">Console</TabsTrigger>",
  "<TabsTrigger value=\"network\">Network</TabsTrigger>",
  "<TabsTrigger value=\"preview\">Live Preview</TabsTrigger>",
  "<h2 className=\"text-xs font-bold uppercase tracking-widest text-foreground/90\">Vibe Code Agent</h2>",
  "<h3 className=\"mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground\">Conversas</h3>",
  "<h3 className=\"text-[10px] font-bold uppercase tracking-widest text-foreground/80\">Checkpoints</h3>",
  "<p className=\"text-[10px] font-medium text-muted-foreground/80\">Active in Branch: main</p>",
  "<p className=\"text-xs text-muted-foreground leading-snug\">{c.description}</p>",
  "<p className=\"text-xs text-muted-foreground/60\">Aba de rede em breve.</p>",
  "<span className=\"hidden sm:inline\">Download Desktop App</span>",
  "<span className=\"hidden sm:inline\">Visit Live</span>",
  "<span className=\"hidden text-muted-foreground sm:inline\">Projects</span>",
  "<span className=\"text-sm font-medium\">Cofre de segredos</span>",
  "<span>{new Date(cp.created_at).toLocaleString(\"pt-BR\")}</span>",
  "Connectors",
  "Nenhum checkpoint ainda — aplique uma mudança para começar a timeline.",
  "Onde ficam as chaves de API, tokens e senhas do app. Separado dos conectores.",
  "Reverter para aqui",
  "description: \"Available for Mac (M1/M2/Intel), iOS (iPhone/iPad), Windows and Android.\",",
  "label: \"Builds\",",
  "setError(e instanceof Error ? e.message : \"Não consegui ativar agora.\");",
  "title={loaded ? undefined : \"Verificando conectores…\"}",
  "toast.error(\"Falha ao reverter checkpoint.\");",
  "toast.error(\"Faça login para reverter.\");",
  "toast.success(`Revertido para o checkpoint de ${new Date(checkpoint.created_at).toLocaleString(\"pt-BR\")}`);",
  "{busy ? \"…\" : \"Turn on\"}",
  "{cp.credits_spent} crédito{cp.credits_spent === 1 ? \"\" : \"s\"}",
  "{state.active ? \"AI for this app is on. The key stays in the Vault, never in the code.\" : \"AI for your app with one click. Usage comes from your Vertal credits.\"}"
];
export function vibeUiI18nAllow(violations, mergeBase) {
  if (!mergeBase) {
    // Sem base (teste unitário): só a checagem por texto.
    for (let i = violations.length - 1; i >= 0; i--) {
      const added = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
      if (added && VIBE_UI_I18N_FLAGGED.includes(added[1]) && VIBE_UI_I18N_LINE.test(added[2])) { violations.splice(i, 1); continue; }
      const removed = /^(.+?): linha existente removida\/alterada: (.*)$/.exec(violations[i]);
      if (removed && VIBE_UI_I18N_FLAGGED.includes(removed[1]) && VIBE_UI_I18N_REPLACED.some((r) => r.slice(0, 120) === removed[2])) violations.splice(i, 1);
    }
    return violations;
  }
  const own = new Map();
  for (const f of VIBE_UI_I18N_FLAGGED) {
    const set = new Set();
    let diff = '';
    try { diff = git(['diff', '-U0', mergeBase, '--', f]); } catch { diff = ''; }
    for (const l of diff.split('\n')) {
      if (l.startsWith('+') && !l.startsWith('+++') && VIBE_UI_I18N_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
    }
    own.set(f, set);
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && VIBE_UI_I18N_FLAGGED.includes(whole[1])) {
      const f = whole[1];
      const out = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        const t = l.slice(1).trim();
        if (l.startsWith('-') && !VIBE_UI_I18N_REPLACED.includes(t)) out.push(`${f}: linha existente removida/alterada: ${t.slice(0, 120)}`);
        else if (l.startsWith('+') && t && !VIBE_UI_I18N_LINE.test(t)) out.push(`${f}: linha nova fora dos rótulos do Vibe Code: ${t.slice(0, 120)}`);
      }
      violations.splice(i, 1, ...out);
      continue;
    }
    const added = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (added && own.get(added[1])?.has(added[2])) { violations.splice(i, 1); continue; }
    const removed = /^(.+?): linha existente removida\/alterada: (.*)$/.exec(violations[i]);
    if (removed && VIBE_UI_I18N_FLAGGED.includes(removed[1]) && VIBE_UI_I18N_REPLACED.some((r) => r.slice(0, 120) === removed[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * VIBE_ROLLBACK (10/12/2026, revisão ao vivo do Vibe Code): o rollback de checkpoint no cofre voltava só o último
 * arquivo do checkpoint. A regra mora em supabase/functions/_shared/vibeVaultRollback.ts; no motor entram só linhas
 * novas com o marcador (import, files_changed no select, chamada no lugar do store.revert) e só estas 2 linhas antigas
 * podem sair. Lista fechada; coberta por src/test/vibe-rollback-full.test.ts ("engine guard").
 */
export const VIBE_ROLLBACK_FLAGGED = ['supabase/functions/vibe-code-agent/index.ts'];
export const VIBE_ROLLBACK_LINE = /VIBE_ROLLBACK/;
export const VIBE_ROLLBACK_REPLACED = ['.select("id, commit_sha")', 'const files = await store.revert(sha);'];
export function vibeRollbackAllow(violations, mergeBase) {
  const own = new Map();
  if (mergeBase) {
    for (const f of VIBE_ROLLBACK_FLAGGED) {
      const set = new Set();
      let diff = '';
      try { diff = git(['diff', '-U0', mergeBase, '--', f]); } catch { diff = ''; }
      for (const l of diff.split('\n')) {
        if (l.startsWith('+') && !l.startsWith('+++') && VIBE_ROLLBACK_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
      }
      own.set(f, set);
    }
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const added = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (added && VIBE_ROLLBACK_FLAGGED.includes(added[1]) && (own.get(added[1])?.has(added[2]) || VIBE_ROLLBACK_LINE.test(added[2]))) { violations.splice(i, 1); continue; }
    const removed = /^(.+?): linha existente removida\/alterada: (.*)$/.exec(violations[i]);
    if (removed && VIBE_ROLLBACK_FLAGGED.includes(removed[1]) && VIBE_ROLLBACK_REPLACED.includes(removed[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * VIBE_GH_ROLLBACK (10/12/2026, revisão ao vivo do Vibe Code): no modo GitHub o rollback de checkpoint voltava só o
 * último arquivo (um commit por arquivo). A regra mora em supabase/functions/_shared/vibeGithubRollback.ts; no motor
 * entram só linhas NOVAS com o marcador (import, método revertCheckpoint, ramo do rollback). Nenhuma linha existente sai.
 * Coberta por src/test/vibe-gh-rollback.test.ts ("engine guard").
 */
export const VIBE_GH_ROLLBACK_FLAGGED = ['supabase/functions/vibe-code-agent/index.ts'];
export const VIBE_GH_ROLLBACK_LINE = /VIBE_GH_ROLLBACK/;
export function vibeGhRollbackAllow(violations, mergeBase) {
  const own = new Map();
  if (mergeBase) {
    for (const f of VIBE_GH_ROLLBACK_FLAGGED) {
      const set = new Set();
      let diff = '';
      try { diff = git(['diff', '-U0', mergeBase, '--', f]); } catch { diff = ''; }
      for (const l of diff.split('\n')) {
        if (l.startsWith('+') && !l.startsWith('+++') && VIBE_GH_ROLLBACK_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
      }
      own.set(f, set);
    }
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const added = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (added && VIBE_GH_ROLLBACK_FLAGGED.includes(added[1]) && (own.get(added[1])?.has(added[2]) || VIBE_GH_ROLLBACK_LINE.test(added[2]))) violations.splice(i, 1);
  }
  return violations;
}

/**
 * VERTAL_STACK (10/12/2026, revisão ao vivo do Vibe Code): o mesmo pedido saía em HTML no Vertal Chat e em Vite + React
 * no Vibe Code. A regra única mora em supabase/functions/_shared/vertalStack.ts; no motor entram só linhas NOVAS com o
 * marcador (import, regra como mensagem separada, marcador do plano rápido, linha da stack na resposta, regra do chat).
 * Nenhuma linha existente sai. Coberta por src/test/vertal-stack.test.ts ("engine guard").
 */
export const VERTAL_STACK_FLAGGED = ['supabase/functions/vibe-code-agent/index.ts', 'supabase/functions/_shared/chatAgent.ts', 'supabase/functions/creative-router/index.ts'];
export const VERTAL_STACK_LINE = /VERTAL_STACK/;
export function vertalStackAllow(violations, mergeBase) {
  const own = new Map();
  if (mergeBase) {
    for (const f of VERTAL_STACK_FLAGGED) {
      const set = new Set();
      let diff = '';
      try { diff = git(['diff', '-U0', mergeBase, '--', f]); } catch { diff = ''; }
      for (const l of diff.split('\n')) {
        if (l.startsWith('+') && !l.startsWith('+++') && VERTAL_STACK_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
      }
      own.set(f, set);
    }
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const added = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (added && VERTAL_STACK_FLAGGED.includes(added[1]) && (own.get(added[1])?.has(added[2]) || VERTAL_STACK_LINE.test(added[2]))) violations.splice(i, 1);
  }
  return violations;
}




/**
 * VERTAL_DANCE_CHAT (11/12/2026, pedido do Laércio 19:54 "espalhe para os agentes"): ferramentas "dance" (foto → vídeo
 * dançando, consentimento obrigatório) e "cinema" no Vertal Chat, atrás de flag (padrão: só a conta dele). Lógica em
 * supabase/functions/_shared/vertalDance e src/lib/vertalDance; no motor entra uma linha por ponto de ligação, com o marcador.
 * Nenhuma linha existente sai ou muda. Coberta por src/test/vertal-dance-chat.test.ts ("engine guard").
 */
export const VERTAL_DANCE_CHAT_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/chatAgent.ts',
  'src/lib/chatAgent/runAction.ts',
];
export const VERTAL_DANCE_CHAT_LINE = /VERTAL_DANCE_CHAT|vertalDance|VertalDance|vertalCinema|VertalCinema/;
export function vertalDanceChatAllow(violations, mergeBase) {
  if (!mergeBase) return violations;
  const own = new Map();
  for (const f of VERTAL_DANCE_CHAT_FLAGGED) {
    const set = new Set();
    let diff = '';
    try { diff = git(['diff', '-U0', mergeBase, '--', f]); } catch { diff = ''; }
    for (const l of diff.split('\n')) {
      if (l.startsWith('+') && !l.startsWith('+++') && VERTAL_DANCE_CHAT_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
    }
    own.set(f, set);
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && VERTAL_DANCE_CHAT_FLAGGED.includes(whole[1])) {
      const f = whole[1];
      const out = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) out.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !VERTAL_DANCE_CHAT_LINE.test(l)) out.push(`${f}: linha nova fora do Vertal Dança: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...out);
      continue;
    }
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && own.get(m[1])?.has(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * VERTAL_AUTOCUT (11/12/2026, pedido do Laércio 21:24 "que o Vertal Dev e os outros agentes consigam fazer o mesmo"):
 * ferramenta "video_autocut" (vídeo falado do celular → corte profissional) no Vertal Chat, atrás de flag (padrão: só a
 * conta dele). Lógica em supabase/functions/_shared/vertalAutocut, creative-video/autocut.ts e src/lib/vertalAutocut; no
 * motor entra uma linha por ponto de ligação, com o marcador. Nenhuma linha existente sai ou muda.
 */
export const VERTAL_AUTOCUT_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/chatAgent.ts',
  'src/lib/chatAgent/runAction.ts',
];
export const VERTAL_AUTOCUT_LINE = /VERTAL_AUTOCUT|vertalAutocut|VertalAutocut/;
export function vertalAutocutAllow(violations, mergeBase) {
  if (!mergeBase) return violations;
  const own = new Map();
  for (const f of VERTAL_AUTOCUT_FLAGGED) {
    const set = new Set();
    let diff = '';
    try { diff = git(['diff', '-U0', mergeBase, '--', f]); } catch { diff = ''; }
    for (const l of diff.split('\n')) {
      if (l.startsWith('+') && !l.startsWith('+++') && VERTAL_AUTOCUT_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
    }
    own.set(f, set);
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && VERTAL_AUTOCUT_FLAGGED.includes(whole[1])) {
      const f = whole[1];
      const out = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) out.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !VERTAL_AUTOCUT_LINE.test(l)) out.push(`${f}: linha nova fora do Vertal Autocut: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...out);
      continue;
    }
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && own.get(m[1])?.has(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Game Agents (GAME_AGENTS, docs/GAME-AGENTS.md): o agente de jogos compartilhado entra no creative-router (tool
 * "gamekit" + ferramenta game_agent do chat), no prompt do chat e no runAction — uma linha por ponto de ligação, com o
 * marcador. Nenhuma linha existente sai ou muda. Coberto por src/test/game-agents.test.ts.
 */
export const GAME_AGENTS_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/chatAgent.ts',
  'src/lib/chatAgent/runAction.ts',
];
export const GAME_AGENTS_LINE = /GAME_AGENTS/;
export function gameAgentsAllow(violations, mergeBase) {
  if (!mergeBase) return violations;
  const own = new Map();
  for (const f of GAME_AGENTS_FLAGGED) {
    const set = new Set();
    let diff = '';
    try { diff = git(['diff', '-U0', mergeBase, '--', f]); } catch { diff = ''; }
    for (const l of diff.split('\n')) {
      if (l.startsWith('+') && !l.startsWith('+++') && GAME_AGENTS_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
    }
    own.set(f, set);
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && GAME_AGENTS_FLAGGED.includes(whole[1])) {
      const f = whole[1];
      const out = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) out.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !GAME_AGENTS_LINE.test(l)) out.push(`${f}: linha nova fora do agente de jogos: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...out);
      continue;
    }
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && own.get(m[1])?.has(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Input Universal do Painel Criativo (UNIVERSAL_INPUT; ver docs/VERTAL-INPUT-UNIVERSAL.md). A lógica fica em
 * src/lib/universalInput, src/components/universal e src/pages/AdminUniversalConnectorsPage.tsx; no App.tsx entram só
 * duas linhas NOVAS marcadas UNIVERSAL_INPUT (import preguiçoso da área administrativa e a rota /admin/conectores).
 * Lista fechada; coberta por src/test/universal-input-engine.test.ts ("engine guard").
 */
export const UNIVERSAL_INPUT_FLAGGED = ['src/App.tsx'];
export const UNIVERSAL_INPUT_LINE = /UNIVERSAL_INPUT|UniversalInput|universalInput/;
export function universalInputAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && UNIVERSAL_INPUT_FLAGGED.includes(m[1]) && UNIVERSAL_INPUT_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Provisionamento pelo agente (VERTAL_PROVISIONING_*, padrão só a conta do Laércio; ver docs/PROVISIONING-ACTIONS.md):
 * chave GitMoon, webhook GitMoon, token Cloudflare, variáveis Railway e papel somente leitura Supabase com a credencial
 * do Cofre do próprio usuário, sempre com cartão de confirmação. A lógica fica em supabase/functions/_shared/provisioning
 * e src/lib/provisioning; no motor entram só linhas NOVAS marcadas PROVISIONING (import, tipo da ação, custo, campo do
 * contexto, linha do prompt, regra, parse, filtro da allowlist, case e rótulo). Lista fechada; coberta por
 * src/test/provisioning-engine.test.ts ("engine guard").
 */
export const PROVISIONING_FLAGGED = [
  'supabase/functions/_shared/chatAgent.ts',
  'supabase/functions/creative-router/index.ts',
  'src/lib/chatAgent/runAction.ts',
];
export const PROVISIONING_LINE = /PROVISIONING/;
export function provisioningAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && PROVISIONING_FLAGGED.includes(m[1]) && PROVISIONING_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * CHAT_MUSIC_FIX (18/12/2026, pedido do Laércio após o Picucho 1.14.14): "cria uma música com a minha voz clonada" no Vertal Chat
 * virava promessa em texto sem ferramenta. A rede de segurança (supabase/functions/_shared/chatMusic.ts) e o fluxo do cliente
 * (src/lib/chatMusic/runChatMusic.ts) ficam fora do motor; nestes arquivos do motor entram só linhas NOVAS com o marcador.
 * Coberta por src/test/chat-music-fix.test.ts ("engine guard"). Kill switch: VERTAL_CHAT_MUSIC_FIX=false / VITE_VERTAL_CHAT_MUSIC_FIX=false.
 */
export const CHAT_MUSIC_FIX_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/chatAgent.ts',
  'src/lib/chatAgent/runAction.ts',
];
export const CHAT_MUSIC_FIX_LINE = /CHAT_MUSIC_FIX/;
export function chatMusicFixAllow(violations, mergeBase) {
  if (!mergeBase) return violations;
  const own = new Map();
  for (const f of CHAT_MUSIC_FIX_FLAGGED) {
    const set = new Set();
    let diff = '';
    try { diff = git(['diff', '-U0', mergeBase, '--', f]); } catch { diff = ''; }
    for (const l of diff.split('\n')) {
      if (l.startsWith('+') && !l.startsWith('+++') && CHAT_MUSIC_FIX_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
    }
    own.set(f, set);
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && CHAT_MUSIC_FIX_FLAGGED.includes(whole[1])) {
      const f = whole[1];
      const out = [];
      for (const l of git(['diff', '-U0', mergeBase, '--', f]).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) out.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !CHAT_MUSIC_FIX_LINE.test(l)) out.push(`${f}: linha nova fora do conserto da música no chat: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...out);
      continue;
    }
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && own.get(m[1])?.has(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * LONG_RUN + GITMOON_REPOS + CHAT_LANG_LOCK + API_HOST_FIX (20/12/2026, pedido do Laércio: "deixe o agente fazer até 2000 passos"
 * e o Vertal Chat criar repositório público no GitMoon de verdade, falando português). A lógica fica fora do motor
 * (_shared/agentLongRun.ts, _shared/chatGitmoonRoute.ts, _shared/chatLangLock.ts, _shared/gitmoonRepos.ts, src/lib/longRun,
 * src/lib/gitmoon); nestes arquivos do motor entram só linhas NOVAS com um dos marcadores.
 * Coberta por src/test/agent-long-run.test.ts ("engine guard"). Kill switches: VERTAL_AGENT_LONG_RUN_ENABLED=false,
 * VERTAL_CHAT_GITMOON_ROUTE=false, VERTAL_CHAT_LANG_LOCK=false.
 */
export const AGENT_LONG_RUN_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/chatAgent.ts',
  'src/lib/chatAgent/runAction.ts',
  'src/components/vertal-chat/VertalChat.tsx',
];
export const AGENT_LONG_RUN_LINE = /LONG_RUN|GITMOON_REPOS|CHAT_LANG_LOCK|API_HOST_FIX/;
export function agentLongRunAllow(violations, mergeBase) {
  if (!mergeBase) return violations;
  const own = new Map();
  for (const f of AGENT_LONG_RUN_FLAGGED) {
    const set = new Set();
    let diff = '';
    try { diff = git(['diff', '-U0', mergeBase, '--', f]); } catch { diff = ''; }
    for (const l of diff.split('\n')) {
      if (l.startsWith('+') && !l.startsWith('+++') && AGENT_LONG_RUN_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
    }
    own.set(f, set);
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && own.get(m[1])?.has(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Receitas de projeto (PROJECT_RECIPES; ver docs/VERTAL-RECEITAS-DE-PROJETO.md): os 20 projetos do vídeo "TOP 20 FREE GitHub
 * Projects That EXPLODED at the End of 2026" viram receitas (o que montar + limites) que o agente do Vertal Chat e do Vibe Code
 * recebem como DADOS, ao lado do Input Universal (que continua mandando na ferramenta de cada peça). A lógica fica em
 * supabase/functions/_shared/projectRecipes; no motor entram só linhas NOVAS marcadas PROJECT_RECIPES. Flag
 * VERTAL_PROJECT_RECIPES (off desliga). Lista fechada; coberta por src/test/project-recipes.test.ts ("engine guard").
 */
export const PROJECT_RECIPES_FLAGGED = ['supabase/functions/creative-router/index.ts', 'supabase/functions/vibe-code-agent/index.ts'];
export const PROJECT_RECIPES_LINE = /PROJECT_RECIPES|projectRecipes/;
export function projectRecipesAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && PROJECT_RECIPES_FLAGGED.includes(m[1]) && PROJECT_RECIPES_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Input Universal como ferramenta do agente da Vertal AI (UNIVERSAL_INPUT_AGENT; ver docs/VERTAL-INPUT-UNIVERSAL-AGENTE.md):
 * o agente do Vertal Chat e do Vibe Code recebe o pedido lido pelo Input Universal (passos com a ação exata, pendentes,
 * desligados pela admin e skills ligadas a cada passo) como DADOS. A lógica fica em supabase/functions/_shared/universalInput;
 * no motor entram só linhas NOVAS marcadas UNIVERSAL_INPUT_AGENT (import, a mensagem e o lugar dela na janela). Flag
 * VERTAL_UNIVERSAL_INPUT_AGENT (off desliga). Lista fechada; coberta por src/test/universal-input-agent.test.ts ("engine guard").
 */
export const UNIVERSAL_INPUT_AGENT_FLAGGED = ['supabase/functions/creative-router/index.ts', 'supabase/functions/vibe-code-agent/index.ts'];
export const UNIVERSAL_INPUT_AGENT_LINE = /UNIVERSAL_INPUT_AGENT|universalInputAgent/;
export function universalInputAgentAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && UNIVERSAL_INPUT_AGENT_FLAGGED.includes(m[1]) && UNIVERSAL_INPUT_AGENT_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Layout novo do Vertal Dev (VERTAL_APP_SHELL; ver docs/VERTAL-APP-SHELL.md): Início · Chat · Projetos em pílula, o Vertal
 * Chat como tela principal e o menu do perfil com todas as ferramentas. A lógica fica em src/lib/vertalShell,
 * src/components/vertal-shell e src/pages/VertalHomePage.tsx; no App.tsx entram só linhas NOVAS marcadas VERTAL_APP_SHELL
 * (import preguiçoso, interruptor e as rotas /inicio) e no VertalChat.tsx uma linha NOVA (a barra do layout, só com o
 * preset da tela principal). Flag VITE_VERTAL_APP_SHELL (false desliga). Lista fechada; coberta por
 * src/test/vertal-app-shell.test.ts ("engine guard").
 */
export const VERTAL_APP_SHELL_FLAGGED = ['src/App.tsx', 'src/components/vertal-chat/VertalChat.tsx'];
export const VERTAL_APP_SHELL_LINE = /VERTAL_APP_SHELL|vertalShell|VertalHomePage/;
export function vertalAppShellAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && VERTAL_APP_SHELL_FLAGGED.includes(m[1]) && VERTAL_APP_SHELL_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Postagem automática no X (SOCIAL_READY; ver docs/POSTS-AUTOMATICOS-REDES.md → "O que o Vertal Chat diz"): o Vertal Chat
 * recebe o estado REAL da conta (flag dos posts automáticos + conexão do X em Conectores) como regra perto do pedido:
 * pronta → série com aprovação única; faltando → lista do que falta. A lógica fica em supabase/functions/_shared/socialPosts/readiness.ts;
 * no creative-router entram só linhas NOVAS marcadas SOCIAL_READY (import, a linha e o lugar dela). Kill switch VERTAL_SOCIAL_READY=off.
 * Lista fechada; coberta por src/lib/socialPosts/readiness.test.ts ("engine guard").
 */
export const SOCIAL_READY_FLAGGED = ['supabase/functions/creative-router/index.ts'];
export const SOCIAL_READY_LINE = /SOCIAL_READY|socialReady/;
export function socialReadyAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && SOCIAL_READY_FLAGGED.includes(m[1]) && SOCIAL_READY_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * WhatsApp Business do próprio cliente (WHATSAPP_NEGOCIO; ver docs/WHATSAPP-NEGOCIO.md): quando a conversa fala de WhatsApp
 * e a flag VERTAL_WHATSAPP_NEGOCIO_* está ligada para a conta, o Vertal Chat recebe UMA regra com o estado real (token,
 * webhook) e a proibição de automatizar o WhatsApp Web. No creative-router entram só linhas NOVAS marcadas WHATSAPP_NEGOCIO.
 * Coberta por src/lib/whatsappNegocio/core.test.ts ("engine guard").
 */
export const WHATSAPP_NEGOCIO_FLAGGED = ['supabase/functions/creative-router/index.ts'];
export const WHATSAPP_NEGOCIO_LINE = /WHATSAPP_NEGOCIO|whatsappNegocio/;
export function whatsappNegocioAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && WHATSAPP_NEGOCIO_FLAGGED.includes(m[1]) && WHATSAPP_NEGOCIO_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Automações do negócio (NEGOCIO_AUTOMACOES; ver docs/AUTOMACOES-NEGOCIO.md): com a flag VERTAL_AUTOMACOES_* ligada para a
 * conta e a conversa falando de automações/canais, o Vertal Chat recebe UMA regra com o estado real. No creative-router
 * entram só linhas NOVAS marcadas NEGOCIO_AUTOMACOES. Coberta por src/lib/negocioAutomacoes/core.test.ts ("engine guard").
 */
export const AUTOMACOES_FLAGGED = ['supabase/functions/creative-router/index.ts'];
export const AUTOMACOES_LINE = /NEGOCIO_AUTOMACOES|automacoesChatRule|automacoesLine|wantsAutomacoes/;
export function automacoesAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && AUTOMACOES_FLAGGED.includes(m[1]) && AUTOMACOES_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Assistir YouTube no Vertal Chat (YOUTUBE_WATCH; ver docs/VERTAL-ASSISTIR-YOUTUBE.md): um web_read de link do YouTube, com a
 * flag ligada, assiste o vídeo (Gemini pelo OpenRouter: fala, imagem e texto na tela) e devolve um relatório com os minutos
 * como DADOS. A lógica fica em supabase/functions/_shared/youtubeWatch; no creative-router entram só linhas NOVAS marcadas
 * YOUTUBE_WATCH (import, o desvio do agent_op, a mensagem de DADOS e a garantia da leitura). Flag VERTAL_YOUTUBE_WATCH
 * (desligada por padrão). Lista fechada; coberta por src/test/youtube-watch.test.ts ("engine guard").
 */
export const YOUTUBE_WATCH_FLAGGED = ['supabase/functions/creative-router/index.ts'];
export const YOUTUBE_WATCH_LINE = /YOUTUBE_WATCH|youtubeWatch|YoutubeWatch|ytWatch/;
export function youtubeWatchAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && YOUTUBE_WATCH_FLAGGED.includes(m[1]) && YOUTUBE_WATCH_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * E-book por páginas no Vertal Chat (EBOOK_PAGES, 26/12/2026; ver docs/VERTAL-EBOOK-PAGINAS.md): o creative-ebook passava de
 * 150 s e o chat trocava o e-book por um documento curto do Office. Agora o e-book com N páginas é escrito em etapas
 * (supabase/functions/_shared/ebookPages) e o chat acompanha o andamento (src/lib/ebookPages). No motor entra uma linha por
 * ponto de ligação, com o marcador; nenhuma linha existente sai ou muda. Flag VERTAL_EBOOK_PAGES (desligada por padrão).
 * Coberta por src/test/ebook-pages.test.ts ("engine guard").
 */
export const EBOOK_PAGES_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/_shared/chatAgent.ts',
  'src/lib/chatAgent/runAction.ts',
];
export const EBOOK_PAGES_LINE = /EBOOK_PAGES/;
export function ebookPagesAllow(violations, mergeBase, gitDiff = (f) => git(['diff', '-U0', mergeBase, '--', f])) {
  if (!mergeBase) return violations;
  // Linhas novas marcadas (a mensagem corta o texto em 120 caracteres, então compara pelo começo da linha).
  const own = new Map();
  for (const f of EBOOK_PAGES_FLAGGED) {
    const set = new Set();
    let diff = '';
    try { diff = gitDiff(f); } catch { diff = ''; }
    for (const l of diff.split('\n')) {
      if (l.startsWith('+') && !l.startsWith('+++') && EBOOK_PAGES_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
    }
    own.set(f, set);
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && EBOOK_PAGES_FLAGGED.includes(whole[1])) {
      const f = whole[1];
      const out = [];
      for (const l of gitDiff(f).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) out.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !EBOOK_PAGES_LINE.test(l)) out.push(`${f}: linha nova fora do e-book por páginas: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...out);
      continue;
    }
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && EBOOK_PAGES_FLAGGED.includes(m[1]) && (EBOOK_PAGES_LINE.test(m[2]) || own.get(m[1])?.has(m[2]))) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Posts pelo navegador (SOCIAL_BROWSER; ver docs/POSTS-AUTOMATICOS-REDES.md, "Modo via navegador"): quando a ferramenta social
 * devolve navigatorTask (entrar na rede), o Vertal Chat abre o Navigator com o cartão seguro de login. No runAction entram só
 * linhas NOVAS marcadas SOCIAL_BROWSER. Coberta por src/lib/socialPosts/browserMode.test.ts ("engine guard").
 */
export const SOCIAL_BROWSER_FLAGGED = ['src/lib/chatAgent/runAction.ts'];
export const SOCIAL_BROWSER_LINE = /SOCIAL_BROWSER|runSocialLogin/;
export function socialBrowserAllow(violations) {
  for (let i = violations.length - 1; i >= 0; i--) {
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && SOCIAL_BROWSER_FLAGGED.includes(m[1]) && SOCIAL_BROWSER_LINE.test(m[2])) violations.splice(i, 1);
  }
  return violations;
}

/**
 * Tarefas em segundo plano (BG_TASKS, 27/12/2026; ver docs/TAREFAS-EM-SEGUNDO-PLANO.md): o Vertal Chat entrega o pedido ao
 * servidor quando a pessoa sai da tela e o Vibe Code não trata mais a queda da conexão como "Parar". No motor entra uma
 * linha por ponto de ligação, com o marcador; nenhuma linha existente sai ou muda. Flag VERTAL_BG_TASKS (desligada por
 * padrão). Coberta por src/test/bg-tasks.test.ts ("engine guard").
 */
export const BG_TASKS_FLAGGED = [
  'supabase/functions/creative-router/index.ts',
  'supabase/functions/vibe-code-agent/index.ts',
  'src/components/vibe-code/VibeCodeAgentChat.tsx',
  'src/components/vertal-chat/VertalChat.tsx',
];
export const BG_TASKS_LINE = /BG_TASKS/;
export function bgTasksAllow(violations, mergeBase, gitDiff = (f) => git(['diff', '-U0', mergeBase, '--', f])) {
  if (!mergeBase) return violations;
  const own = new Map();
  for (const f of BG_TASKS_FLAGGED) {
    const set = new Set();
    let diff = '';
    try { diff = gitDiff(f); } catch { diff = ''; }
    for (const l of diff.split('\n')) {
      if (l.startsWith('+') && !l.startsWith('+++') && BG_TASKS_LINE.test(l)) set.add(l.slice(1).trim().slice(0, 120));
    }
    own.set(f, set);
  }
  for (let i = violations.length - 1; i >= 0; i--) {
    const whole = /^arquivo do motor alterado: (.+)$/.exec(violations[i]);
    if (whole && BG_TASKS_FLAGGED.includes(whole[1])) {
      const f = whole[1];
      const out = [];
      for (const l of gitDiff(f).split('\n')) {
        if (l.startsWith('+++') || l.startsWith('---')) continue;
        if (l.startsWith('-')) out.push(`${f}: linha existente removida/alterada: ${l.slice(1).trim().slice(0, 120)}`);
        else if (l.startsWith('+') && l.slice(1).trim() && !BG_TASKS_LINE.test(l)) out.push(`${f}: linha nova fora das tarefas em segundo plano: ${l.slice(1).trim().slice(0, 120)}`);
      }
      violations.splice(i, 1, ...out);
      continue;
    }
    const m = /^(.+?): linha nova fora d[oa] [^:]*: (.*)$/.exec(violations[i]);
    if (m && BG_TASKS_FLAGGED.includes(m[1]) && (BG_TASKS_LINE.test(m[2]) || own.get(m[1])?.has(m[2]))) violations.splice(i, 1);
  }
  return violations;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const i = process.argv.indexOf('--base');
  const base = i > -1 ? process.argv[i + 1] : 'origin/main';
  const { mergeBase, changed, violations } = checkEngine(base);
  if (violations.length) {
    console.error(violations.join('\n'));
    process.exit(1);
  }
  console.log(`motor intacto: ${changed.length} arquivo(s) mudados desde ${mergeBase.slice(0, 8)}, nenhum do motor (exceto linhas do VERTAL Code AI atrás do interruptor)`);
}

