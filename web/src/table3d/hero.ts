import * as T from "three";
import { cylinder, finish, oval } from "./lounge";

export function playerHand(side: 1 | -1) {
  const p = new T.Group(),
    skin = finish(0xffaf7c),
    coat = finish(0x28465e),
    cuff = finish(0x173249),
    gold = finish(0xffbc57, 0.36, 0.5),
    nail = finish(0xffcfb6);
  oval(p, skin, 0, 0.007, 0.023, 0.109, 0.071, 0.139);
  oval(p, skin, 0, 0, 0.189, 0.093, 0.062, 0.151);
  cylinder(p, coat, side * 0.04, -0.01, 0.64, 0.131, 0.81, 0.103).rotation.set(
    Math.PI / 2,
    0,
    -side * 0.07,
    "YXZ",
  );
  cylinder(p, cuff, 0.009 * side, 0.001, 0.226, 0.112, 0.087).rotation.x =
    Math.PI / 2;
  cylinder(p, gold, 0.009 * side, 0, 0.17, 0.104, 0.018).rotation.x =
    Math.PI / 2;
  for (let k = 0; k < 4; k++) {
    const a = new T.Group();
    p.add(a);
    a.position.set(side * (k - 1.5) * 0.048, 0, -0.043);
    const len = [0.139, 0.156, 0.142, 0.114][k];
    a.rotation.y = -side * (k - 1.5) * 0.069;
    oval(a, skin, 0, 0.017, -len * 0.27, 0.029, 0.032, len * 0.45).rotation.x =
      -0.1;
    oval(a, skin, 0, -0.01, -len * 0.77, 0.026, 0.026, len * 0.37).rotation.x =
      -0.53;
    oval(a, nail, 0, 0.001, -len + 0.016, 0.014, 0.004, 0.019).rotation.x =
      -0.53;
  }
  oval(p, skin, -0.095 * side, -0.01, 0.008, 0.044, 0.041, 0.085).rotation.y =
    side * 0.69;
  oval(p, skin, -0.144 * side, -0.028, -0.066, 0.037, 0.034, 0.069).rotation.y =
    side * 0.32;
  return { root: p, skin, coat, cuff, nail };
}
// 沿牌长等弧长积分，远侧固定，近侧卷起。局部法线从向下转到朝向玩家。
export function bendCard(geometry: T.PlaneGeometry, amount: number) {
  const pos = geometry.getAttribute("position");
  const {
    width,
    height,
    widthSegments: cols,
    heightSegments: rows,
  } = geometry.parameters;
  let y = 0,
    z = 0;
  for (let k = rows; k >= 0; k--) {
    const u = 1 - k / rows,
      angle = amount * (0.04 + 2.35 * Math.min(1, u * 1.63));
    if (k < rows) {
      y += (height / rows) * Math.sin(angle);
      z += (height / rows) * Math.cos(angle);
    }
    for (let j = 0; j <= cols; j++)
      pos.setXYZ(k * (cols + 1) + j, (j / cols - 0.5) * width, y, z);
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}
