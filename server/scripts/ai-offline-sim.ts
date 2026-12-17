// Offline AI simulation CLI: runs the four active personas for N hands and
// prints a per-persona summary table. Mock mode needs no network/LLM.
//
// Usage: cd server && npx tsx scripts/ai-offline-sim.ts [--mode=mock|llm]
//        [--hands=100] [--seed=42]
import { runOfflineAiSimulation } from "../src/ai/simulator.js";

function argValue(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

function fmt(v: number | null, digits = 1): string {
  if (v === null || v === undefined) return "-";
  return digits === 0 ? String(Math.round(v)) : v.toFixed(digits);
}

async function main(): Promise<void> {
  const modeRaw = argValue("mode", "mock");
  const mode = modeRaw === "llm" ? "llm" : "mock";
  const hands = Math.max(
    1,
    parseInt(argValue("hands", "100"), 10) || 100,
  );
  const seed = parseInt(argValue("seed", "42"), 10) || 42;

  console.log(
    `AI offline simulation: mode=${mode} hands=${hands} seed=${seed}\n`,
  );
  const report = await runOfflineAiSimulation({ hands, seed, mode });

  const headers = [
    "Persona",
    "Hands",
    "VPIP",
    "PFR",
    "3Bet",
    "AF",
    "WTSD",
    "FoldCBet",
    "FoldRaise",
    "FreeFold",
    "FoldWins",
    "Reveals",
    "Mood",
    "Talks",
    "NetBB",
  ];
  const widths = [17, 5, 6, 6, 6, 5, 6, 8, 9, 8, 8, 7, 5, 6, 7];
  const pad = (s: string, w: number) => s.padEnd(w);
  const headerLine = headers
    .map((h, i) => pad(h, widths[i] ?? 8))
    .join(" ");
  console.log(headerLine);
  console.log("-".repeat(headerLine.length));
  for (const s of report.seats) {
    const row = [
      `${s.username}(${s.personaSlug})`,
      String(s.hands),
      fmt(s.vpip),
      fmt(s.pfr),
      fmt(s.threeBet),
      fmt(s.af, 2),
      fmt(s.wtsd),
      fmt(s.foldToCbet),
      fmt(s.foldToRaise),
      String(s.freeCheckFolds),
      String(s.foldWins),
      String(s.foldWinReveals),
      String(s.moodTriggers),
      String(s.tableTalks),
      fmt(s.netBB),
    ];
    console.log(row.map((v, i) => pad(v, widths[i] ?? 8)).join(" "));
  }

  const totalTalks = report.seats.reduce((sum, s) => sum + s.tableTalks, 0);
  console.log("");
  console.log(
    `handsPlayed=${report.handsPlayed} illegalActions=${report.illegalActionCount} freeCheckFolds=${report.totalFreeCheckFolds} tableTalks=${totalTalks}`,
  );
  if (report.illegalActionCount > 0 || report.totalFreeCheckFolds > 0) {
    if (report.illegalActionCount > 0) {
      console.log(`FAIL: ${report.illegalActionCount} illegal action(s) occurred`);
    }
    if (report.totalFreeCheckFolds > 0) {
      console.log(
        `FAIL: ${report.totalFreeCheckFolds} free-check fold(s) escaped normalization`,
      );
    }
    process.exit(1);
  }
  console.log("SIMULATION PASS");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
