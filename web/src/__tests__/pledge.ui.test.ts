// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { createPinia, setActivePinia } from "pinia";
import ActionBar from "../components/table/ActionBar.vue";
import PlayerSeat from "../components/table/PlayerSeat.vue";
import PotDisplay from "../components/table/PotDisplay.vue";
import type { PledgedItemInPot, PokerState } from "../stores/game";
import { useAuthStore } from "../stores/auth";
import { useEconomyStore, type InventoryItem } from "../stores/economy";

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

function makeItem(
  instanceId: string,
  overrides: Partial<InventoryItem> = {},
): InventoryItem {
  return {
    instanceId,
    itemId: "eyewear_designer",
    name: "设计师潮牌墨镜",
    slot: "eyewear",
    slotLabel: "墨镜",
    icon: "👓",
    purchasePrice: 6_000,
    equipped: false,
    status: "owned",
    originalOwnerId: null,
    createdAt: "2026-12-17T00:00:00.000Z",
    ...overrides,
  };
}

function setupEconomy(inventory: InventoryItem[]) {
  setActivePinia(createPinia());
  const auth = useAuthStore();
  auth.token = "test-token";
  auth.user = { id: "me", username: "hero", points: 500_000 };
  const economy = useEconomyStore();
  vi.spyOn(economy, "fetchMe").mockResolvedValue(undefined);
  vi.spyOn(economy, "fetchCatalog").mockResolvedValue(undefined);
  economy.inventory = inventory;
  return economy;
}

function makeState(overrides: Record<string, unknown> = {}): PokerState {
  return {
    phase: "preflop",
    communityCards: [],
    pot: 3_000,
    players: [
      {
        userId: "me",
        username: "hero",
        seatIndex: 0,
        chips: 50_000,
        bet: 0,
        totalBet: 0,
        folded: false,
        allIn: false,
        cards: [],
        isDealer: true,
        isSmallBlind: true,
        isBigBlind: false,
      },
    ],
    currentPlayerIndex: 0,
    dealerIndex: 0,
    smallBlind: 500,
    bigBlind: 1_000,
    currentBet: 2_000,
    minRaise: 1_000,
    handNumber: 1,
    ...overrides,
  } as unknown as PokerState;
}

const actions = [
  { type: "fold" },
  { type: "call", amount: 2_000 },
  { type: "raise", min: 4_000, max: 50_000 },
  { type: "allin", amount: 50_000 },
];

function mountActionBar(
  pokerState: PokerState = makeState(),
  actionOptions = actions,
) {
  return mount(ActionBar, {
    props: {
      actions: actionOptions,
      pokerState,
      myUserId: "me",
    },
  });
}

describe("ActionBar pledge drawer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("localStorage", makeStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("multi-selects two identical items, previews the premium raise, and emits pledge", async () => {
    const economy = setupEconomy([
      makeItem("i1", { equipped: true }),
      makeItem("i2", { equipped: false }),
    ]);
    const wrapper = mountActionBar();

    const pledgeBtn = wrapper.find(".actions .btn-pledge");
    expect(pledgeBtn.exists()).toBe(true);
    expect(pledgeBtn.text()).toContain("押物 (2)");
    await pledgeBtn.trigger("click");
    await nextTick();

    expect(economy.fetchMe).toHaveBeenCalledTimes(1);
    const panel = wrapper.find(".pledge-panel");
    expect(panel.exists()).toBe(true);
    expect(panel.text()).toContain("可多选");
    await wrapper.get(".btn-open-shop").trigger("click");
    expect(wrapper.emitted("open-shop")).toHaveLength(1);
    expect(panel.text()).not.toContain("当前没有可抵押的随身物品");
    const items = wrapper.findAll(".pledge-item");
    expect(items).toHaveLength(2);
    expect(items[0].text()).toContain("穿戴中");
    expect(items[1].text()).toContain("背包中");
    expect(items[0].text()).toContain("¥6,000");
    expect(wrapper.find(".pledge-preview").text()).toBe("请至少勾选 1 件物品");
    expect(
      (wrapper.find(".btn-confirm-pledge").element as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    await items[0].trigger("click");
    await items[1].trigger("click");
    expect(wrapper.find(".pledge-preview").text()).toBe(
      "已选 2 件（原价 ¥12,000）· 溢价直接加注到 12,000（不找零）",
    );

    await wrapper.find(".btn-confirm-pledge").trigger("click");
    expect(wrapper.emitted("pledge")).toEqual([[["i1", "i2"]]]);
    expect(wrapper.find(".pledge-panel").exists()).toBe(false);
  });

  it("offers an in-game shop shortcut when the player has no pledgeable items", async () => {
    setupEconomy([]);
    const wrapper = mountActionBar();

    const pledgeBtn = wrapper.find(".actions .btn-pledge");
    expect(pledgeBtn.text()).toBe("押物");
    await pledgeBtn.trigger("click");
    await nextTick();

    const panel = wrapper.find(".pledge-panel");
    expect(panel.text()).toContain("当前没有可抵押的随身物品");
    expect(panel.text()).toContain("去商店");
    await wrapper.find(".btn-open-shop-empty").trigger("click");
    expect(wrapper.emitted("open-shop")).toHaveLength(1);

    expect(wrapper.find(".btn-open-shop").exists()).toBe(false);
    expect(wrapper.find(".btn-confirm-pledge").exists()).toBe(false);
  });

  it("previews automatic chip top-up and all-in when the pledge is short of the call", async () => {
    setupEconomy([
      makeItem("guard", {
        itemId: "card_guard_gold",
        name: "纯金龙纹压牌器",
        slot: "card_guard",
        slotLabel: "压牌器",
        icon: "🐉",
        purchasePrice: 15_000,
      }),
    ]);
    const wrapper = mountActionBar(
      makeState({ currentBet: 50_000, pot: 60_000 }),
      [{ type: "fold" }, { type: "call", amount: 50_000 }],
    );
    await wrapper.find(".actions .btn-pledge").trigger("click");
    await nextTick();
    await wrapper.find(".pledge-item").trigger("click");

    expect(wrapper.find(".pledge-preview").text()).toBe(
      "已选 1 件（原价 ¥15,000）+ 自动补筹 35,000 跟注",
    );

    await wrapper.setProps({
      pokerState: makeState({
        pot: 60_000,
        currentBet: 50_000,
        players: [
          {
            userId: "me",
            username: "hero",
            seatIndex: 0,
            chips: 20_000,
            bet: 0,
            totalBet: 0,
            folded: false,
            allIn: false,
            cards: [],
            isDealer: true,
            isSmallBlind: true,
            isBigBlind: false,
          },
        ],
      }),
    });
    await nextTick();
    expect(wrapper.find(".pledge-preview").text()).toBe(
      "已选 1 件（原价 ¥15,000）+ 剩余筹码 20,000 · 触发全下",
    );
  });
});

describe("PotDisplay pledged items strip", () => {
  const pledgedItems: PledgedItemInPot[] = [
    {
      instanceId: "a",
      itemId: "eyewear_designer",
      name: "设计师潮牌墨镜",
      icon: "👓",
      slot: "eyewear",
      value: 6_000,
      pledgedByUserId: "u1",
      pledgedByUsername: "Alice",
      street: "preflop",
    },
    {
      instanceId: "b",
      itemId: "eyewear_designer",
      name: "设计师潮牌墨镜",
      icon: "👓",
      slot: "eyewear",
      value: 6_000,
      pledgedByUserId: "u1",
      pledgedByUsername: "Alice",
      street: "flop",
    },
    {
      instanceId: "c",
      itemId: "wrist_submariner",
      name: "潜航者名表",
      icon: "⏱️",
      slot: "wrist",
      value: 100_000,
      pledgedByUserId: "u2",
      pledgedByUsername: "Bob",
      street: "turn",
    },
  ];

  it("merges identical items with counts and formats amounts with thousand separators", () => {
    const wrapper = mount(PotDisplay, {
      props: { amount: 123_456, pledgedItems },
    });

    expect(wrapper.find(".pot-amount").text()).toBe("123,456");
    const pledges = wrapper.findAll(".pot-pledge");
    expect(pledges).toHaveLength(2);
    expect(pledges[0].text()).toContain("设计师潮牌墨镜");
    expect(pledges[0].text()).toContain("×2");
    expect(pledges[0].text()).toContain("¥12,000");
    expect(pledges[0].text()).toContain("Alice 押");
    expect(pledges[1].text()).toContain("潜航者名表");
    expect(pledges[1].text()).toContain("¥100,000");
    expect(pledges[1].text()).toContain("Bob 押");
    expect(pledges[1].text()).not.toContain("×");
  });

  it("hides the pledge strip when there are no pledged items", () => {
    const wrapper = mount(PotDisplay, {
      props: { amount: 2_500, pledgedItems: [] },
    });
    expect(wrapper.find(".pot-amount").text()).toBe("2,500");
    expect(wrapper.find(".pot-pledges").exists()).toBe(false);
  });
});

describe("PlayerSeat stolen trophy presentation", () => {
  const baseSeat = {
    index: 1,
    userId: "ai1",
    username: "AI_XiaoMei",
    chips: 100_000,
    buyIn: 100_000,
    connected: true,
    autoManaged: false,
    confirmed: true,
    bet: 0,
    folded: false,
    allIn: false,
    isDealer: false,
    isAi: true,
    cards: [],
  };

  it("renders the stolen class and original owner label for equipped AI trophies", () => {
    const wrapper = mount(PlayerSeat, {
      props: {
        seat: {
          ...baseSeat,
          equippedItems: [
            {
              instanceId: "t1",
              itemId: "eyewear_gold",
              name: "金丝奢华墨镜",
              slot: "eyewear" as const,
              price: 18_000,
              icon: "✨",
              originalOwnerName: "alice",
            },
          ],
          isBroke: false,
        },
        isHost: false,
        isMe: false,
        isCurrent: false,
        isWinner: false,
      },
    });

    const item = wrapper.find(".equipped-item");
    expect(item.exists()).toBe(true);
    expect(item.classes()).toContain("stolen");
    expect(item.text()).toContain("夺自 alice");
    expect(item.attributes("title")).toBe(
      "金丝奢华墨镜（夺自 alice · ¥18,000）",
    );
    expect(wrapper.find(".stolen-from").text()).toBe("夺自 alice");
  });
});

describe("PotDisplay trophy perspective tags", () => {
  const trophyItem: PledgedItemInPot = {
    instanceId: "t1",
    itemId: "eyewear_gold",
    name: "金丝奢华墨镜",
    icon: "✨",
    slot: "eyewear",
    value: 18_000,
    pledgedByUserId: "ai1",
    pledgedByUsername: "AI_XiaoMei",
    street: "preflop",
    originalOwnerId: "me",
    originalOwnerName: "hero",
  };

  it("highlights reclaimable trophies for their original owner", () => {
    const wrapper = mount(PotDisplay, {
      props: {
        amount: 20_000,
        pledgedItems: [trophyItem],
        myUserId: "me",
      },
    });
    const pledge = wrapper.find(".pot-pledge");
    expect(pledge.classes()).toContain("reclaimable");
    expect(pledge.find(".reclaim-tag").text()).toBe("可夺回");
    expect(pledge.find(".trophy-tag").exists()).toBe(false);
  });

  it("shows the original owner label from another player's perspective", () => {
    const wrapper = mount(PotDisplay, {
      props: {
        amount: 20_000,
        pledgedItems: [trophyItem],
        myUserId: "other",
      },
    });
    const pledge = wrapper.find(".pot-pledge");
    expect(pledge.classes()).not.toContain("reclaimable");
    expect(pledge.find(".reclaim-tag").exists()).toBe(false);
    expect(pledge.find(".trophy-tag").text()).toBe("原主 hero");
  });
});
