/**
 * 3D 模式 DOM 状态条的纯展示映射（F1）：
 * 只做 phase / 盲注 / 底池 的格式化，不持有任何牌局状态。
 */
export const TABLE_3D_PHASE_LABELS: Record<string, string> = {
  waiting: "等待开局",
  preflop: "翻牌前",
  flop: "翻牌",
  turn: "转牌",
  river: "河牌",
  showdown: "摊牌",
  settled: "结算",
};

export function phaseLabel(phase: string): string {
  const raw = typeof phase === "string" ? phase.trim() : "";
  const key = raw.toLowerCase();
  return TABLE_3D_PHASE_LABELS[key] ?? (raw || "—");
}

function blindValue(value: number): number | null {
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.trunc(value);
}

export function formatBlinds(smallBlind: number, bigBlind: number): string {
  const sb = blindValue(smallBlind);
  const bb = blindValue(bigBlind);
  if (sb === null || bb === null) return "—";
  if (sb === 0 && bb === 0) return "—";
  return `${sb}/${bb}`;
}

export function formatPot(pot: number): string {
  if (!Number.isFinite(pot)) return "0";
  return String(Math.max(0, Math.trunc(pot)));
}

export const actionVerbs = {
  blind: "盲注",
  bet: "下注",
  call: "跟注",
  raise: "加注",
  check: "过牌",
  fold: "弃牌",
  pledge: "押物",
  allin: "全下",
};
