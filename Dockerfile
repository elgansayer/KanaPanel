# KanaPanel website and API. See deploy/README.md.
FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN npm install -g bun@1.4.5
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
ARG VITE_USE_SAME_ORIGIN_AUTH=""
RUN VITE_USE_SAME_ORIGIN_AUTH="$VITE_USE_SAME_ORIGIN_AUTH" npx vite build \
 && npx esbuild server.ts --bundle --platform=node --format=esm --packages=external --outfile=server.js \
 && rm -rf node_modules && bun install --frozen-lockfile --production

FROM node:24-bookworm-slim
# Ghostscript turns uploaded PDFs into page images.
RUN apt-get update && apt-get install -y --no-install-recommends ghostscript \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/server.js /app/package.json /app/firebase-applet-config.json ./
COPY public/data ./public/data
COPY docs ./docs
COPY site ./site
RUN mkdir data && chown node:node data
USER node
VOLUME /app/data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server.js"]
