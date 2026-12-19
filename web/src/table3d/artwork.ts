import * as THREE from "three";
import type { Table3DCard, Table3DSeat } from "./types";

type Brush = CanvasRenderingContext2D;
function texture(
  w: number,
  h: number,
  paint: (ctx: Brush, w: number, h: number) => void,
) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (g) paint(g, w, h);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function box(
  g: Brush,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  f: string | null,
  b?: string,
  l = 1,
) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  if (f) {
    g.fillStyle = f;
    g.fill();
  }
  if (b) {
    g.strokeStyle = b;
    g.lineWidth = l;
    g.stroke();
  }
}
function text(
  g: Brush,
  str: string,
  x: number,
  y: number,
  sz: number,
  color: string,
  weight = 600,
) {
  g.font = weight + " " + sz + 'px Arial, "PingFang SC", sans-serif';
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = color;
  g.fillText(str, x, y);
}
// 固定种子，换桌或恢复上下文时天空和毡面保持一致。
function noise() {
  let seed = 381;
  return () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296;
}
export function skylineTexture() {
  const rnd = noise();
  // 远景烘在同一圆柱上。低对比的海湾和天际线给前景名签与发型留出轮廓。
  return texture(4096, 1024, (g, w, h) => {
    const sky = g.createLinearGradient(0, 240, 0, 765);
    sky.addColorStop(0, "#258ee3");
    sky.addColorStop(0.68, "#77d7fb");
    sky.addColorStop(1, "#fff7cf");
    g.fillStyle = sky;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 34; i++) {
      const x = rnd() * w,
        y = 345 + rnd() * 305,
        size = 30 + 75 * rnd();
      g.fillStyle = "#ffffffab";
      g.beginPath();
      for (const [k, r] of [
        [-0.72, 0.23],
        [-0.28, 0.48],
        [0.25, 0.32],
        [0.66, 0.18],
      ]) {
        g.moveTo(x + k * size, y);
        g.arc(x + k * size, y, r * size, Math.PI, 2 * Math.PI);
      }
      g.fill();
    }
    g.fillStyle = "#fffbc7";
    g.beginPath();
    g.arc(1660, 570, 42, 0, Math.PI * 2);
    g.fill();
    for (let j = 0; j < 2; j++) {
      g.beginPath();
      g.moveTo(0, 790);
      for (let x = 0; x <= w; x += 4) {
        const a = (x / w) * Math.PI * 2;
        g.lineTo(
          x,
          692 +
            j * 34 +
            22 * Math.sin(8 * a + 2 * j) +
            16 * Math.cos(15 * a) +
            8 * Math.sin(32 * a - j),
        );
      }
      g.lineTo(w, 790);
      g.fillStyle = j ? "#80c9d0" : "#b0dfe3";
      g.fill();
    }
    // 分组的玻璃楼群与开阔水面交替，而非每个座位后都立一栋楼。
    for (let x = 0; x < w;) {
      const height = 35 + rnd() * 132,
        y = 772 - height,
        b = 24 + rnd() * 44;
      box(g, x, y, b, height, 7, "#e4f7f7");
      g.fillStyle = "#78bacc";
      g.fillRect(x + b * 0.52, y + 5, b * 0.45, height - 5);
      g.fillStyle = "#a3dae4";
      g.fillRect(x + 3, y + 5, b * 0.49, height - 5);
      g.fillStyle = "#ffffff89";
      for (let yy = y + 12; yy < 760; yy += 10) g.fillRect(x, yy, b, 2);
      x += b + 3 + (rnd() < 0.24 ? rnd() * 350 : 0);
    }
    const sea = g.createLinearGradient(0, 764, 0, h);
    sea.addColorStop(0, "#4db7d7");
    sea.addColorStop(1, "#007eae");
    g.fillStyle = sea;
    g.fillRect(0, 764, w, h - 764);
    for (let i = 0; i < 520; i++) {
      g.fillStyle = i % 2 ? "#ffffff77" : "#7cece793";
      g.fillRect(rnd() * w, 764 + rnd() * 225, 4 + 38 * rnd(), 2);
    }
    for (let x = 94; x < w; x += 305 + 210 * rnd()) {
      const y = 789 + 45 * rnd();
      g.fillStyle = "#fffef9";
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x, y - 60);
      g.lineTo(x - 23, y);
      g.fill();
      g.fillStyle = "#ffd26c";
      g.beginPath();
      g.moveTo(x + 4, y);
      g.lineTo(x + 4, y - 42);
      g.lineTo(x + 23, y);
      g.fill();
      box(g, x - 26, y + 3, 53, 6, 3, "#fffef9");
    }
  });
}
export function feltTexture() {
  const rnd = noise();
  return texture(2048, 1536, (g, w, h) => {
    const l = g.createRadialGradient(1024, 768, 50, 1024, 768, 1024);
    l.addColorStop(0, "#009688");
    l.addColorStop(0.66, "#007880");
    l.addColorStop(1, "#004668");
    g.fillStyle = l;
    g.fillRect(0, 0, w, h);
    const im = g.getImageData(0, 0, w, h);
    if (im)
      for (let i = 0; i < im.data.length; i += 4) {
        const v = (rnd() - 0.5) * 16;
        for (let j = 0; j < 3; j++) im.data[i + j] += v;
      }
    if (im) g.putImageData(im, 0, 0);
    for (const k of [1, 0.987, 0.738]) {
      g.beginPath();
      g.ellipse(1024, 768, 985 * k, 719 * k, 0, 0, 7);
      g.strokeStyle = "#b0fff4af";
      g.lineWidth = k == 1 ? 5 : 2;
      g.stroke();
    }
    // 跑道刻度环绕下注区，中央留白给公共牌和筹码。
    g.fillStyle = "#c0fff655";
    for (let i = 0; i < 140; i++) {
      const a = (i * Math.PI) / 70;
      g.save();
      g.translate(1024 + 967 * Math.cos(a), 768 + 705 * Math.sin(a));
      g.rotate(a);
      g.fillRect(i % 5 ? -13 : -26, -2, i % 5 ? 13 : 26, 4);
      g.restore();
    }
    g.translate(1024, 1065);
    g.textAlign = "center";
    g.fillStyle = "#c5fff696";
    g.font = "italic 900 59px Arial";
    g.fillText("♠  DeskOnline", 0, 0);
    g.font = "bold 18px Arial";
    g.fillText("T E X A S    H O L D ’ E M", 0, 40);
  });
}
export function cardBackTexture() {
  return texture(320, 448, (g) => {
    box(g, 0, 0, 320, 448, 16, "#fffdfa");
    box(g, 10, 10, 300, 428, 12, "#143e63");
    g.strokeStyle = "#24597a";
    g.lineWidth = 3;
    g.save();
    g.beginPath();
    g.rect(20, 20, 280, 408);
    g.clip();
    for (let k = -450; k < 800; k += 27)
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(k, 0);
        g.lineTo(k + 448 * s, 448);
        g.stroke();
      }
    g.restore();
    box(g, 20, 20, 280, 408, 8, null, "#7feada", 4);
    box(g, 88, 152, 144, 144, 72, "#0f3357", "#7feada", 4);
    text(g, "♠", 160, 226, 98, "#ebfff9");
  });
}
// 用同一套轮廓画角标和牌心，避免手机字体把花色替换成彩色符号。
function pip(
  g: Brush,
  suit: string,
  x: number,
  y: number,
  size: number,
  height = size,
) {
  g.save();
  g.translate(x, y);
  g.scale(size / 100, (y > 224 ? -height : height) / 100);
  g.beginPath();
  if (suit === "diamonds") {
    g.moveTo(0, -53);
    g.lineTo(41, 0);
    g.lineTo(0, 53);
    g.lineTo(-41, 0);
  } else if (suit === "hearts") {
    g.moveTo(0, 48);
    g.bezierCurveTo(-8, 33, -47, 8, -47, -19);
    g.bezierCurveTo(-47, -50, -14, -57, 0, -31);
    g.bezierCurveTo(14, -57, 47, -50, 47, -19);
    g.bezierCurveTo(47, 8, 8, 33, 0, 48);
  } else if (suit === "clubs" || suit === "spades") {
    if (suit === "clubs") {
      for (const [cx, cy] of [
        [0, -26],
        [-24, 10],
        [24, 10],
      ]) {
        g.moveTo(cx + 24, cy);
        g.arc(cx, cy, 24, 0, Math.PI * 2);
      }
      g.moveTo(16, 0);
      g.arc(0, 0, 16, 0, Math.PI * 2);
    } else {
      g.moveTo(0, -52);
      g.bezierCurveTo(11, -36, 46, -15, 46, 6);
      g.bezierCurveTo(46, 33, 15, 37, 0, 17);
      g.bezierCurveTo(-15, 37, -46, 33, -46, 6);
      g.bezierCurveTo(-46, -15, -11, -36, 0, -52);
    }
    g.moveTo(6, 6);
    g.quadraticCurveTo(5, 34, 22, 49);
    g.lineTo(-22, 49);
    g.quadraticCurveTo(-5, 34, -6, 6);
  }
  g.fill();
  g.restore();
}

// 数字牌按传统点阵排布，给左右两列大角码留出独立的空间。
function facePips(g: Brush, { rank, suit }: Table3DCard) {
  const n = Number(rank);
  if (!(n >= 2 && n <= 10)) {
    pip(g, suit, 160, 224, rank === "A" ? 94 : 82);
    return;
  }
  if (n <= 3) {
    pip(g, suit, 160, 69, 55);
    if (n === 3) pip(g, suit, 160, 224, 55);
    pip(g, suit, 160, 379, 55);
    return;
  }
  const rows = n < 6 ? [69, 379] : n < 9 ? [69, 224, 379] : [69, 172, 276, 379];
  const size = 38;
  for (const y of rows) {
    pip(g, suit, 132, y, size);
    pip(g, suit, 188, y, size);
  }
  if (n === 5 || n === 9) pip(g, suit, 160, 224, size);
  if (n === 7 || n === 8) pip(g, suit, 160, 146, size);
  if (n === 8) pip(g, suit, 160, 302, size);
  if (n === 10) {
    pip(g, suit, 160, 120, size);
    pip(g, suit, 160, 328, size);
  }
}

export function cardFaceTexture(card: Table3DCard, close = false) {
  return texture(320, 448, (g) => {
    box(g, 0, 0, 320, 448, 16, "#fffefb");
    box(g, 1, 1, 318, 446, 15, null, "#d3d6d7", 2);
    g.fillStyle =
      card.suit === "hearts" || card.suit === "diamonds"
        ? "#ce0928"
        : "#10141b";
    // 桌面牌平放时纵向会被压扁，适当拉高角码。按字形边界让 10 与单字符等高。
    g.font = "bold 160px Arial, sans-serif";
    g.textAlign = "left";
    g.textBaseline = "alphabetic";
    const ink = g.measureText(card.rank);
    const width =
      ink.actualBoundingBoxRight + ink.actualBoundingBoxLeft || ink.width;
    const height =
      ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent || 116;
    const h = close ? 109 : 134;
    const w = card.rank === "10" ? 92 : card.rank === "J" ? 68 : 81;
    for (let i = 0; i < 2; i++) {
      g.save();
      g.translate(58 - w / 2, 18);
      g.scale(w / width, h / height);
      g.fillText(
        card.rank,
        ink.actualBoundingBoxLeft || 0,
        ink.actualBoundingBoxAscent || 116,
      );
      g.restore();
      pip(g, card.suit, 58, h + 72, 80, close ? 80 : 92);
      g.translate(320, 448);
      g.rotate(Math.PI);
    }
    facePips(g, card);
  });
}
export function plateTexture(seat: Table3DSeat) {
  // 上部为宽屏名签，底部为窄屏名签。全景仅采样姓名一行，避免遮挡相邻玩家。
  return texture(640, 460, (g) => {
    const ink = "#0c2e49",
      mint = "#59f0ce",
      sun = "#ffe358",
      paper = "#fbffff";
    const name = Array.from(seat.username || "玩家");
    const title = (limit: number) =>
      name.length > limit
        ? name.slice(0, limit - 1).join("") + "…"
        : name.join("");
    const fill = seat.isWinner
      ? sun
      : seat.isCurrent
        ? mint
        : seat.folded
          ? "#d7e5e9dc"
          : paper;
    const fg = seat.folded ? "#496276" : ink;
    const state = seat.isWinner
      ? "★ 赢家"
      : seat.folded
        ? "弃牌"
        : seat.allIn
          ? "全下"
          : seat.isCurrent
            ? "行动中"
            : "";
    const bet =
      seat.bet > 0 && !seat.isWinner
        ? "已下 " + seat.bet.toLocaleString("en-US")
        : "";
    const role = [
      seat.isDealer ? "D" : "",
      seat.isSmallBlind ? "SB" : seat.isBigBlind ? "BB" : "",
      seat.isAi ? "AI" : "",
    ]
      .filter(Boolean)
      .join(" ");
    const owner = seat.equippedItems?.find(
      (i) => i.originalOwnerName,
    )?.originalOwnerName;
    const extra = seat.pendingLeave
      ? "待离场"
      : seat.autoManaged
        ? "托管"
        : seat.connected === false
          ? "离线"
          : seat.isBroke
            ? "吃土中"
            : owner
              ? "夺自" + Array.from(owner).slice(0, 4).join("")
              : "";
    // 状态优先，筹码数单独排版，避免多件装备把下注金额挤到难以辨认。
    const status = [state, bet].filter(Boolean).join("  ") || extra || role;
    const accent = seat.isWinner ? sun : seat.isCurrent ? mint : ink;
    function pill(x: number, y: number, w: number, h: number, fill: string) {
      box(g, x, y + 8, w, h, h / 2, "#08284866");
      box(g, x, y, w, h, h / 2, fill);
    }
    pill(5, 4, 630, 120, fill);
    g.save();
    g.beginPath();
    g.roundRect(5, 4, 630, 120, 60);
    g.clip();
    g.beginPath();
    g.moveTo(336, 4);
    g.lineTo(635, 4);
    g.lineTo(635, 124);
    g.lineTo(294, 124);
    g.fillStyle = ink;
    g.fill();
    g.restore();
    g.fillStyle = fg;
    g.font = "800 60px Arial, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(title(5), 162, 68, 256);
    g.fillStyle = seat.isWinner ? sun : mint;
    g.font = "bold 61px Arial,sans-serif";
    g.fillText(seat.chips.toLocaleString("en-US"), 465, 68, 268);
    if (status) {
      g.font = "bold 49px Arial,sans-serif";
      const label =
        role && status !== role && !state ? role + " · " + status : status;
      const w = Math.min(628, Math.max(156, g.measureText(label).width + 68));
      pill(320 - w / 2, 136, w, 84, accent);
      g.fillStyle = accent === ink ? paper : ink;
      g.fillText(label, 320, 181, w - 44);
    }
    const line =
      seat.isWinner || seat.folded
        ? state
        : seat.allIn && bet
          ? "全下 " + seat.bet.toLocaleString("en-US")
          : bet || state;
    if (line) {
      box(g, 6, 294, 300, 158, 46, ink);
      g.fillStyle = bet ? sun : paper;
      g.font = "bold 56px Arial, sans-serif";
      g.fillText(line, 156, 403, 278);
    }
    pill(5, 244, 302, 106, fill);
    g.fillStyle = fg;
    g.font = "bold 68px Arial,sans-serif";
    g.fillText(title(4), 156, 301, 260);
  });
}
export function contactTexture() {
  return texture(128, 128, (g) => {
    const l = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    l.addColorStop(0, "#100b1ccc");
    l.addColorStop(0.55, "#12092180");
    l.addColorStop(1, "#120c1a00");
    g.fillStyle = l;
    g.fillRect(0, 0, 128, 128);
  });
}
export function chipTextures(color: string, label: string) {
  const face = texture(256, 256, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 256, 256);
    g.translate(128, 128);
    g.fillStyle = "#fff6dd";
    for (let j = 0; j < 8; j++) {
      g.fillRect(-16, -130, 32, 38);
      g.fillRect(-24, -130, 4, 31);
      g.fillRect(20, -130, 4, 31);
      g.rotate(Math.PI / 4);
    }
    box(g, -96, -96, 192, 192, 96, null, "#fff4dc", 3);
    box(g, -88, -88, 176, 176, 88, null, "#10091a66", 3);
    box(g, -78, -78, 156, 156, 78, "#fff9e8", "#ead8b6", 4);
    box(g, -70, -70, 140, 140, 70, null, color, 2);
    text(g, "♠", 0, -45, 26, color);
    text(
      g,
      label,
      0,
      5,
      label.length > 3 ? 39 : label.length > 2 ? 49 : 63,
      color,
      800,
    );
    text(g, "♦", 0, 48, 23, color);
  });
  const edge = texture(512, 32, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 512, 32);
    g.fillStyle = "#fff1d2";
    for (let j = 0; j <= 8; j++) {
      const start = j * 64;
      g.fillRect(start - 10, 0, 20, 32);
      g.fillRect(start - 16, 0, 3, 32);
      g.fillRect(start + 13, 0, 3, 32);
    }
    g.fillStyle = "#0b071c77";
    g.fillRect(0, 28, 512, 4);
    g.fillStyle = "#ffffff45";
    g.fillRect(0, 0, 512, 3);
  });
  return { face, edge };
}
