import { useState } from 'react'
import SitePage from '@/components/site/SitePage'
import { COOKIE_POLICY, policyLang, type PolicyLang } from '@/config/cookiePolicy'

/** /cookies — política de cookies e dados (pt/en). O botão reabre o banner com as categorias. */
export default function CookiesPage() {
  const [lang, setLang] = useState<PolicyLang>(() =>
    typeof window === 'undefined'
      ? 'pt'
      : policyLang(window.location.search, (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]) as string[]),
  )
  const p = COOKIE_POLICY[lang]
  const openPrefs = () => (window as unknown as { VertalConsent?: { open: () => void } }).VertalConsent?.open()

  return (
    <SitePage>
      <article lang={lang === 'pt' ? 'pt-BR' : 'en'} className="mx-auto max-w-3xl px-6 pb-24 pt-16 md:pt-24">
        <div className="mb-6 flex justify-end">
          <button
            type="button"
            className="text-sm underline underline-offset-2 text-muted-foreground"
            onClick={() => setLang(lang === 'pt' ? 'en' : 'pt')}
          >
            {p.switchLabel}
          </button>
        </div>
        <h1 className="text-4xl font-semibold tracking-[-0.025em] text-foreground md:text-5xl mb-3">{p.title}</h1>
        <p className="text-[15px] text-muted-foreground mb-6">{p.updated}</p>
        <p className="text-[17px] text-foreground/90 leading-relaxed mb-8">{p.intro}</p>
        <button
          type="button"
          onClick={openPrefs}
          className="mb-14 rounded-full bg-foreground px-5 py-2 text-sm font-medium text-background hover:opacity-90"
        >
          {p.preferencesButton}
        </button>

        <div className="space-y-12 text-[17px] text-foreground/90 leading-relaxed">
          {p.sections.map((s) => (
            <section key={s.id} id={s.id}>
              <h2 className="text-2xl font-semibold tracking-[-0.01em] text-foreground mb-4">{s.heading}</h2>
              {s.paragraphs?.map((t) => (
                <p key={t} className="text-muted-foreground mb-3">
                  {t}
                </p>
              ))}
              {s.items && (
                <dl className="space-y-5">
                  {s.items.map((i) => (
                    <div key={i.title}>
                      <dt className="font-semibold text-foreground">{i.title}</dt>
                      <dd className="text-muted-foreground mt-1">{i.text}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>
          ))}
        </div>
      </article>
    </SitePage>
  )
}
