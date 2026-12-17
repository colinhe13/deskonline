import { describe, it, expect } from "vitest";
import { gazeFocus, headTurn } from "../table3d/gaze";
import { turnToSeat } from "../table3d/camera";
import { seatPose, seatPoses } from "../table3d/layout";

describe("全桌视线", () => {
  it("四至九座在不同宽高比下看向任意座位都能还原座号", () => {
    for (const aspect of [0.52, 1, 1.7, 2.1]) {
      for (let n = 4; n <= 9; n++)
        for (let i = 1; i < n; i++) {
          const angle = turnToSeat(seatPose(i, n), aspect, n, false);
          expect(gazeFocus(angle, aspect, n)).toBeCloseTo(i);
        }
    }
  });
  it("从不同座位观看，目标方向与模型朝向一致，不会反转", () => {
    for (let viewer = 0; viewer < 9; viewer++) {
      const poses = seatPoses(9, viewer).map((s) => s.pose);
      for (let from = 0; from < 9; from++) {
        const left = headTurn(poses, from, 1),
          right = headTurn(poses, from, 8);
        // 模型本地前向是 +Z，向左邻座转时绕 Y 轴为正。
        expect(left).toBeGreaterThan(0);
        expect(right).toBeLessThan(0);
        expect(Math.abs(left)).toBeLessThanOrEqual(1.38);
        expect(Math.abs(right)).toBeLessThanOrEqual(1.38);
        const near = headTurn(poses, from, 4.99);
        expect(Math.abs(near - headTurn(poses, from, 5.01))).toBeLessThan(0.04);
      }
    }
  });
});
