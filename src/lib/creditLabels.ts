// Rótulos legíveis (em inglês, como o /dashboard) para o extrato de créditos.
// credit_transactions.reason/category guardam chaves internas
// ("creative_agent_chat", "refund:creative_music_gen") ou textos antigos em
// português; aqui viram frases curtas. Chave desconhecida vira texto legível.

const REASONS: Record<string, string> = {
  navigator_minutes: 'Vertal Chat browser time',
  creative_agent_chat: 'Creative agent chat',
  creative_design: 'Design',
  creative_download: 'Download',
  creative_music_gen: 'Music generation',
  creative_image: 'Image generation',
  creative_notebook_ai: 'Notebook AI',
  creative_video: 'Video',
  creative_avatar: 'Avatar video',
  avatar: 'Avatar video',
  voice: 'Voice',
  vertal_crm: 'Vertal CRM',
  vertal_growth_team: 'Vertal Growth Team',
  'vertal_ai_api:usage': 'Vertal AI API usage',
  'vertal_ai_api:video': 'Vertal AI API video',
  'vibe_code_agent:apply': 'Vibe Code change',
  'reward:rewarded_video': 'Reward: video',
  'reward:kubo_music': 'Reward: Kubo music',
  admin_grant: 'Credits from Vertal',
  pending_credit_grant: 'Credits from Vertal',
  referral_bonus: 'Referral bonus',
  'Armazenamento de designs': 'Design storage',
  'Créditos diários do plano': 'Daily plan credits',
  'Crédito diário por indicação': 'Daily referral credit',
  'Migração do saldo legado (carteira antiga)': 'Balance moved from the old wallet',
};

const CATEGORIES: Record<string, string> = {
  vertal_chat: 'Vertal Chat',
  design_storage: 'Storage',
  creative_economy: 'Creative',
  daily_plan: 'Plan',
  creative_refund: 'Refund',
  ad_reward: 'Rewards',
  music_reward: 'Rewards',
  referral_daily: 'Referrals',
  referral: 'Referrals',
  vertal_ai_api: 'Vertal AI API',
  admin_grant: 'Bonus',
  legacy_migration: 'Wallet',
  vibe_code_agent: 'Vibe Code',
};

function humanize(key: string): string {
  const t = key.replace(/[_:.-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
}

export function creditReasonLabel(reason: string | null | undefined): string {
  const r = String(reason ?? '').trim();
  if (!r) return 'Credits';
  if (REASONS[r]) return REASONS[r];
  if (r.startsWith('refund:')) return `Refund: ${creditReasonLabel(r.slice(7)).replace(/^Refund: /, '')}`;
  // Texto livre (já é uma frase) fica como está; chave interna vira frase.
  if (/\s/.test(r) && !/[_:]/.test(r)) return r;
  return humanize(r);
}

export function creditCategoryLabel(category: string | null | undefined): string {
  const c = String(category ?? '').trim();
  if (!c) return '';
  return CATEGORIES[c] ?? humanize(c);
}
