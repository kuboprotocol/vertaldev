/** Footer shared by the landing page and the public pages. Keeps every link of the old footer and navbar. */
import { Link } from 'react-router-dom'
import { APP_NAME, BRAND } from '@/config/brand'
import { cn } from '@/lib/utils'
import { focusRing } from './siteUi'

/** `page`: a static HTML page outside the React app (SEO landings), opened with a plain link. */
type FooterLink = { label: string; to: string; external?: boolean; icon?: string; page?: boolean }

const COLUMNS: { title: string; links: FooterLink[] }[] = [
  {
    title: 'Product',
    links: [
      { label: 'Vertal Chat', to: '/chat', page: true },
      { label: 'Pricing', to: '/pricing' },
      { label: 'Ecosystem', to: '/ecossistema' },
      { label: 'Vertal Vibe Pay', to: '/vibe-pay' },
      { label: 'Integrations', to: '/integracoes' },
      { label: 'Restaurant table monitoring', to: '/en/ai-restaurant-table-monitoring', page: true },
      { label: 'Download', to: '/download' },
    ],
  },
  {
    title: 'Resources',
    links: [
      { label: 'Documentation', to: '/docs' },
      { label: 'Alternatives', to: '/alternativas' },
      { label: 'ChatGPT alternative', to: '/chatgpt-alternative', page: true },
      { label: 'Rewards', to: '/recompensas' },
      { label: 'Support', to: '/support' },
    ],
  },
  {
    title: 'Community',
    links: [
      { label: 'X (Twitter)', to: 'https://x.com/KUBOPROTOCOL', external: true },
      { label: 'Telegram', to: 'https://t.me/+WoYG4tMTuJY5ZjNh', external: true },
      { label: 'Discord', to: 'https://discord.gg/6pXnxJdKr', external: true, icon: '/discord-logo.png' },
      {
        label: 'WhatsApp',
        to: 'https://whatsapp.com/channel/0029Vb9h1KnGJP88C7gNvL2q',
        external: true,
        icon: '/whatsapp-logo.svg',
      },
      { label: 'GitHub', to: 'https://github.com/kuboprotocol/kubovibe', external: true },
      {
        label: 'Spotify',
        to: 'https://open.spotify.com/intl-pt/track/4T0fiAFOJU8d7fGC0DcMH0?si=ac6a7ed6a30a4c90',
        external: true,
      },
    ],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Privacy Policy', to: '/privacy' },
      { label: 'Terms of Service', to: '/terms' },
    ],
  },
]

const linkCls = cn('rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground', focusRing)

export default function SiteFooter() {
  return (
    <footer className="border-t border-border bg-[var(--color-paper-3)] px-6 pb-10 pt-14">
      <div className="mx-auto max-w-6xl">
        <nav aria-label="Footer" className="grid grid-cols-2 gap-8 md:grid-cols-4">
          {COLUMNS.map((col) => (
            <div key={col.title}>
              <h2 className="text-sm font-medium text-foreground">{col.title}</h2>
              <ul className="mt-3 space-y-2.5">
                {col.links.map((l) => (
                  <li key={l.label}>
                    {l.external ? (
                      <a
                        href={l.to}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={cn(linkCls, l.icon && 'inline-flex items-center gap-1.5')}
                      >
                        {l.icon && <img src={l.icon} alt="" width={14} height={14} className="h-3.5 w-3.5 rounded-[3px] object-cover" loading="lazy" />}
                        {l.label}
                      </a>
                    ) : l.page ? (
                      <a href={l.to} className={linkCls}>
                        {l.label}
                      </a>
                    ) : (
                      <Link to={l.to} className={linkCls}>
                        {l.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="mt-12 flex flex-col gap-4 border-t border-border pt-6 text-xs text-muted-foreground md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <img src="/vertal-dev-logo.webp" alt="" width={480} height={446} className="h-6 w-auto" loading="lazy" />
            <p>
              <span translate="no">{APP_NAME}</span> is a product of <span translate="no">KUBO PROTOCOL</span>. CNPJ
              65.822.139/0001-66
            </p>
          </div>
          <p>
            Copyright © {new Date().getFullYear()} <span translate="no">{BRAND.company.toUpperCase()}</span>. All rights
            reserved.
          </p>
        </div>
      </div>
    </footer>
  )
}
