import { handMesh } from "./handMesh.mjs";
import * as T from "three";
import { cylinder, finish, oval, mesh } from "./lounge";

export function playerHand(side: 1 | -1) {
  const p = new T.Group(),
    skin = finish(0xffaf7c),
    coat = finish(0x28465e),
    cuff = finish(0x173249);
  skin.vertexColors = true;
  mesh(p, handMesh(side, true), skin, 0, 0, 0);
  // 手肘自然向外张开，避免广角下袖子从腕部到肩部形成一根长直管。
  const sleeve = cylinder(p, coat, 0, 0, 0, 0.145, 1, 0.128);
  const armSkin = finish(0xf1bd94);
  const forearm = cylinder(p, armSkin, 0, 0, 0, 0.119, 1, 0.098);
  const joint = oval(p, coat, 0, 0, 0, 0.128, 0.128, 0.128);
  const cuffEnd = new T.Vector3(0.009 * side, 0, 0.235);
  const shoulder = new T.Vector3(),
    elbow = new T.Vector3(),
    direction = new T.Vector3(),
    inverse = new T.Quaternion(),
    up = new T.Vector3(0, 1, 0);
  function segment(piece: T.Mesh, from: T.Vector3, to: T.Vector3) {
    direction.subVectors(to, from);
    piece.position.copy(from).lerp(to, 0.5);
    piece.scale.y = direction.length() + 0.016;
    piece.quaternion.setFromUnitVectors(up, direction.normalize());
  }
  function connectShoulder(body: T.Group) {
    inverse.copy(p.quaternion).invert();
    shoulder
      .set(0.333 * side, 0.038, 0)
      .add(body.position)
      .sub(p.position);
    // 推筹与看牌时肘部跟着手腕往前伸，连接点保留在桌沿外侧。
    const resting = T.MathUtils.clamp((p.position.z - 1.05) / 0.46, 0, 1);
    elbow.copy(shoulder).multiplyScalar(0.57);
    elbow.x += side * (0.08 + 0.205 * resting);
    elbow.y -= 0.08 * resting;
    elbow.applyQuaternion(inverse);
    shoulder.applyQuaternion(inverse);
    joint.position.copy(elbow);
    segment(sleeve, elbow, shoulder);
    segment(forearm, cuffEnd, elbow);
  }
  const seam = cylinder(p, cuff, 0.009 * side, 0.001, 0.226, 0.112, 0.087);
  const piping = cylinder(p, coat, 0.009 * side, 0, 0.17, 0.104, 0.018);
  seam.rotation.x = piping.rotation.x = Math.PI / 2;
  function setJacket(wearing: boolean) {
    seam.visible = piping.visible = wearing;
    armSkin.color.copy(wearing ? coat.color : skin.color);
    cuffEnd.z = wearing ? 0.235 : 0.136;
  }
  return { root: p, skin, coat, cuff, connectShoulder, setJacket };
}
// 第一视角只绘制服装和肩部。衣领沿胸前斜面展开，后身延伸到镜头后方。
export function playerTorso(coat: T.Material, cuff: T.Material) {
  const body = new T.Group();
  body.name = "first-person-body";
  body.position.set(0, 0.08, 2.33);
  const trim = new T.Group();
  trim.name = "shirt-trim";
  body.add(trim);
  const ivory = finish(0xffedce),
    brass = finish(0xe8b562, 0.3, 0.4);
  oval(body, coat, 0, -0.08, 0, 0.45, 0.4, 0.45);
  for (const side of [-1, 1]) {
    oval(body, coat, side * 0.333, 0.038, 0, 0.19, 0.22, 0.29);
    // 翻领两翼贴合胸前，同时保留袖口的配色。
    const collar = new T.Shape();
    collar.moveTo(0, 0);
    collar.lineTo(0.18, 0.15);
    collar.lineTo(0.121, -0.05);
    collar.lineTo(0.042, -0.115);
    collar.closePath();
    const lapel = mesh(
      trim,
      new T.ExtrudeGeometry(collar, {
        depth: 0.012,
        bevelThickness: 0.01,
        bevelSize: 0.01,
        bevelSegments: 2,
      }),
      ivory,
      0,
      0.218,
      -0.318,
    );
    lapel.scale.x = side;
    lapel.rotation.x = 0.88;
    oval(
      trim,
      cuff,
      side * 0.051,
      0.175,
      -0.366,
      0.057,
      0.043,
      0.047,
    ).rotation.z = side * 0.39;
  }
  oval(trim, brass, 0, 0.183, -0.4, 0.023, 0.023, 0.025);
  for (let i = 0; i < 2; i++)
    oval(
      trim,
      brass,
      0,
      0.075 - i * 0.098,
      -0.42 - i * 0.027,
      0.014,
      0.014,
      0.014,
    );
  return body;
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
