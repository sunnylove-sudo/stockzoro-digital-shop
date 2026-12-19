FROM node:22-alpine AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10 --activate

COPY package.json pnpm-workspace.yaml tsconfig.base.json tsconfig.json ./
COPY artifacts/api-server/package.json artifacts/api-server/
COPY artifacts/pak-digital-shop/package.json artifacts/pak-digital-shop/
COPY lib/db/package.json lib/db/
COPY lib/api-zod/package.json lib/api-zod/
COPY lib/api-client-react/package.json lib/api-client-react/
COPY lib/api-spec/package.json lib/api-spec/
COPY scripts/package.json scripts/

RUN pnpm install --no-frozen-lockfile

COPY . .
RUN BASE_PATH=/ pnpm --filter @workspace/pak-digital-shop run build
RUN pnpm --filter @workspace/api-server run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
RUN corepack enable && corepack prepare pnpm@10 --activate

COPY --from=builder /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/lib/db ./lib/db
COPY --from=builder /app/artifacts/api-server/dist ./artifacts/api-server/dist
COPY --from=builder /app/artifacts/pak-digital-shop/dist/public ./artifacts/pak-digital-shop/dist/public

EXPOSE 8080
CMD ["sh", "-c", "pnpm --filter @workspace/db run push --force || true; node artifacts/api-server/dist/index.mjs"]
