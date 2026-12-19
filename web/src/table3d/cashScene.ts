import * as T from "three";
import { cashLayout, payoutRoutes, smooth } from "./motion";
import type { Table3DModel, Table3DSeat } from "./types";
import { TABLE_HALF_A, TABLE_HALF_B } from "./layout";
import type { createStacks } from "./stacks";

export const potCenter = new T.Vector3(0, 0, -0.34);
export function seatPoint(seat: Table3DSeat, x: number, z: number) {
  const p = seat.pose,
    c = Math.cos(p.rotationY),
    s = Math.sin(p.rotationY);
  return new T.Vector3(p.x + x * c + z * s, 0, p.z - x * s + z * c);
}
// 以桌毡椭圆为界，最窄方向也留出 0.306，容纳整摞半径和凸起的桌沿。
// 椭圆内的两点连线仍在椭圆内，推注和派彩可以直接插值。
function insideFelt(point: T.Vector3) {
  const radius = Math.hypot(point.x / TABLE_HALF_A, point.z / TABLE_HALF_B);
  return radius > 0.8 ? point.multiplyScalar(0.8 / radius) : point;
}
export function reservePoint(seat: Table3DSeat) {
  return insideFelt(
    seatPoint(seat, seat.isMe ? -0.64 : -0.43, seat.isMe ? 0.42 : 0.39),
  );
}
export function streetPoint(seat: Table3DSeat) {
  return insideFelt(seatPoint(seat, seat.isMe ? -0.35 : 0.24, 0.85));
}
export const AWARD_START = 650,
  AWARD_END = 1180;

// 独立时钟。牌面、装备、座位名牌的更新不能清空移动中的现金。
export function createCashScene(stacks: ReturnType<typeof createStacks>) {
  const root = new T.Group();
  // 标签与推注共用位置引用，推注到位后以合并堆为准。
  const betPositions = new Map<number, T.Vector3>();
  const steps: ((ms: number) => void)[] = [];
  let started = 0,
    duration = 0;
  let last: Table3DModel | undefined;
  let pending: Table3DModel | undefined;
  function clear() {
    root.traverse((o) => {
      if (o instanceof T.InstancedMesh) o.dispose();
    });
    root.clear();
    betPositions.clear();
    steps.length = 0;
  }
  function pile(value: number, pos: T.Vector3, size: number, name: string) {
    const group = stacks.stack(root, value, pos.x, pos.z);
    group.name = name;
    group.scale.setScalar(size);
    return group;
  }
  function travel(
    group: T.Group,
    from: T.Vector3,
    to: T.Vector3,
    begin: number,
    end: number,
    fromScale: number,
    toScale: number,
  ) {
    steps.push((ms) => {
      const t = smooth((ms - begin) / (end - begin));
      group.position.lerpVectors(from, to, t);
      group.position.y += Math.sin(Math.PI * t) * 0.13;
      group.scale.setScalar(fromScale + (toScale - fromScale) * t);
    });
  }
  function layout(next: Table3DModel, now: number, before?: Table3DModel) {
    clear();
    started = now;
    duration = 0;
    last = next;
    const closed = next.phase === "settled";
    const award =
      closed && before && before.phase !== "settled"
        ? payoutRoutes(next)
        : null;
    const current = cashLayout(next);
    const old = before && cashLayout(before);
    const sweep = !!before && before.phase !== next.phase;
    const bank = pile(
      old?.potCash ?? (closed ? 0 : current.potCash),
      potCenter,
      1,
      "bank",
    );
    if (closed && !award) bank.visible = false;
    const stop = award ? AWARD_START : 620;
    const collection = [bank];
    let moving = false;
    for (const seat of next.seats) {
      if (!seat.userId) continue;
      const id = seat.userId,
        i = seat.seatIndex,
        prior = before?.seats[i];
      const destination = reservePoint(seat),
        street = streetPoint(seat);
      const size = seat.isMe ? 1 : 0.82;
      const prize = award?.cash.get(id) ?? 0;
      const balance = Math.max(0, seat.chips - prize);
      const reserve = pile(balance, destination, size, "reserve-" + id);
      reserve.rotation.y = seat.pose.rotationY;
      if (prize) {
        // 到达本人筹码堆后才并入余额，不在底池和赢家面前同时绘制。
        const reward = pile(prize, potCenter, 1, "payout-" + id);
        const merged = pile(
          seat.chips,
          destination,
          size,
          "reserve-final-" + id,
        );
        merged.rotation.y = seat.pose.rotationY;
        const end = destination.clone();
        end.y = reserve.userData.height * size;
        travel(reward, potCenter, end, AWARD_START, AWARD_END, 1, size);
        steps.push((ms) => {
          reward.visible = ms >= AWARD_START && ms < AWARD_END;
          merged.visible = ms >= AWARD_END;
          reserve.visible = !merged.visible;
        });
      }
      if (closed && !award) continue;
      const amount = current.streetCash.get(i) ?? 0;
      const previous = old?.streetCash.get(i) ?? 0;
      const spent = prior ? Math.max(0, prior.chips - balance) : 0;
      const pushed = sweep
        ? spent
        : Math.min(spent, Math.max(0, amount - previous));
      const posted = sweep ? previous : amount - pushed;
      if (!posted && !pushed) continue;
      const held = pile(posted, street, 0.73, "street-" + id);
      held.rotation.y = seat.pose.rotationY;
      collection.push(held);
      if (!sweep) betPositions.set(i, held.position);
      if (pushed) {
        moving = true;
        const push = pile(pushed, destination, size, "push-" + id);
        push.rotation.y = seat.pose.rotationY;
        const start = destination.clone(),
          finish = street.clone();
        start.y = reserve.userData.height * size;
        finish.y = held.userData.height * 0.73;
        travel(push, start, finish, 0, 330, size, 0.73);
        collection.push(push);
        if (sweep) {
          steps.push((ms) => {
            if (ms >= 330)
              push.position.lerpVectors(
                finish,
                potCenter,
                smooth((ms - 330) / (stop - 330)),
              );
          });
        } else {
          const merged = pile(amount, street, 0.73, "street-final-" + id);
          merged.rotation.y = seat.pose.rotationY;
          betPositions.set(i, push.position);
          steps.push((ms) => {
            merged.visible = ms >= 330;
            if (merged.visible) betPositions.set(i, merged.position);
            held.visible = push.visible = !merged.visible;
          });
        }
      }
      if (sweep) travel(held, street, potCenter, 330, stop, 0.73, 0.86);
    }
    if (sweep && (!closed || award)) {
      const merged = closed
        ? null
        : pile(current.potCash, potCenter, 1, "bank-final");
      steps.push((ms) => {
        for (const part of collection) part.visible = ms < stop;
        if (merged) merged.visible = ms >= stop;
      });
    }
    duration = award ? AWARD_END : sweep ? stop : moving ? 330 : 0;
    for (const step of steps) step(0);
  }
  function render(now: number) {
    const moved = steps.length > 0;
    const elapsed = now - started;
    for (const step of steps) step(elapsed);
    if (elapsed >= duration) {
      steps.length = 0;
      if (pending) {
        const next = pending;
        pending = undefined;
        layout(next, now, last);
      }
    }
    return moved;
  }
  function update(next: Table3DModel, animate: boolean) {
    const now = performance.now();
    const prior = pending ?? last;
    const sameTable =
      prior &&
      prior.roomId === next.roomId &&
      prior.mySeatIndex === next.mySeatIndex &&
      prior.maxPlayers === next.maxPlayers &&
      prior.seats.every((s, i) => s.userId === next.seats[i]?.userId);
    // 连续开局时让大小盲从原有筹码堆出发。重连、补码或换座直接采用新快照。
    if (
      animate &&
      sameTable &&
      next.phase === "preflop" &&
      (prior.phase === "settled" || prior.phase === "waiting") &&
      next.handNumber === prior.handNumber + 1 &&
      next.seats.every((s, i) => prior.seats[i].chips === s.chips + s.bet) &&
      next.seats.reduce((sum, s) => sum + s.bet, 0) === next.pot
    ) {
      pending = undefined;
      layout(next, now, {
        ...next,
        pot: 0,
        seats: prior.seats.map((s) => ({ ...s, bet: 0 })),
        pledgedItems: [],
      });
      return;
    }
    if (
      !animate ||
      !sameTable ||
      prior.handNumber !== next.handNumber ||
      prior.phase === "waiting" ||
      next.phase === "waiting"
    ) {
      pending = undefined;
      layout(next, now);
      return;
    }
    if (
      prior.phase === next.phase &&
      prior.pot === next.pot &&
      prior.seats.every(
        (s, i) =>
          s.chips === next.seats[i].chips && s.bet === next.seats[i].bet,
      )
    ) {
      return;
    }
    render(now);
    if (steps.length) pending = next;
    else layout(next, now, last);
  }
  return { root, betPositions, update, render, dispose: clear };
}
