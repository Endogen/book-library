# Codex web app image. Build context: ./frontend
#   docker build --build-arg BOOKLIB_BACKEND_URL=http://backend:8000 -t codex-web ./frontend
# The /api and /mcp rewrites are fixed when the app is BUILT, so the backend address is a build arg.
FROM node:24-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY scripts ./scripts
# postinstall copies the pdf.js worker out of node_modules
RUN npm ci

# Reuse the dependency layer instead of copying node_modules into a second layer.
FROM deps AS build
ARG BOOKLIB_BACKEND_URL=http://backend:8000
ENV BOOKLIB_BACKEND_URL=$BOOKLIB_BACKEND_URL NEXT_STANDALONE=1 NEXT_TELEMETRY_DISABLED=1
COPY . .
RUN npm run build && rm -rf .next/cache

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN useradd --system --create-home --uid 10001 codex
COPY --from=build --chown=codex:codex /app/.next/standalone ./
COPY --from=build --chown=codex:codex /app/.next/static ./.next/static
COPY --from=build --chown=codex:codex /app/public ./public
USER codex
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/login').then(r => process.exit(r.status < 500 ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "server.js"]
