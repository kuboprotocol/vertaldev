// Aviso de cota esgotada do GitMoon, no idioma do usuário.
// Ordem: profiles.lang → idioma do navegador → pt-BR. Textos sugeridos pelo projeto; revisar o tom antes de publicar.
export type GitMoonNoticeLang = 'pt-BR' | 'en' | 'es'

const NOTICE: Record<GitMoonNoticeLang, string> = {
  'pt-BR': 'Opa! Seus tokens do GitMoon deram umas voltas no ringue e saíram ganhando por enquanto 😄 Você pode seguir criando no Vertal normalmente.',
  en: "Whoops! Your GitMoon tokens went a few rounds and won this one for now 😄 You can keep building in Vertal as usual.",
  es: '¡Ups! Tus tokens de GitMoon dieron unas vueltas al ring y ganaron esta vez 😄 Puedes seguir creando en Vertal con normalidad.',
}

/** Escolhe o idioma do aviso a partir do idioma salvo no perfil, depois do navegador. */
export function gitMoonNoticeLang(profileLang?: string | null, browserLang?: string | null): GitMoonNoticeLang {
  for (const candidate of [profileLang, browserLang]) {
    const c = (candidate ?? '').toLowerCase()
    if (c.startsWith('pt')) return 'pt-BR'
    if (c.startsWith('en')) return 'en'
    if (c.startsWith('es')) return 'es'
  }
  return 'pt-BR'
}

export function gitMoonQuotaNotice(profileLang?: string | null, browserLang?: string | null): string {
  return NOTICE[gitMoonNoticeLang(profileLang, browserLang)]
}
