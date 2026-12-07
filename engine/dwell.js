// Time a panel was open while the browser tab was in use. Pure.
// events: [{ t, type: 'open'|'close'|'blur'|'focus', key }] in time order
export function dwell(events, endAt) {
  const total = {}, open = {}; let away = false;
  const stop = (k, t) => { if (open[k] != null) { total[k] = (total[k] || 0) + (t - open[k]); open[k] = null; } };
  for (const e of events) {
    if (e.type === 'open') open[e.key] = away ? null : e.t, open[e.key] ??= null, (open['#' + e.key] = true);
    if (e.type === 'close') { stop(e.key, e.t); delete open[e.key]; delete open['#' + e.key]; }
    if (e.type === 'blur') { away = true; for (const k in open) if (k[0] !== '#') stop(k, e.t); }
    if (e.type === 'focus') { away = false; for (const k in open) if (k[0] === '#') open[k.slice(1)] = e.t; }
  }
  for (const k of Object.keys(open)) if (k[0] !== '#') stop(k, endAt);
  return total;
}
