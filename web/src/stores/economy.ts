import { defineStore, getActivePinia } from "pinia";
import { ref } from "vue";
import { http } from "../utils/http";

export type ItemSlot =
  "earring" | "card_guard" | "headwear" | "eyewear" | "outerwear" | "wrist";

export interface EquippedItemView {
  instanceId: string;
  itemId: string;
  name: string;
  slot: ItemSlot;
  price: number;
  icon: string;
  originalOwnerName?: string;
}

export interface CatalogItem {
  id: string;
  name: string;
  slot: ItemSlot;
  slotLabel: string;
  price: number;
  icon: string;
  description: string;
  pledgeable: boolean;
}

export interface InventoryItem {
  instanceId: string;
  itemId: string;
  name: string;
  slot: ItemSlot;
  slotLabel: string;
  icon: string;
  purchasePrice: number;
  equipped: boolean;
  status: "owned" | "pledged";
  originalOwnerId: string | null;
  createdAt: string;
}

export interface BailoutStatus {
  eligible: boolean;
  threshold: number;
  amount: number;
  usedToday: number;
  dailyLimit: number;
  remainingToday: number;
}

export const SHIRTS = {
  stone: { label: "雾灰", top: "#92918d", cuff: "#777975" },
  oat: { label: "燕麦", top: "#d7bf93", cuff: "#b69b75" },
  moss: { label: "苔绿", top: "#6d956e", cuff: "#567757" },
  sky: { label: "海蓝", top: "#548abb", cuff: "#416690" },
  rose: { label: "豆沙", top: "#c37375", cuff: "#9f565d" },
  lilac: { label: "藤紫", top: "#9986bf", cuff: "#7965a1" },
} as const;
export interface Avatar {
  shirt: keyof typeof SHIRTS;
  gender: "female" | "male";
  hair: "short" | "curls" | "buns";
  face: "round" | "oval" | "square";
}
export const DEFAULT_AVATAR: Readonly<Avatar> = {
  gender: "male",
  shirt: "stone",
  hair: "short",
  face: "round",
};

export interface AssetSummary {
  avatar?: Avatar;
  points: number;
  tableChips: number;
  itemsValue: number;
  itemCount: number;
  totalAssets: number;
  isBroke: boolean;
  bailout: BailoutStatus;
}

const ERROR_MESSAGES: Record<string, string> = {
  INSUFFICIENT_POINTS: "流动筹码不足",
  INVALID_ITEM: "物品不存在",
  ITEM_NOT_FOUND: "物品不存在",
  ITEM_PLEDGED: "物品已抵押，暂不可操作",
  BAILOUT_NOT_ELIGIBLE: "当前不满足领取低保的条件",
  BAILOUT_LIMIT_REACHED: "今日低保次数已用完",
};

function errorText(err: unknown, fallback: string): string {
  const data = (err as { response?: { data?: { error?: unknown } } } | null)
    ?.response?.data;
  const code = typeof data?.error === "string" ? data.error : "";
  return ERROR_MESSAGES[code] ?? fallback;
}

interface AuthPointsTarget {
  user?: { points: number } | null;
}

export const useEconomyStore = defineStore("economy", () => {
  const catalog = ref<CatalogItem[]>([]);
  const inventory = ref<InventoryItem[]>([]);
  const summary = ref<AssetSummary | null>(null);
  const loading = ref(false);
  const busy = ref(false);
  const error = ref("");

  function syncPoints() {
    if (!summary.value) return;
    const pinia = getActivePinia() as unknown as {
      _s?: Map<string, unknown>;
    } | null;
    const auth = pinia?._s?.get("auth") as AuthPointsTarget | undefined;
    if (auth?.user) {
      auth.user.points = summary.value.points;
    }
  }

  function applyEconomyPayload(data: {
    summary?: AssetSummary;
    inventory?: InventoryItem[];
  }) {
    if (data.summary) summary.value = data.summary;
    if (Array.isArray(data.inventory)) inventory.value = data.inventory;
    syncPoints();
  }

  async function fetchCatalog() {
    try {
      const res = await http.get("/api/economy/catalog");
      catalog.value = Array.isArray(res.data?.items) ? res.data.items : [];
    } catch (err) {
      error.value = errorText(err, "商品目录加载失败");
    }
  }

  async function fetchMe() {
    loading.value = true;
    try {
      const res = await http.get("/api/economy/me");
      applyEconomyPayload(res.data ?? {});
      error.value = "";
    } catch (err) {
      error.value = errorText(err, "资产信息加载失败");
    } finally {
      loading.value = false;
    }
  }

  async function buyItem(itemId: string) {
    busy.value = true;
    try {
      const res = await http.post("/api/economy/buy", { itemId });
      applyEconomyPayload(res.data ?? {});
      error.value = "";
      return true;
    } catch (err) {
      error.value = errorText(err, "购买失败");
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function saveAvatar(avatar: Avatar) {
    busy.value = true;
    try {
      const res = await http.post("/api/economy/avatar", avatar);
      if (summary.value) summary.value.avatar = res.data.avatar;
      error.value = "";
      return true;
    } catch (err) {
      error.value = errorText(err, "形象保存失败，请重试");
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function equipItem(instanceId: string, equipped: boolean) {
    busy.value = true;
    try {
      const res = await http.post("/api/economy/equip", {
        instanceId,
        equipped,
      });
      applyEconomyPayload(res.data ?? {});
      error.value = "";
      return true;
    } catch (err) {
      error.value = errorText(err, "操作失败");
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function sellItem(instanceId: string) {
    busy.value = true;
    try {
      const res = await http.post("/api/economy/sell", { instanceId });
      applyEconomyPayload(res.data ?? {});
      error.value = "";
      return true;
    } catch (err) {
      error.value = errorText(err, "回收失败");
      return false;
    } finally {
      busy.value = false;
    }
  }

  async function claimBailout() {
    busy.value = true;
    try {
      const res = await http.post("/api/economy/bailout");
      applyEconomyPayload(res.data ?? {});
      error.value = "";
      return true;
    } catch (err) {
      error.value = errorText(err, "领取低保失败");
      return false;
    } finally {
      busy.value = false;
    }
  }

  return {
    catalog,
    inventory,
    summary,
    loading,
    busy,
    error,
    fetchCatalog,
    fetchMe,
    buyItem,
    equipItem,
    saveAvatar,
    sellItem,
    claimBailout,
  };
});
