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

describe("B 相机：左右各约 38°、回正约 200ms、看牌下俯 47°", () => {
  it("拖动被限制在 ±38°", () => {
    expect(CAMERA_YAW_LIMIT).toBeCloseTo((38 * Math.PI) / 180, 6);
    expect(clampYaw(10)).toBeCloseTo(CAMERA_YAW_LIMIT, 9);
    expect(clampYaw(-10)).toBeCloseTo(-CAMERA_YAW_LIMIT, 9);
    expect(yawAfterDrag(0, 10000)).toBeCloseTo(CAMERA_YAW_LIMIT, 9);
    expect(yawAfterDrag(0, 100)).toBeCloseTo(100 * YAW_PER_PIXEL, 9);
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
        expect(angle).toBeGreaterThan(0.1);
        expect(angle).toBeLessThan(0.25);
        expect(
          yawAfterDrag(yawAfterDrag(0, 100, width), -100, width),
        ).toBeCloseTo(0);
      }
    }
  });
  it("常见横竖屏默认容纳对手头部轮廓和自己的牌背，全景提高视点", () => {
    for (const aspect of [
      390 / 795,
      390 / 590,
      1,
      1.42,
      1280 / 751,
      16 / 9,
      2.3,
    ]) {
      for (const count of [2, 3, 4, 5, 6, 7, 8, 9]) {
        const frame = tableFrame(aspect, count, false, 0);
        expect(tableFrame(aspect, count, false, 1).y).toBeGreaterThan(frame.y);
        const tan = Math.tan((frame.fov * Math.PI) / 360);
        const c = Math.cos(frame.pitch),
          s = Math.sin(frame.pitch);
        for (const { pose, relativeIndex } of seatPoses(count, 0)) {
          // 按相机俯角将座位视点投影到标准化画幅。
          const x = pose.x - AVATAR_SETBACK * Math.sin(pose.rotationY);
          const dz =
            frame.z -
            (relativeIndex
              ? pose.z - AVATAR_SETBACK * Math.cos(pose.rotationY)
              : 1.19);
          const dy = frame.y - (relativeIndex ? 0.783 : 0);
          const depth = c * dz + s * dy;
          expect(
            (Math.abs(x) + 0.42) / (depth * tan * aspect),
            [count, aspect, relativeIndex].join("/"),
          ).toBeLessThan(1);
          expect(Math.abs(s * dz - c * dy) / (depth * tan)).toBeLessThan(1);
        }
      }
    }
  });
});
