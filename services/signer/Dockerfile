FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

# Test/lint stage: pulls devDependencies (vitest, eslint) at build time.
# The run itself (`make tests`) is launched with `--network none` — tests without network.
FROM node:20-alpine AS test
WORKDIR /app
COPY package.json ./
RUN npm install --no-audit --no-fund
COPY src ./src
COPY test ./test
COPY eslint.config.js ./
CMD ["npm", "test"]

FROM node:20-alpine AS runtime
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
USER node
ENV NODE_ENV=production
CMD ["node", "src/index.js"]
