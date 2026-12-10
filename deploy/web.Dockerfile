# Phase 9: image for a web app (patient app or staff portal), served by nginx.
# Build from the repository root (the apps import ../shared):
#   docker build -f deploy/web.Dockerfile --build-arg APP=frontend \
#     --build-arg VITE_BACKEND_URL=https://api.example.pk -t srths/frontend:<tag> .
# VITE_* values are built into public JavaScript: never pass a secret here.
FROM node:22-bookworm-slim AS build
ARG APP
RUN test "$APP" = "frontend" || test "$APP" = "admin" || (echo "APP must be frontend or admin" && exit 1)
WORKDIR /src/${APP}
COPY ${APP}/package.json ${APP}/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY shared /src/shared
COPY ${APP} /src/${APP}
ARG VITE_BACKEND_URL
ARG VITE_STAFF_PORTAL_URL=
ARG VITE_PATIENT_APP_URL=
RUN test -n "$VITE_BACKEND_URL" || (echo "VITE_BACKEND_URL is required" && exit 1)
ENV VITE_BACKEND_URL=${VITE_BACKEND_URL} \
    VITE_STAFF_PORTAL_URL=${VITE_STAFF_PORTAL_URL} \
    VITE_PATIENT_APP_URL=${VITE_PATIENT_APP_URL}
RUN npm run build

# Unprivileged nginx: runs as a normal user and listens on 8080.
FROM nginxinc/nginx-unprivileged:1.27-alpine
ARG APP
COPY deploy/nginx-web.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/${APP}/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
