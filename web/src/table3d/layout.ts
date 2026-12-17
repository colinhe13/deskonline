import type { SeatPose } from "./types";

/** 桌毡半轴（§3.2 原型坐标，相对单位）。 */
export const TABLE_HALF_A = 2.17;
export const TABLE_HALF_B = 1.53;

/** 相机：标准视点、视场角、初始下俯与看牌下俯（§3.2）。 */
export const CAMERA_FOV = 60;
export const CAMERA_PITCH_BASE = (24 * Math.PI) / 180;
export const CAMERA_PITCH_PEEK = (50 * Math.PI) / 180;
export const CAMERA_DISTANCE = 2.42;
/** 初始左右各约 38°（§3.3-3）。 */
export const CAMERA_YAW_LIMIT = (38 * Math.PI) / 180;

/**
 * 座位相对序号：(i - S + N) % N。与在座人数无关，空位同样占位，
 * 因此相机转向或在线人数变化都不会改变座位编号。
 */
export function relativeSeatIndex(
  seatIndex: number,
  mySeatIndex: number,
  maxPlayers: number,
): number {
  const n = Math.max(1, Math.trunc(maxPlayers));
  const seat = Math.trunc(seatIndex);
  const mine = Math.trunc(mySeatIndex);
  return (((seat - mine) % n) + n) % n;
}

/**
 * 沿椭圆排布并朝向桌心：x = -a·sin(θ)，z = b·cos(θ)，θ = 相对序号 × 2π / N。
 * 相对序号 0 位于正 Z（本人近端）。
 */
export function seatPose(
  relativeIndex: number,
  maxPlayers: number,
  halfA: number = TABLE_HALF_A,
  halfB: number = TABLE_HALF_B,
): SeatPose {
  const n = Math.max(1, Math.trunc(maxPlayers));
  // 少人桌侧座向远端展开。七人以上让最近的两人留在前排，避免挡住邻座。
  const angle = (2 * Math.PI * relativeIndex) / n;
  const offsets = [0, 0, 0, 0, 0.49, 0.4, 0.32];
  const spread = n < 7 ? offsets[n] : Math.cos(angle) > 0.58 ? 0 : 0.28;
  const theta = angle + spread * Math.sin(angle);
  const x = -halfA * Math.sin(theta);
  const z = halfB * Math.cos(theta);
  // 本地 +Z 指向桌心：atan2(-x, -z)。
  return { x, z, rotationY: Math.atan2(-x, -z) };
}

/** 按房间容量一次性给出全部座位位姿（含空位占位）。 */
export function seatPoses(
  maxPlayers: number,
  mySeatIndex: number,
): { seatIndex: number; relativeIndex: number; pose: SeatPose }[] {
  return Array.from({ length: Math.max(1, Math.trunc(maxPlayers)) }, (_, i) => {
    const relativeIndex = relativeSeatIndex(i, mySeatIndex, maxPlayers);
    return {
      seatIndex: i,
      relativeIndex,
      pose: seatPose(relativeIndex, maxPlayers),
    };
  });
}
