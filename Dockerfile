# --- Etapa 1: compilar la interfaz ---
FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm install --no-audit --no-fund
COPY . .
# Solo empaqueta los archivos que usa la app (ignora archivos viejos que hayan quedado)
RUN npm run build:docker

# --- Etapa 2: servidor (API + base de datos SQLite + interfaz) ---
FROM node:24-alpine
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data STATIC_DIR=/app/dist
WORKDIR /app
COPY server ./server
COPY --from=build /app/dist ./dist
RUN mkdir -p /data && chown -R node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "server/server.mjs"]
