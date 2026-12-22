FROM node:22-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

ARG VITE_API_URL=http://localhost:8000
ARG VITE_WORKSPACE_URL=http://localhost:8090
ARG VITE_DATA_MODE=api
ARG VITE_AUTH_MODE=session
ARG VITE_PREFS=

ENV VITE_API_URL=${VITE_API_URL} \
    VITE_WORKSPACE_URL=${VITE_WORKSPACE_URL} \
    VITE_DATA_MODE=${VITE_DATA_MODE} \
    VITE_AUTH_MODE=${VITE_AUTH_MODE} \
    VITE_PREFS=${VITE_PREFS}

RUN npm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine

COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 CMD wget -qO- http://localhost:8080/ >/dev/null || exit 1
