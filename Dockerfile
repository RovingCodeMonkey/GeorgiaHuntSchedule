# The one image the site runs from: the API, which also serves the built Web app (docs/plans/2026-12-aws-deployment.md).
#   docker build --build-arg APP_VERSION=$(git rev-parse HEAD) -t ga-hunts .
# Debian, not Alpine: the same glibc builds of better-sqlite3 and @napi-rs/canvas as everywhere else. Node's major
# version follows .nvmrc.
# Never pass a secret as a build argument or ENV: both stay readable in the published image.

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY API/package.json API/
COPY Web/package.json Web/
RUN npm ci --no-audit --no-fund
# scripts/ too: the builds may call root scripts.
COPY scripts scripts
COPY API API
COPY Web Web
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
# npm ci refuses a lock file whose workspaces are missing, so Web's package.json comes along; only the API's
# production dependencies are installed.
COPY package.json package-lock.json ./
COPY API/package.json API/
COPY Web/package.json Web/
RUN npm ci --omit=dev -w @ga-hunts/api --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/API/dist API/dist
COPY --from=build /app/Web/dist Web/dist
COPY API/drizzle API/drizzle
COPY API/seed API/seed
COPY API/data/ga-locations-2026.csv API/data/

# seed/, drizzle/ and data/ are read relative to API/.
WORKDIR /app/API
# Last, so a new version alone reuses every layer above. GET /health reports it.
ARG APP_VERSION=dev
ENV NODE_ENV=production WEB_DIST=/app/Web/dist APP_VERSION=$APP_VERSION
USER node
EXPOSE 3000
CMD ["node", "dist/index.js"]
