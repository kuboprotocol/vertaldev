import { useEffect, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { secondaryButton, surface } from '@/components/site/siteUi'
import { fetchEcosystemAccess } from '@/lib/vertalId/access'

// Entrada do GitMoon dentro do Vertal.dev (Vertal ID). Só aparece para quem o servidor libera
// (vertal_ecosystem_config 'vertal_id'); entra no GitMoon com a mesma conta, sem cadastro novo.
export function GitMoonEntry() {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    fetchEcosystemAccess()
      .then((a) => {
        if (alive && a.gitmoon) setUrl(a.gitmoon_url || 'https://gitmoon.dev/api/auth/vertal/start?next=/dashboard')
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  if (!url) return null
  return (
    <section aria-label="GitMoon" className={`${surface.panel} mb-8 flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between`}>
      <div className="flex items-start gap-4">
        <img
          src="https://gitmoon.dev/brand/gitmoon-mark.webp"
          alt=""
          width={40}
          height={40}
          className="h-10 w-10 shrink-0 rounded-lg object-cover"
          loading="lazy"
        />
        <div>
          <p className="text-[15px] font-medium text-foreground" translate="no">GitMoon</p>
          <p className="mt-0.5 text-[14px] text-muted-foreground">
            Every app you save here is kept on GitMoon as a repository. Same Vertal account, no new sign-up.
          </p>
        </div>
      </div>
      <a href={url} className={`${secondaryButton} shrink-0`}>
        Open GitMoon
        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
      </a>
    </section>
  )
}
