FROM node:20 AS base

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .

RUN npm run build

FROM node:20 AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8443

RUN addgroup --system spinner && adduser --system --ingroup spinner spinner

COPY --from=base /app/package*.json ./
COPY --from=base /app/node_modules ./node_modules
COPY --from=base /app/dist ./dist
COPY --from=base /app/.env.example ./.env.example

VOLUME ["/app/certs"]

USER spinner

EXPOSE 8443

CMD ["node", "dist/server.js"]

