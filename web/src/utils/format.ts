export function formatChips(value: number): string {
  return Math.trunc(value).toLocaleString("en-US");
}

export function formatCompactChips(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(abs % 1_000_000 === 0 ? 0 : 1)}M`;
  }
  if (abs >= 10_000) {
    return `${(value / 1_000).toFixed(abs % 1_000 === 0 ? 0 : 1)}K`;
  }
  return formatChips(value);
}
