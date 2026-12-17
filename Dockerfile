FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

RUN npm ci --omit=dev --ignore-scripts && npm install -w @fyc/shared -w @fyc/api typescript

COPY packages/shared packages/shared
COPY apps/api apps/api
COPY services/solver services/solver

RUN npm run build -w @fyc/shared && npm run build -w @fyc/api

ENV NODE_ENV=production
ENV PORT=4000
EXPOSE 4000

CMD ["node", "apps/api/dist/index.js"]
