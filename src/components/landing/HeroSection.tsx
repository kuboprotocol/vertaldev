'use client'
import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowUp, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '@/integrations/supabase/client'
import { useAuth } from '@/hooks/useAuth'
import { cn } from '@/lib/utils'
import { MoreLink, focusRing } from './landingUi'

// Example ideas in plain language, with no technical terms (Web2 or Web3).
// The orchestrator picks the stack. The visitor only describes the idea.
const suggestions = [
  'A banking app with login and a digital wallet',
  'An NFT marketplace that accepts crypto payments',
  'An online store with a points program',
  'A dashboard that shows sales in real time',
]

export default function HeroSection() {
  const [prompt, setPrompt] = useState('')
  const [generating, setGenerating] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const navigate = useNavigate()
  const { user } = useAuth()

  // Restore a pending prompt after sign-in (coming back from /auth).
  useEffect(() => {
    const saved = sessionStorage.getItem('kubo:pending_prompt')
    if (saved) {
      setPrompt(saved)
      if (user) {
        sessionStorage.removeItem('kubo:pending_prompt')
        setTimeout(() => handleGenerate(saved), 0)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user])

  // Sends the idea to the orchestrator (layer 2). Signed out: keep the prompt in
  // sessionStorage and go to /auth; on return it resumes by itself.
  const handleGenerate = async (override?: string) => {
    const text = (typeof override === 'string' ? override : prompt).trim()
    if (!text) return
    if (!user) {
      sessionStorage.setItem('kubo:pending_prompt', text)
      navigate('/auth', { state: { redirectTo: '/' } })
      return
    }
    setGenerating(true)
    try {
      const { data, error } = await supabase.functions.invoke('orchestrator', {
        body: { prompt: text },
      })
      if (error) throw error
      if (!data?.plan_id) throw new Error('The plan has no ID.')
      toast.success('Your plan is ready.')
      navigate(`/plan/${data.plan_id}`)
    } catch (e) {
      console.error(e)
      const msg = e instanceof Error ? e.message : 'We could not create the plan. Please try again.'
      toast.error(msg)
    } finally {
      setGenerating(false)
    }
  }

  return (
    <section aria-labelledby="hero-title" className="border-b border-border px-6 pb-16 pt-14 md:pb-24 md:pt-20">
      {/* Hallmark Stage hero: the headline on the left, the prompt (the product doing its one job) on the right. */}
      <div className="mx-auto grid max-w-6xl items-start gap-10 lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)] lg:gap-14">
        <div className="min-w-0 lg:pt-6">
          <h1
            id="hero-title"
            className="text-[40px] font-medium leading-[1.02] tracking-[-0.035em] text-foreground sm:text-6xl lg:text-[60px] xl:text-[66px]"
          >
            <span className="block">Describe your app.</span>
            <span className="block">We build it with AI.</span>
          </h1>

          <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-foreground/80 md:text-xl md:leading-[1.5]">
            Write your idea in plain words. <span translate="no">Vertal Dev</span> creates the app, including the backend,
            and helps you publish it. You do not need to know how to code.
          </p>

          <div className="mt-8 hidden lg:block">
            <MoreLink to="/pricing">See plans and pricing</MoreLink>
          </div>
        </div>

        {/* Prompt: the primary action of the page */}
        <form
          className="min-w-0 text-left"
          onSubmit={(e) => {
            e.preventDefault()
            if (!prompt.trim()) {
              inputRef.current?.focus()
              return
            }
            handleGenerate()
          }}
        >
          <label htmlFor="hero-prompt" className="mb-3 block text-sm font-medium text-muted-foreground">
            Describe the app you want to build
          </label>
          <div className="hm-well relative transition-colors focus-within:border-primary">
            <textarea
              id="hero-prompt"
              ref={inputRef}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="For example: a booking app for a hair salon, with online payment"
              rows={4}
              className="block min-h-[168px] w-full resize-none rounded-[10px] bg-transparent px-5 pb-20 pt-5 text-[17px] leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  handleGenerate()
                }
              }}
            />
            <div className="absolute bottom-3 right-3">
              <button
                type="submit"
                disabled={generating}
                className={cn(
                  'inline-flex h-11 items-center gap-2 rounded-md bg-primary px-5 text-[15px] font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50',
                  focusRing,
                )}
              >
                {generating ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <ArrowUp className="h-4 w-4" aria-hidden />
                )}
                {generating ? 'Creating…' : 'Start building'}
              </button>
            </div>
          </div>

          <p className="mt-6 text-sm text-muted-foreground">Or start with an example:</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  onClick={() => setPrompt(s)}
                  className={cn(
                    'rounded-md border border-border bg-card px-3 py-2 text-left text-sm text-foreground/85 transition-colors hover:border-foreground/40 hover:text-foreground',
                    focusRing,
                  )}
                >
                  {s}
                </button>
              </li>
            ))}
          </ul>
        </form>

        <div className="lg:hidden">
          <MoreLink to="/pricing">See plans and pricing</MoreLink>
        </div>
      </div>
    </section>
  )
}
