import * as T from "three";
import { chipTextures, contactTexture } from "./artwork";
import { mesh, finish } from "./lounge";

import { CHIP_TIERS, decomposeChips } from "./chips";
// 复用牌桌面额和零头兜底规则，精确余额由名牌显示。
export function splitStack(amount: number) {
  return decomposeChips(amount).map(({ tier, count }) => ({
    index: CHIP_TIERS.indexOf(tier),
    count,
  }));
}
export function createStacks(shared: T.Texture[]) {
  // 收窄上下边缘，在同一份实例几何上形成小倒角。
  const segments = 32,
    ring = segments + 1;
  const disk = new T.CylinderGeometry(0.054, 0.054, 0.015, segments, 3);
  const vertices = disk.attributes.position;
  for (let i = ring; i < 3 * ring; i++) {
    vertices.setXYZ(
      i,
      (vertices.getX(i) * 56) / 54,
      Math.sign(vertices.getY(i)) * 0.0058,
      (vertices.getZ(i) * 56) / 54,
    );
  }
  disk.computeVertexNormals();
  const shadowMap = contactTexture();
  shared.push(shadowMap);
  const palette = CHIP_TIERS.map(({ color, label }) => {
    const { edge, face } = chipTextures(color, label);
    shared.push(edge, face);
    return [
      new T.MeshStandardMaterial({ map: edge }),
      new T.MeshStandardMaterial({ map: face }),
      finish(0x211522),
    ];
  });
  const shade = new T.MeshBasicMaterial({
    map: shadowMap,
    transparent: true,
    depthWrite: false,
  });
  const plane = new T.PlaneGeometry();
  function shadow(
    parent: T.Object3D,
    x: number,
    z: number,
    w: number,
    h: number,
  ) {
    const o = mesh(parent, plane, shade, x, 0.001, z);
    o.userData.sharedStack = true;
    o.rotation.x = -Math.PI / 2;
    o.scale.set(w, h, 1);
    return o;
  }
  function stack(parent: T.Object3D, value: number, x: number, z: number) {
    const group = new T.Group();
    parent.add(group);
    group.position.set(x, 0, z);
    const piles = splitStack(value);
    // 每种面额单独占列，超过 13 枚的同面额筹码再均分成相邻的几摞。
    const columns = piles.reduce((sum, p) => sum + Math.ceil(p.count / 13), 0);
    const rows = Math.ceil(columns / 3);
    // 多面额极大余额时整体等比收紧；不丢枚数，也不混摞。
    const radius =
      Math.hypot(columns >= 3 ? 0.12 : 0.06, Math.max(0, rows - 1) * 0.06) +
      0.056;
    const fit = Math.min(1, 0.23 / radius);
    const positions = Array.from({ length: columns }, (_, i) => {
      const n = Math.min(3, columns - 3 * Math.floor(i / 3));
      const dx = ((i % 3) - (n - 1) / 2) * 0.12,
        dz = (Math.floor(i / 3) - (rows - 1) / 2) * 0.12;
      shadow(group, dx * fit, dz * fit, 0.18 * fit, 0.18 * fit);
      return { dx, dz, height: 0 };
    });
    const scale = new T.Vector3(fit, fit, fit);
    let cursor = 0;
    for (const { index, count } of piles) {
      const chips = new T.InstancedMesh(disk, palette[index], count);
      chips.name = "chip-stack";
      chips.userData.denomination = CHIP_TIERS[index].value;
      const width = Math.ceil(count / 13);
      for (let j = 0; j < count; j++) {
        const pos = positions[cursor + (j % width)];
        const m = new T.Matrix4().makeRotationY(pos.height * 0.57);
        m.scale(scale);
        m.setPosition(
          pos.dx * fit,
          (pos.height++ + 0.53) * 0.015 * fit,
          pos.dz * fit,
        );
        chips.setMatrixAt(j, m);
      }
      cursor += width;
      group.add(chips);
    }
    group.userData.height =
      Math.max(0, ...positions.map((p) => p.height)) * 0.015 * fit;
    return group;
  }
  function dispose() {
    disk.dispose();
    plane.dispose();
    shade.dispose();
    for (const m of new Set(palette.flat())) m.dispose();
  }
  return { stack, shadow, dispose };
}
