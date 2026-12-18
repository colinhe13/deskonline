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
  const disk = new T.CylinderGeometry(0.056, 0.056, 0.015, 32);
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
    const positions = Array.from({ length: columns }, (_, i) => {
      const n = Math.min(3, columns - 3 * Math.floor(i / 3));
      const dx = ((i % 3) - (n - 1) / 2) * 0.12,
        dz = (Math.floor(i / 3) - (rows - 1) / 2) * 0.12;
      shadow(group, dx, dz, 0.18, 0.18);
      return { dx, dz, height: 0 };
    });
    let cursor = 0;
    for (const { index, count } of piles) {
      const chips = new T.InstancedMesh(disk, palette[index], count);
      chips.name = "chip-stack";
      chips.userData.denomination = CHIP_TIERS[index].value;
      const width = Math.ceil(count / 13);
      for (let j = 0; j < count; j++) {
        const pos = positions[cursor + (j % width)];
        const m = new T.Matrix4().makeRotationY(pos.height * 0.57);
        m.setPosition(pos.dx, (pos.height++ + 0.53) * 0.015, pos.dz);
        chips.setMatrixAt(j, m);
      }
      cursor += width;
      group.add(chips);
    }
    group.userData.height =
      Math.max(0, ...positions.map((p) => p.height)) * 0.015;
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
