// @vitest-environment node
import { expect, it } from "vitest";
import { handMesh } from "../table3d/handMesh.mjs";

it.each([true, false])(
  "第一人称=%s 的左右手均为闭合曲面，镜像后法线朝外",
  (firstPerson) => {
    for (const side of [-1, 1] as const) {
      const geometry = handMesh(side, firstPerson);
      const indices = geometry.index!.array;
      const positions = geometry.getAttribute("position");
      const edges = new Set<string>();
      // 每条边都应被两个相邻三角形反向使用，包含指缝、虎口和腕口。
      for (let i = 0; i < indices.length; i += 3) {
        for (let j = 0; j < 3; j++) {
          const a = indices[i + j],
            b = indices[i + ((j + 1) % 3)];
          if (!edges.delete(b + "," + a)) edges.add(a + "," + b);
        }
      }
      expect(edges.size).toBe(0);
      expect(positions.count - indices.length / 6).toBe(2);
      expect(positions.array.every(Number.isFinite)).toBe(true);
      let top = 0;
      for (let i = 1; i < positions.count; i++) {
        if (positions.getY(i) > positions.getY(top)) top = i;
      }
      expect(geometry.getAttribute("normal").getY(top)).toBeGreaterThan(0);
      geometry.dispose();
    }
  },
);
