import { BufferGeometry, Float32BufferAttribute } from "three";

// 第一人称与 GLB 共用一张连续的手部网格。局部原点在腕心，+Z 指向中指，+Y 为手背。
// 先建四边形控制网，掌缘同时作为五指的第一圈，指缝处共用顶点。
export function handMesh(side, firstPerson) {
  const points = [],
    faces = [],
    neighbors = [],
    colors = [];
  function vertex(x, y, z) {
    neighbors.push(new Set());
    if (firstPerson) colors.push(1, 1, 1);
    return points.push([x, y, z]) - 1;
  }
  function polygon(...ids) {
    for (let i = 0; i < ids.length; i++) {
      const a = ids[i],
        b = ids[(i + 1) % ids.length];
      neighbors[a].add(b);
      neighbors[b].add(a);
    }
    for (let i = 1; i < ids.length - 1; i++)
      faces.push(ids[0], ids[i], ids[i + 1]);
  }
  function bridge(a, b, count = a.length) {
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % a.length;
      polygon(a[i], b[i], b[j], a[j]);
    }
  }
  // 由手腕展宽至掌骨，掌背拱起，外侧略向小指收低。内侧留出虎口。
  const palm = [];
  for (const [z, center, width, height, lift] of [
    [-22, 2, 36, 28, 0],
    [1, 0, 36, 26, 0],
    [18, -2, 39, 25, 0],
    [33, -3, 43, 24, 1],
    [47, -3, 47, 23, 2],
    [60, -2, 49, 22, 3],
    [71, 0, 49, 21, 4],
    [83, 0, 48, 19, 5],
    [93, 0, 48, 16, 5],
  ]) {
    const row = palm.length;
    const ring = [];
    for (let i = 0; i < 40; i++) {
      // 掌背和掌心各 16 段，两侧各 4 段。
      if (row > 2 && row < 6 && i > 36) break;
      const u =
        i <= 16 ? i / 8 - 1 : i <= 20 ? 1 : i <= 36 ? 1 - (i - 20) / 8 : -1;
      const v =
        i <= 16
          ? 1
          : i <= 20
            ? 1 - (i - 16) / 2
            : i <= 36
              ? -1
              : (i - 36) / 2 - 1;
      const arch = u * u;
      ring.push(
        vertex(
          center + width * u * (1 + 0.045 * (1 - v * v)),
          lift + height * v * (1 - 0.42 * arch) - 4 * arch,
          z - Math.max(0, (z - 60) / 33) * (6 * arch + 4 * u),
        ),
      );
    }
    if (row) bridge(palm[row - 1], ring, row > 2 && row <= 6 ? 36 : 40);
    palm.push(ring);
  }
  const base = vertex(2, 0, -22);
  palm[0].forEach((id, i) => polygon(base, id, palm[0][(i + 1) % 40]));

  // 截面沿指骨逐渐收窄，末节下弯；指腹比手背侧饱满。
  function digit(root, sections, angle = 0) {
    let prev = root;
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    // 对手只保留 8 边截面和主要弯折处，九人桌不重复渲染近景的细分。
    const sides = firstPerson ? 16 : 8;
    for (const [step, [x, y, z, w, h]] of sections.entries()) {
      if (!firstPerson && step % 2 && step < sections.length - 1) continue;
      const ring = Array.from({ length: sides }, (_, i) => {
        const a = (i * 2 * Math.PI) / sides - Math.PI / 4;
        const dx = w * Math.sin(a);
        const index = vertex(x + dx * cos, y + h * Math.cos(a), z + dx * sin);
        // 近景用顶点色压暗指缝，给指甲留一层微亮的暖色，不增加额外绘制。
        if (firstPerson) {
          const nail =
            step >= sections.length - 4 &&
            step < sections.length - 1 &&
            i >= 1 &&
            i <= 3;
          const shade = step === 0 ? 0.81 : step === 1 ? 0.93 : 1;
          colors.splice(
            index * 3,
            3,
            ...(nail ? [1.12, 1.23, 1.32] : [shade, shade, shade]),
          );
        }
        return index;
      });
      if (prev.length === ring.length) bridge(prev, ring);
      else {
        // 16 个指根顶点过渡到 8 个指节顶点，保留共享边，避免裂缝。
        for (let i = 0; i < sides; i++) {
          const j = (i + 1) % sides,
            mid = prev[2 * i + 1];
          polygon(prev[2 * i], ring[i], mid);
          polygon(mid, ring[i], ring[j]);
          polygon(mid, ring[j], prev[2 * j]);
        }
      }
      prev = ring;
    }
    const [x, y, z] = sections.at(-1);
    const tip = vertex(x - sin, y - 1, z + cos);
    prev.forEach((id, i) => polygon(id, tip, prev[(i + 1) % sides]));
  }
  const edge = palm.at(-1);
  const seams = [[edge[39], edge[38], edge[37]]];
  for (const i of [4, 8, 12]) {
    const [x, y, z] = points[edge[i]],
      lower = points[edge[36 - i]][1];
    seams.push(
      [0.25, 0.5, 0.75].map((t) => vertex(x, y + (lower - y) * t, z - 7)),
    );
  }
  seams.push(edge.slice(17, 20));
  for (let k = 0; k < 4; k++) {
    const start = 4 * k;
    const root = [
      ...edge.slice(start, start + 5),
      ...seams[k + 1],
      ...edge.slice(32 - start, 37 - start),
      ...seams[k].slice().reverse(),
    ];
    const x = (k - 1.5) * 24,
      length = [82, 91, 84, 66][k],
      spread = [-8, -2, 4, 10][k],
      radius = [11.8, 12, 11.3, 9.9][k];
    const [, , z] = points[edge[start + 2]];
    digit(
      root,
      [
        [0.12, 5, 1],
        [0.34, 3, 0.97],
        [0.51, 0, 0.94],
        [0.68, -5, 0.9],
        [0.81, -11, 0.88],
        [0.9, -15, 0.86],
        [0.97, -17, 0.68],
        [1, -18, 0.38],
      ].map(([t, y, r]) => [
        x + spread * t,
        y - 3 * (x / 36) ** 2,
        z + length * t,
        radius * r,
        radius * r * 1.05,
      ]),
    );
  }
  const thumb = [
    ...palm.slice(2, 7).map((r) => r[0]),
    palm[6][39],
    palm[6][38],
    palm[6][37],
    ...palm
      .slice(2, 7)
      .reverse()
      .map((r) => r[36]),
    ...palm[2].slice(37),
  ];
  digit(
    thumb,
    [
      [-54, -4, 59, 20, 18],
      [-63, -8, 73, 17, 16],
      [-72, -13, 88, 15, 15],
      [-79, -19, 101, 14, 14],
      [-83, -23, 113, 13, 13],
      [-85, -26, 120, 11, 10],
      [-86, -27, 124, 6, 5],
    ],
    0.52,
  );

  // 按四边形邻接关系圆滑指蹼，不受三角剖分方向影响。
  for (let pass = 0; pass < 2; pass++) {
    const next = points.map((p, i) =>
      p.map((v, axis) => {
        let sum = 0;
        for (const j of neighbors[i]) sum += points[j][axis];
        const weight = firstPerson ? 0.52 : 0.35;
        return v * (1 - weight) + (weight * sum) / neighbors[i].size;
      }),
    );
    points.splice(0, points.length, ...next);
  }
  const position = points.flatMap(([x, y, z]) =>
    firstPerson
      ? [side * x * 0.00198, y * 0.00192, 0.153 - z * 0.002]
      : [
          side * (0.226 + x * 0.00147 - 0.00014 * Math.min(112, z)),
          0.149 + y * 0.00136 - 0.00011 * z,
          0.412 + z * 0.00108,
        ],
  );
  // 镜像时同时反转绕序，确保两手外表面都朝外。
  if ((firstPerson ? -side : side) < 0) faces.reverse();
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  if (firstPerson)
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  return geometry;
}
