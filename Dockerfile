# MARS: one container image for Cloud Run (D-09). The API serves the built web app from the same origin.
# Build:  docker build -t mars .
# Local:  docker run -p 8080:8080 -e DATABASE_URL=... -e NODE_ENV=development -e AUTH_MODE=dev mars

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY core/package.json core/
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --ignore-scripts
COPY core core
COPY packages packages
COPY apps apps
RUN npm run build -w core && npm run build -w packages/contracts && npm run build -w apps/api && npm run build -w apps/web

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY core/package.json core/
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/core/dist core/dist
COPY --from=build /app/packages/contracts/dist packages/contracts/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY apps/api/migrations apps/api/migrations
COPY apps/api/reference apps/api/reference
COPY --from=build /app/apps/web/dist apps/web/dist
ENV WEB_DIST_DIR=/app/apps/web/dist \
    PORT=8080
USER node
EXPOSE 8080
CMD ["node", "apps/api/dist/server.js"]
