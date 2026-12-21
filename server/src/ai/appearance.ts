import type { Avatar } from "../economy/avatar.js";
import { getCatalogItem } from "../economy/catalog.js";
import type { EquippedItemView } from "../economy/economy.cache.js";

// 仅用于展示，不创建库存实例，也不参与资产估值或押物。
function costume(...ids: string[]): EquippedItemView[] {
  return ids.map((itemId) => {
    const item = getCatalogItem(itemId);
    if (!item) throw new Error(`Unknown AI costume: ${itemId}`);
    const { name, slot, icon } = item;
    return {
      instanceId: `ai-style:${itemId}`,
      itemId,
      name,
      slot,
      icon,
      price: 0,
    };
  });
}

const looks = new Map<
  string,
  { name: string; avatar: Avatar; equippedItems: EquippedItemView[] }
>([
  [
    "AI_XiaoMei",
    {
      name: "小美",
      avatar: { gender: "female", hair: "buns", face: "round", shirt: "rose" },
      equippedItems: costume("earring_ruby", "wrist_pearl"),
    },
  ],
  [
    "AI_LaoWang",
    {
      name: "老王",
      avatar: { gender: "male", hair: "curls", face: "square", shirt: "oat" },
      equippedItems: costume("hat_fedora", "outerwear_leather"),
    },
  ],
  [
    "AI_XiaoZhi",
    {
      name: "小智",
      avatar: { gender: "female", hair: "short", face: "oval", shirt: "sky" },
      equippedItems: costume("eyewear_gold", "earring_pearl"),
    },
  ],
  [
    "AI_AQiang",
    {
      name: "阿强",
      avatar: { gender: "male", hair: "short", face: "oval", shirt: "moss" },
      equippedItems: costume("hat_cap", "eyewear_aviator"),
    },
  ],
]);

export function aiAppearance(username: string) {
  return looks.get(username);
}
