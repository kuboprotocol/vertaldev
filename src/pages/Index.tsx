import { Suspense, useEffect } from "react";
import { lazy } from "@/lib/lazyWithRetry";
import { Link } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import LandingSkeleton from "@/components/landing/LandingSkeleton";
import LandingNav from "@/components/landing/LandingNav";
import LandingFooter from "@/components/landing/LandingFooter";
import RewardsBanner from "@/components/landing/RewardsBanner";
import RewardsPanelSection from "@/components/landing/RewardsPanelSection";
import { LANDING_FONT, Section, primaryButton } from "@/components/landing/landingUi";
import { siteRoot, type as siteType } from "@/components/site/siteUi";

const HeroSection = lazy(() => import("@/components/landing/HeroSection"));
const HowItWorksSection = lazy(() => import("@/components/landing/HowItWorksSection"));
const CreditsPromoSection = lazy(() => import("@/components/landing/CreditsPromoSection"));
const ConnectorSection = lazy(() => import("@/components/landing/ConnectorSection"));
const DomainSection = lazy(() => import("@/components/landing/DomainSection"));
const EcosystemSection = lazy(() => import("@/components/landing/EcosystemSection"));
const VibePaySection = lazy(() => import("@/components/landing/VibePaySection"));
const FAQSection = lazy(() => import("@/components/landing/FAQSection"));

const SectionFallback = () => <div className="py-12 px-6"><div className="max-w-3xl mx-auto h-24 rounded-xl bg-muted/30 animate-pulse" /></div>;

const SafeSection = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <ErrorBoundary resourceName={name} fallback={<SectionFallback />}>
    <Suspense fallback={<SectionFallback />}>{children}</Suspense>
  </ErrorBoundary>
);

/**
 * The landing page is written in English so browsers can offer automatic
 * translation. index.html sets lang="en" only for "/" (inline script); this
 * effect covers client-side navigation to and from "/".
 */
function useDocumentLang(lang: string) {
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.lang;
    root.lang = lang;
    return () => {
      root.lang = previous && previous !== lang ? previous : "pt-BR";
    };
  }, [lang]);
}

const Index = () => {
  useDocumentLang("en");

  return (
    <MotionConfig reducedMotion="user">
      {/* Hallmark Console theme: siteRoot carries the scoped tokens and the Host Grotesk face. */}
      <div className={`min-h-screen ${siteRoot}`} style={LANDING_FONT}>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
        >
          Skip to content
        </a>
        <LandingNav />

        <Suspense fallback={<LandingSkeleton />}>
          <main id="main">
            <RewardsBanner />
            <SafeSection name="HeroSection"><HeroSection /></SafeSection>
            <ErrorBoundary resourceName="RewardsPanelSection" fallback={<SectionFallback />}><RewardsPanelSection /></ErrorBoundary>
            <SafeSection name="HowItWorksSection"><HowItWorksSection /></SafeSection>
            <SafeSection name="ConnectorSection"><ConnectorSection /></SafeSection>
            <SafeSection name="DomainSection"><DomainSection /></SafeSection>
            <SafeSection name="EcosystemSection"><EcosystemSection /></SafeSection>
            <SafeSection name="VibePaySection"><VibePaySection /></SafeSection>
            <SafeSection name="CreditsPromoSection"><CreditsPromoSection /></SafeSection>
            <SafeSection name="FAQSection"><FAQSection /></SafeSection>

            <ErrorBoundary resourceName="CTA" fallback={<SectionFallback />}>
              <Section labelledBy="cta-title" width="wide" className="border-t border-border bg-[var(--color-paper-3)]">
                <div className="flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
                  <div className="max-w-xl">
                    <h2 id="cta-title" className={`${siteType.title} text-foreground`}>
                      Start with your idea.
                    </h2>
                    <p className={`mt-5 ${siteType.lead}`}>Create a free account and build your first app today.</p>
                  </div>
                  <Link to="/builder" className={`${primaryButton} shrink-0 self-start md:self-auto`}>
                    Start building for free
                  </Link>
                </div>
              </Section>
            </ErrorBoundary>
          </main>
        </Suspense>

        <LandingFooter />
      </div>
    </MotionConfig>
  );
};

export default Index;
