FROM node:22-alpine AS builder
WORKDIR /app

# Build-time version, normally the short commit hash
ARG APP_VERSION=dev
ENV NUXT_PUBLIC_APP_VERSION=$APP_VERSION

# Verbose logging. Leave false for production images.
ARG DEBUG_LOGS=false
ENV NUXT_PUBLIC_DEBUG_LOGS=$DEBUG_LOGS

COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
COPY --from=builder /app/.output ./.output
ENV HOST=0.0.0.0
ENV PORT=3000
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
