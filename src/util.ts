// Small shared helpers.

/** Human-friendly relative time from an epoch-ms timestamp. */
export function rel(ts: number): string {
  const s = (Date.now() - ts) / 1000;
  if (s < 45) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 1) return 'just now';
  if (m < 60) return m + 'm ago';
  const h = Math.floor(m / 60);
  if (h < 24) return h + 'h ago';
  return Math.floor(h / 24) + 'd ago';
}
