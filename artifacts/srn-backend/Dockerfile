# Build stage
FROM node:22-alpine AS builder

# Install build dependencies for canvas
RUN apk add --no-cache \
    build-base \
    g++ \
    cairo-dev \
    jpeg-dev \
    pango-dev \
    giflib-dev \
    python3

WORKDIR /app

COPY package*.json prisma.config.js ./
COPY prisma ./prisma
RUN npm config set fetch-retry-maxtimeout 600000 && \
    npm config set fetch-retry-mintimeout 10000 && \
    npm config set fetch-retries 5 && \
    npm ci
RUN npx prisma generate --schema=./prisma/schema.prisma

# Copy source files and configuration required for build
COPY src ./src
COPY tsconfig.json ./
RUN npm run build

# Production stage
FROM node:22-alpine

# Install runtime and build dependencies for canvas, including fonts
RUN apk add --no-cache \
    build-base \
    g++ \
    cairo-dev \
    jpeg-dev \
    pango-dev \
    giflib-dev \
    python3 \
    ttf-dejavu \
    fontconfig

WORKDIR /app

COPY package*.json prisma.config.js ./
COPY prisma ./prisma
# Install only production dependencies
RUN npm config set fetch-retry-maxtimeout 600000 && \
    npm config set fetch-retry-mintimeout 10000 && \
    npm config set fetch-retries 5 && \
    npm ci --omit=dev
# Generate Prisma Client explicitly
RUN npx prisma generate --schema=./prisma/schema.prisma

COPY --from=builder /app/dist ./dist
COPY src/assets ./src/assets
COPY src/assets ./dist/assets

EXPOSE 3000

# Apply only the migration files in prisma/migrations that the database has not run yet.
# Unlike `prisma db push`, this never drops columns that the code being started doesn't know
# about, so deploying or rolling back to an older commit cannot delete data.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/index.js"]
