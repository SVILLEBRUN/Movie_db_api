FROM node:26-alpine AS base
RUN apk update && apk upgrade --no-cache

WORKDIR /app
EXPOSE 3000

# Only the stages that install packages need pnpm
FROM base AS pnpm-stage
RUN npm install -g pnpm@12.31.0
COPY package.json pnpm-lock.yaml ./

FROM pnpm-stage AS development-stage
ENV NODE_ENV=development

RUN pnpm install --frozen-lockfile

COPY . .
USER node
CMD ["pnpm", "run", "dev"]

FROM pnpm-stage AS production-dependencies-stage
RUN pnpm install --prod --frozen-lockfile

FROM base AS production-stage
ENV NODE_ENV=production

# The server runs with node alone: no package manager in production
RUN rm -r /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

COPY --from=production-dependencies-stage /app/node_modules ./node_modules
COPY --chown=node:node . .
USER node
CMD ["node", "server.js"]
