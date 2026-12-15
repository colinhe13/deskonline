/// <reference types="node" />
// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildTable3DModel } from "../table3d/model";
import type { PresentationSeat } from "../composables/useTablePresentation";
import type { Table3DModel } from "../table3d/types";

/**
 * B2 回归：
 * - §8.1 底池链 400 → 500 → 600 → 700，且每步合计 8460（余额和 + 底池）；
 * - 3D 代码内 0 处 ws.send / poker:reveal（看牌仍只改相机）。
 */

const SRC_DIR = fileURLToPath(new URL("..", import.meta.url));

function collectSources(relativeDir: string): { file: string; code: string }[] {
  const dir = join(SRC_DIR, relativeDir);
  const out: { file: string; code: string }[] = [];
  for (const name of readdirSync(dir)) {
    if (!/\.(ts|vue)$/.test(name)) continue;
    out.push({
      file: `${relativeDir}/${name}`,
      code: readFileSync(join(dir, name), "utf8"),
    });
  }
  return out;
}

function seat(
  index: number,
  userId: string,
  overrides: Partial<PresentationSeat> = {},
): PresentationSeat {
  return {
    index,
    userId,
    username: userId,
    chips: 0,
    buyIn: 0,
    connected: true,
    autoManaged: false,
    confirmed: true,
    bet: 0,
    folded: false,
    allIn: false,
    isDealer: false,
    cards: [],
    showBacks: true,
    isMe: userId === "me",
    isHost: userId === "me",
    isCurrent: false,
    isWinner: false,
    ...overrides,
  };
}

function modelFor(
  pot: number,
  chips: Record<string, number>,
  bet: Record<string, number>,
  currentSeat: number,
  phase = "flop",
): Table3DModel {
  const names = ["me", "小夏", "阿哲", "Leon"];
  const seats = names.map((name, index) =>
    seat(index, name, {
      chips: chips[name],
      bet: bet[name] ?? 0,
      isDealer: index === 0,
      isCurrent: index === currentSeat,
      cards:
        name === "me"
          ? [
              { rank: "A", suit: "spades" },
              { rank: "K", suit: "hearts" },
            ]
          : [],
    }),
  );
  return buildTable3DModel({
    seats,
    maxPlayers: 4,
    myUserId: "me",
    mySeatIndex: 0,
    pot,
    phase,
    handNumber: 21,
    communityCards: [
      { rank: "K", suit: "spades" },
      { rank: "A", suit: "diamonds" },
    ],
    isSeatSelectable: () => false,
  });
}

describe("B2 回归：§8.1 底池链与合计 8460 不变", () => {
  it("400 → 500 → 600 → 700 且每步 余额和 + 底池 = 8460", () => {
    const base = { me: 2000, 小夏: 1960, 阿哲: 2480, Leon: 1620 };
    const steps: { pot: number; chips: Record<string, number> }[] = [
      { pot: 400, chips: base },
      { pot: 500, chips: { ...base, 阿哲: 2380 } },
      { pot: 600, chips: { ...base, 阿哲: 2380, me: 1900 } },
      { pot: 700, chips: { ...base, 阿哲: 2380, me: 1900, 小夏: 1860 } },
    ];
    const seen: number[] = [];
    for (const step of steps) {
      const model = modelFor(step.pot, step.chips, {}, 1);
      seen.push(model.pot);
      // 3D 只镜像服务端 pot，不叠加本轮 bet
      const bet = { 阿哲: 100 };
      const withBet = modelFor(step.pot, step.chips, bet, 1);
      expect(withBet.pot).toBe(step.pot);
      const balance = model.seats.reduce((sum, item) => sum + item.chips, 0);
      expect(balance + model.pot).toBe(8460);
      expect(model.totalChipsPlusPot).toBe(8460);
    }
    expect(seen).toEqual([400, 500, 600, 700]);
  });
});

describe("B2 回归：3D 代码内 0 处 ws.send / poker:reveal", () => {
  it("table3d 与 three 组件不发送任何消息、不触发 poker:reveal", () => {
    const sources = [
      ...collectSources("table3d"),
      ...collectSources("components/table/three"),
    ];
    expect(sources.length).toBeGreaterThanOrEqual(12);
    for (const { file, code } of sources) {
      expect(code, `${file} 不应调用 ws.send(`).not.toMatch(/\.send\s*\(/);
      expect(code, `${file} 不应出现 poker:reveal`).not.toMatch(/poker:reveal/);
      expect(code, `${file} 不应直接建 WebSocket`).not.toMatch(
        /new\s+WebSocket/,
      );
      expect(code, `${file} 不应直连 WebSocket`).not.toMatch(/WebSocket\s*\(/);
    }
  });

  it("看牌只改相机：camera.ts 的 cameraState 只读 yaw/pitch，不产生副作用", () => {
    const camera = readFileSync(join(SRC_DIR, "table3d/camera.ts"), "utf8");
    expect(camera).toMatch(/export function cameraState/);
    expect(camera).not.toMatch(/\.send\s*\(/);
    expect(camera).not.toMatch(/fetch\s*\(/);
  });
});
