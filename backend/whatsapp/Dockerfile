FROM node:22-bookworm-slim
ENV PUPPETEER_SKIP_DOWNLOAD=true CHROMIUM_PATH=/usr/bin/chromium CONTAINER_BROWSER=1 BRIDGE_HOST=0.0.0.0 PROFILE_ROOT=/data/profiles
RUN apt-get update && apt-get install -y --no-install-recommends chromium ca-certificates fonts-liberation fonts-noto-color-emoji && rm -rf /var/lib/apt/lists/* && mkdir -p /data/profiles && chown -R node:node /data
WORKDIR /srv/whatsapp
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY server.cjs sessions.cjs ./
USER node
EXPOSE 3100
CMD ["node","server.cjs"]
