import type { WebGLRenderer } from "three";
import type { Avatar, EquippedItemView, ItemSlot } from "../stores/economy";
import type {
  PokerCard,
  PublicAction,
  PledgedItemInPot,
  HandResultInfo,
} from "../stores/game";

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
  isSmallBlind?: boolean;
  isBigBlind?: boolean;
  connected?: boolean;
  totalBet?: number;
  pledgedValue?: number;
  hasActed?: boolean;
  isCurrent: boolean;
  isWinner: boolean;
  isMe: boolean;
  autoManaged: boolean;
  pendingLeave: boolean;
  /** 空座上有待入座预约。 */
  reserved: boolean;
  /** 仅“该补背且牌值为空”时为 2，不补造牌值。 */
  cardBacks: number;
  publicCards?: boolean;
  /** 仅本人或已授权公开的牌才有牌值。 */
  cards: Table3DCard[];
  /** 空位且本人可点（选座）。 */
  selectable: boolean;
  avatar?: Avatar;
  equippedItems?: EquippedItemView[];
  isBroke?: boolean;
  isAi?: boolean;
}

export interface Table3DModel {
  roomId?: string;
  publicActions?: PublicAction[];
  maxPlayers: number;
  mySeatIndex: number | null;
  pot: number;
  phase: string;
  handNumber: number;
  communityCards: Table3DCard[];
  seats: Table3DSeat[];
  /** 在座余额之和加未派发底池，结算后不重复计入。 */
  totalChipsPlusPot: number;
  myUserId?: string | null;
  pledgedItems?: PledgedItemInPot[];
  /** 仅接收公开分配结果，牌值仍来自按身份过滤的座位。 */
  settlement?: Pick<HandResultInfo, "winners" | "refunds" | "itemSettlements">;
}

/** 画面命中区（CSS 像素，相对画布左上角）。 */
export interface SeatAnchor {
  seatIndex: number;
  x: number;
  y: number;
  radius: number;
  face?: { x: number; y: number; radius: number };
}

export type Table3DFailureReason =
  "import-failed" | "no-webgl" | "context-lost" | "timeout" | "init-failed";

export interface Table3DCameraState {
  overview?: boolean;
  /** 水平转头（弧度，0 为回正，右转为正）。 */
  yaw: number;
  /** 下俯角（弧度）。 */
  pitch: number;
  /** 玩家主动上下转头，与私牌特写独立。 */
  tilt?: number;
}

/**
 * 动态加载得到的场景模块必须实现的接口。
 * 场景只负责“按快照显示”，不得发网络消息、读 Pinia 或持有房间状态。
 */
/** 贴图计数口（B3 回归用）：区分「每轮重建」与「跨轮共享」两组生命周期。 */
export interface Table3DTextureStats {
  roundLive: number;
  roundCreated: number;
  roundDisposed: number;
  sharedLive: number;
  sharedCreated: number;
  sharedDisposed: number;
}

/** 角色资产可观测性（B2）：请求/加载/失败计数与占位座位。 */
export interface Table3DAvatarStats {
  requests: number;
  loads: number;
  failures: number;
  activeClones: number;
  cachedEntries: number;
  loadingEntries: number;
  failedEntries: number;
  loadedSeats: number;
  placeholderSeats: number;
  failedSeats: number;
  presetBySeat: Record<number, string>;
  disposedGeometries: number;
  disposedMaterials: number;
  disposedTextures: number;
  disposedSkeletons: number;
}

/** 座位名牌/锚点可观测性（B2-fix F2）：空位不再渲染文字名牌。 */
export interface Table3DLabelStats {
  /** 在座玩家座位数（含本人）。 */
  occupiedSeats: number;
  /** 实际挂到场景的可见名牌网格数（本人座位按既有设计不渲染）。 */
  renderedPlates: number;
  /** 空位 / 预约位上的文字名牌数（F2 修复后恒为 0）。 */
  emptySeatPlates: number;
  /** 空位中带青绿环的预约座位数。 */
  reservedSeats: number;
  /** hitAnchors() 返回的锚点数（全部座位，含空位 / 预约 / 本人）。 */
  anchors: number;
}

export interface Table3DEconomyStats {
  wornPropCount: number;
  potPledgedPropCount: number;
  reclaimablePotCount: number;
  brokeSeatCount: number;
  chipMeshCount: number;
}

export interface BetLabel {
  seatIndex: number;
  text: string;
  x: number;
  y: number;
  width: number;
  compact: boolean;
}

export interface Table3DSceneHandle {
  /** 相对画布的 CSS 像素坐标，角度和距离不改变文字朝向。 */
  betLabels?(): BetLabel[];
  update(model: Table3DModel): void;
  preview?(seat: Table3DSeat | null, focus?: ItemSlot): void;
  setGaze?(seatIndex: number, yaw: number | null, tilt?: number): void;
  setCamera(state: Table3DCameraState): void;
  /** 每次渲染后可供点击命中的座位投影坐标。 */
  hitAnchors(): SeatAnchor[];
  hitPledge?(point: { x: number; y: number }): string | undefined;
  resize(width: number, height: number, canvasHeight?: number): void;
  render(): void;
  dispose(): void;
  /** 贴图计数（可选：只为可观测性存在，不参与渲染逻辑）。 */
  textureStats?: () => Table3DTextureStats;
  /** 角色资产计数（可选：只为可观测性与失败信号存在）。 */
  avatarStats?: () => Table3DAvatarStats;
  /** 座位名牌与点击锚点计数（可选：只为可观测性存在）。 */
  labelStats?: () => Table3DLabelStats;
  /** 3D 经济表现计数（可选：只为可观测性存在）。 */
  economy3DStats?: () => Table3DEconomyStats;
}

export interface Table3DSceneOptions {
  canvas: HTMLCanvasElement;
  model: Table3DModel;
  onContextLost: () => void;
  /** 测试注入点：默认用 `new THREE.WebGLRenderer`，用例里可换成不碰 GL 的替身。 */
  createRenderer?: (canvas: HTMLCanvasElement) => WebGLRenderer;
}

export type Table3DSceneFactory = (
  options: Table3DSceneOptions,
) => Table3DSceneHandle;

export type PokerCardLike = PokerCard;
