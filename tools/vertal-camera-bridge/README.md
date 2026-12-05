# Vertal Camera Bridge

Liga câmeras de segurança, DVR e NVR (RTSP/ONVIF) ao painel **Câmeras** do Vertal Dev (`/creative/cameras`).

- Roda num computador, Raspberry Pi, NAS ou servidor **na mesma rede das câmeras**.
- Usa o [go2rtc](https://github.com/AlexxIT/go2rtc) (licença MIT) para ler as câmeras e falar WebRTC com o navegador.
- **Só conexões de saída**: a sinalização vai por WebSocket (Supabase Realtime) e o vídeo por WebRTC (furo de NAT com
  STUN). Não precisa abrir porta no roteador. Em redes com NAT simétrico pode precisar de TURN (ver abaixo).
- As senhas das câmeras ficam **só** em `data/bridge.json` desta máquina (permissão 600). O painel nunca recebe senha.
- A API do go2rtc fica em `127.0.0.1` e o servidor RTSP dele vem desligado.
- Cada câmera tem uma chave própria (256 bits). Só quem tem a chave (o painel do dono) abre o vídeo.

## Marcas com modelo pronto

| `--brand` | URL gerada |
|---|---|
| `intelbras` | `rtsp://user:senha@IP:554/cam/realmonitor?channel=N&subtype=1` |
| `hikvision` | `rtsp://user:senha@IP:554/Streaming/Channels/N02` |
| `dahua` | igual à Intelbras |
| `tapo` | `rtsp://user:senha@IP:554/stream2` (conta da câmera criada no app Tapo) |
| `onvif` | `onvif://user:senha@IP:80` (o go2rtc pega o endereço sozinho) |
| `rtsp` | a URL que você colar em `--url` |

`--stream 0` usa o fluxo principal (HD, pesado); o padrão `1` usa o secundário (leve, bom para celular).
`--channel` é o número da câmera no DVR/NVR.

## Instalar

### Docker (Linux, Raspberry Pi 4/5, NAS)

```bash
cd tools/vertal-camera-bridge
docker compose run --rm agent discover
docker compose run --rm agent add "Portão" --brand intelbras --ip 192.168.0.20 --user admin --pass SENHA --channel 1
docker compose run --rm agent pair ABCD-EFGH --server https://... --key ...   # comando pronto no painel
docker compose up -d
```

### Linux / Raspberry Pi sem Docker

```bash
./install.sh            # Node 18+ antes; baixa o go2rtc oficial e cria os serviços systemd
```

### Windows

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1   # Node 18+ antes; baixa o go2rtc oficial
```

Depois, em dois terminais: `.\go2rtc.exe -config data\go2rtc.yaml` e
`node bin\vertal-camera-bridge.mjs run` (antes: `discover`, `add`, `pair`).

## Comandos

```
vertal-camera-bridge discover        procura câmeras ONVIF (WS-Discovery) e o que o go2rtc achou
vertal-camera-bridge add <nome> --brand <marca> --ip <IP> --user <u> --pass <s> [--channel 1] [--stream 1]
vertal-camera-bridge list            câmeras desta Ponte (senha escondida)
vertal-camera-bridge remove <nome>
vertal-camera-bridge pair <CÓDIGO> --server <url> --key <chave pública>
vertal-camera-bridge run             atende o painel (ping, abrir vídeo)
```

No painel: **Câmeras → Conectar → Gerar código**. O painel mostra o comando `pair` já com o servidor e a chave
pública (a mesma que o site usa). Confira os 4 números e aprove.

## TURN (opcional)

Se o vídeo não abrir de fora da rede (ex.: celular no 4G), a rede provavelmente bloqueia P2P. Configure um TURN no
go2rtc (`webrtc: ice_servers:` no `data/go2rtc.yaml`) e no painel (`VITE_VERTAL_CAMERAS_TURN`). TURN cobra por
tráfego (ex.: Cloudflare Realtime TURN) ou exige um servidor próprio (coturn) — decisão do Laércio.

## Testes

```bash
npm test     # node --test, sem rede
```

## Limites da fase 1

- Sem binário empacotado ainda (instalador .exe, imagem publicada): usa Node + o binário oficial do go2rtc.
- Não grava 24/7 na Ponte: a gravação acontece no navegador do painel. Gravação contínua na Ponte é fase 2.
- Uma Ponte atende até 32 câmeras.
