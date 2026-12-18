<template>
  <section class="fitting" aria-label="牌桌形象预览">
    <header>
      <div>
        <small>♠　{{ hero.username }}</small>
        <h2>我的装扮</h2>
        <small v-if="economy.summary"
          >流动筹码 {{ formatChips(economy.summary.points) }}</small
        >
      </div>
      <button type="button" @click="emit('close')">返回牌桌</button>
    </header>
    <nav aria-label="选择装扮部位" :inert="busy">
      <button
        v-for="(label, key) in labels"
        :key="key"
        type="button"
        :aria-pressed="slot === key"
        @click="slot = key"
      >
        {{ label }}
      </button>
    </nav>
    <div class="options" :inert="busy">
      <button type="button" :aria-pressed="!current" @click="choose()">
        默认
      </button>
      <button
        v-for="item in candidates"
        :key="item.id"
        type="button"
        :aria-pressed="current?.itemId === item.id"
        @click="choose(item)"
      >
        <span>{{ item.name }}</span
        ><small>{{
          owned(item.id)?.equipped
            ? "已穿戴"
            : owned(item.id)
              ? "已拥有"
              : formatChips(item.price) + " 筹码"
        }}</small>
      </button>
    </div>
    <p v-if="!candidates.length">
      {{ economy.loading ? "正在读取装扮…" : "暂时没有可预览的装扮" }}
    </p>
    <footer>
      <p v-if="notice || economy.error" role="status">
        {{ notice || economy.error }}
      </p>
      <p v-else-if="confirming">
        将花费 {{ formatChips(current?.price ?? 0) }} 流动筹码购买「{{
          current?.name
        }}」并穿戴
      </p>
      <button type="button" :disabled="busy" @click="reset">
        {{ confirming ? "取消" : "恢复穿戴" }}
      </button>
      <button
        v-if="current || equipped"
        type="button"
        class="apply-outfit"
        :disabled="busy || !loaded || !!selectedOwned?.equipped || insufficient"
        @click="apply"
      >
        {{
          busy
            ? "处理中…"
            : !current
              ? "卸下"
              : selectedOwned?.equipped
                ? "已穿戴"
                : selectedOwned
                  ? "穿戴"
                  : insufficient
                    ? "筹码不足"
                    : confirming
                      ? "确认购买并穿戴"
                      : "购买并穿戴 · " + formatChips(current.price)
        }}
      </button>
    </footer>
  </section>
</template>
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  useEconomyStore,
  type ItemSlot,
  type EquippedItemView,
  type CatalogItem,
} from "../../../stores/economy";
import { formatChips } from "../../../utils/format";
import type { Table3DSeat } from "../../../table3d/types";
const props = defineProps<{ hero: Table3DSeat }>();
const emit = defineEmits<{ close: []; change: [seat: Table3DSeat] }>();
const economy = useEconomyStore();
const labels = {
  headwear: "帽子",
  eyewear: "眼镜",
  outerwear: "外套",
  wrist: "腕表",
  card_guard: "压牌器",
} as const;
const slot = ref<ItemSlot>("headwear");
const changes = ref<Partial<Record<ItemSlot, EquippedItemView | null>>>({});
const candidates = computed(() =>
  economy.catalog.filter((item) => item.slot === slot.value),
);
// undefined 沿用当前穿戴，null 表示预览该部位的默认造型。
const equipment = computed(() => [
  ...(props.hero.equippedItems ?? []).filter(
    (i) => changes.value[i.slot] === undefined,
  ),
  ...Object.values(changes.value).filter((v): v is EquippedItemView => !!v),
]);
const current = computed(() =>
  equipment.value.find((i) => i.slot === slot.value),
);
function choose(item?: CatalogItem) {
  changes.value[slot.value] = item
    ? { ...item, instanceId: "preview-" + item.id, itemId: item.id }
    : null;
}
watch(
  () => [equipment.value, props.hero],
  () =>
    emit("change", {
      ...props.hero,
      isBroke: false,
      equippedItems: equipment.value,
    }),
  { immediate: true },
);
const confirming = ref(false);
const pending = ref(false);
const loaded = ref(false);
const notice = ref("");
const busy = computed(() => pending.value || economy.busy || economy.loading);
const equipped = computed(() =>
  economy.inventory.find(
    (i) => i.slot === slot.value && i.equipped && i.status === "owned",
  ),
);
function owned(id: string) {
  return (
    economy.inventory.find(
      (i) => i.itemId === id && i.status === "owned" && i.equipped,
    ) ?? economy.inventory.find((i) => i.itemId === id && i.status === "owned")
  );
}
const selectedOwned = computed(
  () => current.value && owned(current.value.itemId),
);
const insufficient = computed(
  () =>
    !selectedOwned.value &&
    (economy.summary?.points ?? 0) < (current.value?.price ?? 0),
);
watch([slot, () => current.value?.itemId, () => current.value?.price], () => {
  confirming.value = false;
  notice.value = "";
});
function reset() {
  confirming.value = false;
  changes.value = {};
  notice.value = "";
}
// 购买后只穿戴本次新增的实例。若穿戴失败，保留已购买状态，避免重试扣两次。
async function apply() {
  if (busy.value || !loaded.value || (insufficient.value && !!current.value))
    return;
  const item = current.value;
  let instance = selectedOwned.value;
  if (item && !instance && !confirming.value) {
    confirming.value = true;
    return;
  }
  pending.value = true;
  notice.value = "";
  confirming.value = false;
  try {
    if (!item) {
      if (
        equipped.value &&
        (await economy.equipItem(equipped.value.instanceId, false))
      )
        notice.value = "已卸下";
      return;
    }
    if (!instance) {
      const before = new Set(economy.inventory.map((i) => i.instanceId));
      if (!(await economy.buyItem(item.itemId))) return;
      instance = economy.inventory.find(
        (i) =>
          i.itemId === item.itemId &&
          !before.has(i.instanceId) &&
          i.status === "owned",
      );
      if (!instance) {
        loaded.value = false;
        notice.value = "购买成功，请重新进入装扮查看";
        return;
      }
    }
    if (
      !instance.equipped &&
      !(await economy.equipItem(instance.instanceId, true))
    ) {
      notice.value = "物品已拥有，穿戴未成功，请重试穿戴";
      return;
    }
    notice.value = "已穿戴 " + item.name;
  } finally {
    pending.value = false;
  }
}
async function load() {
  await economy.fetchMe();
  loaded.value = !economy.error && !!economy.summary;
  if (!economy.catalog.length) await economy.fetchCatalog();
}
void load();
</script>
<style scoped>
.fitting {
  display: flex;
  flex-direction: column;
  gap: 16px;
  position: absolute;
  right: 4%;
  top: 50%;
  transform: translateY(-50%);
  width: 36%;
  max-height: 94%;
  overflow: auto;
  padding: clamp(14px, 2.3vw, 36px);
  z-index: 32;
  color: #fff6e8;
  background: var(--desk-panel, #152334f5);
  border: 1px solid #fff3;
  border-radius: 18px;
  box-shadow: 0 18px 48px #0b0a2344;
}
header,
nav,
footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
h2,
p {
  margin: 0;
}
h2 {
  font-size: clamp(20px, 2.1vw, 32px);
}
small {
  color: var(--desk-gold, #ffcf74);
}
button {
  background: #26374a;
  border: 1px solid #ffffff28;
  color: #fff6e8;
  cursor: pointer;
  border-radius: 10px;
  min-height: 42px;
  padding: 6px 12px;
  font-size: 13px;
}
button:hover {
  border-color: #ffcf74;
}
button[aria-pressed="true"] {
  background: #ffcf74;
  color: #211b2c;
}
button[aria-pressed="true"] small {
  color: inherit;
}
nav button {
  flex: 1;
  white-space: nowrap;
  padding-inline: 5px;
}
.options {
  display: grid;
  flex: 1 1 auto;
  min-height: 52px;
  overflow-y: auto;
  gap: 8px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.options button {
  min-height: 72px;
  display: grid;
  align-content: center;
  gap: 3px;
}
p {
  font-size: 12px;
  color: #d5cedf;
}
footer {
  background: #152334;
  padding: 6px 0;
}
footer p {
  width: 100%;
}
.apply-outfit {
  background: #ffcf74;
  color: #281929;
  font-weight: 700;
  flex: 1;
}
button:disabled {
  opacity: 0.67;
  cursor: default;
}
@media (max-width: 740px) and (orientation: portrait) {
  .fitting {
    inset: auto 3% 2%;
    width: auto;
    max-height: max(45%, min(265px, 54%));
    transform: none;
  }
}
@media (max-width: 960px), (max-height: 560px) {
  .fitting {
    padding: 10px;
    gap: 8px;
    border-radius: 16px;
  }
  .options button {
    min-height: 46px;
  }
  button {
    font-size: 12px;
    min-height: 36px;
    padding: 3px 6px;
  }
}
</style>
