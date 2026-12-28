// Basic per-IP cooldown, held in the function instance's memory. Good enough to
// protect the free hosting allowance from accidental abuse; not a rate limiter.

const lastHit = new Map<string, number>();
const WINDOW_MS = 10_000;

export function allowRequest(
  ip: string | null,
  channel = 'default'
): {
  ok: boolean;
  retryAfter: number;
} {
  if (!ip) return { ok: true, retryAfter: 0 };
  const key = `${channel}:${ip}`;
  const now = Date.now();
  const previous = lastHit.get(key) ?? 0;
  const elapsed = now - previous;
  if (elapsed < WINDOW_MS) {
    return { ok: false, retryAfter: Math.ceil((WINDOW_MS - elapsed) / 1000) };
  }
  lastHit.set(key, now);
  if (lastHit.size > 10_000) {
    for (const [key, at] of lastHit) {
      if (now - at > WINDOW_MS) lastHit.delete(key);
    }
  }
  return { ok: true, retryAfter: 0 };
}
