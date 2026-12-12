# Jade Room: one container serving the web client, /healthz and the Socket.IO game server.
# Build:  docker build -t jade-room .
# Run:    docker run -p 8080:8080 jade-room                  (in-memory state)
#         docker compose up --build                         (with PostgreSQL)

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY packages/game-engine/package.json packages/game-engine/
COPY packages/game-protocol/package.json packages/game-protocol/
COPY packages/rules-hkos/package.json packages/rules-hkos/
COPY packages/shared/package.json packages/shared/
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run typecheck && npm run build -w @jade/web && npm run build -w @jade/server

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0 STATIC_DIR=/app/web
WORKDIR /app
COPY deploy/runtime-package.json package.json
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/apps/server/dist/main.js ./main.js
COPY --from=build /app/apps/web/dist ./web
USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "main.js"]
