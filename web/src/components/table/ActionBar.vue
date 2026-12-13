<template>
  <div class="action-bar" v-if="actions.length > 0">
    <p class="turn-status">
      轮到你了<span v-if="toCall !== null"> · 需跟注 {{ toCall }}</span>
    </p>

    <div v-if="raiseAction" class="raise-panel">
      <div class="presets">
        <template v-if="isPreflop">
          <button
            v-if="showMinRaise"
            class="action-btn btn-preset"
            :class="{ selected: selected === 'minRaise' }"
            @click="selectQuick('minRaise')"
          >
            最小加注 ({{ minRaiseCommit }})
          </button>
          <button
            v-if="showTwoPointFiveBb"
            class="action-btn btn-preset"
            :class="{ selected: selected === 'twoPointFiveBb' }"
            @click="selectQuick('twoPointFiveBb')"
          >
            2.5BB ({{ twoPointFiveBbCommit }})
          </button>
          <button
            v-if="showThreeBb"
            class="action-btn btn-preset"
            :class="{ selected: selected === 'threeBb' }"
            @click="selectQuick('threeBb')"
          >
            3BB ({{ threeBbCommit }})
          </button>
          <button
            v-if="showFourBb"
            class="action-btn btn-preset"
            :class="{ selected: selected === 'fourBb' }"
            @click="selectQuick('fourBb')"
          >
            4BB ({{ fourBbCommit }})
          </button>
          <button
            v-if="showMultTwoPointFive"
            class="action-btn btn-preset"
            :class="{ selected: selected === 'multTwoPointFive' }"
            @click="selectQuick('multTwoPointFive')"
          >
            2.5倍 ({{ multTwoPointFiveCommit }})
          </button>
          <button
            v-if="showMultThree"
            class="action-btn btn-preset"
            :class="{ selected: selected === 'multThree' }"
            @click="selectQuick('multThree')"
          >
            3倍 ({{ multThreeCommit }})
          </button>
          <button
            v-if="showMultFour"
            class="action-btn btn-preset"
            :class="{ selected: selected === 'multFour' }"
            @click="selectQuick('multFour')"
          >
            4倍 ({{ multFourCommit }})
          </button>
        </template>
        <template v-else>
          <button
            v-if="showThirdPot"
            class="action-btn btn-preset"
            :class="{ selected: selected === 'third' }"
            @click="selectQuick('third')"
          >
            1/3池 ({{ thirdCommit }})
          </button>
          <button
            v-if="showHalfPot"
            class="action-btn btn-preset"
            :class="{ selected: selected === 'half' }"
            @click="selectQuick('half')"
          >
            1/2池 ({{ halfCommit }})
          </button>
          <button
            v-if="showTwoThirdsPot"
            class="action-btn btn-preset"
            :class="{ selected: selected === 'twoThirds' }"
            @click="selectQuick('twoThirds')"
          >
            2/3池 ({{ twoThirdsCommit }})
          </button>
          <button
            v-if="showPotSize"
            class="action-btn btn-preset"
            :class="{ selected: selected === 'pot' }"
            @click="selectQuick('pot')"
          >
            满池 ({{ potCommit }})
          </button>
          <button
            v-if="showOverbet"
            class="action-btn btn-preset"
            :class="{ selected: selected === 'overbet' }"
            @click="selectQuick('overbet')"
          >
            1.5倍池 ({{ overbetCommit }})
          </button>
        </template>
        <button
          v-if="showAllInQuick"
          class="action-btn btn-preset"
          :class="{ selected: selected === 'allin' }"
          @click="selectQuick('allin')"
        >
          全下 ({{ chips }})
        </button>
      </div>
      <div class="raise-control">
        <input
          type="range"
          class="raise-slider"
          :min="raiseMin"
          :max="raiseMax"
          step="1"
          aria-label="下注金额滑块"
          :value="sliderValue"
          :style="sliderStyle"
          @input="handleSliderInput"
        />
        <input
          type="number"
          :min="raiseMin"
          :max="raiseMax"
          step="1"
          inputmode="numeric"
          aria-label="下注金额"
          :value="inputValue"
          @input="handleManualInput"
        />
      </div>
    </div>

    <div class="actions">
      <button
        v-if="foldAction"
        class="action-btn btn-fold"
        @click="handleAction(foldAction)"
      >
        弃牌
      </button>
      <button
        v-if="callAction"
        class="action-btn btn-call"
        @click="handleAction(callAction)"
      >
        {{
          callAction.type === "check" ? "过牌" : `跟注 (${callAction.amount})`
        }}
      </button>
      <button
        v-if="raiseAction"
        class="action-btn btn-raise"
        :disabled="!canConfirmBet"
        @click="confirmBet"
      >
        {{
          selected === "allin"
            ? `全下 (${chips})`
            : `加注 (${confirmAmountLabel})`
        }}
      </button>
      <button
        v-if="!raiseAction && allInAction"
        class="action-btn btn-allin"
        @click="handleAction(allInAction)"
      >
        全下 ({{ allInAction.amount }})
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import type { PokerState } from "../../stores/game";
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
const emit = defineEmits<{ action: [type: string, amount?: number] }>();

const raiseAmount = ref("");
const selected = ref<QuickSelection>("manual");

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
  const target = event.target as HTMLInputElement;
  raiseAmount.value = target.value;
  selected.value = "manual";
}

const confirmAmountLabel = computed(() => inputValue.value || "—");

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
  selected.value = kind;
  if (kind === "allin") {
    raiseAmount.value = String(chips.value);
  } else {
    raiseAmount.value = String(presetCommit(kind));
  }
}

function handleManualInput(event: Event) {
  const target = event.target as HTMLInputElement;
  raiseAmount.value = target.value;
  selected.value = "manual";
}

function confirmBet() {
  if (!canConfirmBet.value) return;
  if (selected.value === "allin") {
    emit("action", "allin", chips.value);
  } else {
    const amount = selectedAmount.value;
    if (amount === null) return;
    emit("action", "raise", amount);
  }
}

function handleAction(action: ActionOption) {
  emit("action", action.type, action.amount);
}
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
.raise-panel {
  display: flex;
  flex-direction: column;
  gap: 0.55rem;
  width: 100%;
  max-width: 640px;
  margin: 0 auto;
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
  min-width: 80px;
}
.raise-slider::-moz-range-progress {
  height: 4px;
  border-radius: var(--radius-pill);
  background: var(--accent);
}
.raise-control input[type="number"] {
  width: 110px;
  flex-shrink: 0;
  min-height: 44px;
  padding: 0.55rem 0.7rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface-2);
  color: var(--text);
  text-align: center;
  font-size: var(--fs-md);
  transition:
    border-color var(--dur-fast) var(--ease-out),
    box-shadow var(--dur-fast) var(--ease-out);
}
.raise-control input[type="number"]:focus {
  outline: none;
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-ring);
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

@media (max-width: 480px) {
  .action-bar {
    gap: 0.4rem;
    padding: 0.55rem 0.6rem;
    padding-bottom: calc(0.55rem + env(safe-area-inset-bottom));
  }
  .turn-status {
    font-size: var(--fs-xs);
  }
  /* 短标签按钮按内容密度排 4 列，预设有 8 个时也最多占两行。 */
  .presets {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.3rem;
  }
  .presets .action-btn {
    padding: 0.2rem 0.25rem;
    min-height: 32px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .raise-control {
    flex-wrap: nowrap;
    gap: 0.5rem;
  }
  .raise-slider {
    flex-basis: auto;
  }
  .raise-control input[type="number"] {
    width: 92px;
    flex: 0 0 auto;
    min-height: 40px;
    padding: 0.3rem 0.4rem;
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
