import { onBeforeUnmount, onMounted } from "vue";
import { gazeFocus, headTurn } from "../table3d/gaze";
import type { Table3DModel, Table3DSceneHandle } from "../table3d/types";
import { useWebSocket } from "./useWebSocket";

interface Gaze {
  roomId: string;
  userId: string;
  seatIndex: number;
  focus: number | null;
  tilt?: number;
}

// 与牌局快照分开更新，只动头部，不重复创建筹码、牌面和纹理。
export function useTableGaze(
  model: () => Table3DModel,
  scene: () => Table3DSceneHandle | null,
  camera: () => { turn: number; aspect: number; tilt: number } | null,
) {
  const { onMessage, offMessage, send, isConnected } = useWebSocket();
  let last: Omit<Gaze, "userId"> | undefined;
  let sentAt = 0;
  let timer: ReturnType<typeof setInterval>;

  function receive(payload: unknown) {
    const data = payload as Gaze;
    const table = model();
    if (!data || !table.roomId || data.roomId !== table.roomId) return;
    const { seatIndex, userId, focus } = data;
    const seat = table.seats[seatIndex];
    if (
      !seat?.userId ||
      seat.userId !== userId ||
      seat.isMe ||
      seat.connected === false
    )
      return;
    if (
      focus !== null &&
      (!Number.isFinite(focus) || focus < 1 || focus > table.maxPlayers - 1)
    )
      return;
    if (
      data.tilt !== undefined &&
      (!Number.isFinite(data.tilt) || data.tilt < -0.62 || data.tilt > 1.35)
    )
      return;
    const yaw =
      focus === null
        ? null
        : headTurn(
            table.seats.map((s) => s.pose),
            seatIndex,
            focus,
          );
    if (data.tilt === undefined) scene()?.setGaze?.(seatIndex, yaw);
    else scene()?.setGaze?.(seatIndex, yaw, data.tilt);
  }
  function clear() {
    if (last && last.focus !== null && isConnected.value)
      send("room:gaze", { ...last, focus: null, tilt: undefined });
    last = undefined;
  }
  function publish() {
    const { roomId, mySeatIndex: seatIndex, maxPlayers, seats } = model();
    if (
      !isConnected.value ||
      !roomId ||
      seatIndex === null ||
      !seats[seatIndex]?.isMe ||
      !scene() ||
      document.hidden
    ) {
      clear();
      return;
    }
    const view = camera();
    const focus = view
      ? Math.round(gazeFocus(view.turn, view.aspect, maxPlayers) * 100) / 100
      : null;
    const tilt = view ? Math.round(view.tilt * 100) / 100 : undefined;
    const now = performance.now();
    // 静止时低频补发，供新入桌和重连的玩家恢复朝向。
    if (
      last?.roomId === roomId &&
      last.seatIndex === seatIndex &&
      last.focus === focus &&
      last.tilt === tilt &&
      (focus === null || now - sentAt < 2000)
    )
      return;
    last = { roomId, seatIndex, focus, tilt };
    sentAt = now;
    send("room:gaze", last);
  }
  onMounted(() => {
    onMessage("room:gaze", receive);
    timer = setInterval(publish, 100);
    document.addEventListener("visibilitychange", publish);
  });
  onBeforeUnmount(() => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", publish);
    offMessage("room:gaze", receive);
    clear();
  });
}
