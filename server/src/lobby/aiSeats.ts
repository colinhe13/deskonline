import type { Room } from "./room.js";

// 房间最多 9 座，直接比较整批排法，避免逐个抢占中间座位。
export function chooseAiSeats(room: Room, count: number): number[] {
  const size = room.settings.maxPlayers;
  const humans: number[] = [];
  const occupied: number[] = [];
  const free: number[] = [];
  for (const seat of room.seats.slice(0, size)) {
    if (seat.userId && !seat.isAi) humans.push(seat.index);
    if (seat.userId || room.isSeatReserved(seat.index))
      occupied.push(seat.index);
    else free.push(seat.index);
  }
  if (count > free.length) return [];

  // 距某位真人至少三分之一圈，即位于其正对面左右各 60° 的区间。
  const opposite = new Set(
    free.filter((index) =>
      humans.some((human) => {
        const d = Math.abs(index - human);
        return Math.min(d, size - d) >= size / 3;
      }),
    ),
  );
  let best: number[] = [];
  let bestFacing = -1;
  let bestSpacing = Infinity;
  const batch: number[] = [];
  function search(start: number) {
    if (batch.length < count) {
      const remaining = count - batch.length;
      for (let i = start; i <= free.length - remaining; i++) {
        batch.push(free[i]);
        search(i + 1);
        batch.pop();
      }
      return;
    }
    const facing = batch.filter((index) => opposite.has(index)).length;
    if (facing < bestFacing) return;
    // 环上各段间隔总和固定，平方和越小，分布越均匀。预约位也计入间隔。
    const ring = [...occupied, ...batch].sort((a, b) => a - b);
    let spacing = 0;
    for (let i = 0; i < ring.length; i++) {
      const next = ring[i + 1] ?? ring[0] + size;
      spacing += (next - ring[i]) ** 2;
    }
    if (facing > bestFacing || spacing < bestSpacing) {
      best = [...batch];
      bestFacing = facing;
      bestSpacing = spacing;
    }
  }
  search(0);
  return best;
}
