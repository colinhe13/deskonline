import * as THREE from "three";
import { SUIT_SYMBOLS } from "../utils/cards";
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
  return texture(4096, 1024, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, 870);
    ["#161333", "#483678", "#b55a98", "#ff9965", "#fcbb79"].forEach((s, i) =>
      grad.addColorStop([0, 0.4, 0.64, 0.84, 1][i], s),
    );
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 500; i++) {
      g.fillStyle = "#ffebe78a";
      g.fillRect(rnd() * w, rnd() * 600, rnd() * 3, 2);
    }
    for (let i = 0; i < 110; i++) {
      g.fillStyle = "#ff998414";
      g.beginPath();
      g.ellipse(
        rnd() * w,
        440 + 310 * rnd(),
        rnd() * 220,
        2 + 10 * rnd(),
        0,
        0,
        7,
      );
      g.fill();
    }
    const sun = g.createRadialGradient(1660, 662, 40, 1660, 662, 320);
    sun.addColorStop(0, "#fff9b7");
    sun.addColorStop(0.12, "#ff9654cc");
    sun.addColorStop(1, "#ff786000");
    g.fillStyle = sun;
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#ffedb0";
    g.beginPath();
    g.arc(1660, 662, 62, 0, 7);
    g.fill();
    for (let j = 0; j < 4; j++)
      for (let x = 0; x < w;) {
        const ww = 24 + rnd() * 92,
          y = 750 + j * 80 - rnd() * (145 + j * 42);
        g.fillStyle = ["#a65980", "#70436e", "#3c3059", "#211e41"][j];
        g.fillRect(x, y, ww, h);
        g.fillRect(x + ww * 0.2, y - 14, ww * 0.6, 17);
        if (rnd() < 0.42) g.fillRect(x + ww * 0.3, y - 70, 3, 66);
        for (let k = y + 10; k < h; k += 14)
          for (let l = x + 5; l < x + ww - 8; l += 11)
            if (rnd() < 0.43) {
              g.fillStyle = rnd() < 0.5 ? "#ffba7ca8" : "#ffede47a";
              g.fillRect(l, k, 5, 6);
            }
        x += ww + 3 + rnd() * 23;
      }
  });
}
export function feltTexture() {
  const rnd = noise();
  return texture(2048, 1536, (g, w, h) => {
    const l = g.createRadialGradient(1024, 768, 50, 1024, 768, 1024);
    l.addColorStop(0, "#136458");
    l.addColorStop(0.66, "#0a504b");
    l.addColorStop(1, "#042a2b");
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
      g.strokeStyle = "#f8da8c91";
      g.lineWidth = k == 1 ? 5 : 2;
      g.stroke();
    }
    g.translate(1024, 1065);
    g.textAlign = "center";
    g.fillStyle = "#f2d99488";
    g.font = "bold 59px Georgia";
    g.fillText("♠  DeskOnline", 0, 0);
    g.font = "bold 18px Arial";
    g.fillText("T E X A S    H O L D ’ E M", 0, 40);
  });
}
export function cardBackTexture() {
  return texture(320, 448, (g) => {
    box(g, 0, 0, 320, 448, 16, "#fffdfa");
    box(g, 10, 10, 300, 428, 12, "#252449");
    g.strokeStyle = "#625584";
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
    box(g, 20, 20, 280, 408, 8, null, "#ffdba4", 4);
    box(g, 88, 152, 144, 144, 72, "#292242", "#ffdba4", 4);
    text(g, "♠", 160, 226, 98, "#ffdc92");
  });
}
export function cardFaceTexture(card: Table3DCard) {
  return texture(320, 448, (g) => {
    const col = ["hearts", "diamonds"].includes(card.suit)
      ? "#bd1932"
      : "#151b27";
    const suit = SUIT_SYMBOLS[card.suit] ?? "";
    box(g, 0, 0, 320, 448, 16, "#fffefa");
    box(g, 1, 1, 318, 446, 15, null, "#d9d6cd", 2);
    // 两端倒置角码。数字牌按标准点阵排花，A 和人头牌只印一个花色。
    for (let i = 0; i < 2; i++) {
      text(g, card.rank, 36, 46, card.rank === "10" ? 46 : 59, col, 700);
      text(g, suit, 36, 92, 46, col);
      g.translate(320, 448);
      g.rotate(Math.PI);
    }
    const count = Number(card.rank);
    if (!(count >= 2 && count <= 10)) {
      text(g, suit, 160, 224, 108, col);
      return;
    }
    function pip(x: number, y: number) {
      g.save();
      g.translate(x, y);
      if (y > 224) g.rotate(Math.PI);
      text(g, suit, 0, 0, 68, col);
      g.restore();
    }
    const rows =
      count < 6 ? [72, 376] : count < 9 ? [72, 224, 376] : [72, 173, 275, 376];
    for (const y of rows) {
      if (count < 4) pip(160, y);
      else {
        pip(93, y);
        pip(227, y);
      }
    }
    if ([3, 5, 9].includes(count)) pip(160, 224);
    if (count === 7 || count === 8) pip(160, 148);
    if (count === 8) pip(160, 300);
    if (count === 10) {
      pip(160, 121);
      pip(160, 327);
    }
  });
}
export function plateTexture(seat: Table3DSeat) {
  // 同一张图集底部放窄屏名签，横竖屏切换只改变采样区域。
  return texture(640, 460, (g) => {
    const mint = "#74efd1",
      gold = "#ffcf74",
      dark = "#152334f5";
    box(
      g,
      5,
      5,
      630,
      128,
      38,
      dark,
      seat.isCurrent ? mint : seat.isWinner ? gold : "#ffffff60",
      seat.isCurrent ? 9 : 4,
    );
    const name = Array.from(seat.username || "玩家");
    const label =
      name.length > 5 ? name.slice(0, 4).join("") + "…" : name.join("");
    g.fillStyle = "#fff6e8";
    g.font = "bold 55px Arial, sans-serif";
    g.textAlign = "left";
    g.textBaseline = "middle";
    g.fillText(seat.isWinner ? "★ " + label : label, 36, 72, 268);
    g.textAlign = "right";
    g.fillStyle = gold;
    g.font = "bold 58px Arial";
    g.fillText(seat.chips.toLocaleString("en-US"), 604, 72, 276);
    const owner = seat.equippedItems?.find(
      (i) => i.originalOwnerName,
    )?.originalOwnerName;
    const badges = [
      seat.isDealer
        ? "D"
        : seat.isSmallBlind
          ? "SB"
          : seat.isBigBlind
            ? "BB"
            : "",
      seat.isAi ? "AI" : "",
      seat.isBroke
        ? "吃土中"
        : owner
          ? "夺自" + Array.from(owner).slice(0, 4).join("")
          : "",
      seat.pendingLeave
        ? "待离场"
        : seat.autoManaged
          ? "托管"
          : seat.connected === false
            ? "离线"
            : "",
      seat.isWinner
        ? "赢家"
        : seat.folded
          ? "弃牌"
          : seat.allIn
            ? "全下"
            : seat.isCurrent
              ? "行动中"
              : "",
      !seat.isWinner && seat.bet > 0
        ? "已下 " + seat.bet.toLocaleString("en-US")
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
    if (badges) {
      g.font = "bold 43px Arial, sans-serif";
      const w = Math.min(630, Math.max(200, g.measureText(badges).width + 66));
      box(g, 320 - w / 2, 140, w, 88, 44, seat.isCurrent ? mint : dark);
      g.textAlign = "center";
      g.fillStyle = seat.isWinner
        ? gold
        : seat.isCurrent
          ? "#15142b"
          : seat.folded
            ? "#d9d4e4"
            : mint;
      g.fillText(badges, 320, 186, w - 32);
    }
    // 窄屏近景采用两行名签，全景仍可单独采样第一行。
    const bet = seat.isWinner
      ? "★ 赢家"
      : seat.bet > 0
        ? "已下 " + seat.bet.toLocaleString("en-US")
        : "";
    const state = seat.folded
      ? "已弃牌"
      : seat.allIn
        ? "全下"
        : seat.isCurrent
          ? "行动中"
          : "";
    if (bet || state) {
      box(g, 4, 310, 304, 146, 32, dark);
      g.textAlign = "center";
      g.fillStyle = seat.folded ? "#ccc6df" : gold;
      g.font = "bold 56px Arial, sans-serif";
      g.fillText(seat.folded ? state : bet || state, 156, 406, 289);
    }
    box(
      g,
      4,
      240,
      304,
      116,
      35,
      seat.isWinner ? gold : seat.isCurrent ? mint : dark,
    );
    g.fillStyle =
      seat.isWinner || seat.isCurrent
        ? dark
        : seat.folded
          ? "#b9bfc9"
          : "#fff6e8";
    g.textAlign = "center";
    g.font = "bold 72px Arial, sans-serif";
    g.fillText(
      name.length > 4 ? name.slice(0, 3).join("") + "…" : name.join(""),
      156,
      301,
      282,
    );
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
