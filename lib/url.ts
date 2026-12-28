const BLOCKED_HOST_PATTERN =
  /^(localhost|127\.|0\.|10\.|169\.254\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|\[::1\]$|::1$|f[cd][0-9a-f]{2}:)/i;

/**
 * Only http(s) links to public hosts may be handed to yt-dlp, so the functions
 * cannot be pointed at themselves or at internal network addresses.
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
  if (BLOCKED_HOST_PATTERN.test(parsed.hostname)) {
    throw new Error('That link points somewhere this app cannot fetch from.');
  }
  return parsed;
}
