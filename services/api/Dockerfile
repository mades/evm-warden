FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

# Test stage: pulls devDependencies (vitest). Run with `--network none`.
FROM node:20-alpine AS test
WORKDIR /app
COPY package.json ./
RUN npm install --no-audit --no-fund
COPY src ./src
COPY db ./db
COPY test ./test
CMD ["npm", "test"]

FROM node:20-alpine AS runtime
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY db ./db
USER node
ENV NODE_ENV=production
CMD ["node", "src/index.js"]
