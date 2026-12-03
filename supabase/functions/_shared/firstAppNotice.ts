// Aviso do primeiro app no Vertal Dev (caixa do Vertal.dev + e-mail do cadastro).
// Puro (sem Deno/rede) para testar no Vitest: src/test/first-app-notice.test.ts. Docs: docs/VERTAL-ID.md

export type NoticeLang = 'pt-BR' | 'en'

export type NoticeInput = {
  name?: string | null
  appName: string
  gitmoonUrl: string
  githubUrl: string
  freeTokens: number
  lang: NoticeLang
  /** Só quando o Vertal App já entra com a conta Vertal (config first_app_notice.vertal_app_ready). */
  vertalAppReady?: boolean
}

export type NoticeContent = { subject: string; text: string; html: string }

/** pt-BR quando há sinal de português (metadado, idioma salvo ou e-mail .br); senão o padrão. */
export function pickLang(signals: Array<string | null | undefined>, email: string | null | undefined, fallback: NoticeLang = 'en'): NoticeLang {
  for (const s of signals) {
    const v = String(s ?? '').trim().toLowerCase()
    if (!v) continue
    if (v.startsWith('pt')) return 'pt-BR'
    if (v.startsWith('en')) return 'en'
  }
  if (/\.br$/i.test(String(email ?? '').trim())) return 'pt-BR'
  return fallback
}

/** Primeiro nome, sem e-mail nem lixo. */
export function firstName(name: string | null | undefined): string {
  const n = String(name ?? '').trim()
  if (!n || n.includes('@')) return ''
  return n.split(/\s+/)[0].slice(0, 40)
}

/** Nome do app a partir do <title> do HTML gerado (ou o nome do projeto). */
export function appNameFrom(projectName: string | null | undefined, html: string | null | undefined): string {
  const m = String(html ?? '').match(/<title[^>]*>([^<]{1,120})<\/title>/i)
  const t = (m?.[1] ?? '').split(/\s[—|·-]\s/)[0].trim()
  const n = String(projectName ?? '').trim()
  return (t || n || 'seu app').slice(0, 80)
}

function fmtTokens(n: number, lang: NoticeLang): string {
  return new Intl.NumberFormat(lang === 'pt-BR' ? 'pt-BR' : 'en-US').format(n)
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function buildFirstAppNotice(i: NoticeInput): NoticeContent {
  const name = firstName(i.name)
  const tokens = fmtTokens(i.freeTokens, i.lang)
  const pt = i.lang === 'pt-BR'

  const subject = pt ? `Seu primeiro app no Vertal Dev: ${i.appName}` : `Your first app on Vertal Dev: ${i.appName}`

  const paras: Array<{ t: string; link?: { label: string; url: string } }> = pt
    ? [
        { t: name ? `Olá, ${name}!` : 'Olá!' },
        { t: `Parabéns: você criou o seu primeiro app no Vertal Dev, o ${i.appName}.` },
        {
          t: 'O código fica guardado no GitMoon, o repositório oficial da Vertal. Isso é automático: cada versão que você salva vira um commit, sem nada para configurar.',
          link: { label: 'Abrir no GitMoon', url: i.gitmoonUrl },
        },
        {
          t: 'Se quiser, você também pode conectar o seu GitHub. É opcional e pode ser feito quando você quiser.',
          link: { label: 'Conectar o GitHub', url: i.githubUrl },
        },
        ...(i.vertalAppReady
          ? [{ t: 'A sua conta Vertal já vale no GitMoon e no Vertal App: na primeira vez que abrir cada um, você entra com esta mesma conta, sem criar outra.' }]
          : []),
        { t: `Sobre os tokens: a sua conta no GitMoon vem com ${tokens} tokens grátis. Passando disso, o uso é pago, conforme os planos do GitMoon. O saldo aparece no painel do GitMoon.` },
        { t: 'Bom trabalho,\nEquipe Vertal' },
      ]
    : [
        { t: name ? `Hi ${name},` : 'Hi,' },
        { t: `Congratulations: you built your first app on Vertal Dev, ${i.appName}.` },
        {
          t: 'Its code lives on GitMoon, the official Vertal repository. This happens automatically: every version you save becomes a commit, with nothing to set up.',
          link: { label: 'Open on GitMoon', url: i.gitmoonUrl },
        },
        {
          t: 'You can also connect your GitHub account if you want. It is optional, and you can do it any time.',
          link: { label: 'Connect GitHub', url: i.githubUrl },
        },
        ...(i.vertalAppReady
          ? [{ t: 'Your Vertal account already works on GitMoon and Vertal App: the first time you open each one, you sign in with this same account, no new sign-up.' }]
          : []),
        { t: `About tokens: your GitMoon account includes ${tokens} free tokens. Usage beyond that is paid, under GitMoon's plans. You can see your balance in the GitMoon dashboard.` },
        { t: 'Happy building,\nThe Vertal team' },
      ]

  const text = paras
    .map((p) => (p.link ? `${p.t}\n${p.link.label}: ${p.link.url}` : p.t))
    .join('\n\n')

  const htmlParas = paras
    .map((p) => {
      const body = esc(p.t).replace(/\n/g, '<br>')
      const link = p.link
        ? `<br><a href="${esc(p.link.url)}" style="color:#111;text-decoration:underline">${esc(p.link.label)}</a>`
        : ''
      return `<p style="margin:0 0 16px">${body}${link}</p>`
    })
    .join('')
  const html = `<!doctype html><html lang="${pt ? 'pt-BR' : 'en'}"><body style="margin:0;padding:24px;background:#fff">` +
    `<div style="max-width:560px;margin:0 auto;font:15px/1.55 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#111">` +
    `<p style="margin:0 0 24px;font-weight:600;letter-spacing:-0.01em">Vertal</p>${htmlParas}</div></body></html>`

  return { subject, text, html }
}
