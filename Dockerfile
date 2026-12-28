FROM node:22-slim

WORKDIR /app

# Install dependencies first so Docker's layer cache skips it on code changes.
# The postinstall script skips the yt-dlp download because bin/yt-dlp is
# vendored in the repository.
COPY package.json package-lock.json* ./
# scripts/ must be present before npm install, because its postinstall hook
# (which fetches yt-dlp when it is not vendored) runs during install.
COPY scripts ./scripts
RUN npm install

COPY . .
RUN npm run build

ENV PATH="/app/node_modules/.bin:${PATH}"
ENV NEXT_TELEMETRY_DISABLED=1

EXPOSE 8080
CMD next start -H 0.0.0.0 -p ${PORT:-8080}
