// Read-only. Summarize the latest deals without printing account IDs or cards.
// npx tsx scripts/hand-history-audit.ts [number-of-hands]
import { prisma } from "../src/db/client.js";

const limit = Number(process.argv[2] ?? 500);
if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10000)
  throw new Error("Expected a hand count between 1 and 10000");

try {
  const rows = await prisma.$queryRaw`
    WITH recent AS (
      SELECT status, seats, actions, started_at
      FROM poker_hands ORDER BY started_at DESC LIMIT ${limit}
    ), events AS (
      SELECT status, started_at, (s->>'isAi')::boolean AS ai, a,
        a->'decision' AS d, a->>'source' AS src,
        (a->>'seq')::int = n AS ordered,
        a->>'action' <> 'blind' AS voluntary
      FROM recent CROSS JOIN LATERAL jsonb_array_elements(actions) WITH ORDINALITY AS act(a,n)
      LEFT JOIN LATERAL jsonb_array_elements(seats) AS seat(s) ON s->>'userId' = a->>'userId'
    )
    SELECT status, ai, a->>'street' AS street,
      COUNT(*)::int AS actions,
      COUNT(*) FILTER (WHERE NOT ordered OR ai IS NULL)::int AS invalid,
      COUNT(*) FILTER (WHERE src IN ('leave','disconnect'))::int AS forced_human,
      COUNT(*) FILTER (WHERE src IN ('watchdog','error','rejected') OR d->>'source' = 'fallback')::int AS ai_fallback,
      COUNT(*) FILTER (WHERE ai AND voluntary AND src = 'ai' AND d IS NULL)::int AS missing_trace,
      COUNT(*) FILTER (WHERE src = 'ai' AND d->>'source' = 'llm')::int AS model,
      COUNT(*) FILTER (WHERE a->>'action' = 'pledge')::int AS pledges,
      COUNT(*) FILTER (WHERE d->>'selected' IS DISTINCT FROM
        CASE a->>'action' WHEN 'bet' THEN 'raise' ELSE a->>'action' END AND d IS NOT NULL)::int AS changed,
      COUNT(*) FILTER (WHERE (a->>'toCall')::int > 0 AND (src='player' OR (src='ai' AND d->>'source'='llm')))::int AS facing,
      COUNT(*) FILTER (WHERE (a->>'toCall')::int > 0 AND (src='player' OR (src='ai' AND d->>'source'='llm'))
        AND a->>'effective'='fold')::int AS folds,
      COUNT(*) FILTER (WHERE d->>'bluffRoll' = 'new')::int AS new_roll,
      COUNT(*) FILTER (WHERE d->>'bluffRoll' = 'reused')::int AS reused,
      COUNT(*) FILTER (WHERE d->'planReview' IS NOT NULL)::int AS reassessed
    FROM events GROUP BY status, ai, a->>'street' ORDER BY status, ai, street
  `;
  console.table(rows);
} finally {
  await prisma.$disconnect();
}
