FROM node:22-bookworm-slim

WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1

# Install dependencies (including devDependencies needed for Prisma, Playwright CLI, and Next.js build)
COPY package.json package-lock.json ./
RUN npm ci

# Install Playwright Chromium browser and required system libraries
RUN npx playwright install --with-deps chromium

# Copy application source
COPY . .

# Generate Prisma Client
RUN npx prisma generate --config prisma7.config.ts

# Ensure runtime storage directories exist
RUN mkdir -p /app/storage/downloads /app/storage/error-screenshots

# Build Next.js production bundle
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

EXPOSE 3000

CMD ["npm", "run", "start"]
