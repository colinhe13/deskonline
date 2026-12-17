import express from "express";
import { createServer } from "http";
import { config } from "./config.js";
import { createAuthRouter } from "./auth/auth.router.js";
import { createLeaderboardRouter } from "./leaderboard/leaderboard.router.js";
import { createEconomyRouter } from "./economy/economy.router.js";
import { WebSocketGateway } from "./ws/gateway.js";
import { ensureAiAccounts } from "./ai/accounts.js";
import { recoverUnsettledBuyInHolds } from "./points/points.service.js";
import { recoverUnsettledPledgedItems } from "./economy/economy.service.js";

const app = express();
app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

const server = createServer(app);
const gateway = new WebSocketGateway(server);
app.use(
  "/api/auth",
  createAuthRouter((userId, reason, minimumValidSessionVersion) => {
    gateway.disconnectUser(userId, reason, minimumValidSessionVersion);
  }),
);
app.use("/api/leaderboard", createLeaderboardRouter(gateway));
app.use("/api/economy", createEconomyRouter(gateway));

async function startServer() {
  try {
    const recovered = await recoverUnsettledBuyInHolds();
    if (recovered > 0) {
      console.info(`[points] recovered ${recovered} unsettled buy-in holds`);
    }
  } catch (err) {
    console.error("[points] failed to recover buy-in holds", err);
  }

  try {
    const recoveredItems = await recoverUnsettledPledgedItems();
    if (recoveredItems > 0) {
      console.info(
        `[economy] recovered ${recoveredItems} unsettled pledged items`,
      );
    }
  } catch (err) {
    console.error("[economy] failed to recover pledged items", err);
  }

  // AI pool accounts must exist before any ai:add can be served.
  try {
    await ensureAiAccounts();
  } catch (err) {
    console.error("[ai] failed to ensure AI accounts", err);
  }

  server.listen(config.port, () => {
    console.log(`Game server listening on port ${config.port}`);
  });
}

void startServer();

export { app, server, gateway };
