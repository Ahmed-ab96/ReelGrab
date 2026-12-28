import { assertPublicHttpUrl } from '@/lib/url';
import { resolveInfo } from '@/lib/ytdlp';

export const runtime = 'nodejs';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Expected a JSON body.' }, { status: 400 });
  }
  const raw = (body as { url?: unknown })?.url;
  const url = typeof raw === 'string' ? raw.trim() : '';
  if (!url) {
    return Response.json({ error: 'Paste a video link first.' }, { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = assertPublicHttpUrl(url);
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 });
  }

  try {
    const info = await resolveInfo(parsed.href);
    return Response.json(info);
  } catch (err) {
    // 422 rather than a 5xx: the hosting edge replaces origin 5xx responses
    // with its own opaque error page, hiding the real message from the UI.
    return Response.json(
      { error: (err as Error).message || 'Could not fetch that link.' },
      { status: 422 }
    );
  }
}
