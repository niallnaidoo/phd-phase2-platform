// Places are held when a person starts, so someone already working is never turned away at the end.
// A held place is released when its session expires unfinished (C11).
export function makeQuota(cap, expiryMs = Infinity) {
  const held = new Map(); let done = 0, next = 0;
  const q = {
    // returns a place number, or null when the cap is reached
    enter(t = 0) { q.expire(t); if (held.size + done >= cap) return null; const id = ++next; held.set(id, t); return id; },
    finish(id) { if (held.delete(id)) done++; },
    release(id) { held.delete(id); },
    // frees every place held longer than the expiry; returns how many were freed
    expire(t) { let n = 0; for (const [id, t0] of held) if (t - t0 > expiryMs) { held.delete(id); n++; } return n; },
    get done() { return done; }, get held() { return held.size; },
  };
  return q;
}
