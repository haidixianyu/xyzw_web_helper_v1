<template>
  <div
    class="multi-game-page"
    :style="pageStyle"
    @wheel.capture="handlePageWheelCapture"
  >
    <header class="multi-game-toolbar">
      <button class="toolbar-button" type="button" @click="goToTokens">
        ← 返回 Token 管理
      </button>
      <strong class="toolbar-title">批量游戏</strong>
      <span class="toolbar-count">{{ frames.length }} 个窗口</span>
      <span
        v-if="skippedSummary"
        class="toolbar-skipped"
        :title="skippedDetails"
      >
        {{ skippedSummary }}
      </span>
      <div class="toolbar-add">
        <n-select
          v-model:value="pickerSort"
          :options="sortOptions"
          size="small"
          style="width: 104px"
        />
        <n-checkbox v-model:checked="pickerGrouped">按分组</n-checkbox>
        <n-select
          v-model:value="selectedNewAccountId"
          :options="availableAccountOptions"
          placeholder="选择账号"
          :disabled="!availableAccountOptions.length || isAddingWindow"
          size="small"
          clearable
          style="width: 180px"
        />
        <button
          class="toolbar-button add-button"
          type="button"
          :disabled="!selectedNewAccountId || isAddingWindow"
          @click="addWindowForSelectedAccount"
        >
          {{ isAddingWindow ? "添加中…" : "新增窗口" }}
        </button>
      </div>
      <span class="toolbar-warning">
        在窗口标题栏滚动可横向浏览；按住 Ctrl + 滚轮缩放页面，可同时查看更多账号
      </span>
      <button
        v-if="pageZoom !== 1"
        class="zoom-reset"
        type="button"
        title="重置页面缩放为 100%"
        @click="pageZoom = 1"
      >
        缩放 {{ Math.round(pageZoom * 100) }}%
      </button>
      <n-popover trigger="hover" placement="bottom-end" :width="360">
        <template #trigger>
          <button class="crash-help-trigger" type="button">页面崩溃？</button>
        </template>
        <div class="crash-help-content">
          <strong>多开内存提示</strong>
          <p>
            同时开启多个游戏会占用大量内存。若系统仍有可用内存但页面提示
            Out of Memory，可能是 32 位浏览器的进程内存限制，建议升级到 64
            位浏览器。
          </p>
          <p>
            查看方法：在 Chrome 地址栏输入 <code>chrome://version</code>，检查版本或操作系统信息是否显示 64 位。
          </p>
          <a
            href="https://support.google.com/chrome/a/answer/7650032?hl=zh-Hans"
            target="_blank"
            rel="noopener noreferrer"
          >
            下载 Chrome 官方 Windows 64 位捆绑包
          </a>
        </div>
      </n-popover>
    </header>

    <main v-if="!framesReady" class="empty-state">
      <div class="empty-card">
        <h1>正在恢复游戏窗口…</h1>
        <p>正在校验各窗口的登录数据（BIN），稍候片刻。</p>
      </div>
    </main>

    <main v-else-if="frames.length"
      ref="gameStrip"
      class="game-strip"
      @wheel="handleStripWheel"
    >
      <article
        v-for="frame in frames"
        :key="frame.scopeId"
        class="game-panel"
        :class="{ 'is-collapsed': collapsedFrames[frame.scopeId] }"
        :style="{ order: frame.order }"
      >
        <header class="game-panel-header">
          <span class="account-name" :title="frame.name">{{ frame.name }}</span>
          <span
            class="frame-status"
            :class="`is-${frameStates[frame.scopeId]?.status || 'loading'}`"
          >
            {{ statusLabel(frame.scopeId) }}
          </span>
          <button
            class="move-button move-button-first"
            type="button"
            title="将窗口向左移动"
            :aria-label="`将 ${frame.name} 的游戏窗口向左移动`"
            :disabled="movingFrame || !canMoveFrame(frame.scopeId, -1)"
            @click="moveFrame(frame.scopeId, -1, $event)"
          >
            ←
          </button>
          <button
            class="move-button"
            type="button"
            title="将窗口向右移动"
            :aria-label="`将 ${frame.name} 的游戏窗口向右移动`"
            :disabled="movingFrame || !canMoveFrame(frame.scopeId, 1)"
            @click="moveFrame(frame.scopeId, 1, $event)"
          >
            →
          </button>
          <n-popconfirm
            :show-icon="false"
            positive-text="确认重新加载"
            negative-text="取消"
            @positive-click="reloadFrame(frame.scopeId)"
          >
            <template #trigger>
              <button
                class="reload-button"
                type="button"
                :title="`重新加载 ${frame.name} 的游戏窗口`"
              >
                重新加载
              </button>
            </template>
            确定重新加载“{{ frame.name }}”的游戏窗口吗？
          </n-popconfirm>
          <n-popconfirm
            :show-icon="false"
            positive-text="确认关闭"
            negative-text="取消"
            @positive-click="closeFrame(frame)"
          >
            <template #trigger>
              <button
                class="close-button"
                type="button"
                :title="`关闭 ${frame.name} 的游戏窗口`"
              >
                关闭
              </button>
            </template>
            确定关闭“{{ frame.name }}”的游戏窗口吗？
          </n-popconfirm>
          <button
            class="collapse-button"
            type="button"
            :title="
              collapsedFrames[frame.scopeId]
                ? `展开 ${frame.name} 的游戏窗口`
                : `收起 ${frame.name} 的游戏窗口`
            "
            :aria-label="
              collapsedFrames[frame.scopeId]
                ? `展开 ${frame.name} 的游戏窗口`
                : `收起 ${frame.name} 的游戏窗口`
            "
            @click="toggleFrameCollapsed(frame.scopeId)"
          >
            {{ collapsedFrames[frame.scopeId] ? "展开" : "收起" }}
          </button>
        </header>

        <div class="game-frame-shell">
          <iframe
            :key="`${frame.scopeId}:${frameStates[frame.scopeId].revision}`"
            :ref="(element) => setFrameElement(frame.scopeId, element)"
            :src="frame.src"
            :title="`${frame.name} 的游戏窗口`"
            class="game-frame"
            allow="fullscreen; autoplay; clipboard-write"
            @error="markFrameFatal(frame.scopeId)"
          />
          <div
            v-if="frameStates[frame.scopeId]?.status === 'fatal'"
            class="frame-error"
          >
            <strong>该账号加载失败</strong>
            <span>其他游戏窗口不受影响</span>
            <button type="button" @click="reloadFrame(frame.scopeId)">
              重试
            </button>
          </div>
        </div>
      </article>
    </main>

    <main v-else class="empty-state">
      <div class="empty-card">
        <h1>还没有待打开的游戏账号</h1>
        <p>请先到 Token 管理页面勾选账号，再使用“批量进入游戏”。</p>
        <button type="button" @click="goToTokens">前往 Token 管理</button>
      </div>
    </main>
  </div>
</template>

<script setup>
import { NPopover } from "naive-ui";
import {
  computed,
  nextTick,
  onBeforeMount,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  watch,
} from "vue";
import { useRouter, useRoute } from "vue-router";
import { useTokenStore } from "@/stores/tokenStore";
import useIndexedDB from "@/hooks/useIndexedDB";
import {
  appendMultiGameSession,
  buildMultiGameFrameSrc,
  closeMultiGameSession,
  convertBinToLx,
  moveMultiGameSession,
  readActiveMultiGameLaunchWithFallback,
  resolveMultiGameFrameMessage,
} from "@/utils/gameLauncher";

const router = useRouter();
const route = useRoute();
const tokenStore = useTokenStore();
const { getArrayBuffer, getAllKeys, isReady: binDbReady } = useIndexedDB();
const FRAME_LOAD_TIMEOUT_MS = 45_000;
const launch = ref(readLaunchSafely());
const gameStrip = ref(null);
const movingFrame = ref(false);
let stripScrollTarget = 0;
let stripScrollAnimationId = 0;
const frameDomOrder = ref(
  (launch.value?.sessions || []).map((session) => session.scopeId),
);
const frames = computed(() => {
  const sessionsByScope = new Map(
    (launch.value?.sessions || []).map((session) => [session.scopeId, session]),
  );
  return frameDomOrder.value
    .map((scopeId) => sessionsByScope.get(scopeId))
    .filter(Boolean)
    .map((session) => ({
      ...session,
      src: buildMultiGameFrameSrc(
        import.meta.env.BASE_URL,
        session,
        route.query.env === "v2" ? "v2" : route.query.env === "v3" ? "v3" : "v1",
      ),
    }));
});
const frameElements = new Map();
const frameTimeouts = new Map();
const frameStates = reactive(
  Object.fromEntries(
    frames.value.map((frame) => [
      frame.scopeId,
      { status: "loading", revision: 0 },
    ]),
  ),
);
const selectedNewAccountId = ref(null);
const isAddingWindow = ref(false);

// ---- 上号器下拉：数据源为 IndexedDB 中所有 BIN ----
// 读取 IndexedDB 全部 BIN 键（而非仅 gameTokens 清单），BIN 存在即可上号；
// token 记录缺失时用 BIN 键作为账号名兜底
const binKeys = ref([]);

// 排序方式与是否按分组显示（持久化到 localStorage，刷新后保留）
const PICKER_SORT_KEY = "multi-game_picker_sort_v1";
const PICKER_GROUPED_KEY = "multi-game_picker_grouped_v1";
const pickerSort = ref(localStorage.getItem(PICKER_SORT_KEY) || "name");
const pickerGrouped = ref(localStorage.getItem(PICKER_GROUPED_KEY) === "1");
watch(pickerSort, (value) => {
  try {
    localStorage.setItem(PICKER_SORT_KEY, value);
  } catch {
    /* 写入失败仅影响记忆排序 */
  }
});
watch(pickerGrouped, (value) => {
  try {
    localStorage.setItem(PICKER_GROUPED_KEY, value ? "1" : "0");
  } catch {
    /* 写入失败仅影响记忆开关 */
  }
});

const sortOptions = [
  { label: "按名称", value: "name" },
  { label: "按区服", value: "server" },
  { label: "默认顺序", value: "default" },
];

const zhCompare = (a, b) => String(a).localeCompare(String(b), "zh-Hans-CN");

function firstGroupName(tokenId) {
  const group = tokenStore.tokenGroups.find((item) =>
    item.tokenIds?.includes(tokenId),
  );
  return group?.name || "";
}

const availableAccountOptions = computed(() => {
  const openTokenIds = new Set(
    (launch.value?.sessions || []).map((session) => session.tokenId),
  );
  // BIN 键 -> token 记录映射（兼容旧数据以 token.name 作为 IndexedDB 键）
  const tokenByKey = new Map();
  for (const token of tokenStore.gameTokens) {
    tokenByKey.set(token.id, token);
    if (token.name) tokenByKey.set(token.name, token);
  }

  const seen = new Set();
  const entries = binKeys.value
    .map((binKey) => {
      const token = tokenByKey.get(binKey);
      const tokenId = token?.id || binKey;
      return {
        tokenId,
        name: token?.name || binKey,
        server: token?.server || "",
        group: token ? firstGroupName(token.id) : "未分组",
      };
    })
    .filter((entry) => {
      // 同一账号存在 id 键与旧 name 键两份 BIN 时去重
      if (seen.has(entry.tokenId)) return false;
      seen.add(entry.tokenId);
      return true;
    })
    .filter((entry) => !openTokenIds.has(entry.tokenId));

  const sorted = [...entries].sort((a, b) => {
    if (pickerSort.value === "server") {
      return zhCompare(a.server, b.server) || zhCompare(a.name, b.name);
    }
    if (pickerSort.value === "name") {
      return zhCompare(a.name, b.name) || zhCompare(a.server, b.server);
    }
    return 0; // 默认顺序：保持 IndexedDB 键序
  });

  const toOption = (entry) => ({
    label: entry.server ? `${entry.name}（${entry.server}）` : entry.name,
    value: entry.tokenId,
  });
  if (!pickerGrouped.value) return sorted.map(toOption);

  // 按分组聚合：组名排序后作为 n-select 的 group 节点
  const grouped = new Map();
  for (const entry of sorted) {
    const groupLabel = entry.group || "未分组";
    if (!grouped.has(groupLabel)) grouped.set(groupLabel, []);
    grouped.get(groupLabel).push(toOption(entry));
  }
  return [...grouped.keys()].sort(zhCompare).map((groupLabel) => ({
    type: "group",
    label: groupLabel,
    key: groupLabel,
    children: grouped.get(groupLabel),
  }));
});
const collapsedFrames = reactive({});
const PAGE_ZOOM_MIN = 0.4;
const PAGE_ZOOM_MAX = 1.5;
const pageZoom = ref(1);
// zoom 会缩放 fixed 元素的实际渲染尺寸, 用反向百分比补偿让页面仍铺满视口
const pageStyle = computed(() => ({
  zoom: pageZoom.value,
  width: `${100 / pageZoom.value}%`,
  height: `${100 / pageZoom.value}%`,
}));

const skippedDetails = computed(() =>
  (launch.value?.failures || [])
    .map((failure) => `${failure.name}（${failureReason(failure.reason)}）`)
    .join("、"),
);
const skippedSummary = computed(() => {
  const failures = launch.value?.failures || [];
  if (!failures.length) return "";
  const preview = failures
    .slice(0, 2)
    .map((failure) => failure.name)
    .join("、");
  return `已跳过 ${failures.length} 个账号：${preview}${
    failures.length > 2 ? "…" : ""
  }`;
});

function failureReason(reason) {
  return {
    "missing-bin": "缺少 BIN 数据",
    "read-failed": "读取 BIN 失败",
    "convert-failed": "转换 BIN 失败",
  }[reason] || "准备失败";
}

function adjustPageZoom(deltaY) {
  const factor = deltaY < 0 ? 1.1 : deltaY > 0 ? 1 / 1.1 : 1;
  pageZoom.value = Math.min(
    PAGE_ZOOM_MAX,
    Math.max(PAGE_ZOOM_MIN, Math.round(pageZoom.value * factor * 100) / 100),
  );
}

// 捕获阶段拦截 Ctrl+滚轮: 阻止浏览器默认缩放, 改为页面级缩放
function handlePageWheelCapture(event) {
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  event.stopPropagation();
  adjustPageZoom(event.deltaY);
}

function readLaunchSafely() {
  try {
    // sessionStorage 缺失（iOS Safari 崩溃恢复/新标签直接打开 /game）时，
    // 从 localStorage 镜像恢复启动清单，保证刷新后窗口可以重建
    return readActiveMultiGameLaunchWithFallback(
      window.sessionStorage,
      window.localStorage,
    );
  } catch {
    return null;
  }
}

function statusLabel(scopeId) {
  return {
    loading: "加载中",
    ready: "已启动",
    fatal: "加载失败",
  }[frameStates[scopeId]?.status || "loading"];
}

function setFrameElement(scopeId, element) {
  if (element) frameElements.set(scopeId, element);
  else frameElements.delete(scopeId);
}

function clearFrameTimeout(scopeId) {
  const timeoutId = frameTimeouts.get(scopeId);
  if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  frameTimeouts.delete(scopeId);
}

function armFrameTimeout(scopeId) {
  clearFrameTimeout(scopeId);
  const state = frameStates[scopeId];
  if (!state || state.status !== "loading") return;
  const revision = state.revision;
  const timeoutId = window.setTimeout(() => {
    if (
      frameStates[scopeId]?.status === "loading" &&
      frameStates[scopeId]?.revision === revision
    ) {
      frameStates[scopeId].status = "fatal";
    }
    frameTimeouts.delete(scopeId);
  }, FRAME_LOAD_TIMEOUT_MS);
  frameTimeouts.set(scopeId, timeoutId);
}

function markFrameFatal(scopeId) {
  clearFrameTimeout(scopeId);
  if (frameStates[scopeId]) frameStates[scopeId].status = "fatal";
}

function reloadFrame(scopeId) {
  const state = frameStates[scopeId];
  if (!state) return;
  frameElements.delete(scopeId);
  state.status = "loading";
  state.revision += 1;
  armFrameTimeout(scopeId);
}

function canMoveFrame(scopeId, direction) {
  const sessions = launch.value?.sessions || [];
  const index = sessions.findIndex((session) => session.scopeId === scopeId);
  const targetIndex = index + direction;
  return index >= 0 && targetIndex >= 0 && targetIndex < sessions.length;
}

function stopStripScrollAnimation(strip = gameStrip.value) {
  if (stripScrollAnimationId) {
    window.cancelAnimationFrame(stripScrollAnimationId);
    stripScrollAnimationId = 0;
  }
  if (strip) stripScrollTarget = strip.scrollLeft;
}

function animateStripScroll() {
  const strip = gameStrip.value;
  if (!strip) {
    stripScrollAnimationId = 0;
    return;
  }

  const distance = stripScrollTarget - strip.scrollLeft;
  if (Math.abs(distance) <= 0.5) {
    strip.scrollLeft = stripScrollTarget;
    stripScrollAnimationId = 0;
    return;
  }

  strip.scrollLeft += distance * 0.24;
  stripScrollAnimationId = window.requestAnimationFrame(animateStripScroll);
}

function handleStripWheel(event) {
  const strip = gameStrip.value;
  if (!strip || !event.deltaY) return;
  if (event.ctrlKey || event.metaKey) {
    stopStripScrollAnimation(strip);
    return;
  }
  if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
    stopStripScrollAnimation(strip);
    return;
  }

  let delta = event.deltaY;
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 16;
  else if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
    delta *= strip.clientWidth;
  }

  const maxScrollLeft = Math.max(0, strip.scrollWidth - strip.clientWidth);
  if (!stripScrollAnimationId) stripScrollTarget = strip.scrollLeft;
  const nextScrollTarget = Math.min(
    maxScrollLeft,
    Math.max(0, stripScrollTarget + delta),
  );
  if (nextScrollTarget === stripScrollTarget) {
    if (stripScrollAnimationId) event.preventDefault();
    return;
  }

  event.preventDefault();
  stripScrollTarget = nextScrollTarget;
  if (!stripScrollAnimationId) {
    stripScrollAnimationId = window.requestAnimationFrame(animateStripScroll);
  }
}

async function moveFrame(scopeId, direction, event) {
  if (movingFrame.value) return;

  const button = event.currentTarget;
  const strip = gameStrip.value;
  stopStripScrollAnimation(strip);
  const previousLeft = button.getBoundingClientRect().left;
  movingFrame.value = true;

  try {
    const updatedLaunch = moveMultiGameSession({
      scopeId,
      direction,
      localStorage: window.localStorage,
      sessionStorage: window.sessionStorage,
    });
    if (!updatedLaunch) return;

    launch.value = updatedLaunch;
    await nextTick();
    if (!strip || !button.isConnected) return;

    const desiredScrollLeft =
      strip.scrollLeft + button.getBoundingClientRect().left - previousLeft;
    const maxScrollLeft = Math.max(0, strip.scrollWidth - strip.clientWidth);
    strip.scrollLeft = Math.min(
      maxScrollLeft,
      Math.max(0, desiredScrollLeft),
    );
    stripScrollTarget = strip.scrollLeft;
  } catch (error) {
    console.error("Unable to move MultiGame frame:", error);
    window.alert("移动游戏窗口失败，请重试");
  } finally {
    movingFrame.value = false;
  }
}

function closeFrame(frame) {
  try {
    const updatedLaunch = closeMultiGameSession({
      scopeId: frame.scopeId,
      localStorage: window.localStorage,
      sessionStorage: window.sessionStorage,
    });
    clearFrameTimeout(frame.scopeId);
    frameElements.delete(frame.scopeId);
    delete frameStates[frame.scopeId];
    delete collapsedFrames[frame.scopeId];
    frameDomOrder.value = frameDomOrder.value.filter(
      (scopeId) => scopeId !== frame.scopeId,
    );
    launch.value = updatedLaunch;
  } catch (error) {
    console.error("Unable to close MultiGame frame:", error);
    window.alert("关闭游戏窗口失败，请重试");
  }
}

function ensureFrameState(scopeId) {
  if (!frameStates[scopeId]) {
    frameStates[scopeId] = { status: "loading", revision: 0 };
  }
}

function toggleFrameCollapsed(scopeId) {
  collapsedFrames[scopeId] = !collapsedFrames[scopeId];
}

function addWindowFailureMessage(reason, token) {
  const name = token?.name || "该账号";
  return (
    {
      "already-open": `${name} 已经在窗口中打开，无需重复添加`,
      "missing-bin": `${name} 缺少 BIN 数据，无法打开`,
      "read-failed": `${name} 的 BIN 数据读取失败，请重试`,
      "convert-failed": `${name} 的 BIN 数据转换失败，请重试`,
    }[reason] || `${name} 新增窗口失败，请重试`
  );
}

async function addWindowForSelectedAccount() {
  const tokenId = selectedNewAccountId.value;
  if (!tokenId || isAddingWindow.value) return;
  // 无 token 记录、仅 IndexedDB 有 BIN 的账号用伪 token 兜底（id 即 BIN 键）
  const token = tokenStore.gameTokens.find((item) => item.id === tokenId) || {
    id: tokenId,
    name: tokenId,
    server: "",
  };
  isAddingWindow.value = true;
  try {
    const result = await appendMultiGameSession({
      token,
      getArrayBuffer,
      localStorage: window.localStorage,
      sessionStorage: window.sessionStorage,
    });
    if (!result.ok) {
      window.alert(addWindowFailureMessage(result.reason, token));
      return;
    }
    ensureFrameState(result.session.scopeId);
    frameDomOrder.value = [...frameDomOrder.value, result.session.scopeId];
    launch.value = result.launch;
    selectedNewAccountId.value = null;
    await nextTick();
    armFrameTimeout(result.session.scopeId);
    const strip = gameStrip.value;
    if (strip) strip.scrollLeft = strip.scrollWidth;
  } catch (error) {
    console.error("Unable to add MultiGame frame:", error);
    window.alert("新增游戏窗口失败，请重试");
  } finally {
    isAddingWindow.value = false;
  }
}

// 游戏 iframe 内转发来的 Ctrl+滚轮缩放请求
// (滚轮事件不会跨 iframe 冒泡, 由游戏壳页面 postMessage 转发)
function handleZoomMessage(event) {
  if (event.origin !== window.location.origin) return false;
  const payload = event.data;
  if (
    payload?.channel !== "multi-game" ||
    payload.version !== 1 ||
    payload.type !== "zoom" ||
    typeof payload.delta !== "number" ||
    !Number.isFinite(payload.delta)
  ) {
    return false;
  }
  for (const scopeId of frameElements.keys()) {
    if (frameElements.get(scopeId)?.contentWindow === event.source) {
      adjustPageZoom(payload.delta);
      return true;
    }
  }
  return false;
}

function handleMessage(event) {
  if (handleZoomMessage(event)) return;
  const result = resolveMultiGameFrameMessage({
    event,
    expectedOrigin: window.location.origin,
    frames: frames.value,
    frameElements,
  });
  if (result && frameStates[result.scopeId]) {
    clearFrameTimeout(result.scopeId);
    frameStates[result.scopeId].status = result.status;
  }
}

function goToTokens() {
  router.push("/tokens");
}

onBeforeMount(() => window.addEventListener("message", handleMessage));
onMounted(async () => {
  // useIndexedDB 的 openDB 初始化是异步的, 未就绪时读取一律返回空,
  // 必须等 isReady 后再做任何 IndexedDB 读取（最长等 10s, 超时放行不阻塞页面）
  for (let i = 0; i < 100 && !binDbReady.value; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  // 先补齐每个窗口的 scope BIN 种子数据（iOS 崩溃后 localStorage 可能被驱逐），
  // 再渲染 iframe —— bridge 缺种子会直接 fatal
  await ensureSessionBinSeeds(launch.value?.sessions || []);
  framesReady.value = true;
  frames.value.forEach((frame) => armFrameTimeout(frame.scopeId));
  // 拉取 IndexedDB 全部 BIN 键，作为上号器下拉的数据源
  try {
    binKeys.value = await getAllKeys();
  } catch {
    binKeys.value = [];
  }
});

// ---- 窗口 BIN 种子恢复（与单开 GamePlayer 的 ensureBinData 同一逻辑） ----
// 每个窗口的登录数据存放在宿主 localStorage 的 multi-game:<scopeId>:* 下；
// iOS Safari 崩溃后这些 hex 大字符串可能丢失，bridge 校验不过会把窗口判为 fatal。
// 缺失时从 IndexedDB（优先 token.id 键、兜底 token.name 键）重建，保证刷新自恢复。
const framesReady = ref(false);

async function ensureSessionBinSeeds(sessions) {
  for (const session of sessions) {
    const prefix = `multi-game:${session.scopeId}:`;
    let missing = false;
    try {
      const binKey = `${prefix}bin_data_${session.tokenId}`;
      const currentKey = `${prefix}current_bin_id`;
      if (localStorage.getItem(binKey) && localStorage.getItem(currentKey)) {
        continue;
      }
      missing = true;
    } catch {
      continue;
    }
    if (!missing) continue;

    let buffer = null;
    try {
      buffer = await getArrayBuffer(session.tokenId);
      if (!buffer) {
        const token = tokenStore.gameTokens.find(
          (item) => item.id === session.tokenId,
        );
        if (token?.name) buffer = await getArrayBuffer(token.name);
      }
    } catch {
      buffer = null;
    }
    if (!buffer) continue;

    try {
      const hex = Array.from(convertBinToLx(buffer), (byte) =>
        byte.toString(16).padStart(2, "0"),
      ).join("");
      localStorage.setItem(`${prefix}bin_data_${session.tokenId}`, hex);
      localStorage.setItem(`${prefix}current_bin_id`, session.tokenId);
      // 补齐 bin_file_list（游戏内上号器面板按它展示账号；缺失时按现有条目重建）
      const listKey = `${prefix}bin_file_list`;
      let binList = [];
      try {
        binList = JSON.parse(localStorage.getItem(listKey) || "[]");
      } catch {
        binList = [];
      }
      if (!binList.some((item) => item.id === session.tokenId)) {
        const token = tokenStore.gameTokens.find(
          (item) => item.id === session.tokenId,
        );
        binList.push({
          id: session.tokenId,
          name: token?.name || session.name || "Token",
          byteLength: buffer.byteLength,
          size: `${(buffer.byteLength / 1024).toFixed(1)} KB`,
          order: 0,
        });
        localStorage.setItem(listKey, JSON.stringify(binList));
      }
    } catch {
      // 配额不足重建失败：窗口保持 fatal，用户可手动重开
    }
  }
}
onUnmounted(() => {
  window.removeEventListener("message", handleMessage);
  stopStripScrollAnimation();
  for (const scopeId of frameTimeouts.keys()) clearFrameTimeout(scopeId);
});
</script>

<style scoped>
.multi-game-page {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  color: #e5e7eb;
  background: #080b12;
}

.multi-game-toolbar {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 12px;
  height: 52px;
  padding: 8px 12px;
  overflow-x: auto;
  white-space: nowrap;
  border-bottom: 1px solid #273244;
  background: #111827;
}

.toolbar-button,
.move-button,
.reload-button,
.close-button,
.collapse-button,
.zoom-reset,
.empty-card button,
.frame-error button {
  border: 1px solid #475569;
  border-radius: 6px;
  color: #f8fafc;
  background: #1e293b;
  cursor: pointer;
}

.toolbar-button {
  padding: 7px 11px;
}

.toolbar-button:hover,
.move-button:hover:not(:disabled),
.reload-button:hover,
.close-button:hover,
.collapse-button:hover,
.empty-card button:hover,
.frame-error button:hover {
  background: #334155;
}

.toolbar-button:disabled,
.add-button:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

.toolbar-title {
  color: #f8fafc;
  font-size: 16px;
}

.toolbar-count {
  color: #93c5fd;
}

.toolbar-skipped {
  color: #fbbf24;
}

.toolbar-warning {
  margin-left: auto;
  color: #94a3b8;
  font-size: 12px;
}

.toolbar-add {
  display: flex;
  align-items: center;
  gap: 8px;
}

.add-button {
  flex: none;
}

.zoom-reset {
  flex: none;
  padding: 3px 7px;
  border-color: #1d4ed8;
  color: #bfdbfe;
  background: #1e3a8a;
  font-size: 12px;
}

.zoom-reset:hover {
  background: #1d4ed8;
}


.crash-help-trigger {
  flex: none;
  padding: 3px 7px;
  border: 1px solid #92400e;
  border-radius: 6px;
  color: #fbbf24;
  background: #451a03;
  cursor: help;
}

.crash-help-trigger:hover,
.crash-help-trigger:focus-visible {
  background: #78350f;
  outline: none;
}

.crash-help-content {
  line-height: 1.6;
  white-space: normal;
}

.crash-help-content p {
  margin: 8px 0;
}

.crash-help-content a {
  color: #2563eb;
  text-decoration: underline;
}
.game-strip {
  box-sizing: border-box;
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  align-items: flex-start;
  flex-flow: row nowrap;
  gap: 12px;
  padding: 12px;
  overflow-x: auto;
  overflow-y: hidden;
}

.game-panel {
  box-sizing: border-box;
  flex: 0 0
    min(clamp(360px, 32vw, 480px), calc((100dvh - 112px) * 9 / 16));
  min-width: 0;
  height: auto;
  overflow: hidden;
  border: 1px solid #334155;
  border-radius: 8px;
  background: #000;
  box-shadow: 0 10px 28px rgb(0 0 0 / 35%);
}

.game-panel-header {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 4px 8px;
  background: #172033;
}

.account-name {
  min-width: 0;
  overflow: hidden;
  color: #f8fafc;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.frame-status {
  flex: none;
  font-size: 12px;
}

.frame-status.is-loading {
  color: #fbbf24;
}

.frame-status.is-ready {
  color: #4ade80;
}

.frame-status.is-fatal {
  color: #f87171;
}

.move-button {
  flex: none;
  width: 28px;
  height: 24px;
  padding: 0;
  font-size: 16px;
  line-height: 22px;
}

.move-button-first {
  margin-left: auto;
}

.move-button:disabled {
  color: #64748b;
  background: #111827;
  cursor: not-allowed;
  opacity: 0.65;
}

.reload-button {
  flex: none;
  padding: 3px 7px;
  font-size: 12px;
}

.close-button {
  flex: none;
  padding: 3px 7px;
  border-color: #7f1d1d;
  color: #fecaca;
  background: #450a0a;
  font-size: 12px;
}

.close-button:hover {
  background: #7f1d1d;
}

.collapse-button {
  flex: none;
  padding: 3px 7px;
  font-size: 12px;
}

.game-panel.is-collapsed {
  flex: 0 0 180px;
}

.game-panel.is-collapsed .game-frame-shell {
  display: none;
}

.game-panel.is-collapsed .move-button,
.game-panel.is-collapsed .reload-button {
  display: none;
}

.game-frame-shell {
  position: relative;
  height: auto;
  aspect-ratio: 9 / 16;
}

.game-frame {
  display: block;
  width: 100%;
  height: 100%;
  border: 0;
}

.frame-error {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 8px;
  color: #fecaca;
  background: rgb(15 23 42 / 92%);
}

.frame-error span {
  color: #94a3b8;
  font-size: 13px;
}

.frame-error button {
  padding: 7px 16px;
}

.empty-state {
  display: grid;
  flex: 1 1 auto;
  min-height: 0;
  padding: 24px;
  place-items: center;
}

.empty-card {
  max-width: 480px;
  padding: 32px;
  text-align: center;
  border: 1px solid #334155;
  border-radius: 12px;
  background: #111827;
}

.empty-card h1 {
  margin: 0 0 12px;
  color: #f8fafc;
  font-size: 22px;
}

.empty-card p {
  margin: 0 0 20px;
  color: #94a3b8;
}

.empty-card button {
  padding: 9px 18px;
}
</style>
