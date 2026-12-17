import type { SeatPose } from "./types";

/** 桌毡半轴（§3.2 原型坐标，相对单位）。 */
export const TABLE_HALF_A = 2.17;
export const TABLE_HALF_B = 1.53;

/** 入座视点、视场角与按住看牌时的俯角。 */
export const CAMERA_FOV = 60;
export const CAMERA_PITCH_BASE = (10.5 * Math.PI) / 180;
export const CAMERA_PITCH_PEEK = (47 * Math.PI) / 180;
export const CAMERA_DISTANCE = 2.56;
/** 人物相对桌沿的后移量，取景和摆放共用。 */
export const AVATAR_SETBACK = 0.187;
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
 * 沿椭圆排布并朝向桌心：x = -a·sin(θ)，z = b·cos(θ)。
 * 相对序号 0 位于正 Z（本人近端）。
 */
export function seatPose(
  relativeIndex: number,
  maxPlayers: number,
  halfA: number = TABLE_HALF_A,
  halfB: number = TABLE_HALF_B,
): SeatPose {
  const n = Math.max(1, Math.trunc(maxPlayers));
  // 四人及以上将对手沿远侧桌沿对称展开，给平视镜头留出近端视线。
  // 间距只与容量有关，空位仍占位，三人及以下保留等分布局。
  const step = (n <= 3 ? 2 * Math.PI : 4.2) / n;
  const theta =
    relativeIndex === 0 ? 0 : Math.PI + (relativeIndex - n / 2) * step;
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
