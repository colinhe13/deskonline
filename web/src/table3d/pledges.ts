import * as T from "three";
import type { PledgedItemInPot } from "../stores/game";
import type { Table3DModel } from "./types";
import { potCenter, reservePoint, seatPoint, streetPoint } from "./cashScene";
import { cylinder, finish, mesh } from "./lounge";
import { tableItem } from "./wardrobe";
import { smooth } from "./motion";

interface Footprint {
  position: T.Vector3;
  radius: number;
}
interface Display extends Footprint {
  item: PledgedItemInPot;
  pooled: boolean;
  start: T.Vector3;
}

// 优先选离押物者或底池最近的空位，预留各座本轮筹码、余额和牌面空间。
// 同一轮即使随后有人跟注，也不会把先前放好的物品挤开。
export function pledgeLayout(model: Table3DModel) {
  const result = new Map<string, Display>();
  if (!model.pledgedItems?.length) return result;
  const occupied: Footprint[] = [{ position: potCenter, radius: 0.195 }];
  for (const seat of model.seats) {
    if (!seat.userId) continue;
    occupied.push(
      { position: reservePoint(seat), radius: 0.205 },
      { position: streetPoint(seat), radius: 0.153 },
      {
        position: seat.isMe
          ? new T.Vector3(-0.04, 0, 1.04)
          : seatPoint(seat, 0, 0.56),
        radius: 0.222,
      },
      {
        position: seatPoint(
          seat,
          seat.isMe ? 0.23 : -0.32,
          seat.isMe ? 0.85 : 0.62,
        ),
        radius: 0.074,
      },
    );
    if (seat.isDealer)
      occupied.push({ position: seatPoint(seat, 0.39, 0.43), radius: 0.08 });
  }
  function fits(x: number, z: number, r: number) {
    if ((x / (2.05 - r)) ** 2 + (z / (1.46 - r)) ** 2 > 1) return false;
    // 给全景放大后的五张公共牌留出完整一排。
    if (Math.abs(x) < 0.9 + r && z > -0.12 - r && z < 0.36 + r) return false;
    return occupied.every(
      ({ position, radius }) =>
        (position.x - x) ** 2 + (position.z - z) ** 2 >=
        (r + radius + 0.008) ** 2,
    );
  }
  function available(target: T.Vector3, diameter: number): Footprint {
    for (const scale of [1, 0.85, 0.7, 0.55, 0.4]) {
      const radius = (diameter * scale) / 2;
      const reach =
        scale === 1 ? 0.37 : scale === 0.85 ? 0.52 : scale === 0.7 ? 0.84 : 3;
      for (let distance = 0; distance <= reach; distance += 0.052) {
        const samples = Math.max(1, Math.ceil(distance * 100));
        for (let i = 0; i < samples; i++) {
          const a = (2 * Math.PI * i) / samples;
          const x = target.x + Math.cos(a) * distance,
            z = target.z + Math.sin(a) * distance;
          if (fits(x, z, radius))
            return { position: new T.Vector3(x, 0, z), radius };
        }
      }
    }
    return { position: target, radius: 0.06 };
  }
  let pooledIndex = 0;
  for (const item of model.pledgedItems) {
    const owner = model.seats.find((s) => s.userId === item.pledgedByUserId);
    const pooled = !owner || item.street !== model.phase;
    const front = owner
      ? seatPoint(owner, owner.isMe ? 0 : -0.135, owner.isMe ? 0.94 : 0.985)
      : potCenter;
    const index = pooledIndex;
    if (pooled) pooledIndex++;
    // 两侧交错摆盘；与出手席位错开，让入池的移动方向清楚可见。
    const target = pooled
      ? new T.Vector3(
          (index % 2 ? -1 : 1) * (0.405 + 0.375 * (Math.floor(index / 2) % 3)),
          0,
          -0.345,
        )
      : front;
    const spot = available(target, pooled ? 0.369 : 0.45);
    occupied.push(spot);
    result.set(item.instanceId, {
      ...spot,
      item,
      pooled,
      start: owner ? seatPoint(owner, 0, 0.29) : front,
    });
  }
  return result;
}

export function displayPledge(
  display: Display,
  previous: Display | undefined,
  animate: boolean,
  reclaim: boolean,
  immediateSweep = false,
) {
  const { item, position, radius, pooled, start } = display;
  const group = new T.Group();
  group.name = pooled ? "pledge-tray" : "pledge-street";
  group.userData.instanceId = item.instanceId;
  group.userData.reclaimable = reclaim;
  const tray = new T.Group();
  if (pooled) {
    tray.name = "pledge-saucer";
    group.add(tray);
    cylinder(tray, finish(0x261c31), 0, 0.009, 0, radius, 0.018, radius * 0.92);
    cylinder(tray, finish(0x514260), 0, 0.018, 0, radius * 0.92, 0.006);
    const trim = finish(reclaim ? 0x74efd1 : 0xffc578, 0.3, 0.43);
    if (reclaim) trim.emissive.setHex(0x289879);
    mesh(
      tray,
      new T.TorusGeometry(radius * 0.97, 0.008, 8, 32),
      trim,
      0,
      0.021,
      0,
    ).rotation.x = -Math.PI / 2;
  }
  // 按模型包围盒归一化，不让商店模型原本的缩放影响桌面可读性。
  const obj = tableItem(item);
  if (item.slot === "eyewear") obj.rotation.x = -0.32;
  if (item.slot === "wrist") obj.rotation.x = -0.46;
  if (item.slot === "card_guard" || item.slot === "outerwear")
    obj.rotation.x = 0.73;
  if (item.slot === "headwear") {
    obj.rotation.x = 0.14;
    obj.rotation.y = 0.32;
  }
  const bounds = new T.Box3().setFromObject(obj, true);
  const size = bounds.getSize(new T.Vector3());
  const middle = bounds.getCenter(new T.Vector3());
  const factor = 1 / Math.max(size.x, size.y * 1.32, size.z, 0.001);
  obj.scale.multiplyScalar(factor);
  obj.position.set(
    -middle.x * factor,
    bounds.isEmpty() ? 0 : -bounds.min.y * factor,
    -middle.z * factor,
  );
  const stand = new T.Group();
  stand.name = "pledge-item";
  stand.add(obj);
  group.add(stand);
  const before = previous?.position ?? start;
  const newlyPooled = pooled && !previous?.pooled;
  // 押物就是本轮最后一步时，先在玩家面前保留一拍，再随收池动作上盘。
  const pause = immediateSweep ? 210 : 0;
  const duration = (pooled ? 590 : 420) - pause;
  const crossing =
    newlyPooled &&
    before.x * position.x < 0 &&
    Math.abs(position.x - before.x) > 0.5;
  const moving =
    animate && (!previous || !before.equals(position) || newlyPooled);
  const update = (ms: number) => {
    const t = moving ? smooth((ms - pause) / duration) : 1;
    group.position.lerpVectors(before, position, t);
    // 左右同时收池时，物品从两侧绕过中央筹码。
    if (crossing)
      group.position.z += Math.sign(before.x) * 0.26 * Math.sin(Math.PI * t);
    const landed = newlyPooled ? smooth((t - 0.68) / 0.32) : 1;
    tray.visible = landed > 0;
    tray.scale.setScalar(landed);
    const target = radius * (pooled ? 1.75 : 2);
    const initial = previous
      ? previous.radius * (previous.pooled ? 1.75 : 2)
      : 0.36;
    stand.scale.setScalar(T.MathUtils.lerp(initial, target, t));
    stand.position.y =
      0.003 +
      (pooled ? 0.021 * landed : 0) +
      Math.sin(Math.PI * t) * (newlyPooled ? 0.24 : 0.16);
  };
  update(0);
  return { group, update: moving ? update : undefined };
}
