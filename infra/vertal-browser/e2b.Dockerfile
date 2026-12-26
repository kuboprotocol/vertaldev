# Template E2B "vertal-browser" (Vertal Navigator, fase 1).
#
# Chromium do Playwright (hoje um build "Chrome for Testing", que lê as políticas
# em /etc/opt/chrome_for_testing/policies; gravamos também nos caminhos do Chrome e
# do Chromium para quando o Playwright trocar o build) com CDP em 127.0.0.1:9222 + Xvfb + x11vnc + noVNC
# (websockify, porta 6080) para a tela ao vivo + Python com browser-use 0.13.14
# (MIT, ações estruturadas — o gate de pagamento depende disso) e Playwright.
# O navd (porta 8787) é o daemon que o Worker do vertal.dev controla.
#
# Não use direto: build-template.mjs troca os marcadores __*_B64__ pelos
# arquivos desta pasta (o build self-hosted não aceita COPY sem túnel 5008).
# Este build não aplica ENV aos RUN; variáveis vão inline em cada RUN.
FROM python:3.12-slim-bookworm

RUN DEBIAN_FRONTEND=noninteractive apt-get update && apt-get install -y --no-install-recommends \
  xvfb x11vnc novnc websockify procps ca-certificates curl sudo \
  pulseaudio pulseaudio-utils ffmpeg \
  fonts-liberation fonts-dejavu-core fonts-noto-color-emoji && \
  rm -rf /var/lib/apt/lists/*

RUN /usr/local/bin/pip install --no-cache-dir browser-use==0.13.14 playwright==1.65.2

# O node embutido no Playwright precisa da libatomic (não vem na imagem slim).
RUN DEBIAN_FRONTEND=noninteractive apt-get update && apt-get install -y --no-install-recommends libatomic1 && \
  rm -rf /var/lib/apt/lists/*

RUN PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers DEBIAN_FRONTEND=noninteractive \
  /usr/local/bin/python -m playwright install --with-deps --no-shell chromium && \
  rm -rf /var/lib/apt/lists/* && \
  ln -sf "$(ls -d /opt/pw-browsers/chromium-*/chrome-linux*/chrome | head -1)" /usr/local/bin/vertal-chromium && \
  chmod -R a+rX /opt/pw-browsers && /usr/local/bin/vertal-chromium --version

RUN (id user >/dev/null 2>&1 || useradd --create-home --shell /bin/bash user) && \
  mkdir -p /opt/navigator /etc/chromium/policies/managed /etc/opt/chrome/policies/managed /etc/opt/chrome_for_testing/policies/managed /home/user/.vertal-profile /tmp/vtl-b64

# build-template.mjs troca a linha abaixo por vários RUN que gravam os arquivos em base64 em pedaços de até
# 48 KB: um argumento só não pode passar de 128 KB (MAX_ARG_STRLEN do Linux) e o navd.py já passou disso.
__FILE_CHUNKS__

RUN base64 -d /tmp/vtl-b64/navd > /opt/navigator/navd.py && \
  base64 -d /tmp/vtl-b64/navd_kyc > /opt/navigator/navd_kyc.py && \
  base64 -d /tmp/vtl-b64/navd_growth > /opt/navigator/navd_growth.py && \
  base64 -d /tmp/vtl-b64/navd_growth_extract > /opt/navigator/navd_growth_extract.js && \
  base64 -d /tmp/vtl-b64/navd_hc > /opt/navigator/navd_humancheck.py && \
  base64 -d /tmp/vtl-b64/navd_login > /opt/navigator/navd_login.py && \
  base64 -d /tmp/vtl-b64/navd_social > /opt/navigator/navd_social.py && \
  base64 -d /tmp/vtl-b64/start > /opt/navigator/start.sh && \
  base64 -d /tmp/vtl-b64/policy > /etc/chromium/policies/managed/vertal.json && \
  rm -rf /tmp/vtl-b64 && \
  cp /etc/chromium/policies/managed/vertal.json /etc/opt/chrome/policies/managed/vertal.json && \
  cp /etc/chromium/policies/managed/vertal.json /etc/opt/chrome_for_testing/policies/managed/vertal.json && \
  chmod 755 /opt/navigator/start.sh && \
  chmod 644 /opt/navigator/navd.py /opt/navigator/navd_kyc.py /opt/navigator/navd_growth.py /opt/navigator/navd_growth_extract.js /opt/navigator/navd_humancheck.py /opt/navigator/navd_login.py /opt/navigator/navd_social.py /etc/chromium/policies/managed/vertal.json /etc/opt/chrome/policies/managed/vertal.json \
    /etc/opt/chrome_for_testing/policies/managed/vertal.json && \
  chown -R user:user /home/user && /usr/local/bin/python3 -m py_compile /opt/navigator/navd.py /opt/navigator/navd_kyc.py /opt/navigator/navd_growth.py /opt/navigator/navd_humancheck.py /opt/navigator/navd_login.py /opt/navigator/navd_social.py

USER user
WORKDIR /home/user
