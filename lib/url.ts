const ALLOWED_DOMAINS = [
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'tiktok.com',
  'instagram.com',
  'facebook.com',
  'fb.watch',
];

function isAllowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return ALLOWED_DOMAINS.some(
    (domain) => host === domain || host.endsWith(`.${domain}`)
  );
}

/**
 * Only http(s) links to the supported platforms may be handed to yt-dlp, so the
 * functions cannot be pointed at arbitrary or internal addresses. Pass the
 * returned URL's `href` to yt-dlp, not the raw input: the two can be parsed
 * differently.
 */
export function assertPublicHttpUrl(raw: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('That does not look like a valid link.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http(s) links are supported.');
  }
  if (parsed.username || parsed.password || !isAllowedHost(parsed.hostname)) {
    throw new Error('Only YouTube, TikTok, Instagram and Facebook links are supported.');
  }
  return parsed;
}
