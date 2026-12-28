import { serveShortcutFile } from '@/lib/shortcut';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Serves /api/shortcut/<anything>.shortcut?mode=video|audio — the Shortcuts
// importer only accepts URLs that end in .shortcut, so the page links here.
export async function GET(request: Request) {
  return serveShortcutFile(request);
}
