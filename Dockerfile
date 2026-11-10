FROM node:24-bookworm-slim

ENV NODE_ENV=production
WORKDIR /srv/blackholecup

# Dependencias do projeto, nunca incluem arquivos .env ou banco de dados.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY src/ ./src/
COPY web/ ./web/

RUN mkdir -p /srv/blackholecup/data && chown -R node:node /srv/blackholecup
USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
 CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node","src/index.js"]
