import * as T from "three";
import { SHIRTS } from "../stores/economy";
import type { AvatarLease } from "./avatarAssets";
import type { Table3DSeat } from "./types";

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
  return (SHIRTS[seat.avatar?.shirt ?? "stone"] ?? SHIRTS.stone)[part];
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
    seat.avatar?.hair,
    seat.avatar?.face,
    seat.avatar?.gender,
    seat.avatar?.shirt,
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
  const feminine = seat.avatar?.gender === "female",
    masculine = seat.avatar?.gender === "male";
  const oval = seat.avatar?.face === "oval",
    square = seat.avatar?.face === "square";
  if (head) {
    head.scale.set(
      oval ? 0.94 : square ? 1.04 : 1,
      oval ? 1.035 : square ? 0.96 : 1,
      1,
    );
    head.position.y = 0.317 + (head.scale.y - 1) * 0.3;
  }
  const brows = ["brow_L", "brow_R"].map((n) => root.getObjectByName(n));
  const mouth = root.getObjectByName("mouth");
  for (const side of ["L", "R"]) {
    const brow = root.getObjectByName("brow_" + side);
    if (brow) {
      brow.scale.set(
        masculine ? 1.16 : 1,
        feminine ? 0.72 : masculine ? 1.4 : 1,
        1,
      );
      brow.rotation.z =
        (side === "L" ? 1 : -1) * (masculine ? 0.19 : feminine ? -0.14 : 0);
    }
    root
      .getObjectByName("blush_" + side)
      ?.scale.setScalar(feminine ? 1.3 : masculine ? 0.6 : 1);
  }
  const jacket = items.find((i) => i.slot === "outerwear");
  const tailored =
    jacket &&
    ["outerwear_suit", "outerwear_cashmere", "outerwear_leather"].includes(
      jacket.itemId,
    );
  const hat = items.some((i) => i.slot === "headwear");
  const crown = root.getObjectByName("hair_top");
  if (crown) {
    crown.scale.set(1, hat ? 0.78 : 1, hat ? 0.85 : 1);
    crown.position.z = hat && seat.avatar?.hair !== "curls" ? -0.046 : -0.013;
  }
  root.traverse((o) => {
    if (o.name.startsWith("part_hair_bun")) o.visible = !hat;
    if (o instanceof T.Mesh) {
      if (o.morphTargetInfluences && o.morphTargetDictionary) {
        for (const key of ["oval", "square"]) {
          const index = o.morphTargetDictionary[key];
          if (index !== undefined)
            o.morphTargetInfluences[index] = Number(seat.avatar?.face === key);
        }
      }
      o.castShadow = true;
      const m = o.material;
      // 翻领、门襟与金扣仅随正装显示，基础短袖保留干净的圆领。
      if (m.name === "inner" || m.name === "accent") o.visible = !!tailored;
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
    if (item.slot === "earring") prop.position.set(0, -0.125, 0.09);
    if (item.slot === "headwear")
      prop.position.set(0, seat.avatar?.hair === "curls" ? 0.36 : 0.298, -0.01);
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
    // 表情随结果渐变。呼吸只作用于躯干，不移动视角。
    const smile = current.isWinner ? 1 : current.folded ? -0.35 : 0;
    if (mouth) {
      mouth.scale.x += (1 + smile * 0.36 - mouth.scale.x) * blend;
      mouth.scale.y += (1 + smile * 0.55 - mouth.scale.y) * blend;
    }
    for (const brow of brows)
      if (brow)
        brow.position.y +=
          (0.073 + smile * 0.018 + slot.reach * 0.012 - brow.position.y) *
          blend;
    if (crown)
      crown.rotation.z =
        0.016 * Math.sin(beat * 1.47 - 0.55) - 0.037 * (head?.rotation.y ?? 0);
    if (torso) torso.scale.y = 1 + 0.008 * Math.sin(beat * 1.83);
    for (const eye of eyes)
      if (eye)
        eye.scale.y =
          (feminine ? 1.12 : masculine ? 0.87 : 1) *
          (1 - 0.963 * Math.pow(Math.max(0, Math.cos(beat * 1.94 + 1.2)), 110));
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
