import type { PokerCard } from "../stores/game";

/** 座位朝向与位置（桌心为原点，Y 向上，本人位于正 Z）。 */
export interface SeatPose {
  x: number;
  z: number;
  /** 绕 Y 轴旋转角，使模型本地 +Z 朝向桌心。 */
  rotationY: number;
}

export interface Table3DCard {
  rank: string;
  suit: string;
}

export interface Table3DSeat {
  seatIndex: number;
  /** (seatIndex - mySeatIndex + N) % N：0 恒为本人座位。 */
  relativeIndex: number;
  pose: SeatPose;
  userId: string | null;
  username: string | null;
  chips: number;
  /** 本轮已下注（底池已含，展示用，不参与底池累加）。 */
  bet: number;
  folded: boolean;
  allIn: boolean;
  isDealer: boolean;
  isCurrent: boolean;
  isWinner: boolean;
  isMe: boolean;
  autoManaged: boolean;
  pendingLeave: boolean;
  /** 空座上有待入座预约。 */
  reserved: boolean;
  /** 仅“该补背且牌值为空”时为 2，不补造牌值。 */
  cardBacks: number;
  /** 仅本人或已授权公开的牌才有牌值。 */
  cards: Table3DCard[];
  /** 空位且本人可点（选座）。 */
  selectable: boolean;
}

export interface Table3DModel {
  maxPlayers: number;
  mySeatIndex: number | null;
  pot: number;
  phase: string;
  handNumber: number;
  communityCards: Table3DCard[];
  seats: Table3DSeat[];
  /** 截面恒等式用：四人余额之和 + 底池（不含任何客户端累加）。 */
  totalChipsPlusPot: number;
}

/** 画面命中区（CSS 像素，相对画布左上角）。 */
export interface SeatAnchor {
  seatIndex: number;
  x: number;
  y: number;
  radius: number;
}

export type Table3DFailureReason =
  "import-failed" | "no-webgl" | "context-lost" | "timeout" | "init-failed";

export interface Table3DCameraState {
  /** 水平转头（弧度，0 为回正，右转为正）。 */
  yaw: number;
  /** 下俯角（弧度）。 */
  pitch: number;
}

/**
 * 动态加载得到的场景模块必须实现的接口。
 * 场景只负责“按快照显示”，不得发网络消息、读 Pinia 或持有房间状态。
 */
export interface Table3DSceneHandle {
  update(model: Table3DModel): void;
  setCamera(state: Table3DCameraState): void;
  /** 每次渲染后可供点击命中的座位投影坐标。 */
  hitAnchors(): SeatAnchor[];
  resize(width: number, height: number): void;
  render(): void;
  dispose(): void;
}

export interface Table3DSceneOptions {
  canvas: HTMLCanvasElement;
  model: Table3DModel;
  onContextLost: () => void;
}

export type Table3DSceneFactory = (
  options: Table3DSceneOptions,
) => Table3DSceneHandle;

export type PokerCardLike = PokerCard;
