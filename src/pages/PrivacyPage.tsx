import { APP_NAME } from '@/config/brand'
import SitePage from '@/components/site/SitePage'
import { ADVERTISING_PRIVACY } from '@/config/advertisingPrivacy'

export default function PrivacyPage() {
  return (
    <SitePage>
      <article className="mx-auto max-w-3xl px-6 pb-24 pt-16 md:pt-24">
        <h1 className="text-4xl font-semibold tracking-[-0.025em] text-foreground md:text-5xl mb-3">Privacy Policy</h1>
        <p className="text-[15px] text-muted-foreground mb-14">Last updated: December 27, 2026</p>

        <div className="space-y-12 text-[17px] text-foreground/90 leading-relaxed">
          <section>
            <h2 className="text-2xl font-semibold tracking-[-0.01em] text-foreground mb-4">1. Introduction</h2>
            <p className="text-muted-foreground">
              {APP_NAME}, operated by KUBO PROTOCOL ("we", "us", "our"), is committed to protecting your privacy. This Privacy Policy explains how we collect, use, store, and share your personal information when you use our AI-powered application builder platform.
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-semibold tracking-[-0.01em] text-foreground mb-4">2. Information We Collect</h2>
            <h3 className="text-base font-semibold text-foreground mt-4 mb-2">2.1 Account Information</h3>
            <ul className="list-disc pl-6 space-y-2 text-muted-foreground">
              <li>Email address</li>
              <li>Display name</li>
              <li>Profile picture (optional)</li>
              <li>Authentication credentials (securely hashed)</li>
            </ul>
            <h3 className="text-base font-semibold text-foreground mt-4 mb-2">2.2 Usage Data</h3>
            <ul className="list-disc pl-6 space-y-2 text-muted-foreground">
              <li>Prompts and messages sent to the AI builder</li>
              <li>Generated code and project data</li>
              <li>Feature usage patterns and interaction logs</li>
              <li>Device information and browser type</li>
            </ul>
            <h3 className="text-base font-semibold text-foreground mt-4 mb-2">2.3 Automatically Collected Data</h3>
            <ul className="list-disc pl-6 space-y-2 text-muted-foreground">
              <li>IP address</li>
              <li>Browser type and version</li>
              <li>Operating system</li>
              <li>Referring URLs and page views</li>
              <li>Cookies and similar tracking technologies</li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-semibold tracking-[-0.01em] text-foreground mb-4">3. How We Use Your Information</h2>
            <ul className="list-disc pl-6 space-y-2 text-muted-foreground">
              <li>To provide, maintain, and improve the Platform</li>
              <li>To process your prompts and generate code through AI models</li>
              <li>To save and sync your projects across sessions</li>
              <li>To send important service-related notifications</li>
              <li>To detect, prevent, and address security issues and abuse</li>
              <li>To analyze usage trends and improve user experience</li>
              <li>To comply with legal obligations</li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-semibold tracking-[-0.01em] text-foreground mb-4">4. AI Processing</h2>
            <p className="text-muted-foreground">
              When you use {APP_NAME}'s builder, your prompts are sent to AI language models to generate code. These prompts may be processed by third-party AI providers. We do not use your prompts to train AI models. Your project data and generated code remain private and are not shared with other users.
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-semibold tracking-[-0.01em] text-foreground mb-4">5. Data Storage & Security</h2>
            <p className="text-muted-foreground">
              Your data is stored on secure servers with industry-standard encryption. We implement appropriate technical and organizational measures to protect your personal information against unauthorized access, alteration, disclosure, or destruction. Project data is encrypted at rest and in transit.
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-semibold tracking-[-0.01em] text-foreground mb-4">6. Data Sharing</h2>
            <p className="text-muted-foreground mb-3">We do not sell your personal data. We may share your information only in the following circumstances:</p>
            <ul className="list-disc pl-6 space-y-2 text-muted-foreground">
              <li><strong>Service Providers:</strong> Third-party services that help us operate the Platform (hosting, AI processing, analytics, advertising).</li>
              <li><strong>Rewards Partner:</strong> If you use Games on the rewards page, a rewards partner receives your user ID, IP address and browser details to show you game offers and verify the ones you complete.</li>
              <li><strong>Bandwidth Sharing (Vertal Node, optional):</strong> Only if you accept the consent screen in the Vertal Node app, part of your idle internet connection is shared through the bandwidth partner named on that screen (Cash Raven, or EarnFM, operated by TeraShift GmbH, Switzerland). The partner's business customers send traffic through your connection, so your IP address may be visible to the websites they reach, and sharing can use your mobile data. The partner receives a pseudonymous device ID and your consent decision, never your files, messages, passwords or browsing. You can pause or turn it off at any time in the app, and turning it off is recorded with the partner.</li>
              <li><strong>Aggregated Usage Data (optional):</strong> Only if you turn on "Aggregated usage data for partners" in the cookie notice, your usage may be included in summed, anonymous statistics sold to partner companies. No one is identified, and sensitive data, your content, precise location, ID documents and data about anyone under 18 are never included. We do not sell any data yet. See <a href="/cookies?lang=en" className="text-primary hover:underline">Cookies and data</a>.</li>
              <li><strong>Legal Requirements:</strong> When required by law, court order, or governmental authority.</li>
              <li><strong>Safety:</strong> To protect the rights, property, or safety of {APP_NAME}, our users, or the public.</li>
              <li><strong>Business Transfers:</strong> In connection with a merger, acquisition, or sale of assets.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-semibold tracking-[-0.01em] text-foreground mb-4">7. {ADVERTISING_PRIVACY.heading}</h2>
            <div className="space-y-3 text-muted-foreground">
              {ADVERTISING_PRIVACY.paragraphs.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
            <ul className="list-disc pl-6 mt-3 space-y-2 text-muted-foreground">
              {ADVERTISING_PRIVACY.links.map((l) => (
                <li key={l.href}>
                  <a href={l.href} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
            <p className="mt-4">
              <strong>Cookies por categoria (pt).</strong> O aviso de cookies pede, separadamente, Análise (pixel de medição
              Vertal), Publicidade (Google AdSense) e Dados de uso agregados para parceiros (estatísticas somadas e anônimas,
              nunca dados sensíveis). Os essenciais ficam sempre ligados. “Não” recusa tudo em um toque, nada liga antes de “Aceitar”, e
              nada opcional carrega sem a sua escolha. Detalhes, a troca (benefícios pagos por anúncios e dados agregados) e
              como revogar estão em{' '}
              <a href="/cookies" className="text-primary hover:underline">
                Cookies e dados
              </a>
              .{' '}
              <button
                type="button"
                className="underline underline-offset-2"
                onClick={() => (window as unknown as { VertalConsent?: { open: () => void } }).VertalConsent?.open()}
              >
                Alterar preferências de cookies
              </button>
            </p>
            <p className="mt-4">
              <strong>Cookies by category (en).</strong> The cookie notice asks separately for Analytics, Advertising and
              Aggregated usage data for partners; essential cookies are always on, and nothing optional loads without your
              choice. See{' '}
              <a href="/cookies?lang=en" className="text-primary hover:underline">
                Cookies and data
              </a>
              .
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-semibold tracking-[-0.01em] text-foreground mb-4">8. Your Rights</h2>
            <p className="text-muted-foreground mb-3">Depending on your jurisdiction, you may have the right to:</p>
            <ul className="list-disc pl-6 space-y-2 text-muted-foreground">
              <li>Access the personal data we hold about you</li>
              <li>Request correction of inaccurate data</li>
              <li>Request deletion of your data ("right to be forgotten")</li>
              <li>Export your data in a portable format</li>
              <li>Object to or restrict certain processing activities</li>
              <li>Withdraw consent at any time</li>
            </ul>
          </section>

          <section>
            <h2 className="text-2xl font-semibold tracking-[-0.01em] text-foreground mb-4">9. Data Retention</h2>
            <p className="text-muted-foreground">
              We retain your personal data for as long as your account is active or as needed to provide services. Project data is kept until you delete it or your account. Upon account deletion, we will remove your personal data within 30 days, except where retention is required by law.
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-semibold tracking-[-0.01em] text-foreground mb-4">10. Children's Privacy</h2>
            <p className="text-muted-foreground">
              {APP_NAME} is not intended for children under 13 years of age. We do not knowingly collect personal information from children. If we become aware that we have collected data from a child under 13, we will take steps to delete it promptly.
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-semibold tracking-[-0.01em] text-foreground mb-4">11. Changes to This Policy</h2>
            <p className="text-muted-foreground">
              We may update this Privacy Policy from time to time. We will notify you of significant changes by posting a notice on the Platform or sending an email. Your continued use after changes constitutes acceptance of the updated policy.
            </p>
          </section>

          <section>
            <h2 className="text-2xl font-semibold tracking-[-0.01em] text-foreground mb-4">12. Contact Us</h2>
            <p className="text-muted-foreground">
              If you have questions about this Privacy Policy or wish to exercise your data rights, contact us at{' '}
              <a href="https://x.com/KUBOPROTOCOL" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                @KUBOPROTOCOL
              </a>.
            </p>
          </section>
        </div>
      </article>

    </SitePage>
  )
}