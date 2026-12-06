import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { ArrowRight, Check } from 'lucide-react'
import SitePage from '@/components/site/SitePage'
import { Button } from '@/components/ui/button'
import { APP_NAME } from '@/config/brand'
import { ALTERNATIVES_INDEX_SEO, alternativeSeo } from '@/config/seo'
import {
  ALTERNATIVES,
  CATEGORY_LABEL,
  VERTAL_FEATURES,
  alternativeFaq,
  findAlternative,
  type Alternative,
  type AlternativeCategory,
} from '@/config/alternatives'
import { usePageSeo } from '@/hooks/usePageSeo'
import { VERTAL_CHAT_COMPARISON_LINKS, VERTAL_CHAT_LANDING, chatComparisonForSlug } from '@/config/vertalChatSeoLinks'

function TrademarkNotice() {
  return (
    <p className="mt-12 text-xs text-muted-foreground/70 leading-relaxed">
      Todas as marcas citadas pertencem aos respectivos donos. O {APP_NAME} não tem
      afiliação com essas empresas; as descrições são informativas e podem mudar com o tempo.
    </p>
  )
}

function StartCta() {
  const navigate = useNavigate()
  return (
    <Button size="lg" className="rounded-full h-auto whitespace-normal py-3 px-6 text-center" onClick={() => navigate('/auth')}>
      Começar grátis no {APP_NAME} <ArrowRight className="ml-2 h-4 w-4" />
    </Button>
  )
}

function AlternativesIndex() {
  usePageSeo({
    title: ALTERNATIVES_INDEX_SEO.title,
    description: ALTERNATIVES_INDEX_SEO.description,
    path: '/alternativas',
  })

  const categories = Object.keys(CATEGORY_LABEL) as AlternativeCategory[]
  return (
    <>
      <header className="mb-10">
        <h1 className="text-3xl md:text-5xl font-semibold tracking-[-0.025em]">
          {APP_NAME} e as outras ferramentas
        </h1>
        <p className="mt-4 text-lg text-muted-foreground max-w-2xl">
          Procurando Lovable, Replit, Emergent, v0, Cursor, Trae, Claude, Codex ou uma hospedagem como Vercel?
          Veja onde o {APP_NAME} se encaixa e quando ele é a melhor escolha.
        </p>
      </header>

      {categories.map((cat) => {
        const items = ALTERNATIVES.filter((a) => a.category === cat)
        if (!items.length) return null
        return (
          <section key={cat} className="mb-10">
            <h2 className="text-sm font-medium text-muted-foreground mb-4">
              {CATEGORY_LABEL[cat]}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {items.map((a) => (
                <Link
                  key={a.slug}
                  to={`/alternativas/${a.slug}`}
                  className="group rounded-2xl border border-white/[0.06] bg-card/50 p-5 transition-colors hover:border-white/[0.14]"
                >
                  <p className="font-semibold group-hover:text-primary">
                    {a.category === 'concept' ? `${a.name} com o ${APP_NAME}` : `${APP_NAME} vs ${a.name}`}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground line-clamp-2">{a.summary}</p>
                </Link>
              ))}
            </div>
          </section>
        )
      })}

      {/* Páginas estáticas do Vertal Chat (HTML do build): link comum, fora do React Router. */}
      <section className="mb-10">
        <h2 className="text-sm font-medium text-muted-foreground mb-4">Vertal Chat e outros chats de IA</h2>
        <p className="mb-4 text-sm text-muted-foreground max-w-2xl">
          Para quem procura ChatGPT, Claude, Codex, DeepSeek, Hermes ou Adaptive: o{' '}
          <a href={VERTAL_CHAT_LANDING['pt-BR']} className="text-primary hover:underline">Vertal Chat</a> conversa e cria o app.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {VERTAL_CHAT_COMPARISON_LINKS.map((c) => (
            <a
              key={c.id}
              href={c['pt-BR']}
              className="group rounded-2xl border border-white/[0.06] bg-card/50 p-5 transition-colors hover:border-white/[0.14]"
            >
              <p className="font-semibold group-hover:text-primary">Vertal Chat vs {c.name}</p>
            </a>
          ))}
        </div>
      </section>

      <StartCta />
      <TrademarkNotice />
    </>
  )
}

function AlternativeDetail({ alt }: { alt: Alternative }) {
  const isConcept = alt.category === 'concept'
  const seo = alternativeSeo(alt)
  const title = seo.heading
  usePageSeo({ title: seo.title, description: seo.description, path: `/alternativas/${alt.slug}` })
  const faq = alternativeFaq(alt, APP_NAME)

  return (
    <>
      <Link to="/alternativas" className="text-sm text-muted-foreground hover:text-foreground">
        ← Todas as comparações
      </Link>
      <h1 className="mt-4 text-3xl md:text-5xl font-semibold tracking-[-0.025em]">{title}</h1>
      {alt.aliases?.length ? (
        <p className="mt-3 text-sm text-muted-foreground">
          Também pesquisado como: {alt.aliases.join(', ')}
        </p>
      ) : null}

      <section className="mt-8">
        <h2 className="text-xl font-semibold">{isConcept ? `O que é ${alt.name}` : `O que é o ${alt.name}`}</h2>
        <p className="mt-2 text-muted-foreground">{alt.summary}</p>
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold">Quando escolher o {APP_NAME}</h2>
        <ul className="mt-3 space-y-2">
          {alt.whyVertal.map((item) => (
            <li key={item} className="flex gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      {chatComparisonForSlug(alt.slug) && (
        <p className="mt-6 text-sm text-muted-foreground">
          Comparando como chat de IA?{' '}
          <a href={chatComparisonForSlug(alt.slug)?.['pt-BR']} className="text-primary hover:underline">
            Vertal Chat vs {alt.name}
          </a>
        </p>
      )}

      {alt.together && (
        <section className="mt-8">
          <h2 className="text-xl font-semibold">Usando os dois juntos</h2>
          <p className="mt-2 text-muted-foreground">{alt.together}</p>
        </section>
      )}

      <section className="mt-8 rounded-2xl border border-white/[0.06] bg-card/50 p-6">
        <h2 className="text-xl font-semibold">O que vem no {APP_NAME}</h2>
        <ul className="mt-3 space-y-2">
          {VERTAL_FEATURES.map((f) => (
            <li key={f} className="flex gap-2 text-sm">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <span>{f}</span>
            </li>
          ))}
        </ul>
        <div className="mt-6">
          <StartCta />
        </div>
      </section>

      <section className="mt-10">
        <h2 className="text-xl font-semibold">Perguntas frequentes</h2>
        <dl className="mt-4 space-y-5">
          {faq.map((item) => (
            <div key={item.q}>
              <dt className="font-medium">{item.q}</dt>
              <dd className="mt-1 text-sm text-muted-foreground">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <TrademarkNotice />
    </>
  )
}

export default function AlternativesPage() {
  const { slug } = useParams<{ slug?: string }>()
  const alt = findAlternative(slug)
  if (slug && !alt) return <Navigate to="/alternativas" replace />

  return (
    <SitePage>
      {/* Conteúdo em pt-BR: raiz de um conjunto multilíngue com hreflang (não traduzir aqui). */}
      <div lang="pt-BR" className="mx-auto max-w-4xl px-6 py-12 md:py-16">
        {alt ? <AlternativeDetail alt={alt} /> : <AlternativesIndex />}
      </div>
    </SitePage>
  )
}
