# Phase 9: API image. Build from the repository root:
#   docker build -t srths/backend:<tag> --build-arg APP_VERSION=<tag> backend
# Settings come from the environment at run time (deploy/backend.env); no
# .env file or secret is copied into the image.
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
# Production packages only. bcrypt ships prebuilt Linux binaries.
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=4000
WORKDIR /app
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node . .
ARG APP_VERSION=local
ENV APP_VERSION=${APP_VERSION}
# Runs as the unprivileged "node" user from the base image.
USER node
EXPOSE 4000
# Ready means the database is connected (GET /health/ready answers 200).
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
# node (not npm) as PID 1 receives SIGTERM directly for a graceful shutdown.
CMD ["node", "server.js"]
