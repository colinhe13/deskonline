import {
  CAMERA_DISTANCE,
  AVATAR_SETBACK,
  seatPose,
  CAMERA_PITCH_BASE,
  CAMERA_PITCH_PEEK,
  CAMERA_YAW_LIMIT,
} from "./layout";
import type { SeatPose, Table3DCameraState } from "./types";

/** 回正动画时长（§3.3-3：约 200 毫秒）。 */
export const CAMERA_RESET_MS = 200;
export const MAX_DOWN_TILT = 1.35;
/** 拖动灵敏度：基于 CSS 像素，桌面拖动 100px 约 8°，窄屏适当缩短行程。 */
export const YAW_PER_PIXEL = 0.0014;
/** 键盘转头步长。 */
export const YAW_KEY_STEP = (8 * Math.PI) / 180;

export function clampYaw(yaw: number): number {
  if (!Number.isFinite(yaw)) return 0;
  return Math.min(CAMERA_YAW_LIMIT, Math.max(-CAMERA_YAW_LIMIT, yaw));
}

/** 拖动画面时场景跟手，右拖向左看；键盘和座位导航仍按目标方向转头。 */
export function yawAfterDrag(
  yaw: number,
  deltaXPx: number,
  width = 960,
): number {
  const scale = Math.min(1.55, Math.max(0.8, 960 / Math.max(1, width)));
  return clampYaw(yaw - deltaXPx * YAW_PER_PIXEL * scale);
}

export function yawRadius(yaw: number): number {
  return Math.abs(clampYaw(yaw)) / CAMERA_YAW_LIMIT;
}

function easeOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - clamped, 3);
}

/** 回正插值：from → 0，t 为已用时间（毫秒）。 */
export function resetYawAt(
  fromYaw: number,
  elapsedMs: number,
  targetYaw = 0,
): number {
  const progress = easeOutCubic(elapsedMs / CAMERA_RESET_MS);
  return clampYaw(targetYaw + (fromYaw - targetYaw) * (1 - progress));
}

export function cameraState(yaw: number, peeking: boolean): Table3DCameraState {
  return {
    yaw: clampYaw(yaw),
    pitch: peeking ? CAMERA_PITCH_PEEK : CAMERA_PITCH_BASE,
  };
}

/** 键盘：ArrowLeft/ArrowRight 转头，Home 回正。输入控件获得焦点时返回 null。 */
export function yawFromKey(
  key: string,
  yaw: number,
): { yaw: number; reset: boolean } | null {
  switch (key) {
    case "ArrowLeft":
      return { yaw: clampYaw(yaw - YAW_KEY_STEP), reset: false };
    case "ArrowRight":
      return { yaw: clampYaw(yaw + YAW_KEY_STEP), reset: false };
    case "Home":
      return { yaw, reset: true };
    default:
      return null;
  }
}

// 多人桌只略放大转角，同一拖动手势在不同房型下保持接近的手感。
export function yawScale(maxPlayers: number, spectator: boolean) {
  return spectator
    ? 0.75
    : 1 + 0.024 * Math.max(0, Math.min(5, maxPlayers - 4));
}

// 近景的眼位只由桌型和画幅决定，转头只改变朝向。
const SEATED_EYE_HEIGHT = 0.85;
const OVERVIEW_TURN = 0.36;
const SPECTATOR_TURN = Math.PI / CAMERA_YAW_LIMIT;

function seatedDistance(count: number, portrait: number) {
  return count === 4 ? 2.85 : CAMERA_DISTANCE + 0.27 * (1 - portrait);
}

function facingYaw(pose: SeatPose, eyeZ: number) {
  const x = pose.x - AVATAR_SETBACK * Math.sin(pose.rotationY);
  const z = pose.z - AVATAR_SETBACK * Math.cos(pose.rotationY);
  return Math.atan2(x, eyeZ - z);
}

function portraitWeight(aspect: number) {
  return Math.min(1, Math.max(0, (1.36 - aspect) / 0.56));
}

// 奇数大桌中线正对两人之间。竖屏以中线左侧的人为中心，给两侧各留一席。
function neutralYaw(count: number, portrait: number, eyeZ: number) {
  if (count < 7 || count % 2 === 0) return 0;
  const opposite = seatPose(Math.floor(count / 2), count);
  return facingYaw(opposite, eyeZ) * portrait;
}

// 到达转头极限时消除竖屏偏移，确保左右邻座都能看清。导航与拖动用同一映射。
function turnScale(count: number, center: number, direction: number) {
  return (
    yawScale(count, false) - (Math.sign(direction) * center) / CAMERA_YAW_LIMIT
  );
}

export function turnToSeat(
  pose: SeatPose,
  aspect: number,
  count: number,
  spectator: boolean,
) {
  if (spectator) return clampYaw(facingYaw(pose, 0) / SPECTATOR_TURN);
  // 点选座位和同步视线必须从实际眼位计算目标方位。
  const portrait = portraitWeight(aspect);
  const eyeZ = seatedDistance(count, portrait);
  const center = neutralYaw(count, portrait, eyeZ);
  const delta = facingYaw(pose, eyeZ) - center;
  return clampYaw(delta / turnScale(count, center, delta));
}

// 相对于画面宽度的焦距。少人桌的侧座更远，九人桌只需拍到对面的三至四席。
function seatedFocal(aspect: number, count: number, portrait: number) {
  const horizontal = count === 4 ? 0.47 : count === 7 ? 0.505 : 0.625;
  const vertical =
    count === 4 ? 0.47 : Math.min(0.81, Math.max(0.6, 0.07 * count + 0.18));
  return Math.min(
    1.08,
    aspect * (horizontal + (vertical - horizontal) * portrait),
  );
}

export function tableFrame(
  aspect: number,
  count: number,
  spectator: boolean,
  overview: number,
  turn = 0,
) {
  const portrait = portraitWeight(aspect);
  const eyeZ = seatedDistance(count, portrait);
  const center = neutralYaw(count, portrait, eyeZ);
  const yaw = center + turn * turnScale(count, center, turn);

  // 只有全景和观战按整张桌子取景。横拖时绕桌心转，始终朝向桌面。
  const wide = spectator ? 1 : overview;
  const wideYaw = turn * (spectator ? SPECTATOR_TURN : OVERVIEW_TURN);
  const wideHeight = 4.2 + 1.15 * portrait;
  const wideDistance = 3.44 + 0.48 * portrait;
  const widePitch = Math.atan2(wideHeight - 0.31, wideDistance);
  // 竖屏用足两侧空间，仍给转动全景时最靠边的玩家留出头部宽度。
  const wideFocal = Math.min(0.89, aspect * (0.69 + 0.24 * portrait));
  const mix = (low: number, high: number) => low + (high - low) * wide;
  const focal = mix(seatedFocal(aspect, count, portrait), wideFocal);
  return {
    x: mix(0, -Math.sin(wideYaw) * wideDistance),
    y: mix(SEATED_EYE_HEIGHT, wideHeight),
    z: mix(eyeZ, Math.cos(wideYaw) * wideDistance),
    yaw: mix(yaw, wideYaw),
    pitch: mix(CAMERA_PITCH_BASE, widePitch),
    fov: (360 / Math.PI) * Math.atan(0.5 / focal),
  };
}
