<template>
  <div class="game-stage">
    <div class="panorama" aria-hidden="true"></div>
    <div class="stripe" aria-hidden="true"></div>
    <header class="stage-tools"><slot name="tools" /></header>
    <main class="stage-main">
      <div class="wordmark" aria-label="DeskOnline Texas Hold’em">
        <div aria-hidden="true"><span>♠</span>Desk<b>Online</b></div>
        <small>TEXAS HOLD’EM</small>
      </div>
      <slot />
    </main>
  </div>
</template>
<style scoped>
.game-stage {
  --menu-ink: #12334c;
  --menu-muted: #3c6478;
  --menu-base: #f6fffc;
  --menu-accent: #00877f;
  isolation: isolate;
  position: relative;
  min-height: 100svh;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  color: var(--menu-ink);
  background: var(--menu-base);
  overflow: clip;
}
:global(html[data-theme="dark"] .game-stage) {
  --menu-base: #0b243a;
  --menu-ink: #f2fffc;
  --menu-muted: #bcd4dc;
  --menu-accent: #52eed2;
}
.panorama,
.stripe,
.game-stage::before {
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
}
.game-stage::before {
  content: "";
  background:
    radial-gradient(circle at 0 10%, #12d9b82b, transparent 38%),
    radial-gradient(circle at 40% 120%, #72cff54d, transparent 35%),
    radial-gradient(#00a69618 1.3px, transparent 1.5px) 0 0/13px 13px;
}
.panorama {
  left: 40%;
  background:
    linear-gradient(#19153566, transparent 20%),
    url("../../assets/lounge.webp") 50% 55% / cover;
  clip-path: polygon(16% 0, 100% 0, 100% 100%, 0 100%);
}
.stripe {
  background: linear-gradient(175deg, #00c5b1, #72f3d1 67%, #ffdf53 67%);
  clip-path: polygon(47% 0, 50% 0, 40% 100%, 39% 100%);
}
.stage-tools {
  position: absolute;
  z-index: 2;
  top: max(18px, env(safe-area-inset-top));
  left: max(4vw, env(safe-area-inset-left));
  right: max(4vw, env(safe-area-inset-right));
  display: flex;
  align-items: center;
  gap: 12px;
}
.stage-tools :deep(button) {
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  color: white;
  background: #0a213e9e;
  border: 0;
  border-radius: 50%;
  padding: 0;
  backdrop-filter: blur(12px);
}
@media (hover: hover) {
  .stage-tools :deep(button:hover) {
    color: #10294b;
    background: #ffdf50;
  }
}
.stage-main {
  width: min(34vw, 510px);
  margin-block: auto;
  margin-left: max(5vw, calc(22vw - 255px));
  padding: 100px 0 max(54px, env(safe-area-inset-bottom));
  animation: arrive 0.42s var(--ease-out);
}
.wordmark {
  display: flex;
  flex-direction: column;
  width: fit-content;
  align-items: center;
  margin-bottom: clamp(2rem, 6vh, 5rem);
  transform: rotate(-4deg);
  font-weight: 950;
  line-height: 1;
}
.wordmark div {
  white-space: nowrap;
  font:
    italic 1000 min(5.1vw, 76px)/1.08 "Arial Black",
    Arial,
    sans-serif;
  letter-spacing: -0.067em;
  -webkit-text-stroke: 0.022em;
}
.wordmark span {
  display: inline-block;
  transform: rotate(13deg);
  margin-right: 0.09em;
  font: 1.04em Georgia;
}
.wordmark b {
  color: var(--menu-accent);
  font-weight: inherit;
}
.wordmark small {
  font: bold min(1.08vw, 16px) Arial;
  letter-spacing: 0.41em;
  padding-left: 1.7em;
}
@keyframes arrive {
  from {
    opacity: 0;
    transform: translateX(-22px);
  }
}
@media (max-width: 800px) and (orientation: portrait), (max-width: 600px) {
  .panorama {
    inset: 0 0 auto;
    height: 42svh;
    clip-path: polygon(0 0, 100% 0, 100% 90%, 0 100%);
    background-position: 50% 49%;
  }
  .stripe {
    bottom: auto;
    height: 43svh;
    clip-path: polygon(0 97%, 100% 87%, 100% 91%, 0 99%);
    background: linear-gradient(110deg, #ffdc46 23%, #1adfc2 23%);
  }
  .stage-tools {
    left: 4%;
    right: 4%;
    top: max(10px, env(safe-area-inset-top));
    color: white;
    gap: 8px;
  }
  .stage-main {
    margin: 42svh auto auto;
    width: min(86%, 420px);
    padding: 0 0 max(18px, env(safe-area-inset-bottom));
  }
  .wordmark {
    margin: -3.5svh auto clamp(15px, 3.5svh, 38px);
    padding: 6px 14px 9px;
    background: var(--menu-base);
    border-radius: 25px;
  }
  .wordmark div {
    font-size: min(11.4vw, 60px);
  }
  .wordmark small {
    font-size: min(2.25vw, 12px);
  }
}
@media (min-width: 601px) and (max-width: 960px) and (orientation: landscape) {
  .stage-main {
    width: 37vw;
    margin-left: 3vw;
    padding: 66px 0 20px;
  }
}
@media (max-height: 530px) and (min-width: 601px) {
  .stage-tools {
    top: 6px;
  }
  .wordmark {
    margin-bottom: 12px;
  }
  .wordmark div {
    font-size: 37px;
  }
  .stage-main {
    padding: 56px 0 12px;
  }
}
</style>
