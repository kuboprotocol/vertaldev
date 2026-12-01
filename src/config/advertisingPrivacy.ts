/**
 * Seção "Cookies and Advertising" da Política de Privacidade (/privacy).
 * Fonte única: a PrivacyPage (React) e o HTML pré-renderizado de /privacy
 * (vite-plugins/seo.ts) usam este mesmo texto, para o que o crawler lê sem
 * JavaScript ser igual ao que o visitante vê. Exigida pelo Google AdSense.
 */
export const ADVERTISING_PRIVACY = {
  heading: 'Cookies and Advertising',
  paragraphs: [
    'We use essential cookies to keep you signed in and remember your preferences, and analytics cookies to understand how people use the Platform. You can control or delete cookies in your browser settings, though turning off essential cookies may stop parts of the Platform from working.',
    'We may show ads on our public pages through Google AdSense. Third-party vendors, including Google, use cookies to serve ads based on your prior visits to this website or other websites.',
    "Google's use of advertising cookies enables it and its partners to serve ads to you based on your visit to this site and/or other sites on the Internet.",
    "You may opt out of personalized advertising in Google Ads Settings, and opt out of some third-party vendors' use of cookies for personalized advertising at aboutads.info. The links below explain more.",
  ],
  links: [
    { label: 'Google Ads Settings', href: 'https://adssettings.google.com' },
    { label: 'How Google uses information from sites that use its services', href: 'https://policies.google.com/technologies/partner-sites' },
    { label: 'aboutads.info (opt out of personalized ads from participating vendors)', href: 'https://www.aboutads.info' },
  ],
} as const;
