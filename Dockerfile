# The Las Rutas API (server.js). Rider data lives in DATA_DIR, which should be a
# persistent volume; the route list ships in the image and seeds it on first start.
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm rebuild bcrypt
COPY server.js planner.js contributions.js repo.js repo-file.js ./
COPY data/routes.json ./seed/routes.json
COPY scripts/start.sh ./start.sh
ENV NODE_ENV=production PORT=8000 DATA_DIR=/data
EXPOSE 8000
CMD ["./start.sh"]
