#!/usr/bin/env bash
# Teste do CARD do Vertal Node dentro do Vertal Dev (dev.kubovibe.app) com uma conta de TESTE logada:
# login -> /m -> ATIVAR -> permissão de notificação -> tela do Cash Raven (caixa + "I agree — start sharing")
# -> card ACTIVE ✓ -> Turn off -> card volta para ACTIVATE (habilitado) em até ~5 s -> ATIVAR de novo ->
# tela do Cash Raven reaparece -> ACTIVE ✓. Toques reais (adb input tap) nas coordenadas do elemento do
# WebView (lidas pelo DevTools); o estado do card é lido do DOM (data-testid). Uma linha PASS/FAIL por passo.
# Entrada: APK_B (caminho), VN_EMAIL e VN_PASSWORD (env; a senha é mascarada no log e apagada dos arquivos).
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=${OUT:-$PWD/emu-out}
APK_B=${APK_B:-$PWD/apks/vertal-dev.apk}
P=dev.kubovibe.app
mkdir -p "$OUT/ui"
RES="$OUT/results.txt"; : > "$RES"

log()    { echo "[$(date +%T)] $*" | tee -a "$OUT/run.log"; }
result() { echo "$1 | $2 | $3" | tee -a "$RES"; }
shot()   { adb exec-out screencap -p > "$OUT/$1.png" 2>/dev/null; log "screenshot $1.png"; }
dump()   { local f="$OUT/ui/$1.xml"; timeout 40 adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; adb pull /sdcard/ui.xml "$f" >/dev/null 2>&1 || : > "$f"; echo "$f"; }
node_at() { python3 "$HERE/ui.py" "$@"; }
cdp()    { node "$HERE/cdp.mjs" 9222 "$1" 2>&1; }

ALLOW_RX='permission_allow_button|^Allow$|^Permitir$'
DECLINE_RX='recus|decl|não|nao|no thanks|not now|cancel|agora'

setup_cdp() {
  local pid sock
  pid=$(adb shell pidof $P | tr -d '\r')
  sock=$(adb shell cat /proc/net/unix | grep -o "webview_devtools_remote_$pid" | head -1)
  [ -z "$sock" ] && sock=$(adb shell cat /proc/net/unix | grep -o 'webview_devtools_remote_[0-9]*' | head -1)
  log "devtools socket: $sock (pid $pid)"
  [ -z "$sock" ] && return 1
  adb forward --remove-all; adb forward tcp:9222 "localabstract:$sock" >/dev/null
}

# Tela de consentimento do parceiro (igual ao vertal-node-e2e.sh): Permitir notificação, caixa, Aceitar.
partner_consent() {
  local p=$1 f xy notif=0
  for i in $(seq 1 20); do
    f=$(dump "$p-wait-$i")
    if xy=$(node_at "$f" "$ALLOW_RX" --attr any); then
      shot "$p-00-permissao-notificacao"; adb shell input tap $xy; notif=1; log "permissão de notificação: Permitir"; sleep 2; continue
    fi
    node_at "$f" 'CheckBox' --attr class >/dev/null && break
    [ "$i" -gt 6 ] && adb shell input swipe 540 1700 540 700 300
    sleep 2
    f=""
  done
  echo "$notif" > "$OUT/$p-notif-dialog-seen"
  if [ -z "$f" ] || ! node_at "$f" 'CheckBox' --attr class >/dev/null; then shot "$p-01-sem-tela-parceiro"; return 1; fi
  shot "$p-01-tela-parceiro"
  xy=$(node_at "$f" 'CheckBox' --attr class); adb shell input tap $xy; log "caixa marcada ($xy)"; sleep 1
  f=$(dump "$p-checked"); shot "$p-02-caixa-marcada"
  xy=$(node_at "$f" 'aceit|accept|agree|concord|allow|continu|start' --attr text --class 'Button' --enabled --not "$DECLINE_RX") \
    || xy=$(node_at "$f" 'Button' --attr class --enabled --not "$DECLINE_RX") || { log "botão Aceitar não achado"; return 2; }
  adb shell input tap $xy; log "Aceitar em $xy"; sleep 4
  f=$(dump "$p-after-accept")
  if node_at "$f" 'CheckBox' --attr class >/dev/null; then shot "$p-03-tela-nao-fechou"; return 3; fi
  return 0
}

verify() {
  local l=$1 svc=no notif=no
  adb shell dumpsys activity services "$P" > "$OUT/$l-services.txt" 2>&1
  grep -qE "ServiceRecord.*io\.cashraven\.sdk\.CashRavenService" "$OUT/$l-services.txt" && svc=yes
  grep -A40 "io.cashraven.sdk.CashRavenService" "$OUT/$l-services.txt" | grep -q "isForeground=true" && svc="$svc(foreground)"
  adb shell dumpsys notification --noredact > "$OUT/$l-notifications.txt" 2>&1
  grep -qE "NotificationRecord.*pkg=$P" "$OUT/$l-notifications.txt" && notif=yes
  echo "svc=$svc notif=$notif"
}

# Centro de um elemento do WebView em pixels da tela: bounds do WebView (uiautomator) + rect CSS * dpr.
WEBVIEW_TOP=0; WEBVIEW_LEFT=0
webview_origin() {
  local f m
  f=$(dump webview)
  m=$(python3 - "$f" <<'PY'
import re,sys,xml.etree.ElementTree as ET
try:
    r=ET.parse(sys.argv[1]).getroot()
    for n in r.iter('node'):
        if n.get('class')=='android.webkit.WebView':
            x1,y1,_,_=map(int,re.match(r'\[(\d+),(\d+)\]\[(\d+),(\d+)\]',n.get('bounds')).groups()); print(x1,y1); break
except Exception: pass
PY
)
  [ -n "$m" ] && { WEBVIEW_LEFT=${m% *}; WEBVIEW_TOP=${m#* }; }
  log "WebView em ($WEBVIEW_LEFT,$WEBVIEW_TOP)"
}
# tap_el SELETOR_CSS NOME: rola até o elemento e toca de verdade (adb). Sem coordenadas: element.click().
tap_el() {
  local sel=$1 name=$2 r x y
  r=$(cdp "(()=>{const e=document.querySelector('$sel'); if(!e) return 'none'; e.scrollIntoView({block:'center'}); const b=e.getBoundingClientRect(); const d=window.devicePixelRatio||1; return Math.round(b.left*d+b.width*d/2)+' '+Math.round(b.top*d+b.height*d/2);})()" | tr -d '"')
  if [ "$r" = none ] || [ -z "$r" ]; then log "tap $name: elemento $sel não achado"; return 1; fi
  sleep 1
  r=$(cdp "(()=>{const e=document.querySelector('$sel'); const b=e.getBoundingClientRect(); const d=window.devicePixelRatio||1; return Math.round(b.left*d+b.width*d/2)+' '+Math.round(b.top*d+b.height*d/2);})()" | tr -d '"')
  x=$(( ${r% *} + WEBVIEW_LEFT )); y=$(( ${r#* } + WEBVIEW_TOP ))
  adb shell input tap $x $y; log "tap $name em $x $y"
}
card_state() {
  cdp "(()=>{const b=document.querySelector('[data-testid=vertal-node-accept]'); if(!b) return JSON.stringify({card:false, url:location.pathname}); return JSON.stringify({card:true, button:b.textContent.trim(), disabled:b.disabled, controls:!!document.querySelector('[data-testid=vertal-node-embedded-controls]'), notice:(document.querySelector('[data-testid=vertal-node-notice]')||{}).textContent||null, url:location.pathname});})()"
}
# wait_card SEGUNDOS JQ-ish-regex -> espera o estado do card casar (grep -E no JSON); imprime "segundos estado"
wait_card() {
  local secs=$1 rx=$2 s t0 ms
  t0=$(date +%s%3N)
  while :; do
    s=$(card_state)
    ms=$(( $(date +%s%3N) - t0 ))
    if echo "$s" | grep -qE "$rx"; then echo "$((ms / 1000)).$(( (ms % 1000) / 100 )) $s"; return 0; fi
    if [ "$ms" -gt $((secs * 1000)) ]; then echo "timeout $s"; return 1; fi
    sleep 0.5
  done
}
ON_RX='\\"button\\":\\"ACTIVE ✓|"button":"ACTIVE ✓'
OFF_RX='(\\"button\\":\\"ACTIVATE\\",\\"disabled\\":false|"button":"ACTIVATE","disabled":false)'

save_logs() {
  local l=$1
  adb logcat -d -v threadtime > "$OUT/.raw-logcat.txt" 2>&1
  # checagem do conserto: linhas do app com a URL do SDK + key= (só a contagem; o conteúdo é mascarado)
  grep -cE "cashraven\.io[^ ]*key=" "$OUT/.raw-logcat.txt" > "$OUT/$l-linhas-com-key.txt"
  sed -E 's/key=[0-9A-Za-z_-]{12,}/key=REDACTED/g' "$OUT/.raw-logcat.txt" > "$OUT/$l-logcat.txt"; rm -f "$OUT/.raw-logcat.txt"
  adb logcat -d -b crash -v threadtime 2>&1 | sed -E 's/key=[0-9A-Za-z_-]{12,}/key=REDACTED/g' > "$OUT/$l-logcat-crash.txt"
  grep -E "ANR in $P|Process: $P|FATAL EXCEPTION.*$P" "$OUT/$l-logcat.txt" > "$OUT/$l-crashes.txt"
}

########################################## fluxo
adb wait-for-device
adb shell settings put global window_animation_scale 0; adb shell settings put global transition_animation_scale 0; adb shell settings put global animator_duration_scale 0
if adb install -r "$APK_B" > "$OUT/install.txt" 2>&1; then result CARD install PASS; else result CARD install "FAIL $(tail -1 "$OUT/install.txt")"; exit 0; fi
adb logcat -c; adb logcat -b crash -c
adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 20
setup_cdp || { result CARD devtools "FAIL sem socket do WebView"; exit 0; }
webview_origin
for i in $(seq 1 15); do cdp 'document.querySelector("input[type=password]")?"ok":"no"' | grep -q ok && break; sleep 2; done
shot CARD-01-login
result CARD tela-login "$(cdp 'location.pathname+location.search')"

# Login: e-mail/senha pelo setter nativo (input controlado do React) e toque real no botão Entrar.
VN_EMAIL_JS=$(printf '%s' "$VN_EMAIL" | sed "s/'/\\\\'/g"); VN_PASSWORD_JS=$(printf '%s' "$VN_PASSWORD" | sed "s/'/\\\\'/g")
cdp "(()=>{const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; const put=(q,v)=>{const e=document.querySelector(q); s.call(e,v); e.dispatchEvent(new Event('input',{bubbles:true}));}; put('form input[type=email]','$VN_EMAIL_JS'); put('form input[type=password]','$VN_PASSWORD_JS'); return 'ok';})()" > /dev/null
tap_el '[data-testid=auth-submit]' Entrar || cdp 'document.querySelector("[data-testid=auth-submit]").click()' > /dev/null
landed=""
for i in $(seq 1 30); do
  landed=$(cdp 'location.pathname' | tr -d '"')
  case "$landed" in /auth*|"") sleep 1;; *) break;; esac
done
result CARD login-e-redirect "$([ "$landed" = /m ] && echo PASS || echo "FAIL") caiu em '$landed' (esperado /m)"
if [ "$landed" != /m ]; then cdp 'history.pushState(null,"","/m"); dispatchEvent(new PopStateEvent("popstate")); "ok"' > /dev/null; sleep 3; fi

if r=$(wait_card 30 '"card":true|\\"card\\":true'); then result CARD card-visivel "PASS $r"; else result CARD card-visivel "FAIL $r"; save_logs final; exit 0; fi
shot CARD-02-ativar

# 1) ATIVAR
tap_el '[data-testid=vertal-node-accept]' ATIVAR
if partner_consent CARD-c1; then result CARD tela-parceiro-e-Aceitar PASS; else result CARD tela-parceiro-e-Aceitar "FAIL (rc=$?)"; fi
result CARD permissao-notificacao "dialog=$(cat "$OUT/CARD-c1-notif-dialog-seen" 2>/dev/null)"
if r=$(wait_card 20 "$ON_RX"); then result CARD card-ativo "PASS em ${r%% *}s depois do Aceitar: ${r#* }"; else result CARD card-ativo "FAIL $r"; fi
shot CARD-03-ativo
result CARD servico-ativo "$(verify ativo)"

# 2) Turn off -> ACTIVATE habilitado em até ~5 s
sleep 10
tap_el '[data-testid=vertal-node-optout]' TurnOff
if r=$(wait_card 8 "$OFF_RX"); then
  secs=${r%% *}; ok=PASS; [ "${secs%%.*}" -ge 6 ] && ok="FAIL(lento)"
  result CARD card-desligado "$ok em ${secs}s: ${r#* }"
else result CARD card-desligado "FAIL $r"; fi
shot CARD-04-desligado
sleep 4; result CARD servico-desligado "$(verify desligado) card=$(card_state)"
save_logs fase1

# 3) ATIVAR de novo -> tela do parceiro reaparece -> ativo
tap_el '[data-testid=vertal-node-accept]' ATIVAR-2
if partner_consent CARD-c2; then result CARD REGRESSAO-tela-parceiro-reaparece "PASS (aceito de novo)"; else result CARD REGRESSAO-tela-parceiro-reaparece "FAIL (rc=$?)"; fi
if r=$(wait_card 20 "$ON_RX"); then result CARD card-reativado "PASS em ${r%% *}s: ${r#* }"; else result CARD card-reativado "FAIL $r"; fi
shot CARD-05-reativado
result CARD servico-reativado "$(verify reativado)"

# 4) volta para a frente (Home -> app): card continua coerente
adb shell input keyevent KEYCODE_HOME; sleep 3; adb shell monkey -p $P -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 4
result CARD retorno-ao-app "$(card_state)"
shot CARD-06-retorno

# 5) desliga no fim (não deixar o emulador compartilhando)
tap_el '[data-testid=vertal-node-optout]' TurnOff-final; sleep 6
result CARD desligado-no-fim "$(card_state) $(verify fim)"
save_logs final
result CARD key-no-logcat "$(cat "$OUT/final-linhas-com-key.txt") linha(s) com a URL do SDK + key= (esperado 0)"
[ -s "$OUT/final-crashes.txt" ] && result CARD crash-ANR "FAIL ver final-crashes.txt" || result CARD crash-ANR "PASS nenhum"

# a senha não pode ficar em nenhum arquivo
if [ -n "${VN_PASSWORD:-}" ]; then
  VN_PASSWORD="$VN_PASSWORD" python3 - "$OUT" <<'PY'
import os,sys,pathlib
pw=os.environ['VN_PASSWORD'].encode()
for p in pathlib.Path(sys.argv[1]).rglob('*'):
    if p.is_file():
        b=p.read_bytes()
        if pw in b: p.write_bytes(b.replace(pw,b'***'))
PY
fi
log "=== fim"
{ echo '## Vertal Dev — card do Vertal Node (conta de teste)'; echo '```'; cat "$RES"; echo '```'; } >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
exit 0
