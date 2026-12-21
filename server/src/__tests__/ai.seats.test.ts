import { describe, expect, it } from "vitest";
import { chooseAiSeats } from "../lobby/aiSeats.js";
import { Room } from "../lobby/room.js";

function table(size: number, seat: number) {
  const room = new Room("test", {
    maxPlayers: size,
    minBuyIn: 50000,
    maxBuyIn: 300000,
    smallBlind: 500,
    bigBlind: 1000,
  });
  room.addPlayer("h", "human", false, seat);
  return room;
}

describe("automatic AI seats", () => {
  it("centers one AI and spreads two around the far side", () => {
    const room = table(9, 0);
    expect([4, 5]).toContain(chooseAiSeats(room, 1)[0]);
    expect(chooseAiSeats(room, 2)).toEqual([3, 6]);
    expect(chooseAiSeats(table(8, 6), 1)).toEqual([2]);
  });
  it("wraps around seat zero for every human position", () => {
    for (let h = 0; h < 9; h++) {
      expect(chooseAiSeats(table(9, h), 4)).toEqual(
        [3, 4, 5, 6].map((i) => (i + h) % 9).sort((a, b) => a - b),
      );
    }
  });
  it("balances both humans and preserves previous placements", () => {
    const room = table(8, 0);
    room.addPlayer("b", "bob", false, 2);
    expect(chooseAiSeats(room, 2)).toEqual([4, 6]);
    room.addPlayer("a", "ai", true, 4);
    expect(chooseAiSeats(room, 1)).toEqual([6]);
  });
  it("fills remaining seats only within capacity and skips reservations", () => {
    const room = table(6, 0);
    room.addPendingSeatReservation("b", "bob", 3, 50000, "hold");
    expect(chooseAiSeats(room, 2)).toEqual([2, 4]);
    expect(chooseAiSeats(room, 4)).toEqual([1, 2, 4, 5]);
    expect(chooseAiSeats(room, 5)).toEqual([]);
  });
});
