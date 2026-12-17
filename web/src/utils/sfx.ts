import type { TableSfxCue } from "./tableSfx";

/**
 * 牌桌音效：使用 Web Audio 现场合成，不依赖外部音频资源，
 * 因此不增加首屏/场景包体积，也能在经典桌与 3D 桌共用。
 *
 * 用户偏好保存在 localStorage（默认开启），首次用户手势后才创建/恢复
 * AudioContext，符合浏览器的自动播放限制。
 */

const STORAGE_KEY = "deskonline:sfx-enabled";

let enabledCache: boolean | null = null;
let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let unlockInstalled = false;

function readEnabled(): boolean {
  if (enabledCache !== null) return enabledCache;
  try {
    const stored =
      typeof localStorage !== "undefined"
        ? localStorage.getItem(STORAGE_KEY)
        : null;
    enabledCache = stored !== "0";
  } catch {
    enabledCache = true;
  }
  return enabledCache;
}

export function isSfxEnabled(): boolean {
  return readEnabled();
}

export function setSfxEnabled(enabled: boolean): void {
  enabledCache = enabled;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, enabled ? "1" : "0");
    }
  } catch {
    // storage unavailable (private mode) — keep in-memory preference
  }
  if (enabled) unlockSfx();
}

export function toggleSfxEnabled(): boolean {
  const next = !readEnabled();
  setSfxEnabled(next);
  return next;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) return null;
  let ctx = audioCtx;
  if (!ctx) {
    try {
      ctx = new Ctor();
      audioCtx = ctx;
    } catch {
      return null;
    }
  }
  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {});
  }
  return ctx;
}

/** 在首次用户手势时调用，解除浏览器自动播放限制。 */
export function unlockSfx(): void {
  if (typeof window === "undefined") return;
  getAudioContext();
}

/** 全局只装一次：任意点击/按键后解锁音频上下文。 */
export function installSfxUnlock(): void {
  if (unlockInstalled || typeof window === "undefined") return;
  unlockInstalled = true;
  const unlock = () => unlockSfx();
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
}

export function resetSfxForTests(): void {
  enabledCache = null;
  audioCtx = null;
  noiseBuffer = null;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
  if (noiseBuffer) return noiseBuffer;
  try {
    const length = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    noiseBuffer = buffer;
    return buffer;
  } catch {
    return null;
  }
}

interface ToneOptions {
  freq: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
  when?: number;
  slideTo?: number;
}

function tone(ctx: AudioContext, options: ToneOptions): void {
  const {
    freq,
    duration,
    type = "sine",
    gain = 0.08,
    when = 0,
    slideTo,
  } = options;
  const start = ctx.currentTime + 0.01 + when;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, freq), start);
  if (slideTo && slideTo > 0) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, slideTo),
      start + duration,
    );
  }
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), start + 0.008);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.03);
  osc.onended = () => {
    try {
      osc.disconnect();
      amp.disconnect();
    } catch {
      // ignored
    }
  };
}

interface NoiseOptions {
  duration: number;
  when?: number;
  gain?: number;
  freq?: number;
  sweepTo?: number;
  q?: number;
  type?: BiquadFilterType;
}

function noise(ctx: AudioContext, options: NoiseOptions): void {
  const {
    duration,
    when = 0,
    gain = 0.05,
    freq = 1800,
    sweepTo,
    q = 0.9,
    type = "bandpass",
  } = options;
  const buffer = getNoiseBuffer(ctx);
  if (!buffer) return;
  const start = ctx.currentTime + 0.01 + when;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(Math.max(40, freq), start);
  if (sweepTo && sweepTo > 0) {
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(40, sweepTo),
      start + duration,
    );
  }
  filter.Q.setValueAtTime(q, start);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(
    Math.max(0.0002, gain),
    start + Math.min(0.02, duration * 0.3),
  );
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  src.connect(filter);
  filter.connect(amp);
  amp.connect(ctx.destination);
  src.start(start);
  src.stop(start + duration + 0.03);
  src.onended = () => {
    try {
      src.disconnect();
      filter.disconnect();
      amp.disconnect();
    } catch {
      // ignored
    }
  };
}

function chipClinks(ctx: AudioContext, when: number, count: number): void {
  for (let i = 0; i < count; i++) {
    const offset = when + i * 0.045 + (i % 2) * 0.012;
    const pitch = 1450 + ((i * 389) % 900);
    tone(ctx, {
      freq: pitch,
      duration: 0.045,
      type: "triangle",
      gain: 0.035,
      when: offset,
    });
    noise(ctx, {
      duration: 0.035,
      when: offset,
      gain: 0.028,
      freq: 3200,
      q: 1.4,
    });
  }
}

function swish(
  ctx: AudioContext,
  when: number,
  duration: number,
  from: number,
  to: number,
  gain = 0.04,
): void {
  noise(ctx, {
    duration,
    when,
    gain,
    freq: from,
    sweepTo: to,
    q: 0.7,
  });
}

function playDeal(ctx: AudioContext): void {
  swish(ctx, 0, 0.12, 2600, 900, 0.045);
  swish(ctx, 0.09, 0.11, 2300, 800, 0.038);
  swish(ctx, 0.18, 0.1, 2000, 700, 0.03);
}

function playFlip(ctx: AudioContext): void {
  swish(ctx, 0, 0.09, 2400, 1100, 0.045);
  tone(ctx, {
    freq: 520,
    duration: 0.06,
    type: "sine",
    gain: 0.025,
    when: 0.05,
  });
}

function playChips(ctx: AudioContext): void {
  chipClinks(ctx, 0, 4);
  tone(ctx, {
    freq: 190,
    duration: 0.08,
    type: "sine",
    gain: 0.025,
    when: 0.02,
  });
}

function playKnock(ctx: AudioContext): void {
  for (let i = 0; i < 2; i++) {
    const when = i * 0.1;
    tone(ctx, {
      freq: 165,
      duration: 0.07,
      type: "sine",
      gain: 0.09,
      when,
      slideTo: 110,
    });
    noise(ctx, {
      duration: 0.05,
      when,
      gain: 0.045,
      freq: 420,
      q: 1.2,
      type: "lowpass",
    });
  }
}

function playFold(ctx: AudioContext): void {
  swish(ctx, 0, 0.2, 2200, 420, 0.045);
}

function playAllin(ctx: AudioContext): void {
  chipClinks(ctx, 0, 7);
  tone(ctx, {
    freq: 95,
    duration: 0.22,
    type: "sine",
    gain: 0.07,
    when: 0.05,
    slideTo: 60,
  });
}

function playWin(ctx: AudioContext): void {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, index) => {
    tone(ctx, {
      freq,
      duration: 0.26,
      type: "triangle",
      gain: 0.055,
      when: index * 0.09,
    });
  });
}

function playEnd(ctx: AudioContext): void {
  tone(ctx, {
    freq: 392,
    duration: 0.22,
    type: "sine",
    gain: 0.04,
  });
  tone(ctx, {
    freq: 311,
    duration: 0.28,
    type: "sine",
    gain: 0.035,
    when: 0.14,
  });
}

function playTurn(ctx: AudioContext): void {
  tone(ctx, {
    freq: 660,
    duration: 0.12,
    type: "sine",
    gain: 0.05,
  });
  tone(ctx, {
    freq: 880,
    duration: 0.16,
    type: "sine",
    gain: 0.05,
    when: 0.12,
  });
}

export function playSfx(cue: TableSfxCue): void {
  if (!readEnabled()) return;
  if (
    typeof document !== "undefined" &&
    document.visibilityState === "hidden"
  ) {
    return;
  }
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    switch (cue) {
      case "deal":
        playDeal(ctx);
        break;
      case "flip":
        playFlip(ctx);
        break;
      case "chips":
        playChips(ctx);
        break;
      case "knock":
        playKnock(ctx);
        break;
      case "fold":
        playFold(ctx);
        break;
      case "allin":
        playAllin(ctx);
        break;
      case "win":
        playWin(ctx);
        break;
      case "end":
        playEnd(ctx);
        break;
      case "turn":
        playTurn(ctx);
        break;
    }
  } catch {
    // Audio is a progressive enhancement; never break gameplay on failure.
  }
}

/** 按顺序错开播放一组音效（如：推筹码 → 收筹 → 翻牌）。 */
export function playSfxSequence(cues: readonly TableSfxCue[]): void {
  cues.forEach((cue, index) => {
    const delay = index * 130;
    if (delay <= 0) {
      playSfx(cue);
    } else {
      setTimeout(() => playSfx(cue), delay);
    }
  });
}
