/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // Bundle the vendored yt-dlp binary and the ffmpeg-static binary into the
    // serverless functions that spawn them.
    outputFileTracingIncludes: {
      '/api/resolve': ['./bin/**', './node_modules/ffmpeg-static/**'],
      '/api/download': ['./bin/**', './node_modules/ffmpeg-static/**'],
    },
  },
};

module.exports = nextConfig;
