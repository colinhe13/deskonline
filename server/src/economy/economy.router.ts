import { Router, Response } from "express";
import { z } from "zod";
import {
  authMiddleware,
  AuthenticatedRequest,
} from "../auth/auth.middleware.js";
import { WebSocketGateway } from "../ws/gateway.js";
import { avatarSchema } from "./avatar.js";
import { listCatalog } from "./catalog.js";
import {
  saveAvatar,
  buyItem,
  claimDailyBailout,
  equipItem,
  getUserAssetSummary,
  listUserInventory,
  sellItem,
} from "./economy.service.js";

const buySchema = z.object({
  itemId: z.string().trim().min(1),
});

const equipSchema = z.object({
  instanceId: z.string().trim().min(1),
  equipped: z.boolean(),
});

const sellSchema = z.object({
  instanceId: z.string().trim().min(1),
});

const ERROR_STATUS: Record<string, number> = {
  INSUFFICIENT_POINTS: 409,
  ITEM_NOT_FOUND: 404,
  INVALID_ITEM: 400,
  ITEM_PLEDGED: 400,
  BAILOUT_NOT_ELIGIBLE: 400,
  BAILOUT_LIMIT_REACHED: 400,
};

function handleError(res: Response, err: unknown) {
  const code = err instanceof Error ? err.message : "INTERNAL_ERROR";
  const status = ERROR_STATUS[code];
  if (status) {
    res.status(status).json({ error: code });
    return;
  }
  res.status(500).json({ error: "INTERNAL_ERROR" });
}

function tableChipsOf(gateway: WebSocketGateway, userId: string): number {
  return gateway.getTableChipsByUserId().get(userId) ?? 0;
}

export function createEconomyRouter(gateway: WebSocketGateway): Router {
  const router = Router();

  router.get(
    "/catalog",
    authMiddleware,
    (_req: AuthenticatedRequest, res: Response) => {
      res.json({ items: listCatalog() });
    },
  );

  router.get(
    "/me",
    authMiddleware,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const userId = req.user!.userId;
        const tableChips = tableChipsOf(gateway, userId);
        const summary = await getUserAssetSummary(userId, tableChips);
        const inventory = await listUserInventory(userId);
        res.json({ summary, inventory });
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  router.post(
    "/avatar",
    authMiddleware,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = avatarSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "VALIDATION_ERROR" });
        return;
      }
      try {
        const userId = req.user!.userId;
        await saveAvatar(userId, parsed.data, tableChipsOf(gateway, userId));
        gateway.notifyUserEconomyUpdated(userId);
        res.json({ avatar: parsed.data });
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  router.post(
    "/buy",
    authMiddleware,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = buySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "VALIDATION_ERROR" });
        return;
      }
      try {
        const userId = req.user!.userId;
        const result = await buyItem(
          userId,
          parsed.data.itemId,
          tableChipsOf(gateway, userId),
        );
        gateway.notifyUserEconomyUpdated(userId);
        gateway.requestLeaderboardRefresh();
        res.json(result);
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  router.post(
    "/equip",
    authMiddleware,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = equipSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "VALIDATION_ERROR" });
        return;
      }
      try {
        const userId = req.user!.userId;
        const result = await equipItem(
          userId,
          parsed.data.instanceId,
          parsed.data.equipped,
          tableChipsOf(gateway, userId),
        );
        gateway.notifyUserEconomyUpdated(userId);
        res.json({ summary: result.summary, inventory: result.inventory });
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  router.post(
    "/sell",
    authMiddleware,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = sellSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "VALIDATION_ERROR" });
        return;
      }
      try {
        const userId = req.user!.userId;
        const result = await sellItem(
          userId,
          parsed.data.instanceId,
          tableChipsOf(gateway, userId),
        );
        gateway.notifyUserEconomyUpdated(userId);
        gateway.requestLeaderboardRefresh();
        res.json(result);
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  router.post(
    "/bailout",
    authMiddleware,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const userId = req.user!.userId;
        const result = await claimDailyBailout(
          userId,
          tableChipsOf(gateway, userId),
        );
        gateway.notifyUserEconomyUpdated(userId);
        gateway.requestLeaderboardRefresh();
        res.json(result);
      } catch (err) {
        handleError(res, err);
      }
    },
  );

  return router;
}
