import { useLocation } from "react-router-dom";
import { useEffect, useState } from "react";
import { SITE_FONT, MoreLink } from "@/components/site/siteUi";
import { escapeIfStaticOnNetwork, escapeToStaticPage, nativeStaticPageUrl, shouldEscapeToStaticPage } from "@/lib/staticSeoEscape";
import { isNativePlatform } from "@/lib/nativeEntry";
import { SITE_ORIGIN } from "@/config/brand";

const NotFound = () => {
  const location = useLocation();
  // Página de SEO estática aberta por um service worker antigo: recarrega pela rede (uma vez por sessão)
  // em vez de mostrar o 404. Ver src/lib/staticSeoEscape.ts.
  const [escaping] = useState(() => shouldEscapeToStaticPage(location.pathname));
  // Página estática mais nova que o app em cache (o app não a conhece): pergunta à rede antes do 404.
  const [probing, setProbing] = useState(() => !escaping);

  useEffect(() => {
    if (escaping) {
      void escapeToStaticPage(location.pathname, location.search);
      return;
    }
    const nativeUrl = isNativePlatform() ? nativeStaticPageUrl(location.pathname, SITE_ORIGIN) : null;
    if (nativeUrl) {
      window.location.href = nativeUrl;
      return;
    }
    let alive = true;
    setProbing(true);
    void escapeIfStaticOnNetwork(location.pathname, location.search).then((reloading) => {
      if (!alive || reloading) return;
      setProbing(false);
      console.error("404 Error: User attempted to access non-existent route:", location.pathname);
    });
    return () => {
      alive = false;
    };
  }, [escaping, location.pathname, location.search]);

  if (escaping || probing) {
    return <div style={SITE_FONT} className="vtl-hm min-h-screen bg-background" aria-busy="true" data-testid="static-seo-escape" />;
  }

  return (
    <div style={SITE_FONT} className="vtl-hm flex min-h-screen items-center justify-center bg-background px-6 antialiased">
      <div className="text-center">
        <p className="text-sm font-medium text-primary">Error 404</p>
        <h1 className="mt-3 text-4xl font-semibold tracking-[-0.025em] text-foreground md:text-5xl">Page not found.</h1>
        <p className="mt-4 text-lg text-muted-foreground">The page you are looking for does not exist or was moved.</p>
        <div className="mt-8">
          <MoreLink to="/">Go to the home page</MoreLink>
        </div>
      </div>
    </div>
  );
};

export default NotFound;
