# App Android do Vertal Dev (Capacitor) com o Vertal Node embutido

Projeto nativo em `android/` (Capacitor 8, appId `dev.kubovibe.app`, nome "Vertal Dev"). O web é o build
do Vite (`dist/`); no aparelho o app abre direto em `/m` (`src/lib/nativeEntry.ts`).

## Vertal Node embutido (desligado por padrão)

| Camada | Interruptor | Desligado (padrão) |
|---|---|---|
| Gradle | `-PVERTAL_NODE_EMBEDDED_SDK=1` (ou env) | o plugin `native/node-sdks/capacitor` e o Cash Raven SDK nem entram no APK |
| Web | `VITE_VERTAL_NODE_EMBEDDED_SDK=true` no build | o card não aparece no `/m` e o `/recompensas` segue com o fluxo de download |
| Chave | secret `CASHRAVEN_API_KEY_ANDROID` (BuildConfig do plugin) | o card diz que o recurso não está disponível |

Fluxo no app (um toque): **ATIVAR** (botão grande no card) → grava o aceite (LGPD, `vertal_node_consents`)
→ permissão de notificação (Android 13+) → **tela de consentimento da Cash Raven** por cima do app
(marcar a caixa e tocar Aceitar) → serviço em primeiro plano com notificação fixa. Pausar e Desativar
sempre visíveis. "Baixar o app separado" continua no card.

`activate()` pede a tela do parceiro com `force = true`: depois de um Recusar/Desativar o SDK devolvia
"recusado" sem mostrar nada (mesmo bug do APK standalone 3cbbeec).

**Android 15 + targetSdk 36:** serviço `dataSync` tem limite de 6 h/24 h e o `CashRavenService` (4.1.4 e
4.2.0) não trata `onTimeout`. O plugin para o serviço em 5 h 50 min (`limitPaused`) e retoma quando o app
é aberto (o limite zera no primeiro plano). Melhor solução: a Cash Raven tratar `onTimeout` no SDK.

## Build local

```bash
npm ci
VITE_VERTAL_NODE_EMBEDDED_SDK=true npx vite build
npx cap sync android
CASHRAVEN_API_KEY_ANDROID=... gradle -p android -PVERTAL_NODE_EMBEDDED_SDK=1 assembleDebug   # JDK 21, Gradle 8.14
```

CI: `.github/workflows/vertal-dev-android.yml` gera o APK de teste como
artifact `vertal-dev-android-test` (pull_request) e, no workflow_dispatch, também a pré-release de teste
`vertal-dev-android-test-<sha7>`.

## Antes da Play Store
- Divulgação em destaque + consentimento: o card mostra o texto antes do ATIVAR e a Cash Raven pede o aceite
  com caixa de confirmação; nada liga sozinho. Instalar o app **não** pode valer como aceite (política da
  Play "Device and Network Abuse"/"User Data" e regra da Cash Raven: `optIn()` só pelo aceite do usuário).
- Formulário de segurança de dados (Data safety) e declaração de serviço em primeiro plano `dataSync`.
- Enviar o APK para a revisão de compliance da Cash Raven (painel: "Not submitted") para passar de 100 aparelhos.
