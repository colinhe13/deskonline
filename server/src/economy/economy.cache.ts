import type { Avatar } from "./avatar.js";
import type { ItemSlot } from "./catalog.js";

export interface EquippedItemView {
  instanceId: string;
  itemId: string;
  name: string;
  slot: ItemSlot;
  price: number;
  icon: string;
  originalOwnerName?: string;
}

export interface SeatEconomyCacheEntry {
  avatar?: Avatar;
  equippedItems: EquippedItemView[];
  isBroke: boolean;
  totalAssets: number;
  itemsValue: number;
}

const seatEconomyCache = new Map<string, SeatEconomyCacheEntry>();

export function getSeatEconomy(
  userId: string,
): SeatEconomyCacheEntry | undefined {
  return seatEconomyCache.get(userId);
}

export function setSeatEconomy(
  userId: string,
  entry: SeatEconomyCacheEntry,
): void {
  seatEconomyCache.set(userId, entry);
}

export function deleteSeatEconomy(userId: string): void {
  seatEconomyCache.delete(userId);
}

export function clearEconomyCacheForTests(): void {
  seatEconomyCache.clear();
}
