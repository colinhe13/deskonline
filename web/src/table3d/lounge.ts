import * as T from "three";
import { skylineTexture, feltTexture } from "./artwork";
import { TABLE_HALF_A, TABLE_HALF_B } from "./layout";

export function mesh(
  parent: T.Object3D,
  geometry: T.BufferGeometry,
  material: T.Material | T.Material[],
  x: number,
  y: number,
  z: number,
) {
  const object = new T.Mesh(geometry, material);
  object.position.set(x, y, z);
  parent.add(object);
  return object;
}
export function finish(color: number, roughness = 0.65, metalness = 0) {
  return new T.MeshStandardMaterial({ color, roughness, metalness });
}
export function oval(
  p: T.Object3D,
  m: T.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) {
  const o = mesh(p, new T.SphereGeometry(1, 16, 12), m, x, y, z);
  o.scale.set(w, h, d);
  return o;
}
export function cylinder(
  p: T.Object3D,
  m: T.Material,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  r2 = r,
) {
  return mesh(p, new T.CylinderGeometry(r, r2, h, 32), m, x, y, z);
}
// 毡面是所有物件的零高度，桌沿用恒定半径的管线，避免椭圆缩放压扁截面。
export function buildLounge(root: T.Group, textures: T.Texture[]) {
  const sky = skylineTexture(),
    felt = feltTexture();
  textures.push(sky, felt);
  const mint = finish(0x48e6c9, 0.33, 0.25),
    dark = finish(0x13334f),
    wall = finish(0x246987),
    porcelain = finish(0xeaf6ff, 0.5);
  const skyline = mesh(
    root,
    new T.CylinderGeometry(9, 9, 14, 128, 1, true),
    new T.MeshBasicMaterial({ map: sky, side: T.BackSide }),
    0,
    3.95,
    0,
  );
  skyline.rotation.y = 0.14;
  // 轻量的临海会所。中央开间对准桌心，两侧的斜柱、低栏与绿植围合座区。
  const leaves = [finish(0x138568), finish(0x42c690)];
  const panes = 10,
    half = Math.PI / panes,
    span = 9.2 * Math.tan(half);
  for (let i = -4; i <= 5; i++) {
    const p = new T.Group();
    p.rotation.y = i * 2 * half;
    root.add(p);
    const beam = mesh(
      p,
      new T.BoxGeometry(0.125, 10, 0.16),
      porcelain,
      span / 2,
      1,
      -4.6,
    );
    beam.rotation.z = i % 2 ? 0.14 : -0.14;
    mesh(p, new T.BoxGeometry(span + 0.02, 1.14, 0.2), wall, 0, -0.34, -4.6);
    mesh(
      p,
      new T.BoxGeometry(span + 0.04, 0.08, 0.27),
      porcelain,
      0,
      0.245,
      -4.6,
    );
    mesh(p, new T.BoxGeometry(span + 0.04, 0.035, 0.24), mint, 0, 0.155, -4.6);
    mesh(
      p,
      new T.BoxGeometry(span + 0.07, 0.29, 0.34),
      porcelain,
      0,
      2.7,
      -4.6,
    );
    mesh(p, new T.BoxGeometry(span + 0.07, 0.085, 0.35), mint, 0, 2.51, -4.6);
    if (Math.abs(i) % 2 === 1 && Math.abs(i) < 5) {
      for (let j = 0; j < 12; j++) {
        const leaf = oval(
          p,
          leaves[j % 2],
          0,
          0.47 + 0.11 * Math.sin(j * 3),
          -3.8,
          0.09,
          0.47 + 0.14 * Math.sin(j * 11),
          0.073,
        );
        leaf.rotation.z = Math.cos(j * 4) * 1.2;
        leaf.rotation.x = Math.sin(j) * 0.48;
      }
      cylinder(p, porcelain, 0, 0.04, -3.8, 0.31, 0.67, 0.25);
    }
  }
  // 全景下可见的环形地毯与桌面同心，地板外缘始终在窗墙之外。
  mesh(
    root,
    new T.CircleGeometry(10, 80),
    finish(0x9fdad5),
    0,
    -0.86,
    0,
  ).rotation.x = -Math.PI / 2;
  for (const [inner, outer, color] of [
    [3.89, 3.95, 0xdef5ef],
    [3.62, 3.89, 0x139ca4],
    [0, 3.62, 0x145878],
  ]) {
    const rug = mesh(
      root,
      new T.RingGeometry(inner, outer, 96),
      finish(color),
      0,
      -0.859,
      0,
    );
    rug.rotation.x = -Math.PI / 2;
    rug.scale.y = 0.87;
  }
  cylinder(root, dark, 0, -0.548, 0, 1, 0.58, 0.85).scale.set(1.94, 1, 1.42);
  cylinder(root, mint, 0, -0.313, 0, 1, 0.023).scale.set(1.99, 1, 1.46);
  const cloth = mesh(
    root,
    new T.CircleGeometry(1, 144),
    new T.MeshStandardMaterial({ map: felt, roughness: 1 }),
    0,
    0,
    0,
  );
  cloth.rotation.x = -Math.PI / 2;
  cloth.scale.set(TABLE_HALF_A, TABLE_HALF_B, 1);
  cloth.receiveShadow = true;
  mesh(
    root,
    new T.CylinderGeometry(1, 1, 0.25, 128),
    dark,
    0,
    -0.14,
    0,
  ).scale.set(2.28, 1, 1.65);
  function trim(y: number, r: number, w: number, m: T.Material) {
    const curve = new T.CatmullRomCurve3(
      Array.from(
        { length: 96 },
        (_, i) =>
          new T.Vector3(
            2.21 * r * Math.cos((i * Math.PI) / 48),
            y,
            1.57 * r * Math.sin((i * Math.PI) / 48),
          ),
      ),
      true,
    );
    mesh(root, new T.TubeGeometry(curve, 176, w, 10, true), m, 0, 0, 0);
  }
  trim(0.016, 1, 0.09, finish(0x12314e, 0.47));
  trim(0.043, 0.955, 0.016, mint);
  trim(0.106, 1, 0.007, porcelain);
}
