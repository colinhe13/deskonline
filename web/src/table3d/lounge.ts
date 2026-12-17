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
  const gold = finish(0xffbe56, 0.3, 0.48),
    dark = finish(0x191629),
    wall = finish(0x161324);
  const skyline = mesh(
    root,
    new T.CylinderGeometry(9, 9, 14, 128, 1, true),
    new T.MeshBasicMaterial({ map: sky, side: T.BackSide }),
    0,
    3.95,
    0,
  );
  skyline.rotation.y = 0.14;
  const globe = new T.MeshBasicMaterial({ color: 0xffeab9 });
  const leaves = [finish(0x102c34), finish(0x193d42)];
  for (let i = -6; i <= 6; i++) {
    const p = new T.Group();
    p.rotation.y = (i * Math.PI * 2) / 13;
    root.add(p);
    mesh(p, new T.BoxGeometry(0.094, 12, 0.14), dark, 0, 1, -4.6);
    mesh(p, new T.BoxGeometry(0.014, 12, 0.04), gold, 0.052, 1, -4.55);
    mesh(p, new T.BoxGeometry(2.34, 1.5, 0.2), wall, 0, -0.47, -4.55);
    mesh(p, new T.BoxGeometry(2.34, 0.026, 0.24), gold, 0, 0.28, -4.55);
    if (Math.abs(i) > 4) continue;
    if (i % 2) {
      const y = 1.51 + 0.08 * Math.cos(i * 4);
      cylinder(p, dark, 0.23, 4.7, -3.42, 0.012, 6.3);
      cylinder(p, gold, 0.23, y + 0.17, -3.42, 0.063, 0.23);
      oval(p, globe, 0.23, y, -3.42, 0.173, 0.165, 0.173);
      cylinder(p, dark, 0.23, y + 0.08, -3.42, 0.12, 0.14, 0.24);
      cylinder(p, gold, 0.23, y + 0.011, -3.42, 0.241, 0.017);
    } else if (i !== 0) {
      for (let j = 0; j < 12; j++) {
        const leaf = oval(
          p,
          leaves[j % 2],
          0,
          0.52 + 0.23 * Math.sin(j * 3),
          -3.8,
          0.09,
          0.63 + 0.21 * Math.sin(j * 11),
          0.073,
        );
        leaf.rotation.z = Math.cos(j * 4) * 1.2;
        leaf.rotation.x = Math.sin(j) * 0.48;
      }
      cylinder(p, dark, 0, 0.04, -3.8, 0.31, 0.67, 0.25);
    }
  }
  mesh(root, new T.CircleGeometry(7, 60), wall, 0, -0.86, 0).rotation.x =
    -Math.PI / 2;
  cylinder(root, dark, 0, -0.548, 0, 1, 0.58, 0.85).scale.set(1.94, 1, 1.42);
  cylinder(root, gold, 0, -0.313, 0, 1, 0.023).scale.set(1.99, 1, 1.46);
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
  trim(0.016, 1, 0.09, finish(0x241728, 0.47));
  trim(0.043, 0.955, 0.012, gold);
  trim(0.106, 1, 0.004, finish(0xc68254));
}
