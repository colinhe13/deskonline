// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import ShopInventoryModal from "../components/economy/ShopInventoryModal.vue";
import PlayerSeat from "../components/table/PlayerSeat.vue";
import AiPickerModal from "../components/table/AiPickerModal.vue";
import {
  useEconomyStore,
  type AssetSummary,
  type CatalogItem,
  type InventoryItem,
} from "../stores/economy";
import type { AiAccountOption } from "../stores/game";
import { useAuthStore } from "../stores/auth";

const CATALOG: CatalogItem[] = [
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
    id: "hat_cap",
    name: "潮牌鸭舌帽",
    slot: "headwear",
    slotLabel: "帽子",
    price: 1_500,
    icon: "🧢",
    description: "低调压低帽檐，藏住微表情",
    pledgeable: true,
  },
];

function makeSummary(overrides: Partial<AssetSummary> = {}): AssetSummary {
  return {
    points: 400_000,
    tableChips: 50_000,
    itemsValue: 3_000,
    itemCount: 2,
    totalAssets: 453_000,
    isBroke: false,
    bailout: {
      eligible: false,
      threshold: 50_000,
      amount: 50_000,
      usedToday: 0,
      dailyLimit: 2,
      remainingToday: 2,
    },
    ...overrides,
  };
}

function makeInventory(): InventoryItem[] {
  return [
    {
      instanceId: "i1",
      itemId: "hat_cap",
      name: "潮牌鸭舌帽",
      slot: "headwear",
      slotLabel: "帽子",
      icon: "🧢",
      purchasePrice: 1_500,
      equipped: true,
      status: "owned",
      originalOwnerId: null,
      createdAt: "2026-12-17T00:00:00.000Z",
    },
    {
      instanceId: "i2",
      itemId: "hat_cap",
      name: "潮牌鸭舌帽",
      slot: "headwear",
      slotLabel: "帽子",
      icon: "🧢",
      purchasePrice: 1_500,
      equipped: false,
      status: "owned",
      originalOwnerId: null,
      createdAt: "2026-12-16T00:00:00.000Z",
    },
  ];
}

function setupStore(summary = makeSummary(), inventory = makeInventory()) {
  setActivePinia(createPinia());
  const auth = useAuthStore();
  auth.user = { id: "u1", username: "alice", points: summary.points };
  const economy = useEconomyStore();
  vi.spyOn(economy, "fetchMe").mockResolvedValue(undefined);
  vi.spyOn(economy, "fetchCatalog").mockResolvedValue(undefined);
  economy.catalog = CATALOG.map((item) => ({ ...item }));
  economy.inventory = inventory;
  economy.summary = summary;
  return economy;
}

function makeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    clear: () => map.clear(),
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() {
      return map.size;
    },
  } as Storage;
}

describe("ShopInventoryModal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("localStorage", makeStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders catalogue items with prices and owned counts, and buys on click", async () => {
    const economy = setupStore();
    const buySpy = vi.spyOn(economy, "buyItem").mockResolvedValue(true);

    const wrapper = mount(ShopInventoryModal);

    expect(wrapper.text()).toContain("黄铜定制压牌器");
    expect(wrapper.text()).toContain("¥1,000");
    expect(wrapper.text()).toContain("已持有 ×2");
    expect(wrapper.text()).toContain("总资产");
    expect(wrapper.text()).toContain("453,000");
    expect(wrapper.text()).toContain("无损消费：购买装饰品不减少总资产与排行榜名次");

    const brassItem = wrapper
      .findAll(".shop-item")
      .find((item) => item.text().includes("黄铜定制压牌器"))!;
    await brassItem.find(".buy-btn").trigger("click");

    expect(buySpy).toHaveBeenCalledWith("card_guard_brass");
  });

  it("switches to inventory and triggers equip / unequip and original-price sell", async () => {
    const economy = setupStore();
    const equipSpy = vi.spyOn(economy, "equipItem").mockResolvedValue(true);
    const sellSpy = vi.spyOn(economy, "sellItem").mockResolvedValue(true);

    const wrapper = mount(ShopInventoryModal);
    const inventoryTab = wrapper
      .findAll(".tab-btn")
      .find((btn) => btn.text().includes("我的物品"))!;
    await inventoryTab.trigger("click");

    const rows = wrapper.findAll(".inv-item");
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain("穿戴中");
    expect(rows[1].text()).toContain("背包中");

    await rows[0].find(".equip-btn").trigger("click");
    expect(equipSpy).toHaveBeenCalledWith("i1", false);

    await rows[1].find(".equip-btn").trigger("click");
    expect(equipSpy).toHaveBeenCalledWith("i2", true);

    await rows[0].find(".sell-btn").trigger("click");
    expect(sellSpy).toHaveBeenCalledWith("i1");
  });

  it("shows the daily bailout button when eligible and triggers claim", async () => {
    const economy = setupStore(
      makeSummary({
        points: 1_000,
        tableChips: 0,
        itemsValue: 0,
        itemCount: 0,
        totalAssets: 1_000,
        isBroke: true,
        bailout: {
          eligible: true,
          threshold: 50_000,
          amount: 50_000,
          usedToday: 1,
          dailyLimit: 2,
          remainingToday: 1,
        },
      }),
      [],
    );
    const claimSpy = vi.spyOn(economy, "claimBailout").mockResolvedValue(true);

    const wrapper = mount(ShopInventoryModal);
    const bailoutBtn = wrapper.find(".bailout-btn");

    expect(bailoutBtn.exists()).toBe(true);
    expect(bailoutBtn.text()).toContain("领取今日低保 (+50,000)");
    expect(wrapper.text()).toContain("今日剩余 1/2");

    await bailoutBtn.trigger("click");
    expect(claimSpy).toHaveBeenCalledTimes(1);
  });
});

describe("PlayerSeat economy presentation", () => {
  const baseSeat = {
    index: 0,
    userId: "u1",
    username: "alice",
    chips: 123_456,
    buyIn: 123_456,
    connected: true,
    autoManaged: false,
    confirmed: true,
    bet: 2_500,
    folded: false,
    allIn: false,
    isDealer: false,
    cards: [],
  };

  it("renders equipped item icons with tooltip and formats chips/bets", () => {
    const wrapper = mount(PlayerSeat, {
      props: {
        seat: {
          ...baseSeat,
          equippedItems: [
            {
              instanceId: "i1",
              itemId: "hat_cap",
              name: "潮牌鸭舌帽",
              slot: "headwear" as const,
              price: 1_500,
              icon: "🧢",
            },
          ],
          isBroke: false,
        },
        isHost: false,
        isMe: true,
        isCurrent: false,
        isWinner: false,
      },
    });

    const icon = wrapper.find(".equipped-item");
    expect(icon.exists()).toBe(true);
    expect(icon.text()).toBe("🧢");
    expect(icon.attributes("title")).toBe("潮牌鸭舌帽 (¥1,500)");
    expect(wrapper.text()).toContain("123,456");
    expect(wrapper.text()).toContain("下注 2,500");
    expect(wrapper.find(".broke-badge").exists()).toBe(false);
  });

  it("renders the broke state class and badge when isBroke is true", () => {
    const wrapper = mount(PlayerSeat, {
      props: {
        seat: { ...baseSeat, isBroke: true },
        isHost: false,
        isMe: true,
        isCurrent: false,
        isWinner: false,
      },
    });

    expect(wrapper.find(".player-seat").classes()).toContain("broke");
    expect(wrapper.find(".broke-badge").text()).toBe("吃土中");
  });
});

describe("AiPickerModal asset thresholds", () => {
  it("disables locked AI options and shows their required total assets", () => {
    const options: AiAccountOption[] = [
      {
        username: "AI_XiaoMei",
        displayName: "疯狂型",
        styleLabel: "MANIAC",
        available: true,
        minTotalAssets: 0,
        unlocked: true,
      },
      {
        username: "AI_LaoWang",
        displayName: "松凶",
        styleLabel: "LAG",
        available: true,
        minTotalAssets: 600_000,
        unlocked: false,
      },
    ];
    const wrapper = mount(AiPickerModal, { props: { options } });
    const buttons = wrapper.findAll(".ai-option");

    expect(buttons[0].attributes("disabled")).toBeUndefined();
    expect(buttons[0].text()).toContain("无门槛");
    expect(buttons[0].text()).toContain("可添加");

    expect(buttons[1].attributes("disabled")).toBe("");
    expect(buttons[1].text()).toContain("门槛 600,000");
    expect(buttons[1].text()).toContain("需总资产 600,000");
  });
});
