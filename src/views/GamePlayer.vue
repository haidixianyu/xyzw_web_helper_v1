<template>
  <div class="game-player">
    <button class="back-btn" @click="goBack">← 返回</button>

    <div class="iframe-wrapper">
      <!-- BIN 数据就绪后再加载 iframe，避免 iOS 崩溃刷新后 shell 读不到 BIN 卡在未登录态 -->
      <iframe
        v-if="frameReady"
        :src="gameSrc"
        class="game-iframe"
        allow="fullscreen; autoplay; clipboard-write"
        @load="onFrameLoad"
      />
    </div>
  </div>
</template>

<script setup>
import { onMounted, onUnmounted, computed, ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useTokenStore } from '@/stores/tokenStore'
import useIndexedDB from '@/hooks/useIndexedDB'
import { convertBinToLx } from '@/utils/gameLauncher'

const router = useRouter()
const route = useRoute()
const tokenStore = useTokenStore()
const { getArrayBuffer, isReady: binDbReady } = useIndexedDB()

// BIN 数据（localStorage 重建 / 查询定位）完成后再渲染 iframe
const frameReady = ref(false)

// 当前账号：优先 URL 上的 bin，刷新/崩溃恢复后仍能定位；
// URL 没带时退回 localStorage 的 current_bin_id（旧行为）
const binId = computed(() => {
  if (route.query.bin) return String(route.query.bin)
  try {
    return localStorage.getItem('current_bin_id') || ''
  } catch {
    return ''
  }
})

// env=v2 时加载新版游戏壳(public/game2, 微信渠道); env=v3 时加载暴风引擎壳(public/game3); 否则原版本(public/game)
// v1/v3 壳读取 bin_id 参数, v2 壳读取 bin 参数; 显式携带 bin 让刷新后必定进入同一账号
const gameSrc = computed(() => {
  const env = route.query.env
  const shell =
    env === 'v3' ? 'game3/index.html' : env === 'v2' ? 'game2/index.html' : 'game/index.html'
  const base = import.meta.env.BASE_URL + shell
  const param = env === 'v2' ? 'bin' : 'bin_id'
  if (!binId.value) return base
  return base + '?' + param + '=' + encodeURIComponent(binId.value)
})

/**
 * iOS Safari 崩溃后 localStorage 里的 BIN（hex 大字符串）可能丢失或未落盘，
 * 而单开 URL 不带 bin 参数时 shell 依赖 localStorage 的 current_bin_id + bin_data_<id>
 * 自动注入登录 —— 数据缺失就会卡在未登录态（表现为"刷新后打不开"）。
 * 这里在加载 iframe 前检测：bin_data 缺失则从 IndexedDB 重建（与其他登录路径一致，
 * 优先 id 键、兜底 name 键），保证刷新自恢复。
 */
async function ensureBinData() {
  if (!binId.value) return
  try {
    if (localStorage.getItem('bin_data_' + binId.value)) return
  } catch {
    return
  }

  // useIndexedDB 的 openDB 初始化是异步的, 未就绪时读取返回空, 先等就绪（最长 10s）
  for (let i = 0; i < 100 && !binDbReady.value; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }

  let buffer = null
  try {
    buffer = await getArrayBuffer(binId.value)
    if (!buffer) {
      const token = tokenStore.gameTokens.find((item) => item.id === binId.value)
      if (token?.name) buffer = await getArrayBuffer(token.name)
    }
  } catch {
    buffer = null
  }
  if (!buffer) return

  try {
    const converted = convertBinToLx(buffer)
    const hex = Array.from(converted)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
    localStorage.setItem('bin_data_' + binId.value, hex)
    localStorage.setItem('current_bin_id', binId.value)
    // 补齐 bin_file_list 条目（游戏内上号器面板按它展示账号）
    const token = tokenStore.gameTokens.find((item) => item.id === binId.value)
    let binList = []
    try {
      binList = JSON.parse(localStorage.getItem('bin_file_list') || '[]')
    } catch {
      binList = []
    }
    if (!binList.some((item) => item.id === binId.value)) {
      binList.push({
        id: binId.value,
        name: token?.name || binId.value,
        byteLength: buffer.byteLength,
        size: (buffer.byteLength / 1024).toFixed(1) + ' KB',
        order: binList.length,
      })
      localStorage.setItem('bin_file_list', JSON.stringify(binList))
    }
  } catch {
    // 配额不足重建失败时仍加载 iframe，shell 面板会显示"未加载 BIN"
  }
}

function goBack() {
  router.push('/tokens')
}

// ==================== 崩溃取证辅助 ====================
// 游戏页(public/game/crash-capture.js)会把崩溃日志写进 localStorage 并 postMessage 转发到这里;
// 宿主与游戏页同源, 控制台里也能直接读 localStorage.getItem('xyzw_crash_log_v1') 回看。

// 统计 iframe 重载次数: 游戏页自行刷新/崩溃重载时这里会再次触发 load
let frameLoadCount = 0
function onFrameLoad() {
  frameLoadCount++
  if (frameLoadCount > 1) {
    console.warn(
      `[游戏取证] iframe 第 ${frameLoadCount - 1} 次重载 @ ${new Date().toLocaleTimeString()}，` +
        `控制台执行 __crashLog() 可回看崩溃日志`
    )
  }
}

// 实时转发: 游戏页崩溃日志直接打印到宿主控制台
function onCrashMessage(e) {
  const d = e.data
  if (d && d.type === 'xyzw-crash-log' && d.entry) {
    console.warn('[游戏取证]', d.entry.type, d.entry.msg || '', d.entry)
  }
}

// 游戏路由期间把宿主页面刷黑并锁死滚动, 避免 iOS 上 iframe 重绘白闪时露出浅色
// 背景, 或 iframe 内容把宿主页面带出滚动区域
onMounted(async () => {
  document.documentElement.classList.add('xyzw-game-route')
  window.addEventListener('message', onCrashMessage)
  // 宿主页自身被整页刷新(浏览器 OOM/崩溃的典型表现)时 mounted 会再次执行
  try {
    const navType = performance.getEntriesByType?.('navigation')?.[0]?.type
    if (navType === 'reload') {
      console.warn('[游戏取证] 宿主页发生整页刷新 — 若非手动操作，多为浏览器崩溃/内存不足杀页')
    }
  } catch {}
  await ensureBinData()
  frameReady.value = true
})
onUnmounted(() => {
  document.documentElement.classList.remove('xyzw-game-route')
  window.removeEventListener('message', onCrashMessage)
})
</script>

<style>
/* 非 scoped: 作用到路由根节点以外的 html/body */
html.xyzw-game-route,
html.xyzw-game-route body {
  background: #000 !important;
}
html.xyzw-game-route body {
  overflow: hidden;
  overscroll-behavior: none;
}
</style>

<style scoped>
.game-player {
  position: fixed;
  inset: 0;
  z-index: 1;
  background: #000;
  overflow: hidden;
}

.iframe-wrapper {
  position: absolute;
  inset: 0;
  z-index: 1;
  background: #000;
}

.game-iframe {
  width: 100%;
  height: 100%;
  border: none;
  display: block;
  /* 游戏首屏样式生效前 iframe 视口默认是白底, 黑底可消除 iOS 上的白闪 */
  background: #000;
}

.back-btn {
  position: fixed;
  top: calc(8px + env(safe-area-inset-top, 0px));
  left: calc(8px + env(safe-area-inset-left, 0px));
  z-index: 1000;
  /* iOS Safari 会把重型 WebGL 的 iframe 提升为独立合成层并盖住同层兄弟节点,
     即使 z-index 更高也可能被遮; translate3d 强制返回键拥有自己的合成层 */
  transform: translate3d(0, 0, 0);
  -webkit-transform: translate3d(0, 0, 0);
  background: rgba(0, 0, 0, 0.5);
  color: #fff;
  border: none;
  padding: 6px 12px;
  border-radius: 6px;
  font-size: 14px;
  cursor: pointer;
  transition: background 0.2s;
}

.back-btn:hover {
  background: rgba(0, 0, 0, 0.7);
}

.back-btn:active {
  background: rgba(0, 0, 0, 0.8);
}
</style>
