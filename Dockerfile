FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Default to same-origin paths so DATA_URL and AI_URL stay runtime-configurable
# via the nginx reverse proxy without rebuilding the bundle.
ARG VITE_DATA_URL=/
ARG VITE_AI_URL=/
ARG VITE_WORKSPACE_URL=/
ARG VITE_API_URL=
ARG VITE_DATA_MODE=api
ARG VITE_AUTH_MODE=session
ARG VITE_PREFS=

ENV VITE_DATA_URL=${VITE_DATA_URL} \
    VITE_AI_URL=${VITE_AI_URL} \
    VITE_WORKSPACE_URL=${VITE_WORKSPACE_URL} \
    VITE_API_URL=${VITE_API_URL} \
    VITE_DATA_MODE=${VITE_DATA_MODE} \
    VITE_AUTH_MODE=${VITE_AUTH_MODE} \
    VITE_PREFS=${VITE_PREFS}

RUN npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine

ENV DATA_URL=http://host.docker.internal:8090 \
    AI_URL=http://host.docker.internal:8000

COPY deploy/nginx.conf.template /etc/nginx/finaimine.conf.template
COPY deploy/docker-entrypoint.sh /docker-entrypoint.d/15-finaimine-proxy.sh
COPY --from=build /app/dist /usr/share/nginx/html

USER root
RUN tr -d '\r' < /docker-entrypoint.d/15-finaimine-proxy.sh > /docker-entrypoint.d/15-finaimine-proxy.sh.lf \
    && mv /docker-entrypoint.d/15-finaimine-proxy.sh.lf /docker-entrypoint.d/15-finaimine-proxy.sh \
    && tr -d '\r' < /etc/nginx/finaimine.conf.template > /etc/nginx/finaimine.conf.template.lf \
    && mv /etc/nginx/finaimine.conf.template.lf /etc/nginx/finaimine.conf.template \
    && chmod 0755 /docker-entrypoint.d/15-finaimine-proxy.sh \
    && chown -R 101:101 /etc/nginx/conf.d \
    && chown 101:101 /etc/nginx/finaimine.conf.template
USER 101

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 CMD wget -qO- http://localhost:8080/healthz >/dev/null || exit 1
