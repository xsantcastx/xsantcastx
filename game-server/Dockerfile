# Warfare front server. Build from the REPO ROOT (the server compiles the shared sim in src/app/warfare/sim):
#   docker build -f game-server/Dockerfile -t warfare-front .
#   docker run -p 2567:2567 -e REGION=eu -v warfare-data:/data warfare-front
FROM node:24-slim AS build
WORKDIR /app/game-server
COPY game-server/package.json game-server/package-lock.json ./
RUN npm ci --ignore-scripts
COPY game-server/tsconfig.json game-server/tsconfig.build.json ./
COPY game-server/src ./src
COPY src/app/warfare/sim /app/src/app/warfare/sim
RUN npx tsc -p tsconfig.build.json

FROM node:24-slim
ENV NODE_ENV=production PORT=2567 REGION=local LEDGER_DIR=/data/ledger MODERATION_DIR=/data/moderation SOLDIERS_DIR=/data/soldiers WARFARE_BOTS=10 LEDGER_FLUSH_MS=3000
WORKDIR /app/game-server
COPY game-server/package.json game-server/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/game-server/dist ./dist
RUN mkdir -p /data/ledger /data/moderation /data/soldiers && chown -R node:node /data
USER node
EXPOSE 2567
VOLUME ["/data"]
CMD ["node", "dist/game-server/src/index.js"]
