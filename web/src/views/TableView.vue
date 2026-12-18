<template>
  <div
    class="table-page"
    :class="{
      'has-action-bar': game.isMyTurn,
      'has-reveal-bar': canRevealCards,
    }"
    :style="pageStyle"
  >
    <header class="table-header">
      <button
        v-if="!isSpectator"
        type="button"
        class="icon-btn"
        title="离开房间"
        aria-label="离开房间"
        @click="leaveRoom"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
          <polyline points="16 17 21 12 16 7" />
          <line x1="21" y1="12" x2="9" y2="12" />
        </svg>
      </button>
      <span class="room-no">房间 #{{ game.room?.id }}</span>
      <div class="header-right">
        <button
          type="button"
          class="header-btn shop-btn"
          title="商城与衣橱"
          aria-label="商城"
          @click="showShop = true"
        >
          <svg
            class="shop-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M4 8h16l1 13H3L4 8Z M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
          <span class="btn-label">商城</span>
        </button>
        <ThemeToggle class="header-secondary header-theme" />
        <VoicePanel v-if="VOICE_ENABLED" />
        <button
          v-if="canUseAdvice"
          type="button"
          class="header-btn advice-btn header-secondary"
          title="AI 建议"
          aria-label="AI 建议"
          @click="openAdvice"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path
              d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"
            />
            <path
              d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"
            />
          </svg>
          <span class="btn-label">AI 建议</span>
        </button>
        <button
          v-if="!!mySeat"
          type="button"
          class="header-btn add-ai-btn header-secondary"
          title="添加 AI"
          aria-label="添加 AI"
          :disabled="isRoomFull"
          @click="addAi"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          <span class="btn-label">添加 AI</span>
        </button>
        <template v-if="isHost && game.room?.status === 'waiting'">
          <button
            type="button"
            class="header-btn settings-btn header-secondary"
            title="房间设置"
            aria-label="房间设置"
            @click="showSettings = true"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="3" />
              <path
                d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"
              />
            </svg>
            <span class="btn-label">设置</span>
          </button>
          <button
            type="button"
            class="header-btn transfer-btn header-secondary"
            title="移交房主"
            aria-label="移交房主"
            @click="showTransfer = true"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M3 17l1.5-8L9 13l3-7 3 7 4.5-4L21 17z" />
              <path d="M5 20h14" />
            </svg>
            <span class="btn-label">移交</span>
          </button>
          <button class="start-btn" :disabled="!canStart" @click="startGame">
            开始游戏
          </button>
        </template>
        <button
          type="button"
          class="header-btn sound-btn"
          :class="{ 'is-off': !soundOn }"
          :title="soundOn ? '关闭音效' : '开启音效'"
          :aria-label="soundOn ? '关闭音效' : '开启音效'"
          :aria-pressed="soundOn"
          @click="toggleSound"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M11 5 6 9H3v6h3l5 4V5z" />
            <template v-if="soundOn">
              <path d="M15.5 8.5a5 5 0 0 1 0 7" />
              <path d="M18.5 5.5a9 9 0 0 1 0 13" />
            </template>
            <template v-else>
              <line x1="22" y1="9" x2="16" y2="15" />
              <line x1="16" y1="9" x2="22" y2="15" />
            </template>
          </svg>
          <span class="btn-label">{{ soundOn ? "音效" : "静音" }}</span>
        </button>
        <button
          type="button"
          class="icon-btn more-btn"
          title="更多操作"
          aria-label="更多操作"
          aria-haspopup="menu"
          :aria-expanded="moreOpen"
          @click="moreOpen = !moreOpen"
        >
          <svg
            viewBox="0 0 24 24"
            fill="currentColor"
            stroke="none"
            aria-hidden="true"
          >
            <circle cx="5" cy="12" r="2" />
            <circle cx="12" cy="12" r="2" />
            <circle cx="19" cy="12" r="2" />
          </svg>
        </button>
      </div>
    </header>

    <div v-if="moreOpen" class="more-backdrop" @click="moreOpen = false"></div>
    <Transition name="menu">
      <div v-if="moreOpen" class="more-menu" role="menu" aria-label="更多操作">
        <button
          type="button"
          class="more-item"
          role="menuitem"
          @click="toggleThemeFromMenu"
        >
          {{ theme === "dark" ? "切换到浅色模式" : "切换到深色模式" }}
        </button>
        <button
          v-if="canUseAdvice"
          type="button"
          class="more-item"
          role="menuitem"
          @click="adviceFromMenu"
        >
          AI 建议
        </button>
        <button
          type="button"
          class="more-item"
          role="menuitem"
          @click="
            showShop = true;
            moreOpen = false;
          "
        >
          商店
        </button>
        <button
          v-if="!!mySeat"
          type="button"
          class="more-item"
          role="menuitem"
          :disabled="isRoomFull"
          @click="addAiFromMenu"
        >
          添加 AI
        </button>
        <button
          v-if="isHost && game.room?.status === 'waiting'"
          type="button"
          class="more-item"
          role="menuitem"
          @click="settingsFromMenu"
        >
          房间设置
        </button>
        <button
          v-if="isHost && game.room?.status === 'waiting'"
          type="button"
          class="more-item"
          role="menuitem"
          @click="transferFromMenu"
        >
          移交房主
        </button>
      </div>
    </Transition>

    <p
      v-if="game.room?.status === 'waiting' && !canStart && isHost"
      class="start-hint"
    >
      <template v-if="!mySeat?.confirmed"> 请先确认你的带入再开始 </template>
      <template v-else>
        至少需要 2 名玩家确认带入后才能开始（已确认
        {{ game.room?.confirmedCount ?? 0 }}）
      </template>
    </p>
    <p v-if="showNonHostWaitingHint" class="nonhost-waiting-hint" role="status">
      {{ nonHostWaitingHintText }}
    </p>
    <p
      v-if="game.room?.status === 'waiting' && game.room.autoResume"
      class="pause-hint"
    >
      牌局暂停：等待输光玩家重新带入
    </p>

    <div v-if="isSpectator" class="spectate-banner">
      <span class="spectate-badge">观战中</span>
      <span v-if="myPendingReservation" class="spectate-hint">
        已预约 {{ myPendingReservation.seatIndex + 1 }} 号座位，本手结束后入座
      </span>
      <span v-else-if="canSitFromSpectate" class="spectate-hint">
        点击空座位即可入座
      </span>
      <span
        v-else-if="game.room?.status === 'playing' && !isRoomFull"
        class="spectate-hint"
      >
        点击空座预约下一手入座
      </span>
      <span v-else-if="game.room?.status === 'playing'" class="spectate-hint">
        当前没有可预约的空座
      </span>
      <span v-else class="spectate-hint">本手牌结束后可入座</span>
      <button
        v-if="myPendingReservation"
        class="spectate-cancel"
        :disabled="queueCancelling"
        @click="cancelQueueJoin"
      >
        {{ queueCancelling ? "取消中..." : "取消预约" }}
      </button>
      <button class="spectate-leave" @click="leaveRoom">退出观战</button>
    </div>

    <SpectatorList
      :spectators="game.room?.spectators ?? []"
      :my-user-id="game.myUserId"
    />

    <div class="table-body">
      <main class="table-main">
        <TableSurface
          :room="game.room"
          :poker-state="game.pokerState"
          :my-user-id="game.myUserId"
          :hand-result="game.handResult"
          :can-manage-ai="!!mySeat"
          :overlay-open="tableOverlayOpen"
          @sit="handleSitDown"
          @show-profile="(uid) => (profileUserId = uid)"
        >
          <template #result>
            <div
              v-if="game.handResult"
              class="hand-result-banner"
              role="status"
              aria-live="polite"
            >
              <button
                type="button"
                class="result-close"
                title="关闭结算提示"
                aria-label="关闭结算提示"
                @click="dismissHandResult"
              >
                ×
              </button>
              <div class="banner-main">
                <div
                  v-for="w in game.handResult.winners"
                  :key="w.userId"
                  class="winner-block"
                >
                  <span class="winner-crown" aria-hidden="true">♛</span>
                  <span class="winner-name">{{ winnerName(w.userId) }}</span>
                  <span class="winner-hand">
                    {{
                      game.handResult.reason === "showdown"
                        ? game.handResult.handNames[w.userId] || ""
                        : "其他玩家弃牌"
                    }}
                  </span>
                  <span
                    v-for="(card, index) of publicHand(w.userId)"
                    :key="index"
                    class="winner-card"
                    :class="{
                      red: card.suit === 'hearts' || card.suit === 'diamonds',
                    }"
                    >{{ card.rank }}{{ SUIT_SYMBOLS[card.suit] }}</span
                  >
                  <span class="winner-amount"
                    >+{{ formatChips(w.amount) }}</span
                  >
                </div>
                <div
                  v-for="r in game.handResult.refunds ?? []"
                  :key="'refund-' + r.userId"
                  class="refund-block"
                >
                  <span class="refund-name">{{ winnerName(r.userId) }}</span>
                  <span class="refund-text">收回未跟注筹码</span>
                  <span class="refund-amount">+{{ r.amount }}</span>
                </div>
              </div>
              <details
                v-if="
                  showdownComparison.length ||
                  game.handResult.itemSettlements?.length
                "
                class="settlement-details"
              >
                <summary aria-label="结算明细"><span>结算</span>明细</summary>
                <div v-if="showdownComparison.length" class="banner-comparison">
                  <span
                    v-for="c in showdownComparison"
                    :key="c.userId"
                    class="comparison-item"
                  >
                    {{ c.name }}：{{ c.handName }}
                  </span>
                </div>
                <div
                  v-if="game.handResult.itemSettlements?.length"
                  class="result-items"
                >
                  <div
                    v-for="(s, index) in game.handResult.itemSettlements"
                    :key="`${s.instanceId}-${index}`"
                    class="result-item"
                  >
                    {{ itemSettlementLine(s) }}
                  </div>
                </div>
              </details>
            </div>
          </template>
        </TableSurface>
      </main>

      <div class="chat-container" :class="{ open: chatOpen }">
        <div class="chat-drawer-header">
          <span class="chat-drawer-title">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path
                d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"
              />
            </svg>
            房间聊天
          </span>
          <button
            type="button"
            class="chat-close"
            aria-label="收起聊天"
            @click="closeChat"
          >
            收起
          </button>
        </div>
        <ChatPanel
          ref="chatPanelRef"
          class="chat-panel-slot"
          :my-user-id="game.myUserId"
          @send="sendChat"
        />
      </div>
    </div>

    <button
      v-if="!chatOpen"
      class="chat-toggle"
      :class="{ 'has-unread': chatStore.unreadCount > 0 }"
      type="button"
      aria-expanded="false"
      aria-label="打开聊天"
      @click="toggleChat"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path
          d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"
        />
      </svg>
      聊天
      <span v-if="chatStore.unreadCount > 0" class="chat-badge">{{
        unreadLabel
      }}</span>
    </button>

    <ActionBar
      v-if="game.isMyTurn"
      ref="actionBarRef"
      :actions="game.availableActions"
      :poker-state="game.pokerState"
      :my-user-id="game.myUserId"
      @action="handleAction"
      @pledge="handlePledge"
      @open-shop="showShop = true"
    />

    <div v-if="canRevealCards" class="reveal-bar">
      <button class="reveal-btn" @click="revealMyCards">展示手牌</button>
    </div>

    <ConfirmBuyIn
      v-if="needConfirmBuyIn"
      :min-buy-in="game.room!.minBuyIn"
      :max-buy-in="game.room!.maxBuyIn"
      :bailout-eligible="economy.summary?.bailout.eligible ?? false"
      :bailout-amount="economy.summary?.bailout.amount"
      :bailout-remaining="economy.summary?.bailout.remainingToday"
      @confirm="confirmBuyIn"
      @claim-bailout="claimBailout"
    />

    <ConfirmBuyIn
      v-if="showQueueBuyIn"
      :min-buy-in="game.room!.minBuyIn"
      :max-buy-in="game.room!.maxBuyIn"
      title="预约下一手带入"
      submit-label="确认预约"
      @confirm="queueJoin"
    />

    <Transition name="modal">
      <AiPickerModal
        v-if="showAiPicker"
        :options="game.aiOptions"
        :seat-index="aiPickerSeatIndex"
        @close="closeAiPicker"
        @select="selectAi"
      />
    </Transition>

    <Transition name="modal">
      <EmptySeatModal
        v-if="emptySeatMenuIndex !== null"
        :seat-index="emptySeatMenuIndex"
        :can-sit="!isSpectator"
        :can-add-ai="!isRoomFull"
        @close="emptySeatMenuIndex = null"
        @sit="sitAtMenuSeat"
        @add-ai="addAiAtMenuSeat"
      />
    </Transition>

    <Transition name="modal">
      <ShopInventoryModal v-if="showShop" @close="showShop = false" />
    </Transition>

    <Transition name="modal">
      <RoomSettingsModal
        v-if="showSettings"
        :settings="settingsForm"
        @close="showSettings = false"
        @save="saveSettings"
      />
    </Transition>

    <Transition name="modal">
      <TransferHostModal
        v-if="showTransfer"
        :seats="game.room?.seats ?? []"
        :my-user-id="game.myUserId"
        @close="showTransfer = false"
        @transfer="transferHost"
      />
    </Transition>

    <Transition name="modal">
      <PlayerProfileModal
        v-if="profileUserId && profileSeat"
        :username="profileSeat.username ?? profileUserId"
        :is-ai="!!profileSeat.isAi"
        :profile="profileView"
        :can-remove="!!mySeat && !!profileSeat.isAi"
        :pending-leave="!!profileSeat.pendingLeave"
        @close="profileUserId = null"
        @remove="removeAiFromProfile"
      />
    </Transition>

    <Transition name="modal">
      <AdviceModal
        v-if="advice.open"
        :advice="advice.lastAdvice"
        :loading="advice.loading"
        :is-my-turn="game.isMyTurn"
        :hint="advice.hint"
        @close="advice.closeModal()"
        @refresh="requestAdvice"
      />
    </Transition>

    <Transition name="toast">
      <div v-if="errorMsg" class="error-toast">{{ errorMsg }}</div>
    </Transition>
    <Transition name="reconnect">
      <div v-if="reconnecting" class="reconnect-overlay">正在重新连接...</div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useTheme } from "../composables/useTheme";
import { deriveTableSfx } from "../utils/tableSfx";
import {
  installSfxUnlock,
  isSfxEnabled,
  playSfx,
  playSfxSequence,
  toggleSfxEnabled,
} from "../utils/sfx";
import { useAuthStore } from "../stores/auth";
import { SUIT_SYMBOLS } from "../utils/cards";
import { useGameStore } from "../stores/game";
import { useChatStore } from "../stores/chat";
import { useProfilesStore } from "../stores/profiles";
import { useAdviceStore } from "../stores/advice";
import { useEconomyStore } from "../stores/economy";
import { formatChips } from "../utils/format";
import type { AdviceResult, AdviceRejectReason } from "../stores/advice";
import { useWebSocket } from "../composables/useWebSocket";
import { VOICE_ENABLED } from "../utils/featureFlags";
import TableSurface from "../components/table/TableSurface.vue";
import ActionBar from "../components/table/ActionBar.vue";
import VoicePanel from "../components/voice/VoicePanel.vue";
import ConfirmBuyIn from "../components/table/ConfirmBuyIn.vue";
import RoomSettingsModal from "../components/table/RoomSettingsModal.vue";
import TransferHostModal from "../components/table/TransferHostModal.vue";
import PlayerProfileModal from "../components/table/PlayerProfileModal.vue";
import AdviceModal from "../components/table/AdviceModal.vue";
import AiPickerModal from "../components/table/AiPickerModal.vue";
import EmptySeatModal from "../components/table/EmptySeatModal.vue";
import ShopInventoryModal from "../components/economy/ShopInventoryModal.vue";
import SpectatorList from "../components/table/SpectatorList.vue";
import ThemeToggle from "../components/common/ThemeToggle.vue";
import ChatPanel from "../components/chat/ChatPanel.vue";
import type { ChatMessage } from "../types/protocol";
import type { ProfileView } from "../stores/profiles";
import type {
  AiAccountOption,
  RoomDetail,
  PokerState,
  ActionOption,
  HandResultInfo,
  ItemSettlement,
} from "../stores/game";

const auth = useAuthStore();
const game = useGameStore();
const chatStore = useChatStore();
const profilesStore = useProfilesStore();
const advice = useAdviceStore();
const economy = useEconomyStore();
const route = useRoute();
const router = useRouter();
const { theme, toggleTheme } = useTheme();
const {
  isReconnecting: reconnecting,
  send,
  isOpen,
  onMessage,
  offMessage,
} = useWebSocket();

const showSettings = ref(false);
const showTransfer = ref(false);
const showAiPicker = ref(false);
const showShop = ref(false);
const emptySeatMenuIndex = ref<number | null>(null);
const aiPickerSeatIndex = ref<number | null>(null);
const profileUserId = ref<string | null>(null);
const profileSeat = computed(() =>
  game.room?.seats.find((s) => s.userId === profileUserId.value),
);
const profileView = computed(
  () =>
    (profileUserId.value && profilesStore.profiles[profileUserId.value]) ||
    null,
);
const errorMsg = ref("");
const moreOpen = ref(false);
const chatOpen = ref(false);
const chatPanelRef = ref<{ focusInput: () => void } | null>(null);
const actionBarRef = ref<{ $el?: Element } | null>(null);
const actionBarHeight = ref(0);
const soundOn = ref(isSfxEnabled());
let actionBarObserver: ResizeObserver | null = null;
// 手机浏览器地址栏、底栏或数字键盘变化时，以当前可见区域为上限。
const visibleHeight = ref(0);
function measureViewport() {
  const viewport = window.visualViewport;
  visibleHeight.value =
    viewport && viewport.scale === 1 ? Math.floor(viewport.height) : 0;
}
const pageStyle = computed<Record<string, string>>(() => {
  const style: Record<string, string> = {};
  if (visibleHeight.value)
    style["--visible-height"] = visibleHeight.value + "px";
  if (actionBarHeight.value > 0) {
    style["--actionbar-h"] = `${actionBarHeight.value}px`;
  }
  return style;
});
const unreadLabel = computed(() =>
  chatStore.unreadCount > 99 ? "99+" : String(chatStore.unreadCount),
);
const revealedMine = ref(false);
const selectedSeatForQueue = ref<number | null>(null);
const queueSubmitting = ref(false);
const queueCancelling = ref(false);
let errorTimer: ReturnType<typeof setTimeout> | null = null;
let handResultTimer: ReturnType<typeof setTimeout> | null = null;

const isHost = computed(
  () => game.room?.hostId != null && game.room.hostId === game.myUserId,
);
const mySeat = computed(() =>
  game.room?.seats.find((s) => s.userId === game.myUserId),
);
const isSpectator = computed(
  () =>
    !!game.myUserId &&
    !!game.room?.spectators?.some((s) => s.userId === game.myUserId),
);
const canUseAdvice = computed(
  () => !isSpectator.value && !!mySeat.value && game.room?.status === "playing",
);

const canStart = computed(
  () => (game.room?.confirmedCount ?? 0) >= 2 && !!mySeat.value?.confirmed,
);
// F3：等待局里非房主（已入座 / 待确认 / 观战）看不到开始按钮，必须给出「等房主」提示。
// 房主提示仍由原 .start-hint 承担，两者用 isHost / !isHost 互斥，不会同时出现。
const hostDisplayName = computed(() => {
  const room = game.room;
  if (!room?.hostId) return null;
  const hostSeat = room.seats.find((seat) => seat.userId === room.hostId);
  const name = hostSeat?.username?.trim();
  return name || null;
});
const showNonHostWaitingHint = computed(
  () => game.room?.status === "waiting" && !isHost.value,
);
const nonHostWaitingHintText = computed(() => {
  const confirmed = game.room?.confirmedCount ?? 0;
  const progress =
    confirmed < 2
      ? `已确认 ${confirmed} 人 / 至少 2 人`
      : `已确认 ${confirmed} 人`;
  const host = hostDisplayName.value;
  return host
    ? `等待房主（${host}）开始游戏（${progress}）`
    : `等待房主开始游戏（${progress}）`;
});
const isRoomFull = computed(
  () =>
    !!game.room &&
    game.room.playerCount + (game.room.pendingSeatReservationCount ?? 0) >=
      game.room.maxPlayers,
);
const canSitFromSpectate = computed(
  () =>
    game.room?.status === "waiting" &&
    !isRoomFull.value &&
    !game.myPendingSeatReservation,
);
const myPendingReservation = computed(() => game.myPendingSeatReservation);
const showQueueBuyIn = computed(
  () =>
    selectedSeatForQueue.value !== null &&
    isSpectator.value &&
    game.room?.status === "playing" &&
    !myPendingReservation.value &&
    !queueSubmitting.value,
);
const needConfirmBuyIn = computed(
  () =>
    game.room?.status === "waiting" && mySeat.value && !mySeat.value.confirmed,
);

watch(
  () => needConfirmBuyIn.value || !!mySeat.value?.isBroke,
  (needsEconomy) => {
    if (needsEconomy && auth.token) void economy.fetchMe();
  },
  { immediate: true },
);

const settingsForm = computed(() => ({
  maxPlayers: game.room?.maxPlayers ?? 9,
  smallBlind: game.room?.smallBlind ?? 500,
  bigBlind: game.room?.bigBlind ?? 1000,
  minBuyIn: game.room?.minBuyIn ?? 50000,
  maxBuyIn: game.room?.maxBuyIn ?? 300000,
}));

// 抽屉/建议/弹窗打开时，3D 侧释放指针捕获，不抢焦点、不拦截表单。
const tableOverlayOpen = computed(
  () =>
    chatOpen.value ||
    advice.open ||
    showSettings.value ||
    showTransfer.value ||
    showAiPicker.value ||
    showShop.value ||
    emptySeatMenuIndex.value !== null ||
    !!profileUserId.value ||
    needConfirmBuyIn.value ||
    showQueueBuyIn.value,
);

const canRevealCards = computed(
  () =>
    !!game.handResult &&
    game.handResult.reason === "fold" &&
    game.handResult.winners.some((w) => w.userId === game.myUserId) &&
    !revealedMine.value,
);

function revealMyCards() {
  send("poker:reveal", {});
  revealedMine.value = true;
}

async function claimBailout() {
  const ok = await economy.claimBailout();
  if (!ok && economy.error) showError(economy.error);
}

function showError(message: string) {
  errorMsg.value = message;
  if (errorTimer) clearTimeout(errorTimer);
  errorTimer = setTimeout(() => (errorMsg.value = ""), 3000);
}

function handleRoomState(payload: unknown) {
  const p = payload as {
    room: RoomDetail | null;
    reason?: string;
    profiles?: ProfileView[];
    aiOptions?: AiAccountOption[];
  };
  if (p.room) {
    // Chat is real-time only: switching rooms starts a fresh transcript.
    if (game.room?.id != null && game.room.id !== p.room.id) {
      chatStore.clearMessages();
      profilesStore.clearProfiles();
      advice.resetForNewHand();
    }
    game.setRoom(p.room);
    game.setAiOptions(p.aiOptions ?? []);
    if (p.profiles) profilesStore.applyProfiles(p.profiles);
  } else {
    chatStore.clearMessages();
    profilesStore.clearProfiles();
    advice.resetForNewHand();
    game.setRoom(null);
    router.push("/lobby");
  }
}

function handleProfileUpdate(payload: unknown) {
  const p = payload as { profiles?: ProfileView[] };
  profilesStore.applyProfiles(p.profiles);
}

function handleChatMessage(payload: unknown) {
  const p = payload as { message?: ChatMessage };
  if (!p.message) return;
  const fromSelf = p.message.userId === game.myUserId;
  // 聊天窗收起时未读累积；打开或聚焦输入框后清零。
  chatStore.appendMessage(p.message, { unread: !fromSelf && !chatOpen.value });
}

function toggleChat() {
  chatOpen.value = !chatOpen.value;
  if (chatOpen.value) {
    chatStore.markRead();
    moreOpen.value = false;
    const desktop =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(min-width: 769px)").matches;
    if (desktop) {
      void nextTick(() => chatPanelRef.value?.focusInput());
    }
  }
}

function closeChat() {
  chatOpen.value = false;
}

function sendChat(text: string) {
  chatStore.clearError();
  send("room:chat:send", { text });
}

function handlePokerUpdate(payload: unknown) {
  const p = payload as { state: PokerState; availableActions: ActionOption[] };
  const prevState = game.pokerState;
  const prevMeta = {
    myTurn: game.isMyTurn,
    result: game.handResult,
    myUserId: game.myUserId,
  };
  game.setPokerState(p.state, p.availableActions);
  // Only clear the winner banner when a new hand begins (preflop). The engine
  // re-broadcasts a "settled" state right after showdown, which must not wipe
  // the result display.
  if (p.state.phase === "preflop") {
    if (handResultTimer) {
      clearTimeout(handResultTimer);
      handResultTimer = null;
    }
    game.setHandResult(null);
    revealedMine.value = false;
    advice.resetForNewHand();
  }
  const nextMeta = {
    myTurn: game.isMyTurn,
    result: game.handResult,
    myUserId: game.myUserId,
  };
  const cues = deriveTableSfx(prevState, p.state, prevMeta, nextMeta);
  if (cues.length > 0) playSfxSequence(cues);
}

function handleHandResult(payload: unknown) {
  const result = payload as HandResultInfo;
  const prevState = game.pokerState;
  const prevMeta = {
    myTurn: game.isMyTurn,
    result: game.handResult,
    myUserId: game.myUserId,
  };
  game.setHandResult(result);
  const nextMeta = {
    myTurn: game.isMyTurn,
    result,
    myUserId: game.myUserId,
  };
  const cues = deriveTableSfx(prevState, prevState, prevMeta, nextMeta);
  if (cues.length > 0) playSfxSequence(cues);
  if (handResultTimer) clearTimeout(handResultTimer);
  handResultTimer = setTimeout(() => {
    handResultTimer = null;
    game.setHandResult(null);
  }, result.displayMs ?? 5000);
}

function dismissHandResult() {
  if (handResultTimer) {
    clearTimeout(handResultTimer);
    handResultTimer = null;
  }
  game.setHandResult(null);
}

function toggleSound() {
  soundOn.value = toggleSfxEnabled();
  if (soundOn.value) playSfx("chips");
}

function toggleThemeFromMenu() {
  toggleTheme();
  moreOpen.value = false;
}

function adviceFromMenu() {
  moreOpen.value = false;
  openAdvice();
}

function addAiFromMenu() {
  moreOpen.value = false;
  addAi();
}

function settingsFromMenu() {
  moreOpen.value = false;
  showSettings.value = true;
}

function transferFromMenu() {
  moreOpen.value = false;
  showTransfer.value = true;
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key !== "Escape") return;
  if (moreOpen.value) {
    moreOpen.value = false;
    return;
  }
  if (chatOpen.value) {
    chatOpen.value = false;
  }
}

function observeActionBar() {
  actionBarObserver?.disconnect();
  actionBarObserver = null;
  const el = actionBarRef.value?.$el;
  if (!(el instanceof HTMLElement)) {
    actionBarHeight.value = 0;
    return;
  }
  if (typeof ResizeObserver !== "undefined") {
    actionBarObserver = new ResizeObserver((entries) => {
      // 聊天入口须避开操作栏的内边距和安全区。
      const height =
        entries[0]?.borderBoxSize?.[0]?.blockSize ??
        el.getBoundingClientRect().height;
      actionBarHeight.value = Math.round(height);
    });
    actionBarObserver.observe(el);
  }
  const initial = el.getBoundingClientRect().height || el.offsetHeight || 0;
  if (initial > 0) actionBarHeight.value = Math.round(initial);
}

watch(
  () => game.isMyTurn,
  async () => {
    await nextTick();
    observeActionBar();
  },
);

function myToCall(): number {
  const st = game.pokerState;
  const me = st?.players.find((p) => p.userId === game.myUserId);
  if (!st || !me) return 0;
  return Math.max(0, st.currentBet - me.bet);
}

function adviceDecisionPointFresh(): boolean {
  const dp = advice.lastAdvice?.decisionPoint;
  const st = game.pokerState;
  if (!dp || !st) return false;
  return dp.phase === st.phase && dp.pot === st.pot && dp.toCall === myToCall();
}

function requestAdvice() {
  if (!game.isMyTurn || advice.loading) return;
  advice.startRequest();
  send("poker:advice:request", {});
}

function openAdvice() {
  moreOpen.value = false;
  advice.openModal();
  if (game.isMyTurn && !adviceDecisionPointFresh()) {
    requestAdvice();
  }
}

function handleAdviceResult(payload: unknown) {
  const p = payload as
    | { ok: true; advice: AdviceResult }
    | { ok: false; reason: AdviceRejectReason };
  if (p.ok) {
    advice.applyResult(p.advice);
  } else {
    advice.applyReject(p.reason);
  }
}

function handleRoomError(payload: unknown) {
  const p = payload as { code?: string; message?: string };
  queueSubmitting.value = false;
  queueCancelling.value = false;
  if (p.code === "CHAT_EMPTY" || p.code === "CHAT_TOO_LONG") {
    chatStore.setError(p.message || "发送失败");
    return;
  }
  showError(p.message || "操作失败");
}

function publicHand(userId: string) {
  const state = game.pokerState;
  if (state?.phase !== "settled") return [];
  return (
    state.players.find((p) => p.userId === userId && p.cardsRevealed)?.cards ??
    []
  );
}
function winnerName(userId: string): string {
  const player = game.pokerState?.players.find((p) => p.userId === userId);
  if (player?.username) return player.username;
  const seat = game.room?.seats.find((s) => s.userId === userId);
  return seat?.username || userId;
}

function isAiPlayer(userId: string | null): boolean {
  if (!userId) return false;
  if (game.pokerState?.players.find((p) => p.userId === userId)?.isAi) {
    return true;
  }
  return !!game.room?.seats.find((s) => s.userId === userId)?.isAi;
}

function itemSettlementLine(s: ItemSettlement): string {
  const price = formatChips(s.value);
  if (s.action === "transfer" && s.reclaimed) {
    return `🏆 ${s.icon} ${s.name}（¥${price}）→ ${winnerName(s.toUserId ?? "")} 复仇原物夺回！`;
  }
  if (s.action === "transfer" && s.toUserId && isAiPlayer(s.toUserId)) {
    return `😈 ${s.icon} ${s.name}（¥${price}）→ 被 ${winnerName(s.toUserId)} 夺走并装备`;
  }
  if (s.action === "transfer") {
    return `${s.icon} ${s.name}（¥${price}）→ 归属 ${winnerName(s.toUserId ?? "")}`;
  }
  if (s.action === "return") {
    return `${s.icon} ${s.name}（¥${price}）→ 原物退回 ${winnerName(s.toUserId ?? s.fromUserId)}`;
  }
  return `${s.icon} ${s.name}（¥${price}）→ ${
    s.reason === "split_pot" ? "平局折算回收商店" : "边池折算回收商店"
  }`;
}

const showdownComparison = computed(() => {
  const r = game.handResult;
  if (!r || r.reason !== "showdown") return [];
  const winnerIds = new Set(r.winners.map((w) => w.userId));
  return Object.entries(r.handNames)
    .filter(([userId]) => !winnerIds.has(userId))
    .map(([userId, handName]) => ({
      userId,
      name: winnerName(userId),
      handName,
    }));
});

function handleAction(type: string, amount?: number) {
  send("poker:action", { action: type, amount });
}

function handlePledge(itemInstanceIds: string[]) {
  send("poker:action", { action: "pledge", itemInstanceIds });
}

function handleEconomyUpdated() {
  if (auth.token) void economy.fetchMe();
}

function confirmBuyIn(amount: number) {
  send("room:confirm", { buyIn: amount });
}

function queueJoin(amount: number) {
  const seatIndex = selectedSeatForQueue.value;
  if (seatIndex === null || !game.room) return;
  queueSubmitting.value = true;
  send("room:queue-join", {
    roomId: game.room.id,
    seatIndex,
    buyIn: amount,
  });
}

function cancelQueueJoin() {
  if (!myPendingReservation.value) return;
  queueCancelling.value = true;
  send("room:cancel-queue-join", {});
}

function saveSettings(form: {
  maxPlayers: number;
  smallBlind: number;
  bigBlind: number;
  minBuyIn: number;
  maxBuyIn: number;
}) {
  send("room:update-settings", form);
  showSettings.value = false;
}

function transferHost(targetUserId: string) {
  send("room:transfer-host", { targetUserId });
  showTransfer.value = false;
}

function handleSitDown(seatIndex: number) {
  if (!game.room) return;
  if (mySeat.value) {
    // 在座玩家点击空位：等待中提供移座/加 AI 选择，对局中直接加 AI 到该座位。
    if (game.room.status === "playing") {
      aiPickerSeatIndex.value = seatIndex;
      showAiPicker.value = true;
      return;
    }
    emptySeatMenuIndex.value = seatIndex;
    return;
  }
  if (isSpectator.value) {
    if (game.room.status === "playing") {
      selectedSeatForQueue.value = seatIndex;
      return;
    }
    send("room:join", { roomId: game.room.id, seatIndex });
    return;
  }
  send("room:move-seat", { seatIndex });
}

function sitAtMenuSeat() {
  if (emptySeatMenuIndex.value === null) return;
  send("room:move-seat", { seatIndex: emptySeatMenuIndex.value });
  emptySeatMenuIndex.value = null;
}

function addAiAtMenuSeat() {
  aiPickerSeatIndex.value = emptySeatMenuIndex.value;
  emptySeatMenuIndex.value = null;
  showAiPicker.value = true;
}

function leaveRoom() {
  send("room:leave", {});
  chatOpen.value = false;
  moreOpen.value = false;
  chatStore.clearMessages();
  profilesStore.clearProfiles();
  advice.resetForNewHand();
  advice.closeModal();
  game.setRoom(null);
  router.push("/lobby");
}

function startGame() {
  send("room:start", {});
}

function addAi() {
  aiPickerSeatIndex.value = null;
  showAiPicker.value = true;
}

function closeAiPicker() {
  showAiPicker.value = false;
  aiPickerSeatIndex.value = null;
}

function selectAi(aiUsername: string) {
  showAiPicker.value = false;
  const payload: { aiUsername: string; seatIndex?: number } = { aiUsername };
  if (aiPickerSeatIndex.value !== null) {
    payload.seatIndex = aiPickerSeatIndex.value;
  }
  aiPickerSeatIndex.value = null;
  send("ai:add", payload);
}

function removeAi(targetUserId: string) {
  send("ai:remove", { targetUserId });
}

function removeAiFromProfile() {
  if (profileUserId.value) removeAi(profileUserId.value);
  profileUserId.value = null;
}

function handleReconnectSuccess(payload: unknown) {
  const p = payload as { roomId?: string };
  if (p.roomId && route.params.id !== p.roomId) {
    router.replace("/table/" + p.roomId);
  }
}

function handleQueueJoinAccepted() {
  queueSubmitting.value = false;
  selectedSeatForQueue.value = null;
}

function handleQueueJoinCancelled() {
  queueCancelling.value = false;
  selectedSeatForQueue.value = null;
}

// Not seated anywhere: entering the table URL directly (or after the 60s
// eject window) should behave like the lobby entry — join the target room.
function handleReconnectFailed() {
  const roomId = route.params.id;
  if (typeof roomId === "string" && roomId) {
    send("room:join", { roomId });
  }
}

onMounted(() => {
  game.setMyUserId(auth.user?.id ?? null);
  installSfxUnlock();
  if (typeof window !== "undefined") {
    window.addEventListener("keydown", handleKeydown);
  }
  measureViewport();
  window.visualViewport?.addEventListener("resize", measureViewport);
  observeActionBar();
  onMessage("room:state", handleRoomState);
  onMessage("poker:update", handlePokerUpdate);
  onMessage("poker:hand_result", handleHandResult);
  onMessage("economy:updated", handleEconomyUpdated);
  onMessage("room:error", handleRoomError);
  onMessage("room:chat:message", handleChatMessage);
  onMessage("ai:profile:update", handleProfileUpdate);
  onMessage("reconnect:success", handleReconnectSuccess);
  onMessage("reconnect:failed", handleReconnectFailed);
  onMessage("room:queue-join:accepted", handleQueueJoinAccepted);
  onMessage("room:queue-join:cancelled", handleQueueJoinCancelled);
  onMessage("poker:advice:result", handleAdviceResult);
  // The global onopen already requests a snapshot; if the socket was open
  // before this view mounted, request it here so the state is never stale.
  if (isOpen()) {
    send("reconnect", {});
  }
});

onUnmounted(() => {
  window.visualViewport?.removeEventListener("resize", measureViewport);
  if (errorTimer) clearTimeout(errorTimer);
  if (handResultTimer) clearTimeout(handResultTimer);
  actionBarObserver?.disconnect();
  actionBarObserver = null;
  if (typeof window !== "undefined") {
    window.removeEventListener("keydown", handleKeydown);
  }
  offMessage("room:state", handleRoomState);
  offMessage("poker:update", handlePokerUpdate);
  offMessage("poker:hand_result", handleHandResult);
  offMessage("economy:updated", handleEconomyUpdated);
  offMessage("room:error", handleRoomError);
  offMessage("room:chat:message", handleChatMessage);
  offMessage("ai:profile:update", handleProfileUpdate);
  offMessage("reconnect:success", handleReconnectSuccess);
  offMessage("reconnect:failed", handleReconnectFailed);
  offMessage("room:queue-join:accepted", handleQueueJoinAccepted);
  offMessage("room:queue-join:cancelled", handleQueueJoinCancelled);
  offMessage("poker:advice:result", handleAdviceResult);
});
</script>

<style scoped>
.table-page {
  --actionbar-fallback: 204px;
  --chat-offset: 16px;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--surface-2);
  overflow-x: clip;
}
.table-page.has-action-bar {
  --chat-offset: calc(var(--actionbar-h, var(--actionbar-fallback)) + 14px);
}
.table-page.has-reveal-bar {
  --chat-offset: 88px;
}
.table-header {
  position: relative;
  z-index: 20;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  padding: 0.7rem 1.2rem;
  color: var(--text);
  font-size: var(--fs-sm);
  background: var(--surface-glass);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--border);
}
.table-header button {
  padding: 0.4rem 0.85rem;
  min-height: 44px;
  background: var(--surface-2);
  color: var(--text-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  cursor: pointer;
  box-shadow: var(--shadow-sm);
  transition:
    background var(--dur-fast),
    border-color var(--dur-fast),
    color var(--dur-fast);
}
.table-header button:hover {
  background: var(--bg-1);
  border-color: var(--border-strong);
  color: var(--text);
}
.table-header button:active {
  transform: scale(0.97);
}
.table-header button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.icon-btn {
  width: 44px;
  height: 44px;
  padding: 0 !important;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  border-radius: 50% !important;
}
.icon-btn svg {
  width: 19px;
  height: 19px;
  display: block;
}
.header-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  padding: 0.4rem 0.8rem !important;
  min-height: 44px;
  flex: 0 0 auto;
  border-radius: var(--radius-pill) !important;
}
.header-btn svg.shop-icon {
  display: none;
}
.header-btn svg {
  width: 18px;
  height: 18px;
  flex: 0 0 auto;
  display: block;
}
.btn-label {
  white-space: nowrap;
  font-size: var(--fs-sm);
  font-weight: 500;
  line-height: 1;
}
.room-no {
  flex: 1;
  min-width: 0;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--text-3);
  letter-spacing: 0.04em;
}
.start-btn {
  background: var(--btn-solid) !important;
  color: var(--on-solid) !important;
  font-weight: 500;
  border-color: transparent !important;
  white-space: nowrap;
  flex: 0 0 auto;
}
.start-btn:hover:not(:disabled) {
  background: var(--btn-solid-hover) !important;
}
.add-ai-btn {
  background: var(--accent) !important;
  color: var(--on-solid) !important;
  font-weight: 500;
  border-color: transparent !important;
}
.add-ai-btn:hover:not(:disabled) {
  background: var(--accent-strong) !important;
}
.advice-btn {
  background: var(--accent-soft) !important;
  color: var(--accent) !important;
  font-weight: 500;
  border-color: rgba(81, 96, 194, 0.28) !important;
  box-shadow: none !important;
}
.sound-btn.is-off {
  color: var(--text-3);
}
.more-btn {
  display: none;
}
.header-right {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex: 0 0 auto;
}
.more-backdrop {
  position: fixed;
  inset: 0;
  z-index: 78;
  background: transparent;
}
.more-menu {
  position: fixed;
  top: calc(60px + env(safe-area-inset-top, 0px));
  right: 10px;
  z-index: 79;
  width: 200px;
  padding: 0.35rem;
  display: flex;
  flex-direction: column;
  gap: 2px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-lg);
}
.more-item {
  width: 100%;
  min-height: 44px;
  padding: 0.5rem 0.75rem;
  display: flex;
  align-items: center;
  border: none;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--text);
  font-size: var(--fs-sm);
  text-align: left;
  cursor: pointer;
}
.more-item:hover:not(:disabled) {
  background: var(--bg-1);
}
.more-item:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.menu-enter-active,
.menu-leave-active {
  transition:
    opacity var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-out);
}
.menu-enter-from,
.menu-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
.start-hint,
.nonhost-waiting-hint {
  text-align: center;
  color: var(--text-2);
  font-size: var(--fs-xs);
  padding: 0.4rem 1rem;
  background: var(--surface-1);
  border-bottom: 1px solid var(--border);
  overflow-wrap: anywhere;
}
.pause-hint {
  text-align: center;
  color: var(--warn);
  font-size: var(--fs-xs);
  padding: 0.4rem 1rem;
  background: var(--warn-soft);
  border-bottom: 1px solid rgba(189, 143, 62, 0.25);
}
.spectate-banner {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 0.45rem 1rem;
  font-size: var(--fs-xs);
  background: var(--info-soft);
  border-bottom: 1px solid rgba(91, 127, 178, 0.25);
  color: var(--text);
}
.spectate-badge {
  padding: 0.15rem 0.6rem;
  border-radius: var(--radius-pill);
  background: var(--info);
  color: var(--on-solid);
  font-weight: 500;
}
.spectate-hint {
  color: var(--text-2);
}
.spectate-leave {
  padding: 0.25rem 0.7rem;
  min-height: 32px;
  background: transparent;
  color: var(--text-2);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-pill);
  font-size: var(--fs-xs);
  cursor: pointer;
  transition:
    color var(--dur-fast),
    border-color var(--dur-fast),
    background var(--dur-fast);
}
.spectate-leave:hover {
  color: var(--text);
  background: var(--surface-2);
}
.spectate-cancel {
  padding: 0.25rem 0.7rem;
  min-height: 32px;
  background: var(--surface-2);
  color: var(--text);
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  font-size: var(--fs-xs);
  cursor: pointer;
  box-shadow: var(--shadow-sm);
}
.spectate-cancel:disabled {
  opacity: 0.55;
  cursor: wait;
}
.table-body {
  flex: 1;
  display: flex;
  align-items: stretch;
  min-height: 0;
}
.table-main {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
  padding-bottom: 110px;
}

/* 聊天窗：桌面与移动端都默认收起，可随时展开/收起 */
.chat-container {
  position: fixed;
  right: 16px;
  bottom: calc(var(--chat-offset) + env(safe-area-inset-bottom, 0px));
  width: 320px;
  height: min(440px, calc(100dvh - var(--chat-offset) - 84px));
  min-height: 220px;
  z-index: var(--z-chat);
  display: none;
  flex-direction: column;
  background: var(--surface-glass);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-md);
  overflow: hidden;
}
.chat-container.open {
  display: flex;
}
.chat-panel-slot {
  flex: 1;
  min-height: 0;
}
.chat-container :deep(.chat-panel) {
  border: none;
  border-radius: 0;
  background: transparent;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
  box-shadow: none;
}
.chat-drawer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: 0 0 auto;
  padding: 0.45rem 0.75rem;
  color: var(--text);
  font-size: var(--fs-sm);
  border-bottom: 1px solid var(--border);
}
.chat-drawer-title {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  font-weight: 600;
}
.chat-drawer-title svg {
  width: 16px;
  height: 16px;
  display: block;
}
.chat-close {
  padding: 0.3rem 0.8rem;
  min-height: 36px;
  background: var(--surface-2);
  color: var(--text-2);
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  font-size: var(--fs-xs);
  cursor: pointer;
}
.chat-close:hover {
  color: var(--text);
  background: var(--bg-1);
}
.chat-toggle {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  position: fixed;
  right: 16px;
  bottom: calc(var(--chat-offset) + env(safe-area-inset-bottom, 0px));
  z-index: var(--z-chat);
  padding: 0.55rem 1rem;
  min-height: 44px;
  background: var(--btn-solid);
  color: var(--on-solid);
  font-weight: 500;
  font-size: var(--fs-sm);
  border: none;
  border-radius: var(--radius-pill);
  box-shadow: var(--shadow-md);
  cursor: pointer;
}
.chat-toggle svg {
  width: 17px;
  height: 17px;
  display: block;
}
.chat-toggle.has-unread {
  box-shadow:
    0 0 0 3px var(--accent-ring),
    var(--shadow-md);
}
.chat-badge {
  position: absolute;
  top: -0.4rem;
  right: -0.4rem;
  min-width: 1.25rem;
  height: 1.25rem;
  padding: 0 0.3rem;
  border-radius: var(--radius-pill);
  background: var(--danger);
  color: var(--on-solid);
  font-size: var(--fs-xs);
  font-weight: 600;
  line-height: 1.25rem;
  text-align: center;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.hand-result-banner {
  position: fixed;
  top: calc(64px + env(safe-area-inset-top, 0px));
  left: 0;
  right: 0;
  margin: 0 auto;
  width: min(760px, calc(100% - 1.5rem));
  z-index: var(--z-banner);
  background: var(--surface-glass);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-md);
  color: var(--text);
  padding: 0.65rem 2.5rem 0.65rem 1rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  overflow: hidden;
  animation: banner-drop 0.35s var(--ease-out) both;
}
@keyframes banner-drop {
  from {
    opacity: 0;
    transform: translateY(-10px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
.result-close {
  position: absolute;
  top: 50%;
  right: 8px;
  transform: translateY(-50%);
  width: 36px;
  height: 36px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--border);
  border-radius: 50%;
  background: var(--surface-2);
  color: var(--text-2);
  font-size: 1.15rem;
  line-height: 1;
  cursor: pointer;
}
.result-close:hover {
  color: var(--text);
  background: var(--bg-1);
}
.winner-block {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  position: relative;
}
.winner-name {
  font-size: 1.05rem;
  font-weight: 600;
  color: var(--text);
}
.winner-hand {
  font-size: var(--fs-sm);
  color: var(--text-2);
}
.winner-amount {
  font-size: 1.05rem;
  color: var(--success);
  font-weight: 600;
}
.banner-main {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 1.5rem;
  flex-wrap: wrap;
  position: relative;
}
.refund-block {
  display: flex;
  align-items: baseline;
  gap: 0.4rem;
}
.refund-name {
  font-size: var(--fs-sm);
  color: var(--text-2);
  font-weight: 500;
}
.refund-text {
  font-size: var(--fs-sm);
  color: var(--text-3);
}
.refund-amount {
  font-size: var(--fs-sm);
  color: var(--text-2);
}
.result-items {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.15rem;
  font-size: var(--fs-sm);
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}
.result-item {
  text-align: center;
}
.banner-comparison {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 1rem;
  flex-wrap: wrap;
  font-size: var(--fs-sm);
}
.comparison-item {
  color: var(--text-3);
}
.reveal-bar {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: var(--z-actionbar);
  display: flex;
  justify-content: center;
  padding: 0.7rem 1rem;
  padding-bottom: calc(0.7rem + env(safe-area-inset-bottom));
  background: var(--surface-glass);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border-top: 1px solid var(--border);
  box-shadow: 0 -6px 24px rgba(30, 28, 24, 0.06);
}
.reveal-bar .reveal-btn {
  width: min(320px, 100%);
}
.reveal-btn {
  padding: 0.35rem 0.95rem;
  min-height: 44px;
  background: var(--btn-solid);
  color: var(--on-solid);
  font-weight: 500;
  border: none;
  border-radius: var(--radius-md);
  font-size: var(--fs-sm);
  cursor: pointer;
  transition:
    background var(--dur-fast) var(--ease-out),
    transform var(--dur-fast) var(--ease-out);
}
.reveal-btn:hover {
  background: var(--btn-solid-hover);
  transform: translateY(-1px);
}
.reveal-btn:active {
  transform: scale(0.97);
}
.error-toast {
  position: fixed;
  bottom: calc(var(--chat-offset) + 68px);
  left: 50%;
  transform: translateX(-50%);
  background: var(--btn-solid);
  color: var(--on-solid);
  padding: 0.6rem 1.2rem;
  border-radius: var(--radius-md);
  z-index: var(--z-toast);
  font-size: var(--fs-sm);
  box-shadow: var(--shadow-md);
  max-width: calc(100% - 2rem);
  text-align: center;
}
.toast-enter-active,
.toast-leave-active {
  transition:
    opacity var(--dur-base) var(--ease-out),
    transform var(--dur-base) var(--ease-out);
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translate(-50%, 16px);
}
.reconnect-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: var(--z-reconnect);
  background: var(--btn-solid);
  color: var(--on-solid);
  text-align: center;
  padding: 0.5rem;
  font-size: var(--fs-sm);
  font-weight: 500;
  box-shadow: var(--shadow-md);
}
.reconnect-enter-active,
.reconnect-leave-active {
  transition: transform var(--dur-base) var(--ease-out);
}
.reconnect-enter-from,
.reconnect-leave-to {
  transform: translateY(-100%);
}

@media (min-width: 769px) {
  .more-btn,
  .more-menu,
  .more-backdrop {
    display: none !important;
  }
}

@media (max-width: 1100px) {
  .header-btn .btn-label {
    display: none;
  }
  .header-btn {
    width: 44px;
    height: 44px;
    padding: 0 !important;
    border-radius: 50% !important;
  }
}

@media (max-width: 768px) {
  .table-page {
    --actionbar-fallback: 196px;
  }
  .table-main {
    padding: 0.5rem;
    /* 恒定预留 ActionBar 的高度：操作框显隐时牌桌尺寸保持不变，
       避免座位与公共牌位置跳动影响看牌。 */
    padding-bottom: calc(224px + env(safe-area-inset-bottom, 0px));
  }
  .table-header {
    padding: 0.55rem 0.75rem;
    gap: 0.5rem;
  }
  .table-header button {
    padding: 0.35rem 0.6rem;
    min-height: 44px;
    font-size: var(--fs-sm);
  }
  .room-no {
    font-size: var(--fs-xs);
  }
  .header-right {
    gap: 0.35rem;
  }
  .header-secondary {
    display: none !important;
  }
  .more-btn {
    display: inline-flex;
  }
  .start-btn {
    padding: 0.35rem 0.7rem !important;
  }
  .chat-container {
    left: 0;
    right: 0;
    bottom: 0;
    width: auto;
    height: 50dvh;
    max-height: 50dvh;
    min-height: 0;
    margin: 0;
    border-radius: 0;
    border: none;
    border-top: 1px solid var(--border);
    background: var(--surface-1);
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }
  .chat-toggle {
    right: 0.9rem;
    padding: 0.55rem 1rem;
  }
  .hand-result-banner {
    top: calc(68px + env(safe-area-inset-top, 0px));
    padding: 0.55rem 2.4rem 0.55rem 0.75rem;
    gap: 0.4rem;
  }
  .winner-name,
  .winner-amount {
    font-size: var(--fs-md);
  }
  .winner-hand {
    font-size: var(--fs-xs);
  }
  .reveal-btn {
    min-height: 40px;
    padding: 0.3rem 0.8rem;
  }
}
.table-header .shop-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  width: auto;
  padding-inline: 9px !important;
  color: var(--accent);
  border: 1px solid var(--border-strong);
  white-space: nowrap;
  font-weight: 700;
}
.table-header .shop-btn .btn-label {
  display: inline;
}
.winner-card {
  background: #fffaed;
  color: #18212e;
  font: bold 14px/24px Arial;
  padding: 0 3px;
  border-radius: 4px;
}
.winner-card.red {
  color: #bb3042;
}
.winner-crown {
  font: bold 23px Georgia;
  color: var(--accent);
}
.settlement-details summary {
  font-size: 12px;
  cursor: pointer;
  color: var(--text-2);
  text-align: center;
}
@media (max-width: 440px) {
  .table-header .room-no {
    display: none !important;
  }
  .table-header .shop-btn {
    padding-inline: 6px !important;
  }
}
</style>
