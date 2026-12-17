export type ItemSlot =
  | "card_guard"
  | "headwear"
  | "eyewear"
  | "outerwear"
  | "wrist";

export interface ItemCatalogEntry {
  id: string;
  name: string;
  slot: ItemSlot;
  slotLabel: string;
  price: number;
  icon: string;
  description: string;
  pledgeable: true;
}

export const INITIAL_USER_POINTS = 500_000;
export const INITIAL_AI_POINTS = 5_000_000;

export const DEFAULT_SMALL_BLIND = 500;
export const DEFAULT_BIG_BLIND = 1_000;
export const DEFAULT_MIN_BUY_IN = 50_000;
export const DEFAULT_MAX_BUY_IN = 300_000;

export const BAILOUT_THRESHOLD = 50_000;
export const BAILOUT_AMOUNT = 50_000;
export const BAILOUT_DAILY_LIMIT = 2;

export const AI_ASSET_THRESHOLDS: Readonly<Record<string, number>> = {
  AI_XiaoMei: 0,
  AI_LaoWang: 600_000,
  AI_XiaoZhi: 1_000_000,
  AI_AQiang: 2_000_000,
};

export function getAiMinTotalAssets(username: string): number {
  return AI_ASSET_THRESHOLDS[username] ?? 0;
}

export const ITEM_CATALOG: readonly ItemCatalogEntry[] = [
  {
    id: "card_guard_brass",
    name: "黄铜定制压牌器",
    slot: "card_guard",
    slotLabel: "压牌器",
    price: 1_000,
    icon: "🪙",
    description: "复古拉丝黄铜，入门级牌桌镇物",
    pledgeable: true,
  },
  {
    id: "card_guard_silver",
    name: "纯银骰子压牌器",
    slot: "card_guard",
    slotLabel: "压牌器",
    price: 3_000,
    icon: "🎲",
    description: "925 纯银精雕，压住一手好牌",
    pledgeable: true,
  },
  {
    id: "card_guard_gold",
    name: "纯金龙纹压牌器",
    slot: "card_guard",
    slotLabel: "压牌器",
    price: 15_000,
    icon: "🐉",
    description: "足金浮雕龙纹，高额桌身份象征",
    pledgeable: true,
  },
  {
    id: "hat_cap",
    name: "潮牌鸭舌帽",
    slot: "headwear",
    slotLabel: "帽子",
    price: 1_500,
    icon: "🧢",
    description: "低调压低帽檐，藏住微表情",
    pledgeable: true,
  },
  {
    id: "hat_fedora",
    name: "经典爵士礼帽",
    slot: "headwear",
    slotLabel: "帽子",
    price: 5_000,
    icon: "🎩",
    description: "老派牌手最爱的复古羊毛礼帽",
    pledgeable: true,
  },
  {
    id: "eyewear_aviator",
    name: "经典飞行员墨镜",
    slot: "eyewear",
    slotLabel: "墨镜",
    price: 2_500,
    icon: "🕶️",
    description: "防眼神泄密的基础款偏光镜",
    pledgeable: true,
  },
  {
    id: "eyewear_designer",
    name: "设计师潮牌墨镜",
    slot: "eyewear",
    slotLabel: "墨镜",
    price: 6_000,
    icon: "👓",
    description: "手工板材镜框，冷面气场拉满",
    pledgeable: true,
  },
  {
    id: "eyewear_gold",
    name: "金丝奢华墨镜",
    slot: "eyewear",
    slotLabel: "墨镜",
    price: 18_000,
    icon: "✨",
    description: "18K 镀金镜腿，灯光下自带焦点",
    pledgeable: true,
  },
  {
    id: "outerwear_leather",
    name: "机车皮夹克",
    slot: "outerwear",
    slotLabel: "外套",
    price: 12_000,
    icon: "🧥",
    description: "头层小牛皮夹克，硬派牌风标配",
    pledgeable: true,
  },
  {
    id: "outerwear_suit",
    name: "高定西装外套",
    slot: "outerwear",
    slotLabel: "外套",
    price: 35_000,
    icon: "🤵",
    description: "意式剪裁羊毛西装，直播桌正装",
    pledgeable: true,
  },
  {
    id: "outerwear_cashmere",
    name: "限量羊绒大衣",
    slot: "outerwear",
    slotLabel: "外套",
    price: 68_000,
    icon: "🧣",
    description: "双面阿拉善山羊绒，豪客气场",
    pledgeable: true,
  },
  {
    id: "wrist_mechanical",
    name: "入门机械腕表",
    slot: "wrist",
    slotLabel: "手表",
    price: 25_000,
    icon: "⌚",
    description: "精钢背透自动机械，看表思考专用",
    pledgeable: true,
  },
  {
    id: "wrist_submariner",
    name: "潜航者名表",
    slot: "wrist",
    slotLabel: "手表",
    price: 100_000,
    icon: "⏱️",
    description: "经典绿金潜航者，河牌押物硬通货",
    pledgeable: true,
  },
  {
    id: "wrist_tourbillon",
    name: "顶奢陀飞轮腕表",
    slot: "wrist",
    slotLabel: "手表",
    price: 250_000,
    icon: "💎",
    description: "镂空陀飞轮旗舰，一表顶半桌筹码",
    pledgeable: true,
  },
];

export function listCatalog(): ItemCatalogEntry[] {
  return ITEM_CATALOG.map((item) => ({ ...item }));
}

export function getCatalogItem(itemId: string): ItemCatalogEntry | undefined {
  return ITEM_CATALOG.find((item) => item.id === itemId);
}
