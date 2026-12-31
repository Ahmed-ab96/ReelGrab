FROM node:22-slim

WORKDIR /app

# Install dependencies first so Docker's layer cache skips it on code changes.
COPY package.json package-lock.json* ./
COPY scripts ./scripts
# bin/ is copied with the source below, so defer yt-dlp's postinstall until then.
RUN REELGRAB_SKIP_YTDLP_INSTALL=1 npm install

COPY . .
# Refresh yt-dlp and build the app after installing its bundled provider.
RUN node scripts/install-ytdlp.js && npm run build

ENV PATH="/app/node_modules/.bin:${PATH}"
ENV NEXT_TELEMETRY_DISABLED=1

EXPOSE 8080
CMD next start -H 0.0.0.0 -p ${PORT:-8080}
