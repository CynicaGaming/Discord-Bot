FROM node:24-alpine
# DISCORD_TOKEN is blank on purpose: it makes the variable show up in Docker apps. Never put a real token here.
ENV DISCORD_TOKEN= \
    NODE_ENV=production \
    DATABASE_PATH=/data/bot.db \
    UPDATE_URL=https://github.com/CynicaGaming/Discord-Bot/archive/refs/heads/main.tar.gz
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts && mkdir /data && chown node:node /data
COPY src ./src
COPY start.sh /start.sh
USER node
VOLUME /data
CMD ["sh", "/start.sh"]
