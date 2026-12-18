<template>
  <div class="action-bar" v-if="actions.length > 0" :aria-busy="submitting">
    <div v-if="showPledgePanel" class="pledge-panel">
      <div class="pledge-header">
        <span class="pledge-title">选择要押上牌桌的物品（不限数量）</span>
        <button
          type="button"
          class="pledge-header-btn btn-open-shop"
          @click="emit('open-shop')"
        >
          局内买物
        </button>
        <button
          type="button"
          class="pledge-header-btn btn-pledge-close"
          @click="showPledgePanel = false"
        >
          收起
        </button>
      </div>
      <div v-if="pledgeableItems.length === 0" class="pledge-empty">
        <span>当前没有可抵押的随身物品</span>
        <button
          type="button"
          class="pledge-header-btn btn-open-shop-empty"
          @click="emit('open-shop')"
        >
          去商店现买现押
        </button>
      </div>
      <div v-else class="pledge-items">
        <button
          v-for="item in pledgeableItems"
          :key="item.instanceId"
          type="button"
          class="pledge-item"
          :class="{ selected: selectedItemIds.includes(item.instanceId) }"
          :aria-pressed="selectedItemIds.includes(item.instanceId)"
          @click="togglePledgeItem(item.instanceId)"
        >
          <span class="pledge-icon">{{ item.icon }}</span>
          <span class="pledge-name">{{ item.name }}</span>
          <span class="pledge-where">{{
            item.equipped ? "穿戴中" : "背包中"
          }}</span>
          <span class="pledge-price"
            >¥{{ formatChips(item.purchasePrice) }}</span
          >
        </button>
      </div>
      <p class="pledge-preview">{{ pledgePreview }}</p>
      <button
        type="button"
        class="action-btn btn-confirm-pledge"
        :disabled="submitting || selectedItemIds.length === 0"
        @click="confirmPledge"
      >
        确认押物上桌
      </button>
    </div>

    <p
      v-if="raiseAction && !canConfirmBet"
      class="turn-status raise-hint invalid"
      role="alert"
    >
      请输入 {{ raiseMin }}–{{ raiseMax }} 之间的整数
    </p>
    <p v-else class="turn-status">
      轮到你了<span v-if="toCall !== null"> · 需跟注 {{ toCall }}</span>
      <span v-if="submitting" class="submitting-note">
        · 正在等待服务器确认…</span
      >
    </p>

    <div
      v-if="raiseAction"
      class="raise-panel"
      :class="{ 'is-busy': submitting }"
    >
      <div class="presets">
        <template v-if="isPreflop">
          <button
            v-if="showMinRaise"
            class="action-btn btn-preset"
            :disabled="submitting"
            :class="{ selected: selected === 'minRaise' }"
            @click="selectQuick('minRaise')"
          >
            最小加注 <span>({{ minRaiseCommit }})</span>
          </button>
          <button
            v-if="showTwoPointFiveBb"
            class="action-btn btn-preset"
            :disabled="submitting"
            :class="{ selected: selected === 'twoPointFiveBb' }"
            @click="selectQuick('twoPointFiveBb')"
          >
            2.5BB <span>({{ twoPointFiveBbCommit }})</span>
          </button>
          <button
            v-if="showThreeBb"
            class="action-btn btn-preset"
            :disabled="submitting"
            :class="{ selected: selected === 'threeBb' }"
            @click="selectQuick('threeBb')"
          >
            3BB <span>({{ threeBbCommit }})</span>
          </button>
          <button
            v-if="showFourBb"
            class="action-btn btn-preset"
            :disabled="submitting"
            :class="{ selected: selected === 'fourBb' }"
            @click="selectQuick('fourBb')"
          >
            4BB <span>({{ fourBbCommit }})</span>
          </button>
          <button
            v-if="showMultTwoPointFive"
            class="action-btn btn-preset"
            :disabled="submitting"
            :class="{ selected: selected === 'multTwoPointFive' }"
            @click="selectQuick('multTwoPointFive')"
          >
            2.5倍 <span>({{ multTwoPointFiveCommit }})</span>
          </button>
          <button
            v-if="showMultThree"
            class="action-btn btn-preset"
            :disabled="submitting"
            :class="{ selected: selected === 'multThree' }"
            @click="selectQuick('multThree')"
          >
            3倍 <span>({{ multThreeCommit }})</span>
          </button>
          <button
            v-if="showMultFour"
            class="action-btn btn-preset"
            :disabled="submitting"
            :class="{ selected: selected === 'multFour' }"
            @click="selectQuick('multFour')"
          >
            4倍 <span>({{ multFourCommit }})</span>
          </button>
        </template>
        <template v-else>
          <button
            v-if="showThirdPot"
            class="action-btn btn-preset"
            :disabled="submitting"
            :class="{ selected: selected === 'third' }"
            @click="selectQuick('third')"
          >
            1/3池 <span>({{ thirdCommit }})</span>
          </button>
          <button
            v-if="showHalfPot"
            class="action-btn btn-preset"
            :disabled="submitting"
            :class="{ selected: selected === 'half' }"
            @click="selectQuick('half')"
          >
            1/2池 <span>({{ halfCommit }})</span>
          </button>
          <button
            v-if="showTwoThirdsPot"
            class="action-btn btn-preset"
            :disabled="submitting"
            :class="{ selected: selected === 'twoThirds' }"
            @click="selectQuick('twoThirds')"
          >
            2/3池 <span>({{ twoThirdsCommit }})</span>
          </button>
          <button
            v-if="showPotSize"
            class="action-btn btn-preset"
            :disabled="submitting"
            :class="{ selected: selected === 'pot' }"
            @click="selectQuick('pot')"
          >
            满池 <span>({{ potCommit }})</span>
          </button>
          <button
            v-if="showOverbet"
            class="action-btn btn-preset"
            :disabled="submitting"
            :class="{ selected: selected === 'overbet' }"
            @click="selectQuick('overbet')"
          >
            1.5倍池 <span>({{ overbetCommit }})</span>
          </button>
        </template>
        <button
          v-if="showAllInQuick"
          class="action-btn btn-preset"
          :disabled="submitting"
          :class="{ selected: selected === 'allin' }"
          @click="selectQuick('allin')"
        >
          全下 <span>({{ chips }})</span>
        </button>
      </div>
      <div class="raise-control">
        <input
          type="range"
          class="raise-slider"
          :min="raiseMin"
          :max="raiseMax"
          :step="sliderStep"
          aria-label="下注金额滑块"
          :disabled="submitting"
          :value="sliderValue"
          :style="sliderStyle"
          @input="handleSliderInput"
        />
        <label class="amount-field"
          ><span>本次投入</span>
          <input
            type="number"
            :min="raiseMin"
            :max="raiseMax"
            step="1"
            inputmode="numeric"
            aria-label="下注金额"
            :aria-invalid="!canConfirmBet"
            :disabled="submitting"
            :value="inputValue"
            @input="handleManualInput"
          />
        </label>
        <button
          type="button"
          class="action-btn btn-raise"
          :class="{ 'is-allin': isAllIn }"
          :disabled="submitting || !canConfirmBet"
          :aria-label="confirmAriaLabel"
          @click="confirmBet"
        >
          <template v-if="canConfirmBet">
            <span>{{ confirmVerb }}</span>
            <strong>{{ formatChips(confirmTotal) }}</strong>
          </template>
          <span v-else>金额无效</span>
        </button>
      </div>
    </div>

    <div class="actions">
      <button
        v-if="foldAction"
        type="button"
        class="action-btn btn-fold"
        :disabled="submitting"
        @click="handleAction(foldAction)"
      >
        弃牌
      </button>
      <button
        v-if="callAction"
        type="button"
        class="action-btn btn-call"
        :disabled="submitting"
        @click="handleAction(callAction)"
      >
        <template v-if="callAction.type === 'check'">过牌</template>
        <template v-else
          >跟注 <span class="commit">({{ callAction.amount }})</span></template
        >
      </button>
      <button
        v-if="!raiseAction && allInAction"
        type="button"
        class="action-btn btn-allin"
        :disabled="submitting"
        @click="handleAction(allInAction)"
      >
        全下 <span class="commit">({{ allInAction.amount }})</span>
      </button>
      <button
        type="button"
        class="action-btn btn-pledge"
        :disabled="submitting"
        @click="togglePledgePanel"
      >
        {{
          pledgeableItems.length > 0
            ? `押物 (${pledgeableItems.length})`
            : "押物"
        }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from "vue";
import { getActivePinia } from "pinia";
import type { PokerState } from "../../stores/game";
import { useEconomyStore } from "../../stores/economy";
import { formatChips } from "../../utils/format";
import {
  quickCommit,
  canQuickBet,
  targetCommit,
  bbTarget,
  canTargetBet,
  parseIntegerAmount,
  multiplierCommit,
  canMultiplierBet,
  OVERBET_FRACTION,
} from "../../utils/quickBet";

interface ActionOption {
  type: string;
  amount?: number;
  min?: number;
  max?: number;
}

type QuickFraction = "third" | "half" | "twoThirds" | "pot" | "overbet";
type PreflopQuick =
  | "minRaise"
  | "twoPointFiveBb"
  | "threeBb"
  | "fourBb"
  | "multTwoPointFive"
  | "multThree"
  | "multFour";
type QuickPreset = QuickFraction | PreflopQuick;
type QuickSelection = QuickPreset | "allin" | "manual";

const props = defineProps<{
  actions: ActionOption[];
  pokerState: PokerState | null;
  myUserId: string | null;
}>();
const emit = defineEmits<{
  action: [type: string, amount?: number];
  pledge: [itemInstanceIds: string[]];
  "open-shop": [];
}>();

interface AuthTokenTarget {
  token?: string | null;
}
let economyStore: ReturnType<typeof useEconomyStore> | null = null;
let pinia: ReturnType<typeof getActivePinia> | null = null;
try {
  const active = getActivePinia();
  if (active) {
    pinia = active;
    economyStore = useEconomyStore(active);
  }
} catch {
  economyStore = null;
  pinia = null;
}

const showPledgePanel = ref(false);
const selectedItemIds = ref<string[]>([]);
const pledgeableItems = computed(() =>
  (economyStore?.inventory ?? []).filter((item) => item.status === "owned"),
);

const raiseAmount = ref("");
const selected = ref<QuickSelection>("manual");
const submitting = ref(false);
let submitTimer: ReturnType<typeof setTimeout> | null = null;

const me = computed(
  () =>
    props.pokerState?.players.find((p) => p.userId === props.myUserId) ?? null,
);
const chips = computed(() => me.value?.chips ?? 0);
const playerBet = computed(() => me.value?.bet ?? 0);
const pot = computed(() => props.pokerState?.pot ?? 0);
const bigBlind = computed(() => props.pokerState?.bigBlind ?? 0);
const currentBet = computed(() => props.pokerState?.currentBet ?? 0);
const minRaise = computed(() => props.pokerState?.minRaise ?? 0);

const foldAction = computed(() => props.actions.find((a) => a.type === "fold"));
const callAction = computed(() =>
  props.actions.find((a) => a.type === "call" || a.type === "check"),
);
const raiseAction = computed(() =>
  props.actions.find((a) => a.type === "raise"),
);
const allInAction = computed(() =>
  props.actions.find((a) => a.type === "allin"),
);
const raiseMin = computed(() => raiseAction.value?.min || 0);
const raiseMax = computed(() => raiseAction.value?.max || 0);
const isPreflop = computed(() => props.pokerState?.phase === "preflop");

const selectedItems = computed(() =>
  pledgeableItems.value.filter((item) =>
    selectedItemIds.value.includes(item.instanceId),
  ),
);
const selectedTotal = computed(() =>
  selectedItems.value.reduce((sum, item) => sum + item.purchasePrice, 0),
);
const toCallValue = computed(() =>
  Math.max(0, currentBet.value - playerBet.value),
);
const pledgePreview = computed(() => {
  const count = selectedItems.value.length;
  if (count === 0) return "请至少勾选 1 件物品";
  const total = selectedTotal.value;
  const toCall = toCallValue.value;
  if (total >= toCall && playerBet.value + total > currentBet.value) {
    return `已选 ${count} 件（原价 ¥${formatChips(total)}）· 溢价直接加注到 ${formatChips(playerBet.value + total)}（不找零）`;
  }
  if (total >= toCall) {
    return `已选 ${count} 件（原价 ¥${formatChips(total)}）· 原价跟注`;
  }
  const needChips = Math.min(chips.value, toCall - total);
  if (total + chips.value < toCall) {
    return `已选 ${count} 件（原价 ¥${formatChips(total)}）+ 剩余筹码 ${formatChips(chips.value)} · 触发全下`;
  }
  return `已选 ${count} 件（原价 ¥${formatChips(total)}）+ 自动补筹 ${formatChips(needChips)} 跟注`;
});

function togglePledgeItem(instanceId: string) {
  if (submitting.value) return;
  if (selectedItemIds.value.includes(instanceId)) {
    selectedItemIds.value = selectedItemIds.value.filter(
      (id) => id !== instanceId,
    );
  } else {
    selectedItemIds.value = [...selectedItemIds.value, instanceId];
  }
}

function togglePledgePanel() {
  if (submitting.value) return;
  const opening = !showPledgePanel.value;
  showPledgePanel.value = opening;
  if (!opening) return;
  const auth = (
    pinia as unknown as {
      _s?: Map<string, unknown>;
    } | null
  )?._s?.get("auth") as AuthTokenTarget | undefined;
  let hasToken = !!auth?.token;
  if (!hasToken) {
    try {
      hasToken = !!localStorage.getItem("token");
    } catch {
      hasToken = false;
    }
  }
  if (hasToken && economyStore) {
    void economyStore.fetchMe();
  }
}

function confirmPledge() {
  if (submitting.value || selectedItemIds.value.length === 0) return;
  submitting.value = true;
  const ids = [...selectedItemIds.value];
  emit("pledge", ids);
  showPledgePanel.value = false;
  selectedItemIds.value = [];
  if (submitTimer) clearTimeout(submitTimer);
  submitTimer = setTimeout(() => {
    submitTimer = null;
    submitting.value = false;
  }, 4000);
}

const betContext = computed(() => ({
  pot: pot.value,
  bigBlind: bigBlind.value,
  chips: chips.value,
  playerBet: playerBet.value,
  currentBet: currentBet.value,
  minRaise: minRaise.value,
}));

const thirdCommit = computed(() => quickCommit(betContext.value, 1 / 3));
const halfCommit = computed(() => quickCommit(betContext.value, 1 / 2));
const twoThirdsCommit = computed(() => quickCommit(betContext.value, 2 / 3));
const potCommit = computed(() => quickCommit(betContext.value, 1));
const overbetCommit = computed(() =>
  quickCommit(betContext.value, OVERBET_FRACTION),
);
const showThirdPot = computed(() => canQuickBet(betContext.value, 1 / 3));
const showHalfPot = computed(() => canQuickBet(betContext.value, 1 / 2));
const showTwoThirdsPot = computed(() => canQuickBet(betContext.value, 2 / 3));
const showPotSize = computed(() => canQuickBet(betContext.value, 1));
const showOverbet = computed(() =>
  canQuickBet(betContext.value, OVERBET_FRACTION),
);
const minRaiseTarget = computed(() => currentBet.value + minRaise.value);
const minRaiseCommit = computed(() =>
  targetCommit(betContext.value, minRaiseTarget.value),
);
const twoPointFiveBbTarget = computed(() => bbTarget(bigBlind.value, 2.5));
const threeBbTarget = computed(() => bbTarget(bigBlind.value, 3));
const fourBbTarget = computed(() => bbTarget(bigBlind.value, 4));
const twoPointFiveBbCommit = computed(() =>
  targetCommit(betContext.value, twoPointFiveBbTarget.value),
);
const threeBbCommit = computed(() =>
  targetCommit(betContext.value, threeBbTarget.value),
);
const fourBbCommit = computed(() =>
  targetCommit(betContext.value, fourBbTarget.value),
);
// Facing a preflop raise, absolute BB targets fall below the min re-raise and
// hide; multiplier tiers of the current bet stay usable (aligned with the AI
// sizing ladder in server/src/ai/sizing.ts).
const facingPreflopRaise = computed(
  () => isPreflop.value && currentBet.value > bigBlind.value,
);
const multTwoPointFiveCommit = computed(() =>
  multiplierCommit(betContext.value, 2.5),
);
const multThreeCommit = computed(() => multiplierCommit(betContext.value, 3));
const multFourCommit = computed(() => multiplierCommit(betContext.value, 4));
const showMinRaise = computed(
  () =>
    !!raiseAction.value && canTargetBet(betContext.value, minRaiseTarget.value),
);
const showTwoPointFiveBb = computed(
  () =>
    !!raiseAction.value &&
    !facingPreflopRaise.value &&
    canTargetBet(betContext.value, twoPointFiveBbTarget.value),
);
const showThreeBb = computed(
  () =>
    !!raiseAction.value &&
    !facingPreflopRaise.value &&
    canTargetBet(betContext.value, threeBbTarget.value),
);
const showFourBb = computed(
  () =>
    !!raiseAction.value &&
    !facingPreflopRaise.value &&
    canTargetBet(betContext.value, fourBbTarget.value),
);
const showMultTwoPointFive = computed(
  () =>
    !!raiseAction.value &&
    facingPreflopRaise.value &&
    canMultiplierBet(betContext.value, 2.5),
);
const showMultThree = computed(
  () =>
    !!raiseAction.value &&
    facingPreflopRaise.value &&
    canMultiplierBet(betContext.value, 3),
);
const showMultFour = computed(
  () =>
    !!raiseAction.value &&
    facingPreflopRaise.value &&
    canMultiplierBet(betContext.value, 4),
);
const showAllInQuick = computed(
  () => !!raiseAction.value && !!allInAction.value && chips.value > 0,
);

function presetCommit(kind: QuickPreset): number {
  switch (kind) {
    case "third":
      return thirdCommit.value;
    case "half":
      return halfCommit.value;
    case "twoThirds":
      return twoThirdsCommit.value;
    case "pot":
      return potCommit.value;
    case "overbet":
      return overbetCommit.value;
    case "minRaise":
      return minRaiseCommit.value;
    case "twoPointFiveBb":
      return twoPointFiveBbCommit.value;
    case "threeBb":
      return threeBbCommit.value;
    case "fourBb":
      return fourBbCommit.value;
    case "multTwoPointFive":
      return multTwoPointFiveCommit.value;
    case "multThree":
      return multThreeCommit.value;
    case "multFour":
      return multFourCommit.value;
  }
}

// 加注选项常驻显示；新一轮行动开始时把金额重置为最小合法加注。
watch(
  [raiseAction, raiseMin],
  ([action]) => {
    if (!action) {
      raiseAmount.value = "";
      selected.value = "manual";
      return;
    }
    raiseAmount.value = String(raiseMin.value);
    selected.value = "manual";
  },
  { immediate: true },
);

const selectedAmount = computed<number | null>(() => {
  if (selected.value === "allin") return chips.value;
  if (selected.value === "manual") return parseIntegerAmount(raiseAmount.value);
  return presetCommit(selected.value);
});

const inputValue = computed(() => {
  if (selected.value === "manual") return raiseAmount.value;
  const amount = selectedAmount.value;
  return amount === null ? "" : String(amount);
});

const toCall = computed(() =>
  callAction.value?.type === "call" && callAction.value.amount != null
    ? callAction.value.amount
    : null,
);

// 本次投入（追加额）与加注后的本街总额，帮助玩家区分“投多少”和“加到多少”。
const targetTotal = computed(() =>
  selected.value === "allin"
    ? playerBet.value + chips.value
    : playerBet.value + (selectedAmount.value ?? 0),
);
// 输入框和快捷档都是本次投入，只有「加注到」显示本街累计值。
const isAllIn = computed(
  () =>
    !!allInAction.value &&
    selectedAmount.value === chips.value &&
    chips.value > 0,
);
const isRaise = computed(() => !isAllIn.value && currentBet.value > 0);
const confirmVerb = computed(() =>
  isAllIn.value ? "全下" : isRaise.value ? "加注到" : "下注",
);
const confirmTotal = computed(() =>
  isRaise.value ? targetTotal.value : (selectedAmount.value ?? 0),
);
const confirmAriaLabel = computed(() =>
  canConfirmBet.value
    ? `${confirmVerb.value} ${confirmTotal.value}，本次投入 ${selectedAmount.value}`
    : "金额无效",
);

const sliderStep = computed(() =>
  bigBlind.value >= 100 ? Math.max(1, Math.floor(bigBlind.value / 2)) : 1,
);

const sliderValue = computed(() => {
  const amount = selectedAmount.value ?? raiseMin.value;
  return Math.min(Math.max(amount, raiseMin.value), raiseMax.value);
});

const sliderPercent = computed(() => {
  const range = raiseMax.value - raiseMin.value;
  if (range <= 0) return 0;
  return ((sliderValue.value - raiseMin.value) / range) * 100;
});

const sliderStyle = computed(() => ({
  background: `linear-gradient(to right, var(--accent) ${sliderPercent.value}%, var(--surface-sunken) ${sliderPercent.value}%)`,
}));

function handleSliderInput(event: Event) {
  if (submitting.value) return;
  const target = event.target as HTMLInputElement;
  raiseAmount.value = target.value;
  selected.value = "manual";
}

const canConfirmBet = computed(() => {
  if (selected.value === "allin") {
    return !!allInAction.value && chips.value > 0;
  }
  const amount = selectedAmount.value;
  return (
    !!raiseAction.value &&
    amount !== null &&
    amount >= raiseMin.value &&
    amount <= raiseMax.value
  );
});

function selectQuick(kind: Exclude<QuickSelection, "manual">) {
  if (submitting.value) return;
  selected.value = kind;
  if (kind === "allin") {
    raiseAmount.value = String(chips.value);
  } else {
    raiseAmount.value = String(presetCommit(kind));
  }
}

function handleManualInput(event: Event) {
  if (submitting.value) return;
  const target = event.target as HTMLInputElement;
  raiseAmount.value = target.value;
  selected.value = "manual";
}

function resetSubmitting() {
  submitting.value = false;
  if (submitTimer) {
    clearTimeout(submitTimer);
    submitTimer = null;
  }
}

// 一次行动机会只允许提交一次；新快照到达（actions 更新）后解除。
function commitAction(type: string, amount?: number) {
  if (submitting.value) return;
  submitting.value = true;
  emit("action", type, amount);
  if (submitTimer) clearTimeout(submitTimer);
  submitTimer = setTimeout(() => {
    submitTimer = null;
    submitting.value = false;
  }, 4000);
}

function confirmBet() {
  if (submitting.value || !canConfirmBet.value) return;
  if (isAllIn.value) {
    commitAction("allin", chips.value);
  } else {
    const amount = selectedAmount.value;
    if (amount === null) return;
    commitAction("raise", amount);
  }
}

function handleAction(action: ActionOption) {
  if (submitting.value) return;
  commitAction(action.type, action.amount);
}

watch(
  () => props.actions,
  () => {
    resetSubmitting();
    selectedItemIds.value = [];
  },
);
watch(showPledgePanel, (open) => {
  if (!open) selectedItemIds.value = [];
});

onUnmounted(() => {
  if (submitTimer) clearTimeout(submitTimer);
});
</script>

<style scoped>
.action-bar {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: var(--z-actionbar);
  background: var(--surface-glass);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border-top: 1px solid var(--border);
  box-shadow: 0 -6px 24px rgba(30, 28, 24, 0.06);
  padding: 0.75rem 1rem;
  padding-bottom: calc(0.75rem + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}
.turn-status {
  margin: 0;
  text-align: center;
  font-size: var(--fs-sm);
  color: var(--text-2);
}
.submitting-note {
  color: var(--accent);
  font-size: var(--fs-xs);
}
.raise-panel {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  width: 100%;
  max-width: 640px;
  margin: 0 auto;
}
.raise-panel.is-busy {
  opacity: 0.65;
  pointer-events: none;
}
.presets {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  justify-content: center;
}
.presets .action-btn {
  padding: 0.3rem 0.8rem;
  min-height: 34px;
  font-size: var(--fs-xs);
  font-weight: 500;
  border-radius: var(--radius-pill);
  background: var(--surface-2);
  color: var(--text-2);
  border: 1px solid var(--border-strong);
  box-shadow: none;
  white-space: nowrap;
}
.presets .action-btn:hover:not(:disabled) {
  transform: none;
  box-shadow: none;
  background: var(--bg-1);
  color: var(--text);
}
.presets .action-btn.selected {
  background: var(--btn-solid);
  border-color: var(--btn-solid);
  color: var(--on-solid);
}
.raise-control {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  justify-content: center;
}
.raise-slider {
  flex: 1 1 auto;
  min-width: 0;
  width: 0;
}
.raise-slider::-moz-range-progress {
  height: 4px;
  border-radius: var(--radius-pill);
  background: var(--accent);
}
.amount-field,
.raise-control .btn-raise {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  min-height: 46px;
  border-radius: 12px;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
  gap: 2px;
  padding: 3px;
}
.amount-field {
  width: clamp(80px, 22vw, 110px);
  background: var(--surface-2);
  border: 1px solid var(--border-strong);
  color: var(--text-2);
  font-size: 11px;
}
.amount-field:focus-within {
  border-color: var(--accent);
}
.amount-field input[type="number"] {
  appearance: textfield;
  background: transparent;
  border: none;
  box-shadow: none;
  padding: 0;
  text-align: center;
  font-size: 16px;
  font-weight: 650;
  color: var(--text);
  width: 100%;
  min-height: 0;
  line-height: 1.15;
}
.amount-field input::-webkit-inner-spin-button {
  appearance: none;
}
.raise-control .btn-raise {
  flex: 0 0 clamp(102px, 31vw, 152px);
  font-size: 13px;
  font-weight: 650;
  overflow-wrap: anywhere;
}
.btn-raise strong {
  font-size: 16px;
}
.raise-hint {
  margin: -0.15rem 0 0;
  text-align: center;
  font-size: var(--fs-xs);
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}
.raise-hint.invalid {
  color: var(--danger);
}
.actions {
  display: flex;
  gap: 0.55rem;
  justify-content: center;
  width: 100%;
  max-width: 640px;
  margin: 0 auto;
}
.action-btn {
  flex: 1 1 0;
  min-width: 0;
  padding: 0.7rem 1rem;
  border: none;
  border-radius: var(--radius-md);
  font-size: var(--fs-md);
  font-weight: 500;
  cursor: pointer;
  min-height: 44px;
  color: var(--text);
  box-shadow: var(--shadow-sm);
  transition:
    transform var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out),
    background var(--dur-fast) var(--ease-out);
}
.action-btn:hover:not(:disabled) {
  transform: translateY(-1px);
  box-shadow: var(--shadow-md);
}
.action-btn:active:not(:disabled) {
  transform: translateY(0) scale(0.97);
}
.action-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn-fold,
.btn-call {
  background: var(--surface-2);
  color: var(--text);
  border: 1px solid var(--border-strong);
}
.btn-fold:hover:not(:disabled),
.btn-call:hover:not(:disabled) {
  background: var(--bg-1);
}
.btn-raise,
.btn-allin {
  background: var(--btn-solid);
  color: var(--on-solid);
}
.btn-raise:hover:not(:disabled),
.btn-allin:hover:not(:disabled) {
  background: var(--btn-solid-hover);
}
.btn-pledge {
  background: var(--accent-soft);
  color: var(--accent);
  border: 1px solid var(--border-strong);
}
.btn-pledge:hover:not(:disabled) {
  background: var(--bg-1);
}
.pledge-panel {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  width: 100%;
  max-width: 640px;
  margin: 0 auto;
  padding: 0.55rem 0.65rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-2);
}
.pledge-header {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  flex-wrap: wrap;
}
.pledge-title {
  flex: 1 1 auto;
  font-size: var(--fs-sm);
  color: var(--text);
  font-weight: 500;
}
.pledge-header-btn {
  padding: 0.25rem 0.6rem;
  min-height: 30px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--text-2);
  font-size: var(--fs-xs);
  cursor: pointer;
}
.pledge-header-btn:hover {
  color: var(--text);
  background: var(--bg-1);
}
.pledge-empty {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
  font-size: var(--fs-xs);
  color: var(--text-3);
}
.pledge-items {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  max-height: 140px;
  overflow-y: auto;
}
.pledge-item {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.3rem 0.5rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface);
  color: var(--text-2);
  font-size: var(--fs-xs);
  cursor: pointer;
}
.pledge-item.selected {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--text);
}
.pledge-where {
  color: var(--text-3);
}
.pledge-price {
  font-variant-numeric: tabular-nums;
}
.pledge-preview {
  margin: 0;
  font-size: var(--fs-xs);
  color: var(--text-2);
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.btn-confirm-pledge {
  background: var(--btn-solid);
  color: var(--on-solid);
  padding: 0.55rem 1rem;
  min-height: 40px;
  border-radius: var(--radius-md);
  font-size: var(--fs-sm);
  font-weight: 500;
  cursor: pointer;
}

@media (max-width: 768px) {
  /* 加注快捷档单行横向滚动，避免多行堆叠挤占牌桌高度。 */
  .presets {
    display: flex;
    flex-wrap: nowrap;
    justify-content: flex-start;
    overflow-x: auto;
    gap: 0.35rem;
    padding: 2px 2px 4px;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }
  .presets::-webkit-scrollbar {
    display: none;
  }
  .presets .action-btn {
    flex: 0 0 auto;
    min-height: 38px;
    padding: 0.25rem 0.7rem;
    white-space: nowrap;
  }
  .raise-slider {
    min-height: 32px;
  }
}

@media (max-width: 480px) {
  .action-bar {
    gap: 0.35rem;
    padding: 0.5rem 0.6rem;
    padding-bottom: calc(0.5rem + env(safe-area-inset-bottom));
  }
  .turn-status {
    font-size: var(--fs-xs);
  }
  .raise-hint {
    font-size: 0.625rem;
  }
  .raise-control {
    flex-wrap: nowrap;
    gap: 0.5rem;
  }
  .raise-slider {
    flex-basis: auto;
  }
  .actions {
    gap: 0.5rem;
  }
  .actions .action-btn {
    padding: 0.5rem 0.3rem;
    min-height: 44px;
    white-space: nowrap;
  }
}
</style>
