<template>
  <div class="default-layout">
    <!-- 顶部导航 -->
    <nav class="dashboard-nav">
      <div class="nav-container">
        <div class="nav-brand">
          <img src="/icons/xiaoyugan.png" alt="XYZW" class="brand-logo" />
          <div class="brand-toggle" @click="isMobileMenuOpen = true">
            <n-icon>
              <Menu />
            </n-icon>
            <span class="brand-text">XYZW 控制台</span>
          </div>
        </div>

        <div class="nav-menu" ref="navMenuEl">
          <router-link
            v-for="item in visibleNavItems"
            :key="item.to"
            :to="item.to"
            class="nav-item"
            active-class="active"
          >
            <n-icon>
              <component :is="item.icon" />
            </n-icon>
            <span>{{ item.label }}</span>
          </router-link>
          <n-dropdown
            v-if="overflowNavItems.length"
            :options="navDropdownOptions"
            trigger="click"
            @select="handleNavSelect"
          >
            <div class="nav-item nav-more" :class="{ active: overflowActive }">
              <n-icon>
                <ChevronDown />
              </n-icon>
              <span>更多</span>
            </div>
          </n-dropdown>
        </div>

        <!-- 隐藏测量容器: 用同样式节点量出每项宽度, 供溢出计算 -->
        <div class="nav-measure" ref="measureEl" aria-hidden="true">
          <div v-for="item in navItems" :key="'m-' + item.to" class="nav-item">
            <n-icon>
              <component :is="item.icon" />
            </n-icon>
            <span>{{ item.label }}</span>
          </div>
        </div>

        <div class="nav-user">
          <!-- 主题切换按钮 -->
          <ThemeToggle />

          <!-- 上一个账号 -->
          <n-tooltip placement="bottom">
            <template #trigger>
              <n-button
                quaternary
                circle
                size="small"
                :disabled="!canSwitchToken"
                @click="goPrevToken"
                class="token-switch-btn"
              >
                <n-icon>
                  <ChevronBack />
                </n-icon>
              </n-button>
            </template>
            {{ prevTokenName ? `上一个: ${prevTokenName}` : '上一个账号' }}
          </n-tooltip>

          <n-dropdown
            :options="userMenuOptions"
            scrollable
            @select="handleUserAction"
          >
            <div class="user-info">
              <n-avatar
                :src="selectedToken?.avatar || '/icons/xiaoyugan.png'"
                size="medium"
                fallback-src="/icons/xiaoyugan.png"
              />
              <div class="user-text">
                <span class="username">{{
                  selectedToken?.name || "未选择Token"
                }}</span>
                <span v-if="selectedToken?.power" class="user-power">
                  {{ formatPower(selectedToken.power) }}
                </span>
              </div>
              <n-icon>
                <ChevronDown />
              </n-icon>
            </div>
          </n-dropdown>

          <!-- 下一个账号 -->
          <n-tooltip placement="bottom">
            <template #trigger>
              <n-button
                quaternary
                circle
                size="small"
                :disabled="!canSwitchToken"
                @click="goNextToken"
                class="token-switch-btn"
              >
                <n-icon>
                  <ChevronForward />
                </n-icon>
              </n-button>
            </template>
            {{ nextTokenName ? `下一个: ${nextTokenName}` : '下一个账号' }}
          </n-tooltip>
        </div>
      </div>
    </nav>
    <n-drawer
      v-model:show="isMobileMenuOpen"
      placement="left"
      style="width: 260px"
    >
      <div class="drawer-menu">
        <router-link
          to="/admin/dashboard"
          class="drawer-item"
          @click="isMobileMenuOpen = false"
        >
          <n-icon>
            <Home />
          </n-icon>
          <span>首页</span>
        </router-link>
        <router-link
          to="/admin/game-features"
          class="drawer-item"
          @click="isMobileMenuOpen = false"
        >
          <n-icon>
            <Cube />
          </n-icon>
          <span>游戏功能</span>
        </router-link>
        <router-link
          to="/tokens"
          class="drawer-item"
          @click="isMobileMenuOpen = false"
        >
          <n-icon>
            <PersonCircle />
          </n-icon>
          <span>Token管理</span>
        </router-link>
        <router-link
          to="/admin/batch-daily-tasks"
          class="drawer-item"
          @click="isMobileMenuOpen = false"
        >
          <n-icon>
            <Layers />
          </n-icon>
          <span>批量日常</span>
        </router-link>
        <router-link
          to="/admin/batch-battle"
          class="drawer-item"
          @click="isMobileMenuOpen = false"
        >
          <n-icon>
            <GameController />
          </n-icon>
          <span>批量战斗</span>
        </router-link>
        <router-link
          to="/admin/PushingLevels"
          class="drawer-item"
          @click="isMobileMenuOpen = false"
        >
          <n-icon>
            <ArrowUpCircle />
          </n-icon>
          <span>主线推关</span>
        </router-link>
        <router-link
          to="/admin/legion-war"
          class="drawer-item"
          @click="isMobileMenuOpen = false"
        >
          <n-icon>
            <LockOpen />
          </n-icon>
          <span>盐场监控</span>
        </router-link>
          <router-link
            to="/admin/link-games"
            class="drawer-item"
            @click="isMobileMenuOpen = false"
          >
            <n-icon>
              <GameController />
            </n-icon>
            <span>在线游戏（v4）</span>
          </router-link>
        <router-link
          to="/admin/profile"
          class="drawer-item"
          @click="isMobileMenuOpen = false"
        >
          <n-icon>
            <Settings />
          </n-icon>
          <span>个人设置</span>
        </router-link>
      </div>
    </n-drawer>
    <div class="main">
      <router-view />
    </div>
  </div>
</template>

<script setup>
import {
  useTokenStore,
  selectedToken,
  selectedTokenId,
  gameTokens,
} from "@/stores/tokenStore";
import ThemeToggle from "@/components/Common/ThemeToggle.vue";
import {
  Home,
  PersonCircle,
  Cube,
  Settings,
  ChevronDown,
  LockClosedSharp,LockOpen,
  Menu,
  Layers,
  ArrowUpCircle,
  GameController,
  ChevronBack,
  ChevronForward,
} from "@vicons/ionicons5";

import { useRouter, useRoute } from 'vue-router'
import { useMessage, NIcon } from 'naive-ui'
import { ref, computed, h, onMounted, onBeforeUnmount, nextTick } from 'vue'

const tokenStore = useTokenStore();
const router = useRouter();
const message = useMessage();

const isMobileMenuOpen = ref(false);

// ==================== 顶部导航溢出收纳 ====================
// 菜单项按优先级排序; 放不下的项自动收进「更多」下拉, 设置随窗口宽度自适应。
const navItems = [
  { to: "/admin/dashboard", label: "首页", icon: Home },
  { to: "/admin/game-features", label: "游戏功能", icon: Cube },
  { to: "/tokens", label: "Token管理", icon: PersonCircle },
  { to: "/admin/batch-daily-tasks", label: "批量日常", icon: Layers },
  { to: "/admin/batch-battle", label: "批量战斗", icon: GameController },
  { to: "/admin/PushingLevels", label: "主线推关", icon: ArrowUpCircle },
  { to: "/admin/legion-war", label: "盐场监控", icon: LockOpen },
  { to: "/admin/link-games", label: "在线游戏（v4）", icon: GameController },
];

const navMenuEl = ref(null);
const measureEl = ref(null);
const itemWidths = ref([]);
const visibleCount = ref(navItems.length);
const MORE_RESERVE = 82; // 「更多」触发器 + 下拉箭头的预留宽度
const NAV_GAP = 12; // 与 .nav-menu gap(var(--spacing-md)) 保持一致

const visibleNavItems = computed(() => navItems.slice(0, visibleCount.value));
const overflowNavItems = computed(() => navItems.slice(visibleCount.value));

const route = useRoute();
const overflowActive = computed(() =>
  overflowNavItems.value.some((item) => item.to === route.path),
);

const navDropdownOptions = computed(() =>
  overflowNavItems.value.map((item) => ({
    key: item.to,
    label: item.label,
    icon: () => h(NIcon, null, { default: () => h(item.icon) }),
  })),
);

const handleNavSelect = (key) => {
  router.push(key);
};

// 从隐藏测量容器量出每项宽度
const measureNavItems = () => {
  const el = measureEl.value;
  if (!el) return;
  const nodes = el.querySelectorAll(".nav-item");
  if (nodes.length !== navItems.length) return;
  itemWidths.value = Array.from(nodes).map((n) =>
    n.getBoundingClientRect().width,
  );
  computeVisibleCount();
};

// 前缀和计算最多能放下的项数; 有溢出时给「更多」预留位置
const computeVisibleCount = () => {
  const menu = navMenuEl.value;
  const widths = itemWidths.value;
  if (!menu || widths.length !== navItems.length) return;
  const cs = getComputedStyle(menu);
  const avail =
    menu.clientWidth -
    (parseFloat(cs.paddingLeft) || 0) -
    (parseFloat(cs.paddingRight) || 0);
  let used = 0;
  let count = 0;
  for (let i = 0; i < widths.length; i++) {
    const need =
      used + widths[i] + (i < widths.length - 1 ? MORE_RESERVE : 0);
    if (need > avail) break;
    used += widths[i] + NAV_GAP;
    count++;
  }
  visibleCount.value = Math.max(1, count);
};

let navResizeObserver = null;
onMounted(() => {
  window.addEventListener("resize", computeVisibleCount);
  if (typeof ResizeObserver === "function" && navMenuEl.value) {
    navResizeObserver = new ResizeObserver(computeVisibleCount);
    navResizeObserver.observe(navMenuEl.value);
  }
  // 初始量宽: 等 DOM 稳定 + 字体/emoji 加载后再校准一次
  nextTick(() => measureNavItems());
  setTimeout(measureNavItems, 600);
});
onBeforeUnmount(() => {
  window.removeEventListener("resize", computeVisibleCount);
  if (navResizeObserver) navResizeObserver.disconnect();
});

// 格式化战斗力
const formatPower = (power) => {
  if (!power) return "0";
  const yi = 100000000;
  const wan = 10000;
  if (power >= yi) return (power / yi).toFixed(2) + "亿";
  if (power >= wan) return (power / wan).toFixed(2) + "万";
  return power.toString();
};

// 上一个/下一个账号切换
const canSwitchToken = computed(() => gameTokens.value.length > 1);

// 计算上一个/下一个账号名称（用于按钮 tooltip 显示）
const prevTokenName = computed(() => {
  const tokens = gameTokens.value;
  if (tokens.length <= 1) return null;
  const currentIndex = tokens.findIndex((t) => t.id === selectedTokenId.value);
  if (currentIndex === -1) return tokens[tokens.length - 1]?.name || null;
  const prevIndex = (currentIndex - 1 + tokens.length) % tokens.length;
  return tokens[prevIndex]?.name || null;
});

const nextTokenName = computed(() => {
  const tokens = gameTokens.value;
  if (tokens.length <= 1) return null;
  const currentIndex = tokens.findIndex((t) => t.id === selectedTokenId.value);
  if (currentIndex === -1) return tokens[0]?.name || null;
  const nextIndex = (currentIndex + 1) % tokens.length;
  return tokens[nextIndex]?.name || null;
});

const switchToken = (direction) => {
  const tokens = gameTokens.value;
  if (tokens.length <= 1) return;
  const currentIndex = tokens.findIndex(
    (t) => t.id === selectedTokenId.value,
  );
  // 未选中任何账号时，direction=-1 取最后一个，direction=1 取第一个
  let nextIndex;
  if (currentIndex === -1) {
    nextIndex = direction === 1 ? 0 : tokens.length - 1;
  } else {
    nextIndex =
      (currentIndex + direction + tokens.length) % tokens.length;
  }
  const nextToken = tokens[nextIndex];
  if (nextToken) {
    tokenStore.selectToken(nextToken.id);
  }
};

const goPrevToken = () => switchToken(-1);
const goNextToken = () => switchToken(1);

// 账号列表下拉菜单（含战力显示，支持直接跳转指定账号）
const userMenuOptions = computed(() => {
  const accountOptions = gameTokens.value.map((t) => ({
    label: () =>
      h(
        "div",
        {
          style: {
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "16px",
            minWidth: "200px",
            padding: "2px 0",
          },
        },
        [
          h(
            "span",
            {
              style: {
                fontWeight: selectedTokenId.value === t.id ? "600" : "400",
                color:
                  selectedTokenId.value === t.id
                    ? "var(--primary-color, #1677ff)"
                    : "inherit",
              },
            },
            t.name,
          ),
          h(
            "span",
            {
              style: {
                fontSize: "12px",
                color: "var(--text-tertiary, #999)",
                whiteSpace: "nowrap",
              },
            },
            t.power ? formatPower(t.power) : "",
          ),
        ],
      ),
    key: `select-${t.id}`,
  }));

  return [
    ...accountOptions,
    { type: "divider", key: "divider-logout" },
    { label: "清除所有Token并退出", key: "logout" },
  ];
});

// 方法
const handleUserAction = async (key) => {
  // 直接跳转到指定账号
  if (key.startsWith("select-")) {
    const tokenId = key.replace("select-", "");
    tokenStore.selectToken(tokenId);
    return;
  }
  switch (key) {
    case "logout":
      await tokenStore.clearAllTokens();
      message.success("已清除所有Token");
      router.push("/tokens");
      break;
  }
};
</script>

<style scoped lang="scss">
// 导航栏
.dashboard-nav {
  background: var(--bg-primary);
  border-bottom: 1px solid var(--border-light);
  padding: 0 var(--spacing-lg);
  position: sticky;
  top: 0;
  z-index: var(--z-sticky);
}

.nav-container {
  display: flex;
  align-items: center;
  height: 64px;
  max-width: 1400px;
  margin: 0 auto;
}

.nav-brand {
  display: flex;
  align-items: center;
  gap: var(--spacing-xs);
  margin-right: var(--spacing-xl);
}

.brand-logo {
  width: 40px;
  height: 40px;
  border-radius: var(--border-radius-small);
}

.brand-text {
  font-size: var(--font-size-lg);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
}

.brand-toggle {
  display: none;
  align-items: center;
  gap: var(--spacing-xs);
  cursor: pointer;
  font-size: var(--font-size-lg);
}

.brand-toggle .n-icon {
  font-size: inherit;
}

.nav-menu {
  display: flex;
  gap: var(--spacing-md);
  flex: 1;
  min-width: 0;
}

.nav-item {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: var(--spacing-xs);
  padding: var(--spacing-sm) var(--spacing-md);
  border-radius: var(--border-radius-medium);
  color: var(--text-secondary);
  text-decoration: none;
  transition: all var(--transition-fast);

  &:hover {
    background: var(--bg-tertiary);
    color: var(--text-primary);
  }

  &.active {
    background: var(--primary-color-light);
    color: var(--primary-color);
  }
}

.nav-user {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: var(--spacing-md);
}

.user-info {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
  padding: var(--spacing-sm);
  border-radius: var(--border-radius-medium);
  cursor: pointer;
  transition: background var(--transition-fast);

  &:hover {
    background: var(--bg-tertiary);
  }
}

.user-text {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  line-height: 1.2;
}

.username {
  font-weight: var(--font-weight-medium);
  color: var(--text-primary);
  font-size: var(--font-size-sm);
}

.user-power {
  font-size: 11px;
  color: var(--primary-color, #1677ff);
  font-weight: 600;
}

@media (max-width: 768px) {
  .nav-item span {
    display: none;
  }

  .nav-menu {
    display: none;
  }

  .nav-item {
    padding: var(--spacing-sm);
    flex: 0 0 auto;
  }

  .nav-container {
    height: 56px;
    gap: 4px;
  }

  .brand-logo {
    display: none;
  }

  .nav-brand {
    margin-right: 0;
    flex-shrink: 0;
  }

  .brand-toggle {
    display: inline-flex;
  }

  /* 标题不再折成"XYZW/控制/台"三行 */
  .brand-text {
    white-space: nowrap;
    font-size: 15px;
  }

  .nav-user {
    gap: 2px;
    min-width: 0;
  }
}

.drawer-menu {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-sm);
  padding: var(--spacing-md);
}

.drawer-item {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
  padding: var(--spacing-sm) var(--spacing-md);
  border-radius: var(--border-radius-medium);
  color: var(--text-secondary);
  text-decoration: none;
}

.drawer-item.router-link-active {
  background: var(--primary-color-light);
  color: var(--primary-color);
}

/* 禁用样式：灰化、鼠标禁止、无hover效果 */
.nav-item.disabled {
  background: #cccccc;
  color: #999999;
  cursor: not-allowed; /* 鼠标样式：禁止 */
  pointer-events: none; /* 可选：直接禁用所有鼠标事件（比阻止click更彻底） */
}

/* 「更多」下拉触发器 */
.nav-more {
  cursor: pointer;
}

/* 隐藏测量容器: 与真实导航同样式, 仅用于量宽 */
.nav-measure {
  position: fixed;
  left: -9999px;
  top: 0;
  visibility: hidden;
  pointer-events: none;
  white-space: nowrap;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}
</style>

<style>
/* 账号下拉菜单：账号过多时支持滚动 */
.n-dropdown-menu {
  max-height: 400px;
}

/* v4 在线游戏沉浸模式: 隐藏顶部导航(由 GameWorkspace 通过 body class 控制) */
body.link-games-immersive .dashboard-nav {
  display: none;
}
</style>
