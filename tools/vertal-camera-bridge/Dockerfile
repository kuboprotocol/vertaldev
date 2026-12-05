# Agente da Vertal Camera Bridge (Node). O go2rtc roda no contêiner oficial ao lado (docker-compose.yml).
FROM node:20-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY bin ./bin
COPY src ./src
COPY presets.json ./
ENV VERTAL_BRIDGE_DIR=/data VERTAL_GO2RTC_CONFIG=/data/go2rtc.yaml VERTAL_GO2RTC_API=http://127.0.0.1:1984
VOLUME ["/data"]
ENTRYPOINT ["node", "bin/vertal-camera-bridge.mjs"]
CMD ["run"]
