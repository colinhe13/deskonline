import { Vector3, type PerspectiveCamera } from "three";
import { formatChips } from "../utils/format";
import type { BetLabel, Table3DModel } from "./types";

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

// 屏幕坐标使用实际画布高度，不能用扣除操作区的取景框高度反算投影。
export function projectBets(
  model: Table3DModel,
  chips: ReadonlyMap<number, Vector3>,
  pledges: ReadonlyMap<string, Vector3>,
  camera: PerspectiveCamera,
  width: number,
  height: number,
  boardScale: number,
  overview: boolean,
  peek: boolean,
): BetLabel[] {
  const labels: BetLabel[] = [];
  if (!chips.size && !pledges.size) return labels;
  const compact =
    (overview && width < 820) ||
    height < 360 ||
    (model.maxPlayers === 4 && width < 500);
  const full = camera.view?.height ?? height;
  const vec = new Vector3();
  function project(point: Vector3) {
    vec.copy(point).project(camera);
    return {
      x: Math.round(((1 + vec.x) * width) / 2),
      y: Math.round(((1 - vec.y) * full) / 2),
      visible: Math.abs(vec.z) <= 1,
    };
  }
  const blocked: Box[] = [];
  // 预留公共牌的四角范围，含翻牌时的空隙。看牌时同时让开本人手牌。
  if (model.communityCards.length) {
    const corners = [
      -0.71,
      (model.communityCards.length - 2) * 0.286 + 0.14,
    ].flatMap((x) =>
      [-0.09, 0.29].map((z) =>
        project(new Vector3(x * boardScale, 0.01, z * boardScale)),
      ),
    );
    blocked.push({
      left: Math.min(...corners.map((p) => p.x)),
      right: Math.max(...corners.map((p) => p.x)),
      top: Math.min(...corners.map((p) => p.y)),
      bottom: Math.max(...corners.map((p) => p.y)),
    });
  }
  if (peek)
    blocked.push({
      left: width * 0.25,
      right: width * 0.65,
      top: height * 0.39,
      bottom: height * 0.75,
    });
  // 竖屏全景下左右两列易撞上牌面，允许就近向桌沿错开半个标签。
  const offsets = [
    [0, -1],
    [0, 1],
    [0, -2],
    [0, 2],
    [-0.55, -1],
    [0.55, -1],
    [-0.55, 1],
    [0.55, 1],
    [-0.55, -2],
    [0.55, -2],
    [-0.55, 2],
    [0.55, 2],
    [-0.95, 1],
    [0.95, 1],
    [-0.95, -1],
    [0.95, -1],
    [0, 3],
    [0, -3],
  ];
  const recent = model.publicActions?.at(-1)?.userId;
  const seats = model.seats.filter((s) => s.bet > 0);
  // 空间紧张时先放最近行动者和大额下注，再尝试上下错开，绝不把屏外玩家贴在屏幕边缘。
  seats.sort(
    (a, b) =>
      Number(b.userId === recent) - Number(a.userId === recent) ||
      b.bet - a.bet,
  );
  for (const seat of seats) {
    if (!seat.userId) continue;
    const point = chips.get(seat.seatIndex) ?? pledges.get(seat.userId);
    if (!point) continue;
    const { x, y, visible } = project(point);
    if (!visible || x < 0 || x > width || y < 0 || y > height) continue;
    const text = formatChips(seat.bet);
    const w = Math.ceil(
      (compact ? 10 : 14) + (compact ? 6.3 : 7.9) * text.length,
    );
    const h = compact ? 16 : 20;
    for (const [dx, dy] of offsets) {
      const cx = Math.max(w / 2 + 3, Math.min(width - w / 2 - 3, x + dx * w));
      const cy = y + dy * h;
      const box = {
        left: cx - w / 2,
        right: cx + w / 2,
        top: cy - h / 2,
        bottom: cy + h / 2,
      };
      if (
        box.top < (width < 560 || full < 420 ? 76 : 90) ||
        box.bottom > height - 2 ||
        blocked.some(
          (r) =>
            box.left < r.right + 2 &&
            box.right > r.left - 2 &&
            box.top < r.bottom + 2 &&
            box.bottom > r.top - 2,
        )
      )
        continue;
      blocked.push(box);
      labels.push({
        seatIndex: seat.seatIndex,
        text,
        x: Math.round(box.left),
        y: box.top,
        width: w,
        compact,
      });
      break;
    }
  }
  return labels;
}
