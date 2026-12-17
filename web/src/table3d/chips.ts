export type ChipTierKey =
  | "plaque_100k"
  | "chip_25k"
  | "chip_5k"
  | "chip_1k"
  | "chip_500"
  | "chip_small";

export interface ChipTierSpec {
  key: ChipTierKey;
  value: number;
  isPlaque: boolean;
  color: number;
  trimColor: number;
}

export const CHIP_TIERS: readonly ChipTierSpec[] = [
  {
    key: "plaque_100k",
    value: 100_000,
    isPlaque: true,
    color: 0x181a24,
    trimColor: 0xe6b95c,
  },
  {
    key: "chip_25k",
    value: 25_000,
    isPlaque: false,
    color: 0x1e9c6e,
    trimColor: 0xe8f5ee,
  },
  {
    key: "chip_5k",
    value: 5_000,
    isPlaque: false,
    color: 0xe0702b,
    trimColor: 0xfff0d9,
  },
  {
    key: "chip_1k",
    value: 1_000,
    isPlaque: false,
    color: 0xe8c46a,
    trimColor: 0x3b2d14,
  },
  {
    key: "chip_500",
    value: 500,
    isPlaque: false,
    color: 0x7b5cc4,
    trimColor: 0xf1ebff,
  },
  {
    key: "chip_small",
    value: 50,
    isPlaque: false,
    color: 0xdfe3ea,
    trimColor: 0x4c7fbf,
  },
];

export interface ChipStackBucket {
  tier: ChipTierSpec;
  count: number;
}

export function decomposeChips(
  amount: number,
  opts?: { maxPlaques?: number; maxPerChipStack?: number },
): ChipStackBucket[] {
  if (!Number.isFinite(amount) || amount <= 0) return [];
  const maxPlaques = opts?.maxPlaques ?? 6;
  const maxPerChipStack = opts?.maxPerChipStack ?? 10;
  let rem = Math.floor(amount);
  const buckets: ChipStackBucket[] = [];

  const addBucket = (tier: ChipTierSpec, count: number) => {
    if (count > 0) buckets.push({ tier, count });
  };

  const plaque = CHIP_TIERS[0];
  addBucket(
    plaque,
    Math.min(maxPlaques, Math.floor(rem / plaque.value)),
  );
  rem %= plaque.value;

  for (const tier of CHIP_TIERS.slice(1, 5)) {
    if (tier.isPlaque) continue;
    addBucket(
      tier,
      Math.min(maxPerChipStack, Math.floor(rem / tier.value)),
    );
    rem %= tier.value;
  }

  if (buckets.length === 0) {
    const small = CHIP_TIERS.find((tier) => tier.key === "chip_small")!;
    const count = Math.min(
      maxPerChipStack,
      Math.max(1, Math.round(amount / 50)),
    );
    addBucket(small, count);
  }
  return buckets;
}
