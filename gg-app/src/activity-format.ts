/** "12s", "3m", "3m 4s". */
export function formatElapsed(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r > 0 ? `${m}m ${r}s` : `${m}m`;
}

/** "950", "1k", "2.5k". */
export function formatTokenCount(n: number): string {
  if (n >= 1000) {
    const k = n / 1000;
    return k % 1 === 0 ? `${k}k` : `${k.toFixed(1)}k`;
  }
  return String(n);
}

const TOKEN_TOTAL = new Intl.NumberFormat("en-US");

/** An exact output-token total: "25,734 tok". */
export function formatTokenTotal(n: number): string {
  return `${TOKEN_TOTAL.format(Math.max(0, Math.round(n)))} tok`;
}
