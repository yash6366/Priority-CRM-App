# The CRM: web pages, API and background worker in one image. Build from the main folder:
#   docker build -f ops/Dockerfile -t priority-crm .
FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY client.json ./
COPY dist ./dist
COPY drizzle ./drizzle
USER node
ENV NODE_ENV=production PORT=4310 CRM_BIND=0.0.0.0
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD ["node", "-e", "fetch('http://127.0.0.1:4310/api/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/server.mjs"]
