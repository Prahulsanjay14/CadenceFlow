FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server.js index.html app.js ./
USER node
EXPOSE 3000
CMD ["node","server.js"]
