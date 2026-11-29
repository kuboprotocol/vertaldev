#!/usr/bin/env bash
# Teste de ativação do Vertal Node no emulador (adb + uiautomator). Não para no primeiro erro:
# cada passo vira uma linha PASS/FAIL em $OUT/results.txt. Sempre sai com 0 (artifacts sobem sempre).
# APP A: APK standalone (dev.vertal.node). APP B: Vertal Dev (dev.kubovibe.app) com o SDK embutido.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${OUT:-$PWD/emu-out}
APK_A=${APK_A:-$PWD/apks/node.apk}
APK_B=${APK_B:-$PWD/apks/vertal-dev.apk}
mkdir -p "$OUT"
RES="$OUT/results.txt"; : > "$RES"

log()    { echo "[$(date +%T)] $*" | tee -a "$OUT/run.log"; }
result() { echo "$1 | $2 | $3" | tee -a "$RES"; }
shot()   { adb exec-out screencap -p > "$OUT/$1.png" 2>/dev/null; log "screenshot $1.png"; }
dump()   { local f="$OUT/ui/$1.xml"; mkdir -p "$OUT/ui"; timeout 40 adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml "$f" >/dev/null 2>&1 || : > "$f"; echo "$f"; }
node_at() { python3 "$HERE/ui.py" "$@"; }

# wait_tap NOME REGEX TENTATIVAS [args do ui.py]
wait_tap() {
  local name=$1 rx=$2 tries=$3 f xy; shift 3
  for i in $(seq 1 "$tries"); do
    f=$(dump "$name-$i")
    if xy=$(node_at "$f" "$rx" "$@"); then adb shell input tap $xy; log "tap $name em $xy"; return 0; fi
    sleep 2
  done
  log "não achei $name ($rx)"; return 1
}
wait_find() {
  local name=$1 rx=$2 tries=$3 f; shift 3
  for i in $(seq 1 "$tries"); do
    f=$(dump "$name-$i")
    node_at "$f" "$rx" "$@" >/dev/null && { echo "$f"; return 0; }
    sleep 2
  done
  return 1
}

ALLOW_RX='permission_allow_button|^Allow$|^Permitir$'
DECLINE_RX='recus|decl|não|nao|no thanks|not now|cancel|agora'

# Tela de consentimento do parceiro (Dialog do Cash Raven SDK: CheckBox + Aceitar/Recusar).
# Também toca "Permitir" se a permissão de notificação aparecer antes. Retorna 1 se a tela não abriu.
partner_consent() {
  local p=$1 f xy notif=0
  for i in $(seq 1 20); do
    f=$(dump "$p-wait-$i")
    if xy=$(node_at "$f" "$ALLOW_RX" --attr any); then
      shot "$p-00-permissao-notificacao"; adb shell input tap $xy; notif=1; log "permissão de notificação: Permitir"; sleep 2; continue
    fi
    node_at "$f" 'CheckBox' --attr class >/dev/null && break
    # o dialog pode precisar rolar até a caixa
    [ "$i" -gt 6 ] && adb shell input swipe 540 1700 540 700 300
    sleep 2
    f=""
  done
  echo "$notif" > "$OUT/$p-notif-dialog-seen"
  if [ -z "$f" ] || ! node_at "$f" 'CheckBox' --attr class >/dev/null; then
    shot "$p-01-sem-tela-parceiro"; return 1
  fi
  shot "$p-01-tela-parceiro"
  node_at "$f" '.' --attr text --all > "$OUT/$p-tela-parceiro-textos.txt" 2>/dev/null
  xy=$(node_at "$f" 'CheckBox' --attr class); adb shell input tap $xy; log "caixa marcada ($xy)"; sleep 1
  f=$(dump "$p-checked")
  shot "$p-02-caixa-marcada"
  # só Button (o parágrafo do parceiro também tem a palavra "Accept"); rótulo visto: "I agree — start sharing"
  xy=$(node_at "$f" 'aceit|accept|agree|concord|allow|continu|start' --attr text --class 'Button' --enabled --not "$DECLINE_RX") \
    || xy=$(node_at "$f" 'Button' --attr class --enabled --not "$DECLINE_RX") || { log "botão Aceitar não achado"; return 2; }
  adb shell input tap $xy; log "Aceitar em $xy"; sleep 6
  # a tela do parceiro tem que ter fechado
  f=$(dump "$p-after-accept")
  if node_at "$f" 'CheckBox' --attr class >/dev/null; then shot "$p-03-tela-nao-fechou"; return 3; fi
  return 0
}

# verify PKG ROTULO -> imprime "svc=yes|no notif=yes|no"
verify() {
  local pkg=$1 l=$2 svc=no notif=no
  adb shell dumpsys activity services "$pkg" > "$OUT/$l-services.txt" 2>&1
  grep -qE "ServiceRecord.*io\.cashraven\.sdk\.CashRavenService" "$OUT/$l-services.txt" && svc=yes
  grep -A40 "io.cashraven.sdk.CashRavenService" "$OUT/$l-services.txt" | grep -q "isForeground=true" && svc="$svc(foreground)"
  adb shell dumpsys notification --noredact > "$OUT/$l-notifications.txt" 2>&1
  grep -E "NotificationRecord.*pkg=$pkg" "$OUT/$l-notifications.txt" > "$OUT/$l-notif-records.txt" && notif=yes
  # conexão de rede do app (evidência de SDK conectado: o SDK quase não loga): sockets TCP ESTABLISHED do uid
  local uid est
  uid=$(adb shell cmd package list packages -U "$pkg" | grep -oE "uid:[0-9]+" | head -1 | cut -d: -f2)
  adb shell "cat /proc/net/tcp /proc/net/tcp6" > "$OUT/$l-tcp.txt" 2>&1
  est=$(awk -v u="$uid" '$4=="01" && $8==u' "$OUT/$l-tcp.txt" | wc -l)
  local p9000; p9000=$(awk -v u="$uid" '$4=="01" && $8==u && $3 ~ /:2328$/' "$OUT/$l-tcp.txt" | wc -l)
  est="$est(porta9000=$p9000)"
  adb shell dumpsys netstats detail 2>/dev/null | grep -A3 "uid=$uid " > "$OUT/$l-netstats-uid.txt"
  echo "svc=$svc notif=$notif tcp_established=$est"
}
perm_granted() { adb shell dumpsys package "$1" | grep -q "POST_NOTIFICATIONS: granted=true" && echo yes || echo no; }

save_logs() {
  local pkg=$1 l=$2
  # a URL do SDK leva a developer key (o CapacitorCookies loga): mascarar antes de subir o artifact
  adb logcat -d -v threadtime 2>&1 | sed -E 's/key=[0-9a-f]{12,}/key=REDACTED/g' > "$OUT/$l-logcat.txt"
  adb logcat -d -b crash -v threadtime 2>&1 | sed -E 's/key=[0-9a-f]{12,}/key=REDACTED/g' > "$OUT/$l-logcat-crash.txt"
  grep -iE "cashraven|cr_android|io\.cashraven|VertalNode" "$OUT/$l-logcat.txt" > "$OUT/$l-logcat-cashraven.txt"
  # só o nosso app (o emulador às vezes dá ANR no launcher, que não é nosso)
  grep -E "ANR in $pkg|Process: $pkg|FATAL EXCEPTION.*$pkg" "$OUT/$l-logcat.txt" > "$OUT/$l-crashes.txt"
  grep -E "ANR in " "$OUT/$l-logcat.txt" | grep -v "ANR in $pkg" > "$OUT/$l-anr-outros-apps.txt"
}

status_a() { local f; f=$(dump "A-status-$1"); node_at "$f" 'dev.vertal.node:id/status' --attr id --text; }

########################################## APP A
test_a() {
  local P=dev.vertal.node f st v
  log "=== APP A: instalar"
  if adb install -r "$APK_A" > "$OUT/A-install.txt" 2>&1; then result A install PASS; else result A install "FAIL $(tail -1 "$OUT/A-install.txt")"; return; fi
  adb logcat -c; adb logcat -b crash -c
  adb shell am start -W -n $P/.MainActivity > /dev/null; sleep 5
  shot A-01-aberto
  st=$(status_a open); result A abrir "PASS status='$st'"
  if wait_tap A-ativar '^ATIVAR' 5 --attr text --enabled; then result A tocar-ATIVAR PASS; else result A tocar-ATIVAR FAIL; shot A-ativar-falhou; fi
  sleep 2; shot A-02-depois-ativar
  if partner_consent A-c1; then result A tela-parceiro-e-Aceitar PASS; else result A tela-parceiro-e-Aceitar "FAIL (rc=$?)"; fi
  result A permissao-notificacao "dialog=$(cat "$OUT/A-c1-notif-dialog-seen" 2>/dev/null) granted=$(perm_granted $P)"
  sleep 15; shot A-03-ativo
  st=$(status_a active); v=$(verify $P A-ativo)
  case "$st" in Compartilhando*|Ligado*) result A status-ativo "PASS '$st'";; *) result A status-ativo "FAIL '$st'";; esac
  result A servico-e-notificacao "$v"
  sleep 30; st=$(status_a active2); shot A-04-ativo-45s; result A status-apos-45s "'$st' $(verify $P A-ativo45)"
  save_logs $P A-fase1

  log "=== APP A: regressão DESATIVAR -> ATIVAR"
  if wait_tap A-desativar '^Desativar' 3 --attr text --enabled; then result A tocar-DESATIVAR PASS; else result A tocar-DESATIVAR FAIL; fi
  sleep 4; shot A-05-desativado; st=$(status_a off); result A status-desativado "'$st' $(verify $P A-desativado)"
  if wait_tap A-ativar2 '^ATIVAR' 5 --attr text --enabled; then result A tocar-ATIVAR-2 PASS; else result A tocar-ATIVAR-2 FAIL; fi
  if partner_consent A-c2; then result A REGRESSAO-tela-parceiro-reaparece "PASS (aceito de novo)"; else result A REGRESSAO-tela-parceiro-reaparece "FAIL (rc=$?)"; fi
  sleep 15; shot A-06-reativado; st=$(status_a re); v=$(verify $P A-reativado)
  case "$st" in Compartilhando*|Ligado*) result A status-reativado "PASS '$st' $v";; *) result A status-reativado "FAIL '$st' $v";; esac
  save_logs $P A-final
  [ -s "$OUT/A-final-crashes.txt" ] && result A crash-ANR "FAIL ver A-final-crashes.txt" || result A crash-ANR "PASS nenhum"
  grep -ciE "cashraven" "$OUT/A-final-logcat.txt" | xargs -I{} result A linhas-log-cashraven {}
  adb shell am force-stop $P
}

########################################## APP B
cdp() { node "$HERE/cdp.mjs" 9222 "$1" 2>&1; }
PLUG='(window.Capacitor && (Capacitor.Plugins.VertalNode || Capacitor.registerPlugin("VertalNode")))'
setup_cdp() {
  local pid sock
  pid=$(adb shell pidof dev.kubovibe.app | tr -d '\r')
  sock=$(adb shell cat /proc/net/unix | grep -o "webview_devtools_remote_$pid" | head -1)
  [ -z "$sock" ] && sock=$(adb shell cat /proc/net/unix | grep -o 'webview_devtools_remote_[0-9]*' | head -1)
  log "devtools socket: $sock (pid $pid)"
  [ -z "$sock" ] && return 1
  adb forward --remove-all; adb forward tcp:9222 "localabstract:$sock" >/dev/null && return 0
}
b_state() { cdp "$PLUG.status().then(r=>JSON.stringify(r))"; }
b_activate_bg() { cdp "window.__vn=null; $PLUG.activate().then(r=>{window.__vn=r}, e=>{window.__vn={error:String(e)}}); 'chamado'"; }
b_wait_result() { for i in $(seq 1 20); do r=$(cdp 'JSON.stringify(window.__vn)'); case "$r" in *null*|"") sleep 2;; *) echo "$r"; return;; esac; done; echo "$r"; }

test_b() {
  local P=dev.kubovibe.app f r v how=ui
  log "=== APP B: instalar"
  if adb install -r "$APK_B" > "$OUT/B-install.txt" 2>&1; then result B install PASS; else result B install "FAIL $(tail -1 "$OUT/B-install.txt")"; return; fi
  adb logcat -c; adb logcat -b crash -c
  adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 25
  shot B-01-aberto
  f=$(dump B-open); node_at "$f" '.' --attr any --all > "$OUT/B-01-textos-tela.txt" 2>/dev/null
  setup_cdp && cdp 'location.href' > "$OUT/B-url.txt"; result B abrir "PASS url=$(cat "$OUT/B-url.txt" 2>/dev/null)"
  r=$(b_state); echo "$r" > "$OUT/B-status-inicial.json"; result B plugin-status-inicial "$r"

  if wait_find B-card 'ACTIVATE|ATIVAR|vertal-node-accept' 3 --attr any >/dev/null; then
    result B card-ATIVAR-visivel "PASS (na tela)"
    wait_tap B-ativar 'ACTIVATE|ATIVAR' 3 --attr any; sleep 3; shot B-02-depois-ativar
    # o card grava o aceite no servidor antes (precisa de login); se pedir login, cai para a ponte
    f=$(dump B-after-tap)
    if node_at "$f" 'Sign in to activate|Entrar|login' --attr any >/dev/null; then how=cdp; result B card-ATIVAR "FAIL card pede login"; fi
  else
    how=cdp; result B card-ATIVAR-visivel "FAIL card não aparece (tela: ver B-01-aberto.png / B-01-textos-tela.txt); testando o plugin nativo pela ponte JS (WebView debug)"
  fi
  [ "$how" = cdp ] && { r=$(b_activate_bg); result B activate-via-ponte "$r"; }

  if partner_consent B-c1; then result B tela-parceiro-e-Aceitar PASS; else result B tela-parceiro-e-Aceitar "FAIL (rc=$?)"; fi
  result B permissao-notificacao "dialog=$(cat "$OUT/B-c1-notif-dialog-seen" 2>/dev/null) granted=$(perm_granted $P)"
  [ "$how" = cdp ] && result B activate-retorno "$(b_wait_result)"
  sleep 15; shot B-03-ativo
  r=$(b_state); v=$(verify $P B-ativo); echo "$r" > "$OUT/B-status-ativo.json"
  case "$r" in *'running\":true'*|*'"running":true'*) result B status-ativo "PASS $r $v";; *) result B status-ativo "FAIL $r $v";; esac
  sleep 30; result B status-apos-45s "$(b_state) $(verify $P B-ativo45)"
  save_logs $P B-fase1

  log "=== APP B: regressão optOut -> activate"
  result B optOut "$(cdp "$PLUG.optOut().then(r=>JSON.stringify(r))")"
  sleep 3; shot B-04-desativado; result B status-desativado "$(b_state) $(verify $P B-desativado)"
  r=$(b_activate_bg); result B activate-2 "$r"
  if partner_consent B-c2; then result B REGRESSAO-tela-parceiro-reaparece "PASS (aceito de novo)"; else result B REGRESSAO-tela-parceiro-reaparece "FAIL (rc=$?)"; fi
  result B activate-2-retorno "$(b_wait_result)"
  sleep 15; shot B-05-reativado; r=$(b_state); v=$(verify $P B-reativado)
  case "$r" in *'running\":true'*|*'"running":true'*) result B status-reativado "PASS $r $v";; *) result B status-reativado "FAIL $r $v";; esac
  save_logs $P B-final
  [ -s "$OUT/B-final-crashes.txt" ] && result B crash-ANR "FAIL ver B-final-crashes.txt" || result B crash-ANR "PASS nenhum"
  grep -ciE "cashraven" "$OUT/B-final-logcat.txt" | xargs -I{} result B linhas-log-cashraven {}
}

adb wait-for-device
adb shell settings put global window_animation_scale 0; adb shell settings put global transition_animation_scale 0; adb shell settings put global animator_duration_scale 0
adb shell getprop ro.build.version.release > "$OUT/android-version.txt"
test_a
test_b
log "=== fim"
{ echo '## Vertal Node — teste no emulador'; echo '```'; cat "$RES"; echo '```'; } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
exit 0
