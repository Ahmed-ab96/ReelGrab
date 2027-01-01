/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // Bundle yt-dlp, the BgUtils plugin/provider runtime, and ffmpeg into the
    // serverless functions that spawn them.
    outputFileTracingIncludes: {
      '/api/resolve': [
        './bin/yt-dlp',
        './bin/ffmpeg-gz',
        './bin/yt-dlp-plugins/**',
        './bin/bgutil-ytdlp-pot-provider/server/build/**',
        './bin/bgutil-ytdlp-pot-provider/server/node_modules/**',
        './bin/bgutil-ytdlp-pot-provider/server/package.json',
        './node_modules/ffmpeg-static/**',
      ],
      '/api/download': [
        './bin/yt-dlp',
        './bin/ffmpeg-gz',
        './bin/yt-dlp-plugins/**',
        './bin/bgutil-ytdlp-pot-provider/server/build/**',
        './bin/bgutil-ytdlp-pot-provider/server/node_modules/**',
        './bin/bgutil-ytdlp-pot-provider/server/package.json',
        './node_modules/ffmpeg-static/**',
      ],
    },
  },
};

module.exports = nextConfig;
