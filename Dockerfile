# Squib — containerized deployment.
# All application code lives under /SOURCE inside the image, mirroring the
# /SOURCE convention used on the target VM.

# ---- build stage: compile TypeScript -> dist/ ----
FROM node:24-slim AS build
WORKDIR /SOURCE
COPY package*.json tsconfig.json ./
RUN npm ci
COPY src ./src
RUN npm run build

# ---- runtime stage: prod deps only + ICMP tooling ----
FROM node:24-slim
ENV NODE_ENV=production \
    NODE_OPTIONS=--no-warnings \
    PORT=4180 \
    HOST=0.0.0.0 \
    DATA_DIR=/SOURCE/data
WORKDIR /SOURCE

# iputils-ping: the ICMP poller shells out to `ping`.
# ca-certificates: outbound HTTPS for webhook alert delivery.
RUN apt-get update \
 && apt-get install -y --no-install-recommends iputils-ping ca-certificates \
 && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /SOURCE/dist ./dist
COPY public ./public

EXPOSE 4180
# Note: ICMP from inside a container needs CAP_NET_RAW (see docker-compose.yml).
CMD ["node", "dist/server.js"]
