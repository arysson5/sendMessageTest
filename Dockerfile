# Estágio de build: instala dependências, gera o Prisma e compila o TypeScript.
FROM node:20-alpine AS build
WORKDIR /app
# OpenSSL é exigido pelo Prisma no Alpine.
RUN apk add --no-cache openssl libc6-compat
COPY package.json package-lock.json ./
RUN npm ci
COPY prisma ./prisma
COPY tsconfig.json ./
COPY src ./src
COPY fakeProvider.js ./
RUN npx prisma generate && npm run build

# Estágio final: só o necessário para rodar API e worker.
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache openssl libc6-compat
COPY package.json package-lock.json ./
# prisma CLI fica no runtime porque o serviço migrate roda migrate deploy.
RUN npm ci --omit=dev && npm install prisma@5.22.0 --omit=dev
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=build /app/dist ./dist
COPY prisma ./prisma
# O wrapper carrega fakeProvider.js a partir de /app.
COPY fakeProvider.js ./
# Container roda sem root.
RUN chown -R node:node /app
USER node
EXPOSE 3000
