export type ChipTierKey =
  "chip_25k" | "chip_5k" | "chip_1k" | "chip_500" | "chip_small";

export interface ChipTierSpec {
  key: ChipTierKey;
  value: number;
  color: number;
  trimColor: number;
}

export const CHIP_TIERS: readonly ChipTierSpec[] = [
  {
    key: "chip_25k",
    value: 25_000,
    color: 0x1e9c6e,
    trimColor: 0xe8f5ee,
  },
  {
    key: "chip_5k",
    value: 5_000,
    color: 0xe0702b,
    trimColor: 0xfff0d9,
  },
  {
    key: "chip_1k",
    value: 1_000,
    color: 0xe8c46a,
    trimColor: 0x3b2d14,
  },
  {
    key: "chip_500",
    value: 500,
    color: 0x7b5cc4,
    trimColor: 0xf1ebff,
  },
  {
    key: "chip_small",
    value: 50,
    color: 0xdfe3ea,
    trimColor: 0x4c7fbf,
  },
];

export interface ChipStackBucket {
  tier: ChipTierSpec;
  count: number;
}

// 大额筹码各拆一枚为下一档，常见买入也能形成几摞不同颜色的筹码。
// 限制的是渲染数量，精确金额由服务端快照和名牌显示。
export function decomposeChips(amount: number): ChipStackBucket[] {
  if (!Number.isFinite(amount) || amount <= 0) return [];
  let rem = Math.floor(amount);
  const buckets: ChipStackBucket[] = [];
  for (const tier of CHIP_TIERS) {
    let count = Math.floor(rem / tier.value);
    if (count && tier.value >= 5000) count--;
    if (tier.key === "chip_small" && rem > 0) count = Math.max(1, count);
    rem -= count * tier.value;
    if (count) buckets.push({ tier, count: Math.min(16, count) });
  }
  return buckets;
}
