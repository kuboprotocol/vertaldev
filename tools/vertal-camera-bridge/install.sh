#!/usr/bin/env bash
# Vertal Camera Bridge · instalação em Linux / Raspberry Pi (systemd). Rode como usuário comum com sudo.
# Baixa o go2rtc v1.10.0 (MIT) da página oficial de releases e cria dois serviços: go2rtc e o agente.
set -euo pipefail
GO2RTC_VERSION="v1.10.0"
DIR="${VERTAL_BRIDGE_HOME:-$HOME/vertal-camera-bridge}"
command -v node >/dev/null || { echo "Instale o Node.js 18+ primeiro (ex.: sudo apt install nodejs npm)"; exit 1; }
case "$(uname -m)" in
  x86_64) ARCH=amd64 ;; aarch64|arm64) ARCH=arm64 ;; armv7l) ARCH=arm ;; armv6l) ARCH=armv6 ;; *) echo "Arquitetura não suportada: $(uname -m)"; exit 1 ;;
esac
mkdir -p "$DIR/data"
cp -r "$(dirname "$0")"/{bin,src,presets.json,package.json} "$DIR/"
(cd "$DIR" && npm install --omit=dev --no-audit --no-fund)
curl -fsSL -o "$DIR/go2rtc" "https://github.com/AlexxIT/go2rtc/releases/download/${GO2RTC_VERSION}/go2rtc_linux_${ARCH}"
chmod +x "$DIR/go2rtc"
[ -f "$DIR/data/go2rtc.yaml" ] || printf 'api:\n  listen: "127.0.0.1:1984"\nrtsp:\n  listen: ""\nstreams: {}\n' > "$DIR/data/go2rtc.yaml"
sudo tee /etc/systemd/system/vertal-go2rtc.service >/dev/null <<UNIT
[Unit]
Description=go2rtc para a Vertal Camera Bridge
After=network-online.target
[Service]
User=$USER
WorkingDirectory=$DIR
ExecStart=$DIR/go2rtc -config $DIR/data/go2rtc.yaml
Restart=always
[Install]
WantedBy=multi-user.target
UNIT
sudo tee /etc/systemd/system/vertal-camera-bridge.service >/dev/null <<UNIT
[Unit]
Description=Vertal Camera Bridge
After=vertal-go2rtc.service
[Service]
User=$USER
WorkingDirectory=$DIR
Environment=VERTAL_BRIDGE_DIR=$DIR/data
ExecStart=$(command -v node) $DIR/bin/vertal-camera-bridge.mjs run
Restart=always
RestartSec=10
[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now vertal-go2rtc
echo
echo "Instalado em $DIR. Próximos passos:"
echo "  cd $DIR && export VERTAL_BRIDGE_DIR=$DIR/data"
echo "  node bin/vertal-camera-bridge.mjs discover"
echo "  node bin/vertal-camera-bridge.mjs add \"Portão\" --brand intelbras --ip 192.168.0.20 --user admin --pass SENHA"
echo "  node bin/vertal-camera-bridge.mjs pair CODIGO --server ... --key ...   (comando pronto no painel)"
echo "  sudo systemctl enable --now vertal-camera-bridge"
