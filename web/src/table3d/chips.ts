export interface ChipTierSpec {
  key: string;
  value: number;
  color: string;
  label: string;
}

// 全部为圆筹码。大额按十进位换色，最小面额为 1，不因限制堆高而吞掉余额。
const tiers: ChipTierSpec[] = [
  { key: "chip_25k", value: 25000, color: "#117651", label: "25K" },
  { key: "chip_5k", value: 5000, color: "#d14b1b", label: "5K" },
  { key: "chip_1k", value: 1000, color: "#cf9421", label: "1K" },
  { key: "chip_500", value: 500, color: "#763eb7", label: "500" },
  { key: "chip_small", value: 50, color: "#547eaf", label: "50" },
  { key: "chip_10", value: 10, color: "#bb344d", label: "10" },
  { key: "chip_1", value: 1, color: "#547070", label: "1" },
];
for (const [i, label] of [
  "250K",
  "2.5M",
  "25M",
  "250M",
  "2.5B",
  "25B",
  "250B",
  "2.5T",
  "25T",
  "250T",
  "2.5Q",
].entries()) {
  tiers.unshift({
    key: "chip_" + label,
    value: 250000 * 10 ** i,
    label,
    color: ["#294ba1", "#ac3170", "#22202d"][i % 3],
  });
}
export const CHIP_TIERS: readonly ChipTierSpec[] = tiers;
export interface ChipStackBucket {
  tier: ChipTierSpec;
  count: number;
}
export function decomposeChips(amount: number): ChipStackBucket[] {
  if (!Number.isFinite(amount) || amount <= 0) return [];
  let rem = Math.min(Number.MAX_SAFE_INTEGER, Math.trunc(amount));
  const buckets: ChipStackBucket[] = [];
  for (const tier of CHIP_TIERS) {
    let count = Math.floor(rem / tier.value);
    // 整额买入也摆出多种颜色，只换开一枚，保持总值不变。
    if (
      count &&
      (tier.value === 25000 ||
        tier.value === 5000 ||
        (tier.value >= 250000 && !buckets.length))
    )
      count--;
    if (!count) continue;
    rem -= count * tier.value;
    buckets.push({ tier, count });
  }
  return buckets;
}
