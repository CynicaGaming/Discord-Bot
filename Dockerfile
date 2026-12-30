FROM node:24-alpine
# Fonts for names in any language on image cards.
RUN apk add --no-cache font-noto font-noto-cjk font-noto-emoji font-noto-arabic font-noto-hebrew \
    font-noto-thai font-noto-devanagari font-noto-bengali font-noto-tamil font-noto-armenian font-noto-georgian
# Blank on purpose: it makes the variables show up in Docker apps. Never put real values here.
ENV DISCORD_TOKEN= \
    DISCORD_CLIENT_SECRET= \
    PUBLIC_URL= \
    TWITCH_CLIENT_ID= \
    TWITCH_CLIENT_SECRET= \
    KICK_CLIENT_ID= \
    KICK_CLIENT_SECRET= \
    YOUTUBE_API_KEY= \
    NODE_ENV=production \
    DATABASE_PATH=/data/bot.db \
    UPDATE_KEY= \
    UPDATE_URL=https://github.com/CynicaGaming/Discord-Bot/archive/refs/heads/main.tar.gz
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts && mkdir /data && chown node:node /data
COPY src ./src
COPY web ./web
COPY start.sh /start.sh
USER node
VOLUME /data
EXPOSE 8080
CMD ["sh", "/start.sh"]
