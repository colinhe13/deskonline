import { turnToSeat } from "./camera";
import { AVATAR_SETBACK, seatPose } from "./layout";
import type { SeatPose } from "./types";

// 各客户端都把自己放在椭圆近端，直接复用镜头角度会看错人。
// 把水平镜头映射到相邻座位之间的连续位置，整数恰好对准对应座位。
export function gazeFocus(turn: number, aspect: number, count: number) {
  const angle = (index: number) =>
    turnToSeat(seatPose(index, count), aspect, count, false);
  let left = angle(1);
  for (let i = 2; i < count; i++) {
    const right = angle(i);
    if (turn <= right)
      return i - 1 + Math.max(0, (turn - left) / Math.max(1e-6, right - left));
    left = right;
  }
  return count - 1;
}

export function headTurn(poses: SeatPose[], from: number, focus: number) {
  const point = (i: number) => {
    const p = poses[i % poses.length];
    return {
      x: p.x - AVATAR_SETBACK * Math.sin(p.rotationY),
      z: p.z - AVATAR_SETBACK * Math.cos(p.rotationY),
    };
  };
  const origin = point(from);
  const i = Math.floor(focus);
  const t = focus - i;
  const a = point(from + i),
    b = point(from + i + 1);
  const bearing = Math.atan2(
    a.x + (b.x - a.x) * t - origin.x,
    a.z + (b.z - a.z) * t - origin.z,
  );
  const delta = bearing - poses[from].rotationY;
  return Math.max(
    -1.38,
    Math.min(1.38, Math.atan2(Math.sin(delta), Math.cos(delta))),
  );
}
