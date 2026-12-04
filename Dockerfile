# The Vantline keeper. Keys and state live on a volume mounted at /data (see keeper/src/boot.ts).
FROM node:22-slim
WORKDIR /app
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/config/package.json packages/config/
COPY packages/model/package.json packages/model/
COPY keeper/package.json keeper/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @vantline/keeper... --config.confirmModulesPurge=false
COPY packages packages
COPY keeper keeper
ENV NODE_ENV=production DATA_DIR=/data/state KEYS_DIR=/data/keys PORT=8080
WORKDIR /app/keeper
HEALTHCHECK --interval=60s --timeout=5s --start-period=60s CMD node -e "fetch('http://localhost:8080/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["sh", "-c", "npx tsx src/boot.ts && exec npx tsx src/main.ts"]
