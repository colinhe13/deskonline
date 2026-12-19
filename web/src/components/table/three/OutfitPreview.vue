<template>
  <section class="fitting" aria-label="角色形象预览">
    <header>
      <div>
        <h2><GameIcon name="wardrobe" />我的形象</h2>
        <small v-if="economy.summary && !basic"
          >流动筹码 {{ formatChips(economy.summary.points) }}</small
        >
      </div>
      <button type="button" @click="emit('close')">
        {{ closeLabel ?? "返回牌桌" }}
      </button>
    </header>
    <nav class="tabs" aria-label="形象分类" :inert="busy">
      <button type="button" :aria-pressed="basic" @click="basic = true">
        基础形象
      </button>
      <button type="button" :aria-pressed="!basic" @click="basic = false">
        衣着与配饰
      </button>
    </nav>
    <template v-if="basic">
      <div
        v-for="(group, key) in traits"
        :key="key"
        class="trait"
        role="group"
        :aria-label="group.name"
        :inert="busy"
      >
        <span>{{ group.name }}</span>
        <button
          v-for="(label, value) in group.options"
          type="button"
          :key="value"
          :aria-pressed="draft[key] === value"
          @click="
            draft = { ...draft, [key]: value };
            notice = '';
          "
        >
          {{ label }}
        </button>
      </div>
      <div
        class="trait swatches"
        aria-label="衣服颜色"
        role="group"
        :inert="busy"
      >
        <span>衣色</span>
        <button
          v-for="(color, key) in SHIRTS"
          :key="key"
          type="button"
          :aria-label="color.label"
          :title="color.label"
          :aria-pressed="draft.shirt === key"
          @click="
            draft = { ...draft, shirt: key };
            notice = '';
          "
        >
          <i :style="{ backgroundColor: color.top }" aria-hidden="true">{{
            draft.shirt === key ? "✓" : ""
          }}</i>
        </button>
      </div>
      <footer>
        <p v-if="!notice && !economy.error && hasCoat">
          这里预览短袖，外套仍会保留
        </p>
        <p v-if="notice || economy.error" role="status">
          {{ notice || economy.error }}
        </p>
        <button
          type="button"
          :disabled="busy || !dirty"
          @click="
            draft = { ...saved };
            notice = '';
          "
        >
          还原
        </button>
        <button
          type="button"
          class="apply-outfit"
          :disabled="busy || !dirty || !loaded"
          @click="save"
        >
          {{
            busy
              ? economy.loading
                ? "加载中…"
                : "保存中…"
              : dirty
                ? "保存形象"
                : "已保存"
          }}
        </button>
      </footer>
    </template>
    <template v-else>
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
      <div v-if="!confirming" :key="slot" class="options" :inert="busy">
        <button type="button" :aria-pressed="!current" @click="choose()">
          {{ slot === "outerwear" ? "素色短袖" : "不" + verb }}
        </button>
        <button
          v-for="item in candidates"
          :key="item.id"
          type="button"
          :aria-pressed="current?.itemId === item.id"
          class="item-option"
          @click="choose(item)"
        >
          <ItemIcon :item-id="item.id" :fallback="item.icon" />
          <span>{{ item.name }}</span
          ><small>{{
            owned(item.id)?.equipped
              ? "已" + verb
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
        <p v-else-if="confirming" class="checkout">
          将花费 {{ formatChips(current?.price ?? 0) }} 流动筹码购买「{{
            current?.name
          }}」并{{ verb }}
        </p>
        <button type="button" :disabled="busy" @click="reset">
          {{ confirming ? "取消" : "恢复穿戴" }}
        </button>
        <button
          v-if="current || equipped"
          type="button"
          class="apply-outfit"
          :disabled="
            busy || !loaded || !!selectedOwned?.equipped || insufficient
          "
          @click="apply"
        >
          {{
            busy
              ? "处理中…"
              : !current
                ? "卸下"
                : selectedOwned?.equipped
                  ? "已" + verb
                  : selectedOwned
                    ? verb
                    : insufficient
                      ? "筹码不足"
                      : confirming
                        ? "确认购买并" + verb
                        : "购买并" + verb + " · " + formatChips(current.price)
          }}
        </button>
      </footer>
    </template>
  </section>
</template>
<script setup lang="ts">
import GameIcon from "../../common/GameIcon.vue";
import ItemIcon from "../../economy/ItemIcon.vue";
import { computed, ref, watch } from "vue";
import {
  useEconomyStore,
  DEFAULT_AVATAR,
  SHIRTS,
  type Avatar,
  type ItemSlot,
  type EquippedItemView,
  type CatalogItem,
} from "../../../stores/economy";
import { formatChips } from "../../../utils/format";
import type { Table3DSeat } from "../../../table3d/types";
const props = defineProps<{ hero: Table3DSeat; closeLabel?: string }>();
const emit = defineEmits<{
  close: [];
  change: [seat: Table3DSeat, focus?: ItemSlot];
}>();
const economy = useEconomyStore();
const basic = ref(true);
const traits = {
  gender: {
    name: "性别",
    options: { male: "男", female: "女" },
  },
  hair: {
    name: "发型",
    options: { short: "一", curls: "二", buns: "三" },
  },
  face: {
    name: "脸型",
    options: { round: "一", oval: "二", square: "三" },
  },
} as const;
const saved = ref<Avatar>({ ...(props.hero.avatar ?? DEFAULT_AVATAR) });
const draft = ref<Avatar>({ ...saved.value });
const dirty = computed(() =>
  Object.keys(DEFAULT_AVATAR).some(
    (k) => draft.value[k as keyof Avatar] !== saved.value[k as keyof Avatar],
  ),
);
async function save() {
  if (!dirty.value || busy.value || !loaded.value) return;
  const avatar = { ...draft.value };
  notice.value = "";
  if (await economy.saveAvatar(avatar)) {
    saved.value = avatar;
    notice.value = "形象已保存";
  }
}
const labels = {
  headwear: "帽子",
  eyewear: "眼镜",
  outerwear: "外套",
  wrist: "腕饰",
  earring: "耳饰",
  card_guard: "压牌器",
} as const;
const slot = ref<ItemSlot>("outerwear");
const verb = computed(() => (slot.value === "card_guard" ? "摆放" : "穿戴"));
const changes = ref<Partial<Record<ItemSlot, EquippedItemView | null>>>({});
const candidates = computed(() =>
  economy.catalog.filter((item) => item.slot === slot.value),
);
// undefined 沿用当前穿戴，null 表示预览该部位的默认造型。
const hasCoat = computed(() =>
  props.hero.equippedItems?.some((i) => i.slot === "outerwear"),
);
const equipment = computed(() => [
  ...(props.hero.equippedItems ?? []).filter(
    (i) =>
      changes.value[i.slot] === undefined &&
      !(basic.value && i.slot === "outerwear"),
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
  () => [equipment.value, props.hero, draft.value, basic.value, slot.value],
  () =>
    emit(
      "change",
      {
        ...props.hero,
        avatar: { ...draft.value },
        isBroke: false,
        equippedItems: equipment.value,
      },
      basic.value ? undefined : slot.value,
    ),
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
watch(basic, reset);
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
    notice.value = "已" + verb.value + " " + item.name;
  } finally {
    pending.value = false;
  }
}
async function load() {
  await economy.fetchMe();
  loaded.value = !economy.error && !!economy.summary;
  if (loaded.value && economy.summary?.avatar) {
    saved.value = { ...economy.summary.avatar };
    draft.value = { ...saved.value };
  }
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
  width: max(36%, min(294px, 46%));
  max-height: 94%;
  overflow: auto;
  padding: clamp(14px, 2.3vw, 36px);
  z-index: 32;
  color: var(--text);
  background:
    linear-gradient(155deg, var(--accent-soft), transparent 125px),
    var(--surface-2);
  border: 0;
  border-radius: 28px;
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
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: clamp(18px, 2vw, 26px);
}
small {
  color: var(--text-2);
}
button {
  background: transparent;
  border: none;
  color: var(--text);
  cursor: pointer;
  border-radius: 22px;
  min-height: 42px;
  padding: 6px 12px;
  font-size: 13px;
}
@media (hover: hover) {
  button:hover:not(:disabled) {
    background: var(--accent-soft);
  }
}
button[aria-pressed="true"]:enabled {
  background: #69ebd4;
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
  min-height: clamp(55px, 7.75dvh, 72px);
  display: grid;
  align-content: center;
  gap: 3px;
}
p {
  font-size: 12px;
  color: var(--text-2);
}
footer {
  border-top: 1px solid var(--border-strong);
  padding: 6px 0;
}
.checkout {
  background: #12344d;
  border-radius: 10px;
  padding: 13px;
  color: #ffdf9c;
  line-height: 1.6;
}
footer p {
  width: 100%;
}
.apply-outfit,
.apply-outfit:hover:not(:disabled) {
  background: #ffdf53;
  color: #102b42;
  box-shadow: 0 3px 0 #cb932c;
  font-weight: 700;
  flex: 1;
}
h2 svg {
  color: var(--accent);
  width: 1.08em;
  height: 1.08em;
}
.apply-outfit:disabled {
  background: var(--accent-soft);
  color: var(--accent);
  box-shadow: none;
}
button:disabled {
  opacity: 0.67;
  cursor: default;
}
.trait {
  display: flex;
  gap: 5px;
  align-items: center;
}
.trait span {
  font-size: 13px;
  min-width: 2.5em;
  color: var(--text-2);
}
.trait button {
  flex: 1;
  padding-inline: 3px;
  white-space: nowrap;
}
.tabs button {
  border-radius: 0;
  color: var(--text-2);
  border-bottom: 3px solid var(--border-strong);
  font-size: 15px;
}
.tabs button[aria-pressed="true"]:enabled {
  background: none;
  color: var(--accent);
  border-color: currentColor;
  font-weight: bold;
}
.options button {
  border-radius: 14px;
}
.options button[aria-pressed="true"]:enabled {
  color: var(--accent);
  background: var(--accent-soft);
}
@media (max-width: 740px) and (orientation: portrait) {
  .fitting {
    inset: auto 3% max(2%, env(safe-area-inset-bottom));
    width: auto;
    max-height: max(46%, min(328px, 57%));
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
@media (max-height: 620px) {
  .fitting {
    padding: 8px;
    gap: 5px;
  }
  header h2 {
    font-size: 17px;
  }
  footer {
    padding: 0;
  }
  .tabs {
    padding: 2px;
  }
  header small {
    font-size: 11px;
  }
  .options {
    gap: 4px;
  }
  .options button {
    min-height: 42px;
  }
}
@media (max-height: 410px) and (orientation: landscape) {
  .fitting {
    width: max(36%, min(290px, 48%));
    right: 2%;
  }
  .trait span {
    min-width: 2em;
  }
  nav[aria-label="选择装扮部位"] button {
    padding-inline: 2px;
  }
}
.swatches button {
  display: grid;
  place-items: center;
  border: none;
  background: none;
  padding: 0;
}
.swatches i {
  display: grid;
  place-items: center;
  width: 29px;
  height: 29px;
  border-radius: 50%;
  color: white;
  font: bold 17px Arial;
  text-shadow: 0 1px 3px #0008;
}
.swatches button[aria-pressed="true"] i {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.options {
  max-height: min(44dvh, 392px);
}
nav[aria-label="选择装扮部位"] {
  gap: 3px;
  flex-wrap: nowrap;
}
nav[aria-label="选择装扮部位"] button {
  padding-inline: 2px;
}
@media (max-width: 740px) and (orientation: portrait) {
  .fitting {
    gap: 6px;
    max-height: max(49%, min(350px, 59%));
  }
  .options {
    gap: 4px;
  }
  .options button {
    min-height: 42px;
  }
  footer {
    padding: 2px 0;
  }
  .trait button {
    min-height: 35px;
  }
}
@media (max-height: 620px) {
  .fitting {
    gap: 4px;
  }
  .trait button {
    min-height: 32px;
  }
  .swatches i {
    width: 24px;
    height: 24px;
  }
  footer p {
    font-size: 11px;
  }
}
/* 图片占固定列，价格和名称在同一列对齐，小屏仍保留完整触控区域。 */
.options .item-option {
  grid-template-columns: auto 1fr;
  text-align: left;
  column-gap: 8px;
  padding-inline: 7px;
  align-items: center;
}
.item-option .item-icon {
  grid-row: 1 / span 2;
  width: 46px;
  border-radius: 50%;
}
.item-option small {
  font-variant-numeric: tabular-nums;
}
@media (max-width: 1160px), (max-height: 560px) {
  .options .item-option {
    padding-inline: 4px;
    column-gap: 5px;
  }
  .item-option .item-icon {
    width: 29px;
  }
  .item-option small {
    font-size: 10px;
  }
}
@media (max-width: 359px), (min-width: 741px) and (max-width: 850px) {
  .options .item-option {
    grid-template-columns: 1fr;
    text-align: center;
  }
  .item-option .item-icon {
    display: none;
  }
}
</style>
