export function safeFilename(title: string, ext: string): string {
  const base = title
    .replace(/[\\/:*?"<>|\n\r\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  const name = base.length > 0 ? base : 'reelgrab';
  return `${name}.${ext}`;
}

export function contentDispositionValue(filename: string): string {
  const ascii = filename
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x20-\x7E]/g, '_')
    .replace(/"/g, "'");
  return `attachment; filename="${ascii}"`;
}
