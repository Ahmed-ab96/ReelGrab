export function safeFilename(title: string, ext: string): string {
  const base = title
    .replace(/[\\/:*?"<>|\n\r\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  const name = base.length > 0 ? base : 'reelgrab';
  return `${name}.${ext}`;
}

export function sourceAppName(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    const matches = (domain: string) =>
      host === domain || host.endsWith(`.${domain}`);
    if (matches('tiktok.com')) return 'TikTok';
    if (matches('instagram.com')) return 'Instagram';
    if (host === 'youtu.be' || matches('youtube.com')) return 'YouTube';
    if (host === 'fb.watch' || matches('facebook.com')) return 'Facebook';
    if (matches('twitter.com') || matches('x.com')) return 'X';
    if (matches('reddit.com')) return 'Reddit';

    const label = host
      .split('.')
      .find((part) => !['m', 'mobile', 'vm'].includes(part));
    return label ? label.charAt(0).toUpperCase() + label.slice(1) : 'ReelGrab';
  } catch {
    return 'ReelGrab';
  }
}

export function mediaFilename(title: string, appName: string, ext: string): string {
  const shortTitle = Array.from(title.trim()).slice(0, 55).join('');
  const base = shortTitle ? `${shortTitle} - ${appName}` : appName;
  return safeFilename(base, ext);
}

export function contentDispositionValue(filename: string): string {
  const ascii = filename
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x20-\x7E]/g, '_')
    .replace(/"/g, "'");
  return `attachment; filename="${ascii}"`;
}
