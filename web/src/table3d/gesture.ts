import type { SeatAnchor } from "./types";
/**
 * 指针手势判定：只有“同一点按下—抬起且始终没超过阈值”才算点击。
 * 拖动一旦超过阈值就不可回退成点击（避免拖过按钮松手误触）。
 */
export const DRAG_THRESHOLD_PX = 8;

export interface PointerPoint {
  x: number;
  y: number;
  pointerId: number;
}

export interface DragStep {
  /** 本次移动造成的水平位移（CSS 像素）。 */
  deltaX: number;
  deltaY: number;
  /** 是否已经越过拖动阈值。 */
  dragging: boolean;
  /** 从按下到现在的总位移是否仍可视为点击。 */
  withinClickThreshold: boolean;
}

export interface GestureEnd {
  /** 是否按“点击”处理（同一指针、从未越过阈值）。 */
  click: boolean;
  /** 按下时的坐标：命中判定用按下点，避免抬起来到别的座位也算。 */
  down: { x: number; y: number };
  /** 抬起时的坐标。 */
  up: { x: number; y: number };
}

export class Table3DGesture {
  readonly thresholdPx: number;
  private downPoint: { x: number; y: number } | null = null;
  private pointerId: number | null = null;
  private lastX = 0;
  private lastY = 0;
  private exceeded = false;

  constructor(thresholdPx: number = DRAG_THRESHOLD_PX) {
    this.thresholdPx = thresholdPx;
  }

  get isActive(): boolean {
    return this.pointerId !== null;
  }

  get isDragging(): boolean {
    return this.pointerId !== null && this.exceeded;
  }

  begin(point: PointerPoint): void {
    this.downPoint = { x: point.x, y: point.y };
    this.pointerId = point.pointerId;
    this.lastX = point.x;
    this.lastY = point.y;
    this.exceeded = false;
  }

  move(point: PointerPoint): DragStep {
    if (
      this.pointerId === null ||
      point.pointerId !== this.pointerId ||
      !this.downPoint
    ) {
      return {
        deltaX: 0,
        deltaY: 0,
        dragging: false,
        withinClickThreshold: false,
      };
    }
    const deltaY = point.y - this.lastY;
    const deltaX = point.x - this.lastX;
    this.lastX = point.x;
    this.lastY = point.y;
    const dx = point.x - this.downPoint.x;
    const dy = point.y - this.downPoint.y;
    if (Math.hypot(dx, dy) > this.thresholdPx) {
      this.exceeded = true;
    }
    return {
      deltaX,
      deltaY,
      dragging: this.exceeded,
      withinClickThreshold: !this.exceeded,
    };
  }

  end(point: PointerPoint): GestureEnd {
    const down = this.downPoint ?? { x: point.x, y: point.y };
    const click = this.pointerId === point.pointerId && !this.exceeded;
    this.reset();
    return { click, down, up: { x: point.x, y: point.y } };
  }

  cancel(): void {
    this.reset();
  }

  private reset(): void {
    this.downPoint = null;
    this.pointerId = null;
    this.exceeded = false;
  }
}

/** 命中测试：取按下点最近的座位锚点，超出半径不算命中。 */
export function hitSeatAnchor(
  anchors: SeatAnchor[],
  point: { x: number; y: number },
): number | null {
  let best: { seatIndex: number; distance: number } | null = null;
  for (const anchor of anchors) {
    for (const target of [anchor, anchor.face]) {
      if (!target) continue;
      const distance = Math.hypot(target.x - point.x, target.y - point.y);
      if (distance > Math.max(target.radius, 1)) continue;
      if (!best || distance < best.distance)
        best = { seatIndex: anchor.seatIndex, distance };
    }
  }
  return best ? best.seatIndex : null;
}
