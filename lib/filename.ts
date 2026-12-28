import { APP_NAME } from './app-config';

export function safeFilename(title: string, ext: string): string {
  const base = title
    .replace(/[\\/:*?"<>|\n\r\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  const name = base.length > 0 ? base : APP_NAME.toLowerCase();
  return `${name}.${ext}`;
}

export function mediaFilename(title: string, ext: string): string {
  const shortTitle = Array.from(title.trim()).slice(0, 55).join('');
  const base = shortTitle ? `${shortTitle} - ${APP_NAME}` : APP_NAME;
  return safeFilename(base, ext);
}

export function contentDispositionValue(filename: string): string {
  const ascii = filename
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x20-\x7E]/g, '_')
    .replace(/"/g, "'");
  const utf8 = encodeURIComponent(filename).replace(/[!'()*]/g, (char) =>
    `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}
