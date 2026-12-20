<template>
  <div class="legion-war-page">
    <div class="legion-war-toolbar">
      <div class="toolbar-left">
        <n-radio-group v-model:value="activeTab" size="small">
          <n-radio-button value="map">盐场地图</n-radio-button>
          <n-radio-button value="stats">盐场战况</n-radio-button>
        </n-radio-group>
      </div>
      <div class="toolbar-right">
        <n-button :loading="relogging" @click="reloginAndReconnect">
          重新登录
        </n-button>
        <n-button
          type="primary"
          :loading="sending"
          :disabled="!hasBattlefieldData"
          @click="sendReviveToLegion"
        >
          发送各战队免费复活到战队频道
        </n-button>
      </div>
    </div>

    <LegionWarMap v-if="activeTab === 'map'" />
    <LegionWarStatistics v-else />
  </div>
</template>

<script setup>
import { ref, computed, watch, onUnmounted } from 'vue'
import { useMessage } from 'naive-ui'
import { useTokenStore } from '@/stores/tokenStore'
import { useLegionWarStore } from '@/stores/legionWarStore'
import LegionWarMap from '@/components/Club/LegionWarMap.vue'
import LegionWarStatistics from '@/components/Club/LegionWarStatistics.vue'

const message = useMessage()
const tokenStore = useTokenStore()
const legionWarStore = useLegionWarStore()

const activeTab = ref('map')
const sending = ref(false)
const relogging = ref(false)

/** 进不了场/拉不到数据时: 重新生成登录凭证 → 强制重连主连接 → 重连盐场战场 */
const reloginAndReconnect = async () => {
  if (relogging.value) return

  const token = tokenStore.selectedToken
  if (!token) {
    message.warning('请先选择一个Token')
    return
  }

  relogging.value = true
  try {
    // 1) 刷新登录凭证(BIN/扫码/短信: 用本地 BIN 数据重新生成 token; URL: 重新拉取)并强制重连
    const ok = await tokenStore.attemptTokenRefresh(token.id, true, true)
    if (!ok) {
      throw new Error(
        '登录凭证刷新失败：URL 类型请检查源地址是否可用；BIN/扫码/短信类型请确认导入数据仍存在；手动导入的账号无法程序化重登',
      )
    }
    // 2) 重连盐场战场(connect 内部会先等主 WebSocket 就绪)
    legionWarStore.disconnect(true)
    await new Promise((resolve) => setTimeout(resolve, 800))
    await legionWarStore.connect()
    message.success('已重新登录并重连盐场')
  } catch (error) {
    message.error(`重新登录失败: ${error?.message || error}`)
  } finally {
    relogging.value = false
  }
}

const hasBattlefieldData = computed(
  () => !!legionWarStore.validData?.legionInfo,
)

/** 旧页面保留的能力: 把各战队剩余免费复活次数发到战队频道 */
const buildReviveMessages = () => {
  const legionInfo = legionWarStore.validData?.legionInfo
  if (!legionInfo) return []

  const legions = Object.values(legionInfo)
  const messages = []
  for (let i = 0; i < 2; i++) {
    const lines = []
    for (let j = 0; j < 10; j++) {
      const legion = legions[j + i * 10]
      if (!legion) continue
      const remain = 150 - Number(legion.reviveCount || 0)
      lines.push(`${legion.name}:剩${remain}`)
    }
    if (lines.length) messages.push(lines.join('\n'))
  }
  return messages
}

const sendReviveToLegion = async () => {
  if (sending.value) return

  const token = tokenStore.selectedToken
  if (!token) {
    message.warning('请先选择一个Token')
    return
  }

  const messages = buildReviveMessages()
  if (!messages.length) {
    message.warning('暂无战场数据，请先进入战场并刷新数据')
    return
  }

  const tokenId = token.id
  const sendInterval = 1500
  sending.value = true
  try {
    for (const text of messages) {
      await new Promise((resolve) => setTimeout(resolve, sendInterval))
      try {
        await tokenStore.sendMessageToLegion(tokenId, text)
      } catch (error) {
        // 发送过于频繁时等待后重试一次
        if (String(error?.message || '').includes('频繁')) {
          await new Promise((resolve) => setTimeout(resolve, sendInterval * 2))
          await tokenStore.sendMessageToLegion(tokenId, text)
        } else {
          throw error
        }
      }
    }
    message.success('已发送免费复活信息到战队频道')
  } catch (error) {
    message.error(`发送失败: ${error?.message || error}`)
  } finally {
    sending.value = false
  }
}

// 连接异常/断开由 store 统一上报，这里负责提示并清空，避免重复弹出
watch(
  () => legionWarStore.connectionError,
  (errorText) => {
    if (!errorText) return
    message.error(errorText)
    legionWarStore.connectionError = ''
  },
)

// 切换账号时强制重新拉取战场信息并重连，避免沿用旧账号的战场会话
watch(
  () => tokenStore.selectedToken?.id,
  async (newId, oldId) => {
    if (!newId || newId === oldId) return
    legionWarStore.disconnect(true)
    try {
      await legionWarStore.connect()
    } catch (error) {
      message.error(`切换账号后连接盐场失败: ${error?.message || error}`)
    }
  },
)

onUnmounted(() => {
  legionWarStore.disconnect(true)
})
</script>

<style scoped lang="scss">
.legion-war-page {
  padding: var(--spacing-sm, 12px);

  .legion-war-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
    flex-wrap: wrap;
  }
}
</style>
