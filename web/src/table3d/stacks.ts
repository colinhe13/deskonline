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
  const palette = [
    ...["#117651", "#d14b1b", "#cf9421", "#763eb7", "#547eaf"].map(
      (color, i) => {
        const { edge, face } = chipTextures(
          color,
          ["25K", "5K", "1K", "500", "•"][i],
        );
        shared.push(edge, face);
        return [
          new T.MeshStandardMaterial({ map: edge }),
          new T.MeshStandardMaterial({ map: face }),
          finish(0x211522),
        ];
      },
    ),
  ];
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
    for (const [i, { index, count }] of piles.entries()) {
      const dx = (i - (piles.length - 1) * 0.5) * 0.127;
      const dz = (i % 2) * 0.042;
      const chips = new T.InstancedMesh(disk, palette[index], count);
      chips.name = "chip-stack";
      for (let j = 0; j < count; j++) {
        const m = new T.Matrix4().makeRotationY(j * 0.57);
        m.setPosition(dx, (j + 0.53) * 0.015, dz);
        chips.setMatrixAt(j, m);
      }
      group.add(chips);
      shadow(group, dx, dz, 0.2, 0.19);
    }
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
