<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div
      class="shop-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shop-modal-title"
    >
      <header class="shop-header">
        <h2 id="shop-modal-title">商城</h2>
        <slot />
        <button
          type="button"
          class="close-btn"
          aria-label="关闭商店"
          @click="$emit('close')"
        >
          ×
        </button>
      </header>

      <section class="assets-bar">
        <details>
          <summary>
            可用筹码
            <strong>{{ formatChips(economy.summary?.points ?? 0) }}</strong>
          </summary>
          <div class="assets-total-row">
            <span class="assets-total-label">总资产</span>
            <span class="assets-total economy-total">
              {{ formatChips(economy.summary?.totalAssets ?? 0) }}
            </span>
          </div>
          <p class="assets-breakdown">
            流动筹码 {{ formatChips(economy.summary?.points ?? 0) }} · 桌上筹码
            {{ formatChips(economy.summary?.tableChips ?? 0) }} · 物品原价
            {{ formatChips(economy.summary?.itemsValue ?? 0) }}
          </p>
          <p class="assets-note">
            无损消费：购买装饰品不减少总资产与排行榜名次
          </p>
        </details>
        <div v-if="economy.summary?.bailout.eligible" class="bailout-row">
          <button
            type="button"
            class="bailout-btn"
            :disabled="economy.busy"
            @click="handleClaimBailout"
          >
            领取今日低保 (+{{ formatChips(economy.summary.bailout.amount) }})
          </button>
          <span class="bailout-remaining">
            今日剩余 {{ economy.summary.bailout.remainingToday }}/{{
              economy.summary.bailout.dailyLimit
            }}
          </span>
        </div>
      </section>

      <div class="tabs" role="tablist">
        <button
          type="button"
          class="tab-btn"
          :class="{ active: activeTab === 'shop' }"
          role="tab"
          :aria-selected="activeTab === 'shop'"
          @click="activeTab = 'shop'"
        >
          商店
        </button>
        <button
          type="button"
          class="tab-btn"
          :class="{ active: activeTab === 'inventory' }"
          role="tab"
          :aria-selected="activeTab === 'inventory'"
          @click="activeTab = 'inventory'"
        >
          我的物品 ({{ economy.inventory.length }})
        </button>
      </div>

      <p v-if="economy.error" class="economy-error">{{ economy.error }}</p>

      <nav v-if="activeTab === 'shop'" class="categories" aria-label="商品分类">
        <button
          type="button"
          :aria-pressed="!category"
          @click="category = null"
        >
          全部
        </button>
        <button
          type="button"
          v-for="s in SLOT_SECTIONS"
          :key="s.slot"
          :aria-pressed="category === s.slot"
          @click="category = s.slot"
        >
          {{ s.label }}
        </button>
      </nav>
      <div
        v-if="activeTab === 'shop'"
        :key="category ?? 'all'"
        class="tab-panel shop-panel"
      >
        <section
          v-for="section in SLOT_SECTIONS.filter(
            (s) => !category || s.slot === category,
          )"
          :key="section.slot"
          class="slot-section"
        >
          <h3 v-if="!category" class="slot-title">{{ section.label }}</h3>
          <div class="shop-items">
            <article
              v-for="item in itemsBySlot(section.slot)"
              :key="item.id"
              class="shop-item"
            >
              <ItemIcon :item-id="item.id" :fallback="item.icon" />
              <div class="item-main">
                <details>
                  <summary class="item-name-row">
                    <span class="item-name">{{ item.name }}</span>
                    <span v-if="ownedCount(item.id) > 0" class="owned-badge">
                      已持有 ×{{ ownedCount(item.id) }}
                    </span>
                  </summary>
                  <p class="item-desc">{{ item.description }}</p>
                </details>
              </div>
              <div class="item-action">
                <button
                  type="button"
                  class="buy-btn"
                  :disabled="
                    economy.busy || (economy.summary?.points ?? 0) < item.price
                  "
                  :aria-label="
                    ((economy.summary?.points ?? 0) < item.price
                      ? '筹码不足'
                      : '购买') +
                    item.name +
                    '，' +
                    formatChips(item.price) +
                    ' 筹码'
                  "
                  @click="handleBuy(item.id)"
                >
                  <span class="item-price">¥{{ formatChips(item.price) }}</span>
                  {{
                    (economy.summary?.points ?? 0) < item.price
                      ? "不足"
                      : "购买"
                  }}
                </button>
              </div>
            </article>
          </div>
        </section>
      </div>

      <div v-else class="tab-panel inventory-panel">
        <p v-if="economy.inventory.length === 0" class="empty-inventory">
          背包空空如也，去商店挑件装备吧
        </p>
        <article
          v-for="item in economy.inventory"
          :key="item.instanceId"
          class="inv-item"
          :class="{ equipped: item.equipped, pledged: item.status !== 'owned' }"
        >
          <ItemIcon :item-id="item.itemId" :fallback="item.icon" />
          <div class="item-main">
            <div class="item-name-row">
              <span class="item-name">{{ item.name }}</span>
              <span
                class="status-badge"
                :class="
                  item.status !== 'owned'
                    ? 'pledged-badge'
                    : item.equipped
                      ? 'equipped-badge'
                      : 'bag-badge'
                "
              >
                {{
                  item.status !== "owned"
                    ? "已抵押"
                    : item.equipped
                      ? "穿戴中"
                      : "背包中"
                }}
              </span>
            </div>
            <p class="item-desc">
              {{ item.slotLabel }} · 原价 ¥{{ formatChips(item.purchasePrice) }}
            </p>
          </div>
          <div class="item-actions">
            <button
              type="button"
              class="equip-btn"
              :disabled="economy.busy || item.status !== 'owned'"
              @click="handleEquip(item.instanceId, !item.equipped)"
            >
              {{ item.equipped ? "卸下" : "穿戴" }}
            </button>
            <button
              type="button"
              class="sell-btn"
              :disabled="economy.busy || item.status !== 'owned'"
              @click="handleSell(item.instanceId)"
            >
              原价回收 (+¥{{ formatChips(item.purchasePrice) }})
            </button>
          </div>
        </article>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import ItemIcon from "./ItemIcon.vue";
import { onMounted, ref } from "vue";
import { useEconomyStore, type ItemSlot } from "../../stores/economy";
import { formatChips } from "../../utils/format";

defineEmits<{ close: [] }>();

const economy = useEconomyStore();
const activeTab = ref<"shop" | "inventory">("shop");

const category = ref<ItemSlot | null>(null);
const SLOT_SECTIONS: { slot: ItemSlot; label: string }[] = [
  { slot: "card_guard", label: "压牌器" },
  { slot: "headwear", label: "帽子" },
  { slot: "eyewear", label: "眼镜" },
  { slot: "outerwear", label: "外套" },
  { slot: "wrist", label: "腕饰" },
  { slot: "earring", label: "耳饰" },
];

function itemsBySlot(slot: ItemSlot) {
  return economy.catalog.filter((item) => item.slot === slot);
}

function ownedCount(itemId: string): number {
  return economy.inventory.filter((item) => item.itemId === itemId).length;
}

async function handleBuy(itemId: string) {
  await economy.buyItem(itemId);
}

async function handleEquip(instanceId: string, equipped: boolean) {
  await economy.equipItem(instanceId, equipped);
}

async function handleSell(instanceId: string) {
  await economy.sellItem(instanceId);
}

async function handleClaimBailout() {
  await economy.claimBailout();
}

onMounted(() => {
  if (economy.catalog.length === 0) void economy.fetchCatalog();
  void economy.fetchMe();
});
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-modal);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  background: var(--overlay);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
}
.shop-modal {
  width: min(94vw, 720px);
  max-height: 91dvh;
  overflow: auto;
  display: flex;
  flex-direction: column;
  padding: 1.25rem 1.4rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-xl);
  background: var(--surface-2);
  color: var(--text);
  box-shadow: var(--shadow-lg);
}
.shop-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.75rem;
}
.shop-header h2 {
  font-size: var(--fs-lg);
  font-weight: 600;
  letter-spacing: 0.02em;
}
.close-btn,
.tab-btn,
.buy-btn,
.equip-btn,
.sell-btn,
.bailout-btn {
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  color: var(--text-2);
  font-size: var(--fs-sm);
  cursor: pointer;
  transition:
    background var(--dur-fast),
    color var(--dur-fast),
    border-color var(--dur-fast);
}
.close-btn {
  min-height: 44px;
  width: 44px;
  font-size: 26px;
  border: 0;
}
.close-btn:hover,
.tab-btn:hover,
.buy-btn:hover:not(:disabled),
.equip-btn:hover:not(:disabled),
.sell-btn:hover:not(:disabled) {
  color: var(--text);
  background: var(--bg-1);
}
summary {
  cursor: pointer;
  color: var(--text-2);
  padding: 7px 0;
  font-size: 14px;
}
summary strong {
  color: var(--accent);
  font-size: 18px;
  margin-left: 6px;
}
summary.item-name-row::after {
  content: "";
  width: 6px;
  height: 6px;
  border: solid var(--text-3);
  border-width: 0 1.5px 1.5px 0;
  transform: rotate(45deg);
}
details[open] summary.item-name-row::after {
  transform: rotate(225deg);
}
.assets-bar {
  margin-bottom: 8px;
}
.assets-total-row {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
}
.assets-total-label {
  color: var(--text-3);
  font-size: var(--fs-xs);
}
.assets-total {
  font-size: var(--fs-xl);
  font-weight: 700;
  color: var(--accent);
  font-variant-numeric: tabular-nums;
}
.assets-breakdown {
  margin-top: 0.25rem;
  color: var(--text-2);
  font-size: var(--fs-xs);
  font-variant-numeric: tabular-nums;
}
.assets-note {
  margin-top: 0.2rem;
  color: var(--text-3);
  font-size: var(--fs-xs);
}
.bailout-row {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  flex-wrap: wrap;
  margin-top: 0.65rem;
}
.bailout-btn {
  min-height: 38px;
  padding: 0.35rem 0.9rem;
  border-color: transparent;
  background: var(--btn-solid);
  color: var(--on-solid);
  font-weight: 600;
}
.bailout-btn:hover:not(:disabled) {
  background: var(--btn-solid-hover);
}
.bailout-remaining {
  color: var(--text-3);
  font-size: var(--fs-xs);
}
.tabs {
  display: flex;
  gap: 0.5rem;
  margin-bottom: 0.7rem;
}
.tab-btn {
  flex: 1;
  min-height: 44px;
  border: none;
  border-radius: 0;
  border-bottom: 3px solid var(--border);
  font-size: 16px;
}
.tab-btn.active {
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 750;
}
.economy-error {
  margin-bottom: 0.6rem;
  color: var(--danger);
  font-size: var(--fs-xs);
}
.tab-panel {
  overflow-y: auto;
  flex: auto;
  min-height: 115px;
  padding-right: 0.2rem;
}
.slot-section {
  margin-bottom: 0.9rem;
}
.slot-title {
  margin-bottom: 0.35rem;
  color: var(--text-3);
  font-size: var(--fs-xs);
  font-weight: 600;
  letter-spacing: 0.06em;
}
.shop-items,
.inventory-panel {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.shop-item,
.inv-item {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  padding: 9px 0;
  border-bottom: 1px solid var(--border);
}
.shop-item .item-icon,
.inv-item .item-icon {
  width: clamp(48px, 13vw, 66px);
  border-radius: 50%;
}
.inv-item.pledged {
  opacity: 0.65;
}
.item-main {
  flex: 1;
  min-width: 0;
}
.item-name-row {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  flex-wrap: wrap;
}
.item-name {
  font-size: var(--fs-sm);
  font-weight: 600;
}
.item-desc {
  margin-top: 0.15rem;
  color: var(--text-3);
  font-size: var(--fs-xs);
}
.owned-badge,
.status-badge {
  padding: 0.05rem 0.45rem;
  border-radius: var(--radius-pill);
  font-size: var(--fs-xs);
}
.owned-badge {
  background: var(--info-soft);
  color: var(--info);
}
.equipped-badge {
  background: var(--accent-soft);
  color: var(--accent);
}
.bag-badge {
  background: var(--surface-sunken);
  color: var(--text-2);
}
.pledged-badge {
  background: var(--warn-soft);
  color: var(--warn);
}
.item-action {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.25rem;
}
.item-price {
  color: inherit;
  font-size: var(--fs-xs);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.buy-btn,
.equip-btn,
.sell-btn {
  min-height: 34px;
  padding: 0.25rem 0.7rem;
  font-size: var(--fs-xs);
}
.buy-btn {
  min-height: 42px;
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--accent-soft);
  color: var(--accent);
  border: 0;
  font-weight: bold;
}
.buy-btn:hover:not(:disabled) {
  background: #ffdf53;
  color: #102a40;
}
.item-actions {
  flex: none;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  align-items: flex-end;
}
button:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.empty-inventory {
  padding: 1.6rem 0;
  text-align: center;
  color: var(--text-3);
  font-size: var(--fs-sm);
}
@media (max-width: 560px) {
  .modal-overlay {
    padding: 6px;
  }
  .shop-modal {
    padding: 12px;
    width: 100%;
  }
  .shop-header {
    margin: 0;
  }
  .shop-item,
  .inv-item {
    gap: 6px;
  }
  .inv-item {
    flex-wrap: wrap;
  }
  .buy-btn {
    padding-inline: 10px;
    gap: 4px;
  }
  .item-actions {
    align-items: flex-start;
    flex-direction: row;
    width: 100%;
  }
}
.categories {
  display: flex;
  gap: 5px;
  overflow: auto;
  flex-shrink: 0;
  margin-bottom: 10px;
}
.categories button {
  white-space: nowrap;
  padding: 7px 9px;
  background: none;
  border-radius: 30px;
  color: var(--text-2);
  border: 0;
  min-height: 38px;
  font-size: 13px;
  cursor: pointer;
}
.categories button[aria-pressed="true"] {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: bold;
}
@media (max-width: 480px) {
  .categories {
    gap: 3px;
  }
  .categories button {
    padding: 7px 4px;
    font-size: 12px;
    flex: 1;
  }
}
</style>
