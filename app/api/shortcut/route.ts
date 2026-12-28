import { serveShortcutFile } from '@/lib/shortcut';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return serveShortcutFile(request);
}
