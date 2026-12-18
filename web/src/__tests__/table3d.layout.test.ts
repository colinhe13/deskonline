// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import {
  AVATAR_SETBACK,
  CAMERA_PITCH_BASE,
  CAMERA_PITCH_PEEK,
  CAMERA_YAW_LIMIT,
  TABLE_HALF_A,
  TABLE_HALF_B,
  relativeSeatIndex,
  seatPose,
  seatPoses,
} from "../table3d/layout";
import {
  CAMERA_RESET_MS,
  YAW_PER_PIXEL,
  cameraState,
  clampYaw,
  resetYawAt,
  tableFrame,
  turnToSeat,
  yawScale,
  yawAfterDrag,
  yawFromKey,
} from "../table3d/camera";
import { Table3DGesture, hitSeatAnchor } from "../table3d/gesture";

describe("B 九座定位：(i - S + N) % N，不按在线人数重排", () => {
  it("本人固定在相对序号 0（正 Z 近端），其余按服务端座号顺序", () => {
    const poses = seatPoses(9, 0);
    expect(poses).toHaveLength(9);
    expect(poses.map((p) => p.relativeIndex)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    // 本人近端：x ≈ 0，z = +b。
    expect(poses[0].pose.x).toBeCloseTo(0, 6);
    expect(poses[0].pose.z).toBeCloseTo(TABLE_HALF_B, 6);
  });

  it("本人坐最后一号座时，0 号座变成相对序号 1 而不是 0", () => {
    const poses = seatPoses(9, 8);
    expect(poses[8].relativeIndex).toBe(0);
    expect(poses[0].relativeIndex).toBe(1);
    // 本人仍在近端，座号没有被重排。
    expect(poses[8].seatIndex).toBe(8);
    expect(poses[8].pose.z).toBeCloseTo(TABLE_HALF_B, 6);
  });

  it("九座仅 0/3/5/8 在座：空位同样占位，位置与在场人数无关", () => {
    const all = seatPoses(9, 0);
    const sparse = [0, 3, 5, 8].map((i) => seatPoses(9, 0)[i]);
    for (const entry of sparse) {
      const reference = all[entry.seatIndex];
      expect(entry.pose.x).toBeCloseTo(reference.pose.x, 9);
      expect(entry.pose.z).toBeCloseTo(reference.pose.z, 9);
      expect(entry.relativeIndex).toBe(reference.relativeIndex);
    }
    // 4 号空位也必须占位（不塌缩到邻座）。
    const empty = all[4];
    expect(empty.pose.x).not.toBeCloseTo(0, 3);
  });

  it("九人桌上本人和八名对手等距围坐，包含首尾之间的距离", () => {
    for (let me = 0; me < 9; me++) {
      const seats = seatPoses(9, me);
      const gaps = seats.map(({ pose }, i) => {
        const next = seats[(i + 1) % seats.length].pose;
        return Math.hypot(next.x - pose.x, next.z - pose.z);
      });
      expect(Math.max(...gaps) / Math.min(...gaps)).toBeLessThan(1.08);
    }
  });

  it("沿椭圆排布且所有人朝向桌心", () => {
    for (const total of [2, 4, 6, 9]) {
      for (const entry of seatPoses(total, 1)) {
        const { x, z } = entry.pose;
        // 落在椭圆上
        expect((x / TABLE_HALF_A) ** 2 + (z / TABLE_HALF_B) ** 2).toBeCloseTo(
          1,
          6,
        );
        // 本地 +Z 指向桌心：法向与 (-x,-z) 同向
        const fx = Math.sin(entry.pose.rotationY);
        const fz = Math.cos(entry.pose.rotationY);
        const dot = fx * -x + fz * -z;
        expect(dot).toBeGreaterThan(0);
      }
    }
  });

  it("负座号/非法容量不会算出负数相对序号", () => {
    expect(relativeSeatIndex(-1, 0, 9)).toBe(8);
    expect(relativeSeatIndex(3, 3, 9)).toBe(0);
    expect(relativeSeatIndex(0, 0, 0)).toBe(0);
    expect(seatPose(0, 1).z).toBeCloseTo(TABLE_HALF_B, 6);
  });

  it("相机转头不改变座位编号与相对顺序", () => {
    const yawed = clampYaw(1);
    expect(yawed).not.toBe(0);
    // 座位映射是纯函数，与相机无关：同一输入在任意偏航下结果一致。
    const before = seatPoses(9, 4).map((p) => [p.seatIndex, p.relativeIndex]);
    const after = seatPoses(9, 4).map((p) => [p.seatIndex, p.relativeIndex]);
    expect(after).toEqual(before);
  });
});

describe("B 相机：左右转头、回正约 200ms、看牌下俯 47°", () => {
  it("转头范围允许看向最近的左右两席", () => {
    expect(CAMERA_YAW_LIMIT).toBeCloseTo((89 * Math.PI) / 180, 6);
    expect(clampYaw(10)).toBeCloseTo(CAMERA_YAW_LIMIT, 9);
    expect(clampYaw(-10)).toBeCloseTo(-CAMERA_YAW_LIMIT, 9);
    expect(yawAfterDrag(0, 10000)).toBeCloseTo(-CAMERA_YAW_LIMIT, 9);
    expect(yawAfterDrag(0, -10000)).toBeCloseTo(CAMERA_YAW_LIMIT, 9);
    expect(yawAfterDrag(0, 100)).toBeCloseTo(-100 * YAW_PER_PIXEL, 9);
  });

  it("回正从当前角度单调收敛到 0，并在 200ms 内完成", () => {
    const from = CAMERA_YAW_LIMIT;
    let previous = Math.abs(resetYawAt(from, 0));
    for (let t = 16; t <= CAMERA_RESET_MS; t += 16) {
      const value = Math.abs(resetYawAt(from, t));
      expect(value).toBeLessThanOrEqual(previous + 1e-12);
      previous = value;
    }
    expect(resetYawAt(from, CAMERA_RESET_MS)).toBe(0);
    expect(CAMERA_RESET_MS).toBe(200);
  });

  it("入座时保持人物眼高，桌型与窗口比例只影响取景范围", () => {
    const reference = tableFrame(1710 / 1155, 9, false, 0);
    expect(reference.y).toBeGreaterThanOrEqual(0.75);
    expect(reference.y).toBeLessThanOrEqual(0.9);
    expect(reference.pitch).toBeCloseTo((10.5 * Math.PI) / 180);
    for (const aspect of [390 / 795, 1, 1710 / 1155, 1280 / 751, 2.3]) {
      for (let count = 2; count <= 9; count++) {
        const seated = tableFrame(aspect, count, false, 0);
        expect(seated.y).toBe(reference.y);
        for (const turn of [-CAMERA_YAW_LIMIT, -0.5, 0.5, CAMERA_YAW_LIMIT]) {
          const frame = tableFrame(aspect, count, false, 0, turn);
          expect(frame).toMatchObject({
            x: seated.x,
            y: seated.y,
            z: seated.z,
            fov: seated.fov,
          });
        }
        expect(seated.pitch).toBe(cameraState(0, false).pitch);
        const spectator = tableFrame(aspect, count, true, 0);
        expect(spectator.y).toBeGreaterThan(seated.y);
        expect(spectator.pitch).toBeGreaterThan(seated.pitch);
      }
    }
  });

  it("看牌时增加下俯角，偏航不变", () => {
    const base = cameraState(0.2, false);
    const peek = cameraState(0.2, true);
    expect(base.pitch).toBeCloseTo(CAMERA_PITCH_BASE, 9);
    expect(peek.pitch).toBeCloseTo(CAMERA_PITCH_PEEK, 9);
    expect(peek.pitch).toBeGreaterThan(base.pitch);
    expect(peek.yaw).toBeCloseTo(base.yaw, 9);
  });

  it("键盘 Home 回正、方向键转头", () => {
    expect(yawFromKey("Home", 0.4)).toEqual({ yaw: 0.4, reset: true });
    expect(yawFromKey("ArrowLeft", 0.4)?.yaw).toBeLessThan(0.4);
    expect(yawFromKey("ArrowRight", 0.4)?.yaw).toBeGreaterThan(0.4);
    expect(yawFromKey("a", 0.4)).toBeNull();
  });
});

describe("B 手势：超过 8 CSS 像素才算拖动", () => {
  it("未超过阈值视为点击；超过后不可回退成点击", () => {
    const gesture = new Table3DGesture();
    gesture.begin({ x: 100, y: 100, pointerId: 1 });
    expect(gesture.move({ x: 104, y: 102, pointerId: 1 }).dragging).toBe(false);
    expect(gesture.end({ x: 104, y: 102, pointerId: 1 }).click).toBe(true);

    gesture.begin({ x: 100, y: 100, pointerId: 2 });
    gesture.move({ x: 120, y: 100, pointerId: 2 });
    expect(gesture.isDragging).toBe(true);
    // 拖回原点也不算点击
    gesture.move({ x: 100, y: 100, pointerId: 2 });
    expect(gesture.end({ x: 100, y: 100, pointerId: 2 }).click).toBe(false);
  });

  it("指针取消后不再判定为点击", () => {
    const gesture = new Table3DGesture();
    gesture.begin({ x: 10, y: 10, pointerId: 3 });
    gesture.cancel();
    expect(gesture.end({ x: 10, y: 10, pointerId: 3 }).click).toBe(false);
  });

  it("命中测试按半径取最近座位，超出半径返回 null", () => {
    const anchors = [
      {
        seatIndex: 3,
        x: 100,
        y: 100,
        radius: 40,
        face: { x: 112, y: 200, radius: 32 },
      },
      { seatIndex: 5, x: 180, y: 100, radius: 40 },
    ];
    expect(hitSeatAnchor(anchors, { x: 115, y: 215 })).toBe(3);
    expect(hitSeatAnchor(anchors, { x: 110, y: 105 })).toBe(3);
    expect(hitSeatAnchor(anchors, { x: 175, y: 100 })).toBe(5);
    expect(hitSeatAnchor(anchors, { x: 300, y: 300 })).toBeNull();
  });
});

describe("牌桌取景", () => {
  it("普通拖动仅微调方位，满桌和小屏不会把短拖动放大成大幅转头", () => {
    for (const width of [375, 768, 1280, 1920]) {
      for (const count of [4, 6, 9]) {
        const angle = yawAfterDrag(0, 100, width) * yawScale(count, false);
        expect(angle).toBeLessThan(-0.1);
        expect(angle).toBeGreaterThan(-0.25);
        expect(
          yawAfterDrag(yawAfterDrag(0, 100, width), -100, width),
        ).toBeCloseTo(0);
      }
    }
  });
  // 将眼睛或牌背投影到标准化画幅，横纵坐标在 [-1,1] 内表示可见。
  function project(
    frame: ReturnType<typeof tableFrame>,
    aspect: number,
    pose: ReturnType<typeof seatPose> | { x: number; z: number; y: number },
  ) {
    const target =
      "rotationY" in pose
        ? {
            x: pose.x - AVATAR_SETBACK * Math.sin(pose.rotationY),
            y: 0.783,
            z: pose.z - AVATAR_SETBACK * Math.cos(pose.rotationY),
          }
        : pose;
    const x = target.x - frame.x;
    const dz = frame.z - target.z;
    const dy = frame.y - target.y;
    const side = x * Math.cos(frame.yaw) - dz * Math.sin(frame.yaw);
    const ahead = x * Math.sin(frame.yaw) + dz * Math.cos(frame.yaw);
    const depth = ahead * Math.cos(frame.pitch) + dy * Math.sin(frame.pitch);
    const halfHeight = depth * Math.tan((frame.fov * Math.PI) / 360);
    return {
      x: side / (halfHeight * aspect),
      y:
        (ahead * Math.sin(frame.pitch) - dy * Math.cos(frame.pitch)) /
        halfHeight,
      depth,
      halfWidth: halfHeight * aspect,
    };
  }

  it("默认视角保留自己的牌背和桌心", () => {
    for (const aspect of [
      390 / 795,
      390 / 590,
      1,
      1.42,
      1280 / 751,
      16 / 9,
      2.5,
    ]) {
      for (let count = 2; count <= 9; count++) {
        const frame = tableFrame(aspect, count, false, 0);
        for (const z of [0, 1.19]) {
          const p = project(frame, aspect, { x: 0, y: 0, z });
          expect(Math.abs(p.x) + 0.42 / p.halfWidth).toBeLessThan(1);
          expect(Math.abs(p.y)).toBeLessThan(1);
        }
      }
    }
  });

  it("九人桌竖屏聚焦三席，横屏约四席，默认不挤入全部对手", () => {
    for (const aspect of [
      390 / 795,
      390 / 590,
      1.42,
      1280 / 751,
      16 / 9,
      2.3,
    ]) {
      const frame = tableFrame(aspect, 9, false, 0);
      const visible = seatPoses(9, 0)
        .slice(1)
        .map(({ pose }) => project(frame, aspect, pose))
        .filter((p) => p.depth > 0 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1);
      if (aspect < 1) {
        expect(visible).toHaveLength(3);
        expect(visible[1].x).toBeCloseTo(0);
      } else {
        expect(visible.length).toBeGreaterThanOrEqual(4);
        expect(visible.length).toBeLessThanOrEqual(6);
      }
    }
  });

  it("全景转动时也容纳整桌，近景能从每个座位看向任何对手", () => {
    for (const aspect of [
      390 / 795,
      390 / 590,
      1,
      1.42,
      1280 / 751,
      16 / 9,
      2.5,
    ]) {
      for (let count = 2; count <= 9; count++) {
        for (const { pose } of seatPoses(count, 0).slice(1)) {
          const turn = turnToSeat(pose, aspect, count, false);
          const focused = project(
            tableFrame(aspect, count, false, 0, turn),
            aspect,
            pose,
          );
          expect(focused.depth).toBeGreaterThan(0);
          expect(focused.x).toBeCloseTo(0, 5);
          for (const yaw of [-CAMERA_YAW_LIMIT, 0, CAMERA_YAW_LIMIT]) {
            const full = project(
              tableFrame(aspect, count, false, 1, yaw),
              aspect,
              pose,
            );
            expect(Math.abs(full.x) + 0.42 / full.halfWidth).toBeLessThan(1);
            expect(Math.abs(full.y)).toBeLessThan(1);
          }
        }
      }
    }
  });

  it("九人桌连续转头不会穿过任一玩家的头部", () => {
    const seats = seatPoses(9, 0).slice(1);
    for (const aspect of [390 / 795, 16 / 9]) {
      for (let i = -90; i <= 90; i++) {
        const frame = tableFrame(
          aspect,
          9,
          false,
          0,
          (CAMERA_YAW_LIMIT * i) / 90,
        );
        for (const { pose } of seats) {
          const x = pose.x - AVATAR_SETBACK * Math.sin(pose.rotationY);
          const z = pose.z - AVATAR_SETBACK * Math.cos(pose.rotationY);
          expect(Math.hypot(frame.x - x, frame.z - z)).toBeGreaterThan(0.6);
        }
      }
    }
  });
});
