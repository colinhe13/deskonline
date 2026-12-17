import dotenv from "dotenv";
dotenv.config();

export const config = {
  port: parseInt(process.env.PORT || "3001", 10),
  databaseUrl: process.env.DATABASE_URL || "",
  jwtSecret: process.env.JWT_SECRET || "",
  registerCode: process.env.REGISTER_CODE || "214",
  livekitUrl: process.env.LIVEKIT_URL || "",
  livekitPublicUrl:
    process.env.LIVEKIT_PUBLIC_URL || process.env.LIVEKIT_URL || "",
  livekitApiKey: process.env.LIVEKIT_API_KEY || "",
  livekitApiSecret: process.env.LIVEKIT_API_SECRET || "",
  aiBaseUrl: process.env.AI_BASE_URL || "https://api.deepseek.com",
  aiModel: process.env.AI_MODEL || "deepseek-v4-flash",
  aiApiKey: process.env.AI_API_KEY || "",
  aiTimeoutMs: parseInt(process.env.AI_TIMEOUT_MS || "10000", 10),
  aiSummaryTimeoutMs: parseInt(process.env.AI_SUMMARY_TIMEOUT_MS || "4000", 10),
  aiAccounts:
    process.env.AI_ACCOUNTS || "AI_XiaoZhi,AI_LaoWang,AI_XiaoMei,AI_AQiang",
  aiMaxPerRoom: parseInt(process.env.AI_MAX_PER_ROOM || "2", 10),
  aiProfileMinHands: parseInt(process.env.AI_PROFILE_MIN_HANDS || "5", 10),
  aiProfileSummaryWindow: parseInt(
    process.env.AI_PROFILE_SUMMARY_WINDOW || "10",
    10,
  ),
  aiProfileSummaryEvery: parseInt(
    process.env.AI_PROFILE_SUMMARY_EVERY || "10",
    10,
  ),
  aiProfileFlushEveryHands: parseInt(
    process.env.AI_PROFILE_FLUSH_EVERY_HANDS || "5",
    10,
  ),
  aiRecentHandsWindow: parseInt(process.env.AI_RECENT_HANDS_WINDOW || "8", 10),
  aiAdviceIterations: parseInt(process.env.AI_ADVICE_ITERATIONS || "500", 10),
  // 600 truncated ~1/3 of real advice outputs (finish=length); 1200 covers them.
  aiAdviceMaxTokens: parseInt(process.env.AI_ADVICE_MAX_TOKENS || "1200", 10),
  aiRecentHandsInContext: parseInt(
    process.env.AI_RECENT_HANDS_IN_CONTEXT || "3",
    10,
  ),
  // Mixed-policy decision: uniform sampling temperature (overrides persona
  // temperature; persona differences are carried by the option weights).
  aiDecisionTemperature: parseFloat(
    process.env.AI_DECISION_TEMPERATURE || "0.8",
  ),
  aiDecisionMaxTokens: parseInt(
    process.env.AI_DECISION_MAX_TOKENS || "480",
    10,
  ),
  // Human-like pacing delay for AI actions: enabled in production, off by
  // default under Vitest/test so unit tests run at full speed.
  aiHumanizeDelayEnabled:
    (process.env.AI_HUMANIZE_DELAY_ENABLED ??
      (process.env.VITEST || process.env.NODE_ENV === "test"
        ? "false"
        : "true")) !== "false",
  // Kill switch: false restores the legacy single-action output format.
  aiPolicyEnabled: (process.env.AI_POLICY_ENABLED ?? "true") !== "false",
  // Equity anchor Monte-Carlo iterations on the decision hot path.
  aiEquityDecisionIterations: parseInt(
    process.env.AI_EQUITY_DECISION_ITERATIONS || "250",
    10,
  ),
  aiSelfStatsWindow: parseInt(process.env.AI_SELF_STATS_WINDOW || "20", 10),
  aiEvolveEveryHands: parseInt(process.env.AI_EVOLVE_EVERY_HANDS || "20", 10),
  // Global reflection cycle: one LLM call over all personas every N settled
  // hands server-wide. The enabled switch stops both new reflections AND
  // lesson injection (full return to the pre-lesson status quo).
  aiReflectionEnabled:
    (process.env.AI_REFLECTION_ENABLED ?? "true") !== "false",
  aiReflectEveryHands: parseInt(
    process.env.AI_REFLECT_EVERY_HANDS || "100",
    10,
  ),
};
