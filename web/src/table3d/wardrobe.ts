import * as T from "three";
import type { AvatarLease } from "./avatarAssets";
import type { Table3DSeat } from "./types";
import { oval, finish } from "./lounge";
import {
  createItemPropMesh,
  BROKE_OUTFIT_STYLE,
  outerwearStyleForItem,
} from "./props";

type Item = { slot: string; itemId: string };
export interface AvatarMotion {
  seat: Table3DSeat;
  lease: AvatarLease | null;
  reach: number;
  tap: number;
  foldProgress: number;
  gaze?: { target: number; tilt: number; until: number };
  signature?: string;
  undoDress?: () => void;
  pose?: (time: number, blend?: number) => void;
}
// 通用骨架的材质副本按座位着色，不改变原始资产或玩家装备。
const looks: Record<number, { skin: number; hair: number }> = {
  1: { skin: 0x995f3c, hair: 0x1c1719 },
  3: { skin: 0xe3b78d, hair: 0x22233b },
  4: { skin: 0xebb891, hair: 0xac4930 },
  5: { skin: 0xa46948, hair: 0x2b171f },
  6: { skin: 0xf1caaa, hair: 0xdea662 },
  7: { skin: 0xcc9067, hair: 0x524368 },
  8: { skin: 0xf4cba4, hair: 0x512b23 },
};
export function skinColor(seat: Table3DSeat | null, base: string) {
  return seat ? (looks[seat.seatIndex]?.skin ?? base) : base;
}
function coatStyle(seat: Table3DSeat) {
  if (seat.isBroke) return BROKE_OUTFIT_STYLE;
  const jacket = seat.equippedItems?.find((i) => i.slot === "outerwear");
  return jacket && outerwearStyleForItem(jacket.itemId);
}
export function coatColor(
  seat: Table3DSeat | null,
  base: string,
  part: "top" | "cuff" = "top",
) {
  if (!seat) return base;
  const style = coatStyle(seat);
  if (style) return style[part];
  if (seat.seatIndex >= 3)
    return (
      [0x325780, 0xb74858, 0x358984, 0xac6931, 0x5761a8, 0x862952][
        seat.seatIndex - 3
      ] ?? base
    );
  return base;
}

export function tableItem(item: Item) {
  const prop = createItemPropMesh(item.itemId, "pot");
  prop.name = "equipment-" + item.itemId;
  if (item.slot === "eyewear") prop.rotation.x = -0.95;
  if (item.slot === "card_guard") prop.scale.setScalar(1.35);
  return prop;
}
// 道具保持商店模型，按新骨架的头围、肩宽和腕围校准。
export function wearable(
  item: Item,
  view: "avatar" | "first-person" = "avatar",
) {
  const prop = createItemPropMesh(item.itemId, "worn");
  prop.userData.worn = true;
  switch (item.slot) {
    case "headwear":
      prop.scale.setScalar(item.itemId === "hat_cap" ? 1.76 : 1.48);
      break;
    case "eyewear":
      prop.scale.set(1.97, item.itemId === "eyewear_gold" ? 2.8 : 2, 2);
      break;
    case "outerwear":
      prop.scale.setScalar(item.itemId === "outerwear_cashmere" ? 1.04 : 1.2);
      break;
    case "wrist": {
      prop.scale.setScalar(view === "avatar" ? 1.15 : 1.86);
      // 表带环绕手腕，表盘朝上并略偏向镜头。
      const band = prop.getObjectByName("watch-band");
      if (band) {
        band.rotation.x = 1.12;
        band.position.z = -0.054;
        band.position.y = -0.026;
      }
      prop.rotation.x = -1.12;
      break;
    }
  }
  if (item.slot === "eyewear") {
    for (const side of [-1, 1]) {
      const temple = prop.getObjectByName(
        side < 0 ? "eyewear-temple-left" : "eyewear-temple-right",
      );
      if (temple) {
        temple.rotation.y = -side * 0.29;
        temple.position.x = side * 0.151;
      }
    }
  }
  return prop;
}

export function dress(slot: AvatarMotion) {
  if (!slot.lease) return;
  const { seat } = slot;
  const items = seat.isBroke ? [] : (seat.equippedItems ?? []);
  const signature = [
    seat.userId,
    seat.isBroke,
    ...items.map((i) => i.itemId),
  ].join("/");
  if (signature === slot.signature) return;
  slot.undoDress?.();
  slot.signature = signature;
  const root = slot.lease.root;
  const added: T.Group[] = [];
  const torso = root.getObjectByName("torso"),
    upperArm = root.getObjectByName("shoulder_L"),
    head = root.getObjectByName("head"),
    elbow = root.getObjectByName("elbow_L"),
    wrist = root.getObjectByName("wrist_L");
  // 手掌贴近桌毡，肘部仍由桌沿支撑。绝对位移避免切换装备后累加。
  for (const side of ["L", "R"]) {
    const joint = root.getObjectByName("wrist_" + side);
    if (joint) joint.position.y = -0.08;
    const arm = root.getObjectByName("elbow_" + side);
    if (arm) arm.rotation.x = 0.02;
    const shoulder = root.getObjectByName("shoulder_" + side);
    if (shoulder)
      shoulder.rotation.z = seat.isBroke ? (side === "L" ? -0.14 : 0.14) : 0;
  }
  const eyes = ["eye_L", "eye_R"].map((n) => root.getObjectByName(n));
  const glasses = items.some((i) => i.slot === "eyewear");
  const hat = items.some((i) => i.slot === "headwear");
  const crown = root.getObjectByName("hair_top");
  if (crown) {
    crown.scale.set(1, hat ? 0.78 : 1, hat ? 0.85 : 1);
    crown.position.z = hat && seat.seatIndex !== 1 ? -0.046 : -0.013;
  }
  root.traverse((o) => {
    if (o.name.startsWith("part_")) {
      o.visible = !(
        ((glasses || seat.isBroke) && /^part_(sun)?glasses/.test(o.name)) ||
        ((hat || seat.isBroke) && /^part_(headphones|hairpin)/.test(o.name)) ||
        (hat && o.name.startsWith("part_hair_bun")) ||
        (seat.isBroke && o.name.startsWith("part_earring"))
      );
    }
    if (o instanceof T.Mesh) {
      o.castShadow = true;
      const m = o.material;
      const look = looks[seat.seatIndex];
      if (look && m instanceof T.MeshStandardMaterial) {
        if (m.name === "glint")
          m.color.setHex([0x60b6a1, 0xd89659, 0x89aee2][seat.seatIndex % 3]);
        if (m.name === "skin") m.color.setHex(look.skin);
        if (m.name === "skin_dark")
          m.color.setHex(look.skin).multiplyScalar(0.66);
        if (m.name === "hair") m.color.setHex(look.hair);
        if (m.name === "brow") m.color.setHex(look.hair).multiplyScalar(0.5);
      }
      if (
        m instanceof T.MeshStandardMaterial &&
        ["top", "cuff"].includes(m.name)
      ) {
        const base = m.userData.orig ?? m.color.getHexString();
        m.userData.orig = base;
        const style = coatStyle(seat);
        m.color.set(
          coatColor(seat, "#" + base, m.name === "cuff" ? "cuff" : "top"),
        );
        m.roughness = style?.roughness ?? 0.8;
        m.metalness = style?.metalness ?? 0;
      }
    }
  });
  if (head && !hat && [4, 5, 7, 8].includes(seat.seatIndex)) {
    const style = new T.Group();
    const hair = finish(looks[seat.seatIndex].hair);
    if (seat.seatIndex === 4 || seat.seatIndex === 8) {
      const twin = seat.seatIndex === 8;
      const ribbon = finish(twin ? 0xe5a2c6 : 0xffd483);
      if (!twin) oval(style, hair, 0.095, 0.379, -0.12, 0.162, 0.16, 0.18);
      for (const side of [-1, 1]) {
        if (twin) {
          oval(
            style,
            hair,
            side * 0.356,
            -0.057,
            -0.2,
            0.108,
            0.224,
            0.108,
          ).rotation.z = 0.27 * side;
          oval(style, ribbon, side * 0.326, 0.071, -0.18, 0.102, 0.04, 0.103);
        } else {
          oval(
            style,
            ribbon,
            side * 0.248,
            0.17,
            0.269,
            0.052,
            0.014,
            0.014,
          ).rotation.z = side * 0.42;
        }
      }
      for (const side of [-1, 1])
        oval(style, hair, side * 0.338, 0.015, -0.052, 0.082, 0.237, 0.147);
    } else {
      for (let i = -2; i <= 2; i++)
        oval(
          style,
          hair,
          i * 0.125,
          0.307 - i * i * 0.022,
          0.114,
          0.118,
          0.138,
          0.154,
        ).rotation.z = seat.seatIndex === 7 ? -0.65 : 0.26;
      if (seat.seatIndex === 7)
        oval(style, hair, -0.19, 0.276, -0.23, 0.158, 0.206, 0.161).rotation.z =
          0.42;
    }
    head.add(style);
    added.push(style);
  }
  for (const item of items) {
    const parent =
      item.slot === "outerwear" ? torso : item.slot === "wrist" ? wrist : head;
    if (!parent || item.slot === "card_guard") continue;
    const prop = wearable(item);
    if (item.slot === "outerwear")
      prop.position.set(
        0,
        item.itemId === "outerwear_cashmere" ? 0.282 : 0.207,
        item.itemId === "outerwear_cashmere" ? 0.052 : 0.157,
      );
    if (item.slot === "headwear")
      prop.position.set(0, seat.seatIndex === 1 ? 0.36 : 0.298, -0.01);
    if (item.slot === "eyewear") prop.position.set(0, -0.033, 0.362);
    if (item.slot === "wrist") prop.position.set(0.007, 0.083, -0.026);
    parent.add(prop);
    added.push(prop);
  }
  slot.undoDress = () => {
    for (const prop of added) {
      prop.removeFromParent();
      disposeProps(prop);
    }
  };
  slot.pose = (time, blend = 1) => {
    const current = slot.seat;
    const beat = time + current.seatIndex * 1.37;
    if (head) {
      const targetPitch =
        0.055 +
        (current.isBroke ? 0.19 : current.folded ? 0.126 : 0) +
        Math.sin(beat * 2.2) * 0.028 +
        slot.reach * 0.36 +
        (slot.gaze?.tilt ?? 0) * 0.56;
      head.rotation.x +=
        (Math.max(-0.4, Math.min(0.63, targetPitch)) - head.rotation.x) * blend;
      const idleYaw =
        Math.sin(beat * 0.92) * 0.092 +
        Math.sign(current.pose.x) * (current.pose.z > 0.8 ? 0.51 : 0.287);
      head.rotation.y +=
        ((slot.gaze?.target ?? idleYaw) - head.rotation.y) * blend;
      head.rotation.z = 0.037 * Math.sin(beat * 1.47);
    }
    for (const eye of eyes)
      if (eye)
        eye.scale.y =
          1 - 0.963 * Math.pow(Math.max(0, Math.cos(beat * 1.94)), 110);
    const extension = slot.reach + 0.26 * Math.sin(Math.PI * slot.foldProgress);
    // 推筹时上身和肩膀一同前探，手腕抵消父骨骼缩放，保持手指和表盘的长度。
    if (torso) torso.position.z = extension * 0.18;
    if (upperArm) upperArm.position.z = 0.127 + extension * 0.1;
    const stretch = 1 + extension * 3.25;
    if (wrist) {
      wrist.scale.z = 1 / stretch;
      wrist.rotation.x = -slot.tap * 0.39;
    }
    if (elbow) {
      elbow.scale.z = stretch;
      elbow.position.z = 0.084 + extension * 0.06;
      elbow.rotation.x = -0.32 * extension;
    }
  };
  slot.pose(0);
}
export function disposeProps(root: T.Object3D) {
  root.traverse((o) => {
    if (
      o instanceof T.Mesh &&
      !(o instanceof T.InstancedMesh) &&
      !o.userData.sharedStack
    ) {
      o.geometry.dispose();
      if (!Array.isArray(o.material)) o.material.dispose();
    }
  });
}
export function animateAvatar(slot: AvatarMotion, time: number, blend = 1) {
  slot.pose?.(time, blend);
}
