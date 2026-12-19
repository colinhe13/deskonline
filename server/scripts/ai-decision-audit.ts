// From server/, pipe game-server logs into: npx tsx scripts/ai-decision-audit.ts
// Reads stats.ts lines only. Never echo raw model text or player identifiers.
import { createInterface } from "node:readline";

interface Option {
  action: string;
  weight: number;
}

interface Spot {
  phase: string;
  raw: number;
  final: number;
  sampled: string;
  pureFold: boolean;
  raiseBoost: boolean;
  cap?: "equity" | "committed";
}

const streets = ["preflop", "flop", "turn", "river"];

function readSpot(line: string): Spot {
  const start = line.indexOf(" raw=");
  const head = line.slice(0, start);
  const phase = head.match(/ phase=(\w+)/)?.[1];
  const policy = head.match(/ policy\[([^\]]+)\]/)?.[1];
  const end = line.lastIndexOf(" -> ");
  const sampled = line.slice(end + 4).split(" ")[0];
  if (
    !phase ||
    !streets.includes(phase) ||
    !policy ||
    start < 0 ||
    end <= start ||
    !/^(fold|call|raise|allin)$/.test(sampled)
  )
    throw Error();
  const options: Option[] = JSON.parse(line.slice(start + 5, end)).options;
  if (
    !options.length ||
    options.some((o) => !Number.isFinite(o.weight) || o.weight <= 0)
  )
    throw Error();
  const total = options.reduce((n, o) => n + o.weight, 0);
  const before = (action: string) =>
    (100 *
      options
        .filter((o) => o.action === action)
        .reduce((n, o) => n + o.weight, 0)) /
    total;
  const weights = new Map<string, number>();
  for (const entry of policy.split(" ")) {
    const [key, weight] = entry.split("=");
    const action = key.split(":")[0];
    if (!weight || !Number.isFinite(Number(weight))) throw Error();
    weights.set(action, (weights.get(action) ?? 0) + Number(weight));
  }
  if (!weights.has(sampled)) throw Error();

  // Legacy logs lack a reason code. Infer the two caps from their signatures
  // in decision.ts, allowing for rounding to 0.1 percentage point.
  const raw = before("fold");
  const final = weights.get("fold") ?? 0;
  const reduced = raw - final > 0.05;
  return {
    phase,
    raw,
    final,
    sampled,
    pureFold: options.every((o) => o.action === "fold"),
    raiseBoost: (weights.get("raise") ?? 0) - before("raise") > 0.05,
    cap:
      reduced && final === 10
        ? "equity"
        : reduced && final === 15
          ? "committed"
          : undefined,
  };
}

const spots: Spot[] = [];
let decisions = 0,
  facing = 0,
  malformed = 0,
  fallback = 0,
  watchdog = 0;
for await (const line of createInterface({ input: process.stdin })) {
  if (!line.includes("[ai][decision]")) continue;
  decisions++;
  const head = line.split(" raw=", 1)[0];
  if (head.includes(" src=fallback")) fallback++;
  if (head.includes(" src=watchdog")) watchdog++;
  if (!/ toCall=[1-9]\d*\b/.test(head)) continue;
  facing++;
  if (!head.includes(" src=llm") || !head.includes(" fmt=policy")) continue;
  try {
    spots.push(readSpot(line));
  } catch {
    malformed++;
  }
}

function summarize(group: Spot[]) {
  const caps = group.filter((s) => s.cap);
  const injected = caps.filter((s) => s.pureFold);
  const mean = (weight: (s: Spot) => number) =>
    (group.reduce((n, s) => n + weight(s), 0) / group.length).toFixed(2);
  return {
    n: group.length,
    eq10: caps.filter((s) => s.cap === "equity").length,
    commit15: caps.filter((s) => s.cap === "committed").length,
    pureFoldChanged: injected.length,
    injectedCalls: injected.filter(
      (s) => s.sampled === "call" || s.sampled === "allin",
    ).length,
    raiseBoosts: caps.filter((s) => s.raiseBoost).length,
    sampledFolds: group.filter((s) => s.sampled === "fold").length,
    // Mean fold percentages on fixed observations, not simulated hand results.
    loggedPct: mean((s) => s.final),
    noCommitPct: mean((s) => (s.cap === "committed" ? s.raw : s.final)),
    postflopOnlyPct: mean((s) =>
      s.cap === "committed" || (s.cap && s.phase === "preflop")
        ? s.raw
        : s.final,
    ),
    rawPct: mean((s) => s.raw),
  };
}

console.log({ decisions, facing, fallback, watchdog, malformed });
const phases = streets.filter((phase) => spots.some((s) => s.phase === phase));
if (spots.length) {
  console.table([
    ...phases.map((phase) => ({
      phase,
      ...summarize(spots.filter((s) => s.phase === phase)),
    })),
    { phase: "total", ...summarize(spots) },
  ]);
}
if (!spots.length || malformed) process.exitCode = 1;
