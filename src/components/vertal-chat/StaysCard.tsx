// AIRBNB: cartão de hospedagens no Vertal Chat. Até 6 opções e o botão para abrir a busca completa no Airbnb.
// Preço só aparece quando veio da página do próprio Airbnb; sem preço, o cartão diz onde ver. Sem logo do Airbnb
// (uso nominativo da marca) e com o aviso de não afiliação.
import { useState } from 'react'
import { ArrowUpRight, BedDouble, Star } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Artifact, StayListing } from '@/lib/chatAgent/artifacts'
import { AIRBNB_TEXT } from '../../../supabase/functions/_shared/airbnb/search'

type Stays = Extract<Artifact, { kind: 'stays' }>

function Photo({ listing }: { listing: StayListing }) {
  const [failed, setFailed] = useState(false)
  if (!listing.photo || failed) {
    return (
      <div className="flex aspect-[4/3] w-full items-center justify-center rounded-xl bg-muted/50 text-muted-foreground" aria-hidden>
        <BedDouble className="h-6 w-6" />
      </div>
    )
  }
  return (
    <img
      src={listing.photo}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="aspect-[4/3] w-full rounded-xl object-cover"
    />
  )
}

function ListingTile({ listing, lang }: { listing: StayListing; lang: Stays['lang'] }) {
  const t = AIRBNB_TEXT[lang] ?? AIRBNB_TEXT.pt
  return (
    <a
      href={listing.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="group block rounded-2xl p-1.5 outline-none transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Photo listing={listing} />
      <div className="px-1 pb-1 pt-2">
        <div className="flex items-start justify-between gap-2">
          <p className="line-clamp-2 text-sm font-medium leading-snug text-foreground">{listing.name}</p>
          {listing.rating && (
            <span className="flex shrink-0 items-center gap-0.5 text-xs text-foreground/80">
              <Star className="h-3 w-3 fill-current" aria-hidden />
              {listing.rating}
              {listing.reviews ? <span className="text-muted-foreground"> ({listing.reviews})</span> : null}
            </span>
          )}
        </div>
        {listing.subtitle && !listing.price && <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{listing.subtitle}</p>}
        <p className="mt-1 text-xs text-foreground/90">
          {listing.price ? (
            <>
              <span className="font-semibold">{listing.price}</span>
              {listing.total ? <span className="text-muted-foreground"> · {listing.total}</span> : null}
            </>
          ) : (
            <span className="text-muted-foreground">{t.priceOnAirbnb}</span>
          )}
        </p>
      </div>
    </a>
  )
}

/** Cartão completo (na conversa e no painel lateral). */
export function StaysCard({ artifact, wide = false }: { artifact: Stays; wide?: boolean }) {
  const t = AIRBNB_TEXT[artifact.lang] ?? AIRBNB_TEXT.pt
  return (
    <section aria-label={t.title} className="overflow-hidden rounded-2xl border border-border/60 bg-card">
      <header className="flex items-center gap-3 px-4 pb-2 pt-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground/80">
          <BedDouble className="h-[18px] w-[18px]" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{t.title}</p>
          {artifact.label && <p className="truncate text-xs text-muted-foreground">{artifact.label}</p>}
        </div>
      </header>
      {artifact.listings.length > 0 && (
        <div className={cn('grid gap-1 px-2.5', wide ? 'grid-cols-2 lg:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3')}>
          {artifact.listings.slice(0, 6).map((l) => (
            <ListingTile key={l.id || l.url} listing={l} lang={artifact.lang} />
          ))}
        </div>
      )}
      <footer className="space-y-2 px-4 pb-4 pt-2">
        {artifact.note && <p className="text-xs leading-relaxed text-muted-foreground">{artifact.note}</p>}
        <a
          href={artifact.url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3.5 py-2 text-xs font-semibold text-background transition-colors hover:bg-foreground/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t.open}
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
        </a>
        <p className="text-[11px] text-muted-foreground/80">{t.notAffiliated}</p>
      </footer>
    </section>
  )
}
