import { Room, RoomSettings } from "./room.js";
import {
  DEFAULT_BIG_BLIND,
  DEFAULT_MAX_BUY_IN,
  DEFAULT_MIN_BUY_IN,
  DEFAULT_SMALL_BLIND,
} from "../economy/catalog.js";

const SYSTEM_ROOM_ID = "main";

const DEFAULT_SETTINGS: RoomSettings = {
  maxPlayers: 9,
  smallBlind: DEFAULT_SMALL_BLIND, // 500
  bigBlind: DEFAULT_BIG_BLIND, // 1000
  minBuyIn: DEFAULT_MIN_BUY_IN, // 50000
  maxBuyIn: DEFAULT_MAX_BUY_IN, // 300000
};

export class RoomManager {
  private rooms: Map<string, Room> = new Map();

  constructor() {
    const systemRoom = new Room(SYSTEM_ROOM_ID, { ...DEFAULT_SETTINGS });
    this.rooms.set(SYSTEM_ROOM_ID, systemRoom);
  }

  getSystemRoom(): Room {
    return this.rooms.get(SYSTEM_ROOM_ID)!;
  }

  getRoom(roomId: string): Room | undefined {
    return this.rooms.get(roomId);
  }

  findRoomByPlayer(userId: string): Room | undefined {
    for (const room of this.rooms.values()) {
      if (room.findSeatByUserId(userId)) return room;
    }
    return undefined;
  }

  findRoomBySpectator(userId: string): Room | undefined {
    for (const room of this.rooms.values()) {
      if (room.isSpectator(userId)) return room;
    }
    return undefined;
  }

  findRoomByPendingSeatReservation(userId: string): Room | undefined {
    for (const room of this.rooms.values()) {
      if (room.findPendingSeatReservation(userId)) return room;
    }
    return undefined;
  }

  listRooms() {
    return [...this.rooms.values()].map((r) => r.toSummary());
  }

  allRooms(): Room[] {
    return [...this.rooms.values()];
  }
}

export const roomManager = new RoomManager();
