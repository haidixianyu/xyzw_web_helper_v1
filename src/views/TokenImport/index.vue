<template>
  <div class="token-import-page">
    <div class="container">
      <!-- 页面头部 -->
      <div class="page-header">
        <div class="header-content">
          <div class="header-top">
            <!-- 控制台入口: 本页面不在 DefaultLayout 内, 用同款左滑抽屉菜单 -->
            <n-button
              text
              class="console-entry-btn"
              @click="showConsoleDrawer = true"
            >
              <n-icon size="18" style="margin-right: 6px">
                <Grid />
              </n-icon>
              XYZW 控制台
            </n-button>
            <img src="/icons/xiaoyugan.png" alt="XYZW" class="brand-logo" />
            <!-- 游戏崩溃取证入口: 游戏页(public/game)有异常日志时显示红色叹号 -->
            <button
              v-if="crashErrorCount > 0"
              class="crash-badge"
              title="游戏页存在异常日志"
              @click="openCrashLog"
            >
              <span class="crash-badge-icon">!</span>
              <span class="crash-badge-count">{{ crashErrorCount }}</span>
            </button>
            <!-- 主题切换按钮 -->
            <ThemeToggle />
          </div>
          <h1>游戏Token管理</h1>
        </div>
      </div>

      <!-- 控制台导航抽屉: 与 DefaultLayout 移动端抽屉保持一致 -->
      <n-drawer v-model:show="showConsoleDrawer" placement="left" :width="260">
        <div class="drawer-menu">
          <router-link
            to="/admin/dashboard"
            class="drawer-item"
            @click="showConsoleDrawer = false"
          >
            <n-icon><Home /></n-icon>
            <span>首页</span>
          </router-link>
          <router-link
            to="/admin/game-features"
            class="drawer-item"
            @click="showConsoleDrawer = false"
          >
            <n-icon><Cube /></n-icon>
            <span>游戏功能</span>
          </router-link>
          <router-link
            to="/tokens"
            class="drawer-item"
            @click="showConsoleDrawer = false"
          >
            <n-icon><PersonCircle /></n-icon>
            <span>Token管理</span>
          </router-link>
          <router-link
            to="/admin/batch-daily-tasks"
            class="drawer-item"
            @click="showConsoleDrawer = false"
          >
            <n-icon><Layers /></n-icon>
            <span>批量日常</span>
          </router-link>
          <router-link
            to="/admin/batch-battle"
            class="drawer-item"
            @click="showConsoleDrawer = false"
          >
            <n-icon><GameController /></n-icon>
            <span>批量战斗</span>
          </router-link>
          <router-link
            to="/admin/PushingLevels"
            class="drawer-item"
            @click="showConsoleDrawer = false"
          >
            <n-icon><ArrowUpCircle /></n-icon>
            <span>主线推关</span>
          </router-link>
          <router-link
            to="/admin/legion-war"
            class="drawer-item"
            @click="showConsoleDrawer = false"
          >
            <n-icon><LockOpen /></n-icon>
            <span>盐场监控</span>
          </router-link>
          <router-link
            to="/admin/link-games"
            class="drawer-item"
            @click="showConsoleDrawer = false"
          >
            <n-icon><GameController /></n-icon>
            <span>在线游戏（v4）</span>
          </router-link>
          <router-link
            to="/admin/profile"
            class="drawer-item"
            @click="showConsoleDrawer = false"
          >
            <n-icon><Settings /></n-icon>
            <span>个人设置</span>
          </router-link>
        </div>
      </n-drawer>

      <!-- 游戏崩溃日志弹窗 -->
      <n-modal
        v-model:show="showCrashModal"
        preset="card"
        title="游戏崩溃日志"
        style="max-width: min(640px, 92vw)"
      >
        <div class="crash-log-list">
          <div v-if="crashEntries.length === 0" class="crash-log-empty">
            暂无日志
          </div>
          <div
            v-for="(e, i) in crashEntriesDesc"
            :key="i"
            class="crash-log-item"
            :class="{ 'crash-log-item-error': isCrashErrorType(e.type) }"
          >
            <div class="crash-log-item-head">
              <span class="crash-log-type">{{ e.type }}</span>
              <span class="crash-log-time">{{ formatCrashTime(e.t) }}</span>
            </div>
            <div v-if="e.msg" class="crash-log-msg">{{ e.msg }}</div>
            <div v-if="e.heap" class="crash-log-extra">堆内存: {{ e.heap }}</div>
            <div v-if="e.extra" class="crash-log-extra">
              {{ formatCrashExtra(e.extra) }}
            </div>
          </div>
        </div>
        <template #footer>
          <div class="crash-log-footer">
            <n-button size="small" @click="refreshCrashLog">刷新</n-button>
            <n-button size="small" type="error" @click="clearCrashLog">
              清空日志
            </n-button>
          </div>
        </template>
      </n-modal>

      <!-- 限流等待提示 -->
      <n-alert
        v-if="rateLimitWaiting"
        type="warning"
        style="margin-bottom: 16px"
      >
        {{ rateLimitMessage }}
      </n-alert>

      <!-- Token导入区域 -->
      <a-modal
        class="token-import-modal"
        v-model:visible="showImportForm"
        width="40rem"
        :footer="false"
        :default-visible="!tokenStore.hasTokens"
      >
        <template #title>
          <h2>
            <n-icon>
              <Add />
            </n-icon>
            添加游戏Token
          </h2>
        </template>
        <div class="card-header">
          <!-- 导入方式选择 -->
          <n-radio-group
            v-model:value="importMethod"
            class="import-method-tabs"
            size="small"
          >
            <n-radio-button value="manual"> 手动输入 </n-radio-button>
            <n-radio-button value="url"> URL获取 </n-radio-button>
            <n-radio-button value="wxQrcode"> 微信扫码获取 </n-radio-button>
            <n-radio-button value="sms"> 短信登录 </n-radio-button>
            <n-radio-button value="bin"> BIN多角色获取 </n-radio-button>
            <n-radio-button value="singlebin"> BIN单角色获取 </n-radio-button>
          </n-radio-group>
        </div>
        <div class="card-body">
          <manual-token-form
            @cancel="() => (showImportForm = false)"
            @ok="() => (showImportForm = false)"
            v-if="importMethod === 'manual'"
          />
          <url-token-form
            @cancel="() => (showImportForm = false)"
            @ok="() => (showImportForm = false)"
            v-if="importMethod === 'url'"
          />
          <wx-qrcode-form
            @cancel="() => (showImportForm = false)"
            @ok="() => (showImportForm = false)"
            v-if="importMethod === 'wxQrcode'"
          />
          <sms-login-form
            @cancel="() => (showImportForm = false)"
            @ok="() => (showImportForm = false)"
            v-if="importMethod === 'sms'"
          />
          <bin-token-form
            @cancel="() => (showImportForm = false)"
            @ok="() => (showImportForm = false)"
            v-if="importMethod === 'bin'"
          />
          <single-bin-token-form
            @cancel="() => (showImportForm = false)"
            @ok="() => (showImportForm = false)"
            v-if="importMethod === 'singlebin'"
          />
        </div>
      </a-modal>

      <!-- Token列表 -->
      <div v-if="tokenStore.hasTokens" class="tokens-section">
        <div class="section-header">
          <div class="header-row-top">
            <h2>我的Token列表 ({{ tokenStore.gameTokens.length }}个)</h2>
            <div class="header-actions game-actions-row">
              <n-button
                type="warning"
                :disabled="
                  multiGameSelectedTokenIds.size === 0 || isOpeningMultiGame
                "
                :loading="isOpeningMultiGame"
                @click="openSelectedGames"
              >
                <template #icon>
                  <n-icon>
                    <GameController />
                  </n-icon>
                </template>
                批量游戏（{{ multiGameSelectedTokenIds.size }}）
              </n-button>
              <n-button
                type="info"
                size="small"
                :disabled="!tokenStore.selectedToken"
                @click="openGame"
              >
                单个游戏
              </n-button>
              <!-- 脚本控制: 全局开关(所有账号生效)，原「跳过十殿」与账号级图标开关统一收进齿轮弹窗 -->
              <span class="sub-divider"></span>
              <n-tooltip trigger="hover">
                <template #trigger>
                  <n-button size="small" quaternary @click="showScriptSettings = true">
                    <template #icon>
                      <n-icon><Settings /></n-icon>
                    </template>
                    脚本
                  </n-button>
                </template>
                脚本控制：雪花 / 放大镜 / 桃子 图标显隐、跳过十殿与模拟推关，设置对所有账号生效
              </n-tooltip>
            </div>
          </div>

          <div class="header-row-import">
            <n-button
              v-if="!showImportForm"
              type="primary"
              size="small"
              @click="showImportForm = true"
            >
              添加账号
            </n-button>
            <n-dropdown :options="bulkOptions" @select="handleBulkAction">
              <n-button size="small">批量操作</n-button>
            </n-dropdown>
            <n-tag
              class="selected-token-tag"
              :type="tokenStore.selectedToken ? 'success' : 'default'"
              :bordered="true"
              size="small"
              round
            >
              {{
                tokenStore.selectedToken
                  ? `已选：${tokenStore.selectedToken.name || tokenStore.selectedToken.id}`
                  : "未选择账号"
              }}
            </n-tag>
          </div>

          <!-- 分组选择工具条：按分组选择后批量操作只作用于所选分组 -->
          <div v-if="tokenGroups.length" class="group-toolbar">
            <span class="group-toolbar-label">分组：</span>
            <button
              v-for="group in tokenGroups"
              :key="group.id"
              class="group-chip"
              :class="{ selected: selectedGroupIds.includes(group.id) }"
              :style="groupChipStyle(group)"
              @click="toggleGroup(group)"
            >
              {{ group.name }}
            </button>
            <template v-if="selectedGroupIds.length">
              <span class="group-selected-count">
                已选 {{ selectedGroupTokens.length }} 个账号
              </span>
              <n-button size="tiny" quaternary @click="clearGroupSelection">
                清空选择
              </n-button>
            </template>
            <n-checkbox
              class="group-only-filter"
              :checked="showOnlySelectedGroupTokens"
              @update:checked="(v) => (showOnlySelectedGroupTokens = v)"
            >
              只看已选分组
            </n-checkbox>
          </div>

          <div class="header-row-sub">
            <n-radio-group v-model:value="viewMode" size="small">
              <n-radio-button value="list">列表</n-radio-button>
              <n-radio-button value="card">卡片</n-radio-button>
            </n-radio-group>
            <div class="sub-sort-group">
              <span class="sub-label">排序</span>
              <n-button-group size="small">
                <n-button
                  @click="toggleSort('name')"
                  :type="sortConfig.field === 'name' ? 'primary' : 'default'"
                >
                  名称 {{ getSortIcon("name") }}
                </n-button>
                <n-button
                  @click="toggleSort('server')"
                  :type="sortConfig.field === 'server' ? 'primary' : 'default'"
                >
                  服务器 {{ getSortIcon("server") }}
                </n-button>
                <n-button
                  @click="toggleSort('createdAt')"
                  :type="
                    sortConfig.field === 'createdAt' ? 'primary' : 'default'
                  "
                >
                  创建时间 {{ getSortIcon("createdAt") }}
                </n-button>
                <n-button
                  @click="toggleSort('lastUsed')"
                  :type="sortConfig.field === 'lastUsed' ? 'primary' : 'default'"
                >
                  最后使用 {{ getSortIcon("lastUsed") }}
                </n-button>
              </n-button-group>
            </div>
          </div>
        </div>

        <div class="tokens-grid" v-if="viewMode === 'card'">
          <a-card
            v-for="(token, index) in visibleTokens"
            :key="token.id"
            draggable="true"
            @dragstart="handleDragStart(index, $event)"
            @dragover="handleDragOver($event)"
            @drop="handleDrop(index, $event)"
            :class="{
              'token-card': true,
              active: selectedTokenId === token.id,
            }"
            @click="selectToken(token)"
          >
            <template #title>
              <a-space class="token-name" align="center">
                <span
                  class="multi-game-token-checkbox"
                  @click.stop
                  @mousedown.stop
                  @dragstart.stop.prevent
                >
                  <n-checkbox
                    :checked="multiGameSelectedTokenIds.has(token.id)"
                    :disabled="isOpeningMultiGame"
                    :aria-label="`选择 ${token.name} 批量进入游戏`"
                    @click.stop
                    @update:checked="
                      (checked) => setMultiGameTokenSelected(token.id, checked)
                    "
                  />
                </span>
                <n-avatar
                  v-if="token.avatar"
                  :src="token.avatar"
                  round
                  size="small"
                  fallback-src="/icons/xiaoyugan.png"
                />
                {{ token.name }}
                <a-tag
                  :color="getServerTagColor(token.id)"
                  v-if="token.server"
                  >{{ token.server }}</a-tag
                >
                <!-- 战斗力（缓存在 token 数据中，连接后自动更新） -->
                <a-tag
                  v-if="token.power"
                  color="blue"
                  >战力 {{ formatPower(token.power) }}</a-tag
                >
                <!-- 连接状态指示器 -->
                <a-badge
                  :status="getTokenStyle(token.id)"
                  :text="getConnectionStatusText(token.id)"
                />
                <!-- 连接状态文字 -->
                <!-- <a-tag color="green">
                  {{ getConnectionStatusText(token.id) }}
                </a-tag> -->
              </a-space>
            </template>
            <template #extra>
              <n-dropdown
                :options="getTokenActions(token)"
                @select="(key) => handleTokenAction(key, token)"
              >
                <n-button text>
                  <template #icon>
                    <n-icon>
                      <EllipsisHorizontal />
                    </n-icon>
                  </template>
                </n-button>
              </n-dropdown>
            </template>

            <template #default>
              <div class="token-display">
                <span class="token-label">Token:</span>
                <code class="token-value">{{ maskToken(token.token) }}</code>
              </div>

              <!-- 备注信息 -->
              <div
                v-if="editingRemark === token.id"
                class="token-remark token-remark-edit"
                @click.stop
              >
                <span class="remark-label">备注：</span>
                <n-input
                  v-model:value="tempRemarks[token.id]"
                  type="textarea"
                  :rows="2"
                  placeholder="添加备注信息..."
                  @blur="saveRemark(token)"
                  @keyup.enter="saveRemark(token)"
                  @keyup.esc="cancelEditRemark()"
                  autofocus
                />
              </div>
              <div
                v-else
                class="token-remark"
                @click.stop="startEditRemark(token)"
              >
                <span class="remark-label">备注：</span>
                <span class="remark-value">{{
                  token.remark || "点击添加备注"
                }}</span>
                <n-icon style="margin-left: 4px; color: var(--text-tertiary)">
                  <Create />
                </n-icon>
              </div>

              <a-button
                :loading="refreshingTokens.has(token.id)"
                @click.stop="refreshToken(token)"
              >
                <template #icon>
                  <n-icon>
                    <Refresh />
                  </n-icon>
                </template>
                {{ token.sourceUrl ? "刷新" : "重新获取" }}
              </a-button>

              <div class="token-timestamps">
                <div class="timestamp-item">
                  <span class="timestamp-label">创建：</span>
                  <span class="timestamp-value">{{
                    formatTime(token.createdAt)
                  }}</span>
                </div>
                <div class="timestamp-item">
                  <span class="timestamp-label">使用：</span>
                  <span class="timestamp-value">{{
                    formatTime(token.lastUsed)
                  }}</span>
                </div>
              </div>

              <!-- 存储类型信息 -->
              <div class="storage-info">
                <div class="storage-item">
                  <span class="storage-label">存储类型：</span>
                  <n-tag
                    size="small"
                    :type="
                      token.importMethod === 'url' ||
                      token.importMethod === 'bin' ||
                      token.importMethod === 'wxQrcode' ||
                      token.upgradedToPermanent
                        ? 'success'
                        : 'warning'
                    "
                  >
                    {{
                      token.importMethod === "url" ||
                      token.importMethod === "bin" ||
                      token.importMethod === "wxQrcode" ||
                      token.upgradedToPermanent
                        ? "长期有效"
                        : "临时存储"
                    }}
                  </n-tag>
                </div>

                <!-- 升级选项（仅对临时存储的token显示） -->
                <div
                  v-if="
                    !(
                      token.importMethod === 'url' ||
                      token.importMethod === 'bin' ||
                      token.importMethod === 'wxQrcode' ||
                      token.upgradedToPermanent
                    )
                  "
                  class="storage-upgrade"
                >
                  <n-button
                    size="tiny"
                    type="success"
                    ghost
                    @click.stop="upgradeTokenToPermanent(token)"
                  >
                    <template #icon>
                      <n-icon>
                        <Star />
                      </n-icon>
                    </template>
                    升级为长期有效
                  </n-button>
                </div>
              </div>
            </template>
            <template #actions>
              <n-button
                type="primary"
                size="large"
                block
                :loading="connectingTokens.has(token.id)"
                @click="startTaskManagement(token)"
              >
                <template #icon>
                  <n-icon>
                    <Home />
                  </n-icon>
                </template>
                进入控制台
              </n-button>
            </template>
          </a-card>
        </div>

        <!-- List View -->
        <div class="tokens-list" v-else>
          <n-card
            v-for="(token, index) in visibleTokens"
            :key="token.id"
            draggable="true"
            @dragstart="handleDragStart(index, $event)"
            @dragover="handleDragOver($event)"
            @drop="handleDrop(index, $event)"
            size="small"
            style="margin-bottom: 8px"
            hoverable
            @click="selectToken(token)"
            :class="{ active: selectedTokenId === token.id }"
          >
            <n-space justify="space-between" align="center">
              <!-- Info -->
              <n-space align="center" :size="6">
                <span
                  class="multi-game-token-checkbox"
                  @click.stop
                  @mousedown.stop
                  @dragstart.stop.prevent
                >
                  <n-checkbox
                    :checked="multiGameSelectedTokenIds.has(token.id)"
                    :disabled="isOpeningMultiGame"
                    :aria-label="`选择 ${token.name} 批量进入游戏`"
                    @click.stop
                    @update:checked="
                      (checked) => setMultiGameTokenSelected(token.id, checked)
                    "
                  />
                </span>
                <!-- 连接状态 - 移动到最前端显示 -->
                <div style="min-width: 65px">
                  <a-badge
                    :status="getTokenStyle(token.id)"
                    :text="getConnectionStatusText(token.id)"
                  />
                </div>
                <!-- Avatar -->
                <n-avatar
                  v-if="token.avatar"
                  :src="token.avatar"
                  round
                  size="small"
                  fallback-src="/icons/xiaoyugan.png"
                />

                <!-- Token基本信息 -->
                <div style="min-width: 100px">
                  <div
                    style="
                      display: flex;
                      align-items: center;
                      flex-wrap: wrap;
                      gap: 2px;
                    "
                  >
                    <span style="font-weight: bold; font-size: 0.95em">{{
                      token.name
                    }}</span>
                    <n-tag
                      size="small"
                      :type="getServerTagType(token.id)"
                      v-if="token.server"
                      >{{ token.server }}</n-tag
                    >
                    <!-- 战斗力（缓存在 token 数据中，连接后自动更新） -->
                    <n-tag
                      size="small"
                      type="info"
                      v-if="token.power"
                      >战力 {{ formatPower(token.power) }}</n-tag
                    >
                    <!-- 备注信息 - 显示在服务器信息后面 -->
                    <div
                      v-if="editingRemark === token.id"
                      style="
                        font-size: 0.75em;
                        display: flex;
                        align-items: center;
                        gap: 4px;
                      "
                      @click.stop
                    >
                      <i
                        class="i-mdi:note-outline"
                        style="margin-right: 1px"
                      ></i>
                      <n-input
                        v-model:value="tempRemarks[token.id]"
                        size="small"
                        placeholder="添加备注..."
                        @blur="saveRemark(token)"
                        @keyup.enter="saveRemark(token)"
                        @keyup.esc="cancelEditRemark()"
                        autofocus
                        style="width: 150px"
                      />
                    </div>
                    <div
                      v-else
                      style="
                        font-size: 0.75em;
                        color: var(--text-secondary);
                        white-space: nowrap;
                        overflow: hidden;
                        text-overflow: ellipsis;
                        cursor: pointer;
                        display: flex;
                        align-items: center;
                        gap: 4px;
                      "
                      @click.stop="startEditRemark(token)"
                    >
                      <i
                        class="i-mdi:note-outline"
                        style="margin-right: 1px"
                      ></i>
                      {{ token.remark || "点击添加备注" }}
                      <n-icon
                        style="font-size: 0.8em; color: var(--text-tertiary)"
                      >
                        <Create />
                      </n-icon>
                    </div>
                  </div>
                </div>
              </n-space>

              <!-- Actions -->
              <n-space>
                <!-- 存储类型 -->
                <n-tag
                  size="small"
                  :type="
                    token.importMethod === 'url' ||
                    token.importMethod === 'bin' ||
                    token.importMethod === 'wxQrcode' ||
                    token.upgradedToPermanent
                      ? 'success'
                      : 'warning'
                  "
                >
                  {{
                    token.importMethod === "url" ||
                    token.importMethod === "bin" ||
                    token.importMethod === "wxQrcode" ||
                    token.upgradedToPermanent
                      ? "长期"
                      : "临时"
                  }}
                </n-tag>

                <!-- 升级选项（仅对临时存储的token显示） -->
                <n-button
                  v-if="
                    !(
                      token.importMethod === 'url' ||
                      token.importMethod === 'bin' ||
                      token.importMethod === 'wxQrcode' ||
                      token.upgradedToPermanent
                    )
                  "
                  size="small"
                  type="success"
                  ghost
                  @click.stop="upgradeTokenToPermanent(token)"
                >
                  <template #icon>
                    <n-icon>
                      <Star />
                    </n-icon>
                  </template>
                  升级
                </n-button>

                <n-button
                  size="small"
                  type="primary"
                  :loading="connectingTokens.has(token.id)"
                  @click.stop="startTaskManagement(token)"
                >
                  <template #icon>
                    <n-icon>
                      <Home />
                    </n-icon>
                  </template>
                  控制台
                </n-button>
                <n-button
                  size="small"
                  @click.stop="refreshToken(token)"
                  :loading="refreshingTokens.has(token.id)"
                >
                  <template #icon>
                    <n-icon>
                      <Refresh />
                    </n-icon>
                  </template>
                  刷新
                </n-button>
                <n-dropdown
                  :options="getTokenActions(token)"
                  @select="(key) => handleTokenAction(key, token)"
                >
                  <n-button size="small" circle @click.stop>
                    <template #icon>
                      <n-icon>
                        <EllipsisHorizontal />
                      </n-icon>
                    </template>
                  </n-button>
                </n-dropdown>
              </n-space>
            </n-space>
          </n-card>
        </div>
      </div>

      <!-- 空状态 -->
      <a-empty v-if="!tokenStore.hasTokens && !showImportForm">
        <template #image>
          <i class="mdi:bed-empty"></i>
        </template>
        还没有导入任何Token
        <a-button type="link" @click="openshowImportForm"
          >打开Token管理</a-button
        >
      </a-empty>
    </div>

    <!-- 编辑Token模态框 -->
    <n-modal
      v-model:show="showEditModal"
      preset="card"
      title="编辑Token"
      style="width: 500px"
    >
      <n-form
        ref="editFormRef"
        :model="editForm"
        :rules="editRules"
        label-placement="left"
        label-width="80px"
      >
        <n-form-item label="名称" path="name">
          <n-input v-model:value="editForm.name" />
        </n-form-item>
        <n-form-item label="Token字符串" path="token">
          <n-input
            v-model:value="editForm.token"
            type="textarea"
            :rows="3"
            placeholder="粘贴Token字符串..."
            clearable
          />
        </n-form-item>
        <n-form-item label="服务器">
          <n-input v-model:value="editForm.server" />
        </n-form-item>
        <n-form-item label="WebSocket地址">
          <n-input v-model:value="editForm.wsUrl" />
        </n-form-item>
        <n-form-item label="备注">
          <n-input
            v-model:value="editForm.remark"
            type="textarea"
            :rows="2"
            placeholder="添加备注信息..."
          />
        </n-form-item>
      </n-form>

      <template #footer>
        <div class="modal-actions">
          <n-button @click="showEditModal = false"> 取消 </n-button>
          <n-button type="primary" @click="saveEdit"> 保存 </n-button>
        </div>
      </template>
    </n-modal>

    <!-- 脚本控制: 全局开关，对所有账号生效 -->
    <n-modal
      v-model:show="showScriptSettings"
      preset="card"
      title="脚本控制"
      style="width: 400px"
    >
      <div class="script-settings">
        <div class="script-setting-row">
          <div class="script-setting-info">
            <span class="script-setting-name">❄️ 雪花脚本面板</span>
            <span class="script-setting-desc">游戏内 ❄️ 入口（脚本管理器）</span>
          </div>
          <n-switch v-model:value="snowIconEnabled" />
        </div>
        <div class="script-setting-row">
          <div class="script-setting-info">
            <span class="script-setting-name">🔍 放大镜（地图缩放）</span>
            <span class="script-setting-desc">游戏内 🔍 缩放面板入口</span>
          </div>
          <n-switch v-model:value="zoomIconEnabled" />
        </div>
        <div class="script-setting-row">
          <div class="script-setting-info">
            <span class="script-setting-name">🍑 桃子（自动蟠桃）</span>
            <span class="script-setting-desc">游戏内 🍑 自动蟠桃入口</span>
          </div>
          <n-switch v-model:value="peachIconEnabled" />
        </div>
        <div class="script-setting-row">
          <div class="script-setting-info">
            <span class="script-setting-name">⏭ 跳过十殿（含倍速）</span>
            <span class="script-setting-desc">十殿战斗面板显示「跳过」「倍速」按钮</span>
          </div>
          <n-switch v-model:value="nightmareSkipEnabled" />
        </div>
        <div class="script-setting-row">
          <div class="script-setting-info">
            <span class="script-setting-name">⚔ 模拟推关</span>
            <span class="script-setting-desc">模拟对战面板（胜率统计）；关闭后不加载、不挂钩网络</span>
          </div>
          <n-switch v-model:value="simBattleEnabled" />
        </div>
        <div class="script-setting-row">
          <div class="script-setting-info">
            <span class="script-setting-name">🛡 阵容助手（阵）</span>
            <span class="script-setting-desc">游戏内「阵」悬浮球 / 队伍管理（无限阵容）</span>
          </div>
          <n-switch v-model:value="lineupIconEnabled" />
        </div>
      </div>
      <p class="script-settings-tip">
        以上设置对所有账号生效；请用本系统打开游戏（V1/V2/V3 均可），改动下次进入游戏时应用。
      </p>
      <template #footer>
        <div class="modal-actions">
          <n-button type="primary" @click="showScriptSettings = false">关闭</n-button>
        </div>
      </template>
    </n-modal>
  </div>
</template>

<script setup>
import ManualTokenForm from "./manual.vue";
import UrlTokenForm from "./url.vue";
import BinTokenForm from "./bin.vue";
import singleBinTokenForm from "./singlebin.vue";
import WxQrcodeForm from "./wxqrcode.vue";
import SmsLoginForm from "./smslogin.vue";

import { useTokenStore, selectedTokenId } from "@/stores/tokenStore";
import {
  Add,
  ArrowUpCircle,
  CloudDownload,
  CloudUpload,
  Copy,
  Create,
  Cube,
  EllipsisHorizontal,
  GameController,
  Grid,
  Home,
  Key,
  Layers,
  LockOpen,
  PersonCircle,
  RadioOutline,
  Refresh,
  Settings,
  Star,
  SyncCircle,
  TrashBin,
} from "@vicons/ionicons5";
import { NIcon, NAlert, NButton, useDialog, useMessage } from "naive-ui";
import { computed, h, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { transformToken, scheduleAuthUserRequest } from "@/utils/token";
import { $emit } from "@/stores/events/index.ts";
import useIndexedDB from "@/hooks/useIndexedDB";
import { prepareMultiGameLaunch } from "@/utils/gameLauncher";
import {
  pruneTokenSelection,
  toggleTokenSelection,
} from "@/utils/gameSelection";
import lz4 from "lz4js";
const { getArrayBuffer, storeArrayBuffer, deleteArrayBuffer, clearAll } =
  useIndexedDB();
// 接收路由参数
const props = defineProps({
  token: String,
  name: String,
  server: String,
  wsUrl: String,
  api: String,
  auto: Boolean,
});

const router = useRouter();
const message = useMessage();
const dialog = useDialog();
const tokenStore = useTokenStore();

// 限流等待状态
const rateLimitWaiting = ref(false);
const rateLimitMessage = ref("");

// 响应式数据
const showImportForm = ref(false);
const showConsoleDrawer = ref(false);
const isImporting = ref(false);
const showEditModal = ref(false);
const importFormRef = ref(null);
const urlFormRef = ref(null);
const editFormRef = ref(null);
const editingToken = ref(null);
const importMethod = ref("manual");
const refreshingTokens = ref(new Set());
const connectingTokens = ref(new Set());
// 从localStorage读取上次的视图模式，默认为列表视图
const viewMode = ref(localStorage.getItem("tokenViewMode") || "list");
const dragIndex = ref(null);
const multiGameSelectedTokenIds = ref(new Set());
const isOpeningMultiGame = ref(false);

// 十殿跳过开关（脚本控制弹窗内，由 public/game/nightmare-skip.js 在游戏内读取）
const NIGHTMARE_SKIP_KEY = "nightmare_skip_enabled_v1";
const nightmareSkipEnabled = ref(localStorage.getItem(NIGHTMARE_SKIP_KEY) === "1");
watch(nightmareSkipEnabled, (v) => {
  localStorage.setItem(NIGHTMARE_SKIP_KEY, v ? "1" : "0");
});

// WS日志按账号开关：键 ws_log_enabled:{tokenId}，游戏内 public/game/ws-capture.js 读取后
// 才显示📡雷达并记录 WS 请求(cmd+参数)/响应(cmd+code+数据)
const wsLogEnabledIds = ref(
  new Set(
    (tokenStore.gameTokens || [])
      .filter((t) => localStorage.getItem(`ws_log_enabled:${t.id}`) === "1")
      .map((t) => t.id)
  )
);
const wsLogEnabled = (tokenId) => wsLogEnabledIds.value.has(tokenId);
const toggleWsLog = (token) => {
  const next = !wsLogEnabled(token.id);
  localStorage.setItem(`ws_log_enabled:${token.id}`, next ? "1" : "0");
  const s = new Set(wsLogEnabledIds.value);
  if (next) s.add(token.id);
  else s.delete(token.id);
  wsLogEnabledIds.value = s;
  message.success(next ? `已开启「${token.name || token.id}」的WS日志（下次打开游戏生效）` : `已关闭「${token.name || token.id}」的WS日志`);
};

// 脚本控制(全局)：雪花 / 放大镜 / 桃子 图标显隐 + 跳过十殿，设置对所有账号生效。
// 键不带账号后缀；游戏内 xh.js / map-zoom.js / peach-auto.js 优先读全局键，
// 只有全局键缺省时才回退旧版账号级键 snow/zoom/peach_icon_enabled:{tokenId}。
const showScriptSettings = ref(false);
const makeGlobalIconSwitch = (key) => {
  const state = ref(localStorage.getItem(key) !== "0");
  // 刻意不加 immediate：未操作过时不写键，让游戏侧继续回退旧账号级开关；
  // 一旦用户在这里切换过，全局键即对所有账号生效。
  watch(state, (v) => localStorage.setItem(key, v ? "1" : "0"));
  return state;
};
const snowIconEnabled = makeGlobalIconSwitch("snow_icon_enabled");
const zoomIconEnabled = makeGlobalIconSwitch("zoom_icon_enabled");
const peachIconEnabled = makeGlobalIconSwitch("peach_icon_enabled");
// 模拟推关(public/game/sim-battle-optimized.js)：关闭时脚本 boot 直接返回，不包装 __require / 不挂钩网络
const simBattleEnabled = makeGlobalIconSwitch("sim_battle_enabled");
// 阵容助手悬浮球(public/game/lineup-master.js)：关闭时脚本整体不启动、不显示「阵」
const lineupIconEnabled = makeGlobalIconSwitch("lineup_icon_enabled");

// 分组选择：选中的分组ID列表，用于按分组批量操作
const selectedGroupIds = ref([]);
const tokenGroups = computed(() => tokenStore.tokenGroups || []);

// 选中的分组所包含的全部token ID（并集）
const selectedGroupTokenIds = computed(() => {
  const ids = new Set();
  selectedGroupIds.value.forEach((groupId) => {
    const group = tokenGroups.value.find((g) => g.id === groupId);
    (group?.tokenIds || []).forEach((id) => ids.add(id));
  });
  return ids;
});

// 选中的分组对应的有效token列表
const selectedGroupTokens = computed(() => {
  const ids = selectedGroupTokenIds.value;
  if (ids.size === 0) return [];
  return tokenStore.gameTokens.filter((t) => ids.has(t.id));
});

// 获取批量操作的目标token列表：选中分组时操作分组内token，否则操作全部token
const getTargetTokens = () => {
  const ids = selectedGroupTokenIds.value;
  if (ids.size === 0) return tokenStore.gameTokens;
  return tokenStore.gameTokens.filter((t) => ids.has(t.id));
};

// 勾选优先的目标账号：以列表中勾选的账号为准（分组点选会同步勾选账号）；一个都没勾选时返回全部
// 导出与批量图标显隐开关共用此范围
const getExportTargetTokens = () => {
  const ids = multiGameSelectedTokenIds.value;
  if (ids.size === 0) return tokenStore.gameTokens;
  return tokenStore.gameTokens.filter((t) => ids.has(t.id));
};

const toggleGroup = (group) => {
  const index = selectedGroupIds.value.indexOf(group.id);
  const groupTokenIds = group.tokenIds || [];
  const next = new Set(multiGameSelectedTokenIds.value);
  if (index >= 0) {
    selectedGroupIds.value.splice(index, 1);
    // 取消分组时，同步取消该分组账号的勾选
    groupTokenIds.forEach((id) => next.delete(id));
  } else {
    selectedGroupIds.value.push(group.id);
    // 选中分组时，作为快捷选择：勾选该分组全部账号
    groupTokenIds.forEach((id) => next.add(id));
  }
  multiGameSelectedTokenIds.value = next;
};

const groupChipStyle = (group) => {
  const selected = selectedGroupIds.value.includes(group.id);
  return selected
    ? { backgroundColor: group.color, borderColor: group.color, color: "#fff" }
    : { borderColor: group.color, color: group.color };
};

const clearGroupSelection = () => {
  selectedGroupIds.value = [];
  // 清空分组时，同步取消分组账号的勾选，保留手动勾选的非分组账号
  const groupTokenIds = new Set();
  tokenGroups.value.forEach((group) =>
    (group.tokenIds || []).forEach((id) => groupTokenIds.add(id)),
  );
  const next = new Set();
  multiGameSelectedTokenIds.value.forEach((id) => {
    if (!groupTokenIds.has(id)) next.add(id);
  });
  multiGameSelectedTokenIds.value = next;
};

// 备注编辑状态管理
const editingRemark = ref(null); // 当前正在编辑备注的tokenId
const tempRemarks = ref({}); // 临时保存编辑中的备注内容

// 监听视图模式变化，保存到localStorage
watch(viewMode, (newViewMode) => {
  localStorage.setItem("tokenViewMode", newViewMode);
});

// 排序状态管理 - 从localStorage读取上次的排序设置
const savedSortConfig = localStorage.getItem("tokenSortConfig");
const sortConfig = ref(
  savedSortConfig
    ? JSON.parse(savedSortConfig)
    : {
        field: "createdAt", // 排序字段：name, server, createdAt, lastUsed
        direction: "asc", // 排序方向：asc, desc
      },
);

// 排序后的游戏角色Token列表
const sortedTokens = computed(() => {
  if (sortConfig.value.field === "manual") {
    return tokenStore.gameTokens;
  }

  return [...tokenStore.gameTokens].sort((tokenA, tokenB) => {
    let valueA, valueB;

    // 根据排序字段获取比较值
    switch (sortConfig.value.field) {
      case "name":
        valueA = tokenA.name?.toLowerCase() || "";
        valueB = tokenB.name?.toLowerCase() || "";
        break;
      case "server":
        valueA = tokenA.server?.toLowerCase() || "";
        valueB = tokenB.server?.toLowerCase() || "";
        break;
      case "createdAt":
        valueA = new Date(tokenA.createdAt || 0).getTime();
        valueB = new Date(tokenB.createdAt || 0).getTime();
        break;
      case "lastUsed":
        valueA = new Date(tokenA.lastUsed || 0).getTime();
        valueB = new Date(tokenB.lastUsed || 0).getTime();
        break;
      default:
        valueA = tokenA.name?.toLowerCase() || "";
        valueB = tokenB.name?.toLowerCase() || "";
    }

    // 根据排序方向比较值
    if (valueA < valueB) {
      return sortConfig.value.direction === "asc" ? -1 : 1;
    }
    if (valueA > valueB) {
      return sortConfig.value.direction === "asc" ? 1 : -1;
    }
    return 0;
  });
});

const selectedMultiGameTokens = computed(() =>
  sortedTokens.value.filter((token) =>
    multiGameSelectedTokenIds.value.has(token.id),
  ),
);

// 只看已选分组: 列表仅显示选中分组内的账号(未选分组时不生效, 显示全部)
// 勾选状态持久化, 刷新后保持
const GROUP_ONLY_KEY = "tokenOnlySelectedGroup";
const showOnlySelectedGroupTokens = ref(
  localStorage.getItem(GROUP_ONLY_KEY) === "1",
);
watch(showOnlySelectedGroupTokens, (v) => {
  localStorage.setItem(GROUP_ONLY_KEY, v ? "1" : "0");
});
const visibleTokens = computed(() => {
  if (
    !showOnlySelectedGroupTokens.value ||
    selectedGroupIds.value.length === 0
  ) {
    return sortedTokens.value;
  }
  const ids = selectedGroupTokenIds.value;
  return sortedTokens.value.filter((t) => ids.has(t.id));
});
function setMultiGameTokenSelected(tokenId, checked) {
  multiGameSelectedTokenIds.value = toggleTokenSelection(
    multiGameSelectedTokenIds.value,
    tokenId,
    checked,
  );
}

watch(
  () => tokenStore.gameTokens.map((token) => token.id),
  () => {
    multiGameSelectedTokenIds.value = pruneTokenSelection(
      multiGameSelectedTokenIds.value,
      tokenStore.gameTokens,
    );
  },
);

// 切换排序
const toggleSort = (field) => {
  if (sortConfig.value.field === field) {
    // 如果点击的是当前排序字段，则切换排序方向
    sortConfig.value.direction =
      sortConfig.value.direction === "asc" ? "desc" : "asc";
  } else {
    // 如果点击的是新的排序字段，则默认升序
    sortConfig.value.field = field;
    sortConfig.value.direction = "asc";
  }

  // 保存排序设置到localStorage
  localStorage.setItem("tokenSortConfig", JSON.stringify(sortConfig.value));
};

// 获取排序图标
const getSortIcon = (field) => {
  if (sortConfig.value.field !== field) return null;
  return sortConfig.value.direction === "asc" ? "↑" : "↓";
};

const handleDragStart = (index, event) => {
  dragIndex.value = index;
  event.dataTransfer.effectAllowed = "move";
  // 可以在这里设置拖拽时的预览图等
};

const handleDragOver = (event) => {
  event.preventDefault(); // 允许放置
  event.dataTransfer.dropEffect = "move";
};

const handleDrop = (index, event) => {
  event.preventDefault();
  if (dragIndex.value === null || dragIndex.value === index) return;

  // 使用当前显示的列表（visibleTokens, 含分组过滤）来进行重新排序
  // 这样可以确保用户看到的顺序就是最终保存的顺序
  const shownTokens = [...visibleTokens.value];
  const draggedItem = shownTokens[dragIndex.value];

  // 移动元素
  shownTokens.splice(dragIndex.value, 1);
  shownTokens.splice(index, 0, draggedItem);

  // 过滤开启时只重排可见账号, 其余账号保持原有相对位置（不能丢账号）
  let newOrder;
  if (shownTokens.length === sortedTokens.value.length) {
    newOrder = shownTokens;
  } else {
    const shownSet = new Set(shownTokens.map((t) => t.id));
    let vi = 0;
    newOrder = [];
    sortedTokens.value.forEach((t) => {
      if (shownSet.has(t.id)) newOrder.push(shownTokens[vi++]);
      else newOrder.push(t);
    });
  }

  // 更新 store
  tokenStore.gameTokens = newOrder;

  // 切换到手动排序模式，防止自动排序打乱顺序
  sortConfig.value.field = "manual";
  // 保存排序设置
  localStorage.setItem("tokenSortConfig", JSON.stringify(sortConfig.value));

  dragIndex.value = null;
  message.success("Token 顺序已更新");
};

// 编辑表单
const editForm = reactive({
  name: "",
  token: "",
  server: "",
  wsUrl: "",
  remark: "",
});

const editRules = {
  name: [{ required: true, message: "请输入Token名称", trigger: "blur" }],
  token: [{ required: true, message: "请输入Token字符串", trigger: "blur" }],
};

const bulkOptions = computed(() => [
  { label: "刷新所有Token", key: "refreshAll" },
  { label: "更新token信息", key: "updateInfo" },
  { type: "divider" },
  { label: "导出Token和BIN", key: "exportWithBin" },
  { label: "导入Token和BIN", key: "importWithBin" },
  { type: "divider" },
  { label: "清理过期Token", key: "clean" },
  { label: "断开所有连接", key: "disconnect" },
  { label: "清除所有Token", key: "clear" },
]);

/**
 * 手动打开Token管理卡片
 */
const openshowImportForm = () => {
  showImportForm.value = true;
};

// 刷新Token
const refreshToken = async (token) => {
  refreshingTokens.value.add(token.id);

  try {
    if (token.importMethod === "url") {
      // 有源URL的token - 从URL重新获取（使用限流）
      const data = await scheduleAuthUserRequest(async () => {
        let response;

        const isLocalUrl =
          token.sourceUrl.startsWith(window.location.origin) ||
          token.sourceUrl.startsWith("/") ||
          token.sourceUrl.startsWith("http://localhost") ||
          token.sourceUrl.startsWith("http://127.0.0.1");

        if (isLocalUrl) {
          response = await fetch(token.sourceUrl);
        } else {
          try {
            response = await fetch(token.sourceUrl, {
              method: "GET",
              headers: {
                Accept: "application/json",
              },
              mode: "cors",
            });
          } catch (corsError) {
            throw new Error(
              `跨域请求被阻止。请确保目标服务器支持CORS。错误详情: ${corsError.message}`,
            );
          }
        }

        if (!response.ok) {
          throw new Error(
            `请求失败: ${response.status} ${response.statusText}`,
          );
        }

        const result = await response.json();

        if (!result.token) {
          throw new Error("返回数据中未找到token字段");
        }

        return result;
      });

      // 更新token信息
      tokenStore.updateToken(token.id, {
        token: data.token,
        server: data.server || token.server,
        lastRefreshed: Date.now(),
      });

      message.success("Token刷新成功");
    } else if (
      token.importMethod === "wxQrcode" ||
      token.importMethod === "bin" ||
      token.importMethod === "sms"
    ) {
      let userToken = await getArrayBuffer(token.id);
      let usedOldKey = false;
      if (!userToken) {
        userToken = await getArrayBuffer(token.name);
        usedOldKey = true;
      }
      if (userToken) {
        const newToken = await transformToken(userToken);
        tokenStore.updateToken(token.id, {
          token: newToken,
          lastRefreshed: Date.now(),
        });
        if (usedOldKey) {
          await storeArrayBuffer(token.id, userToken);
          await deleteArrayBuffer(token.name);
          console.log("已迁移IndexedDB数据:", token.name, "->", token.id);
        }
        message.success("Token刷新成功");
      }
    } else {
      dialog.info({
        title: "重新获取Token",
        content: `Token "${token.name}" 是通过微信扫码登录导入的，没有配置自动刷新地址。

请选择以下操作：
1. 重新手动导入新的Token
2. 尝试重新连接现有Token`,
        positiveText: "重新导入",
        negativeText: "重新连接",
        onPositiveClick: () => {
          showImportForm.value = true;
          importMethod.value = "manual";
          importForm.name = token.name;
          importForm.server = token.server;
          importForm.wsUrl = token.wsUrl;
        },
        onNegativeClick: () => {
          // 断开现有连接
          if (tokenStore.getWebSocketStatus(token.id) === "connected") {
            tokenStore.closeWebSocketConnection(token.id);
          }

          // 尝试重新连接
          setTimeout(() => {
            tokenStore.createWebSocketConnection(
              token.id,
              token.token,
              token.wsUrl,
            );
            message.info("正在尝试重新连接...");
          }, 500);
        },
      });
      return;
    }

    // 如果当前token有连接，需要重新连接
    if (tokenStore.getWebSocketStatus(token.id) === "connected") {
      tokenStore.closeWebSocketConnection(token.id);
      setTimeout(() => {
        tokenStore.createWebSocketConnection(
          token.id,
          token.token,
          token.wsUrl,
        );
      }, 500);
    }
  } catch (error) {
    console.error("刷新Token失败:", error);
    message.error(error.message || "Token刷新失败");
  } finally {
    refreshingTokens.value.delete(token.id);
    // 关闭限流等待提示
    rateLimitWaiting.value = false;
  }
};

// 升级Token为长期有效
const upgradeTokenToPermanent = (token) => {
  dialog.warning({
    title: "升级为长期有效",
    content: `确认要将Token "${token.name}" 升级为长期有效吗？升级后该Token将不会因24小时未使用而被自动清理。`,
    positiveText: "确认升级",
    negativeText: "取消",
    onPositiveClick: () => {
      const success = tokenStore.upgradeTokenToPermanent(token.id);
      if (success) {
        message.success(`Token "${token.name}" 已升级为长期有效！`);
      } else {
        message.error("升级失败，该Token可能已经是长期有效状态");
      }
    },
  });
};

const selectToken = (token, forceReconnect = false) => {
  // 如果有备注正在编辑，保存备注并取消编辑
  if (editingRemark.value) {
    saveCurrentRemark();
    return;
  }

  const isAlreadySelected = selectedTokenId.value === token.id;
  const connectionStatus = getConnectionStatus(token.id);

  // 降噪日志已移除

  // 如果已经选中且已连接，断开连接
  if (
    isAlreadySelected &&
    connectionStatus === "connected" &&
    !forceReconnect
  ) {
    // 断开连接
    tokenStore.closeWebSocketConnection(token.id);
    message.success(`已断开 ${token.name} 的连接`);
    return;
  }

  // 如果未选中但已连接，断开连接
  if (
    !isAlreadySelected &&
    connectionStatus === "connected" &&
    !forceReconnect
  ) {
    // 断开连接
    tokenStore.closeWebSocketConnection(token.id);
    message.success(`已断开 ${token.name} 的连接`);
    return;
  }

  // 如果已经选中但正在连接，也不执行操作
  if (
    isAlreadySelected &&
    connectionStatus === "connecting" &&
    !forceReconnect
  ) {
    message.info(`${token.name} 正在连接中...`);
    return;
  }

  // 选择token（带智能连接判断）
  const result = tokenStore.selectToken(token.id, forceReconnect);

  if (result) {
    if (forceReconnect) {
      message.success(`强制重连：${token.name}`);
    } else if (isAlreadySelected) {
      message.success(`重新连接：${token.name}`);
    } else {
      message.success(`已选择：${token.name}`);
    }
  } else {
    message.error(`选择Token失败：${token.name}`);
  }
};

const getConnectionStatus = (tokenId) => {
  return tokenStore.getWebSocketStatus(tokenId);
};

const getConnectionStatusText = (tokenId) => {
  const status = getConnectionStatus(tokenId);
  const statusMap = {
    connected: "已连接",
    connecting: "连接中...",
    disconnected: "已断开",
    error: "连接错误",
    disconnecting: "断开中...",
  };
  return statusMap[status] || "未连接";
};

const getTokenStyle = (tokenId) => {
  const status = getConnectionStatus(tokenId);
  const statusMap = {
    connected: "success",
    connecting: "warning",
    disconnected: "danger",
    error: "danger",
    disconnecting: "warning",
  };
  return statusMap[status] || "danger";
};

const getServerTagType = (tokenId) => {
  const status = getConnectionStatus(tokenId);
  // 连接成功时服务器标签使用绿色，其他状态保持红色
  return status === "connected" ? "success" : "error";
};

const getServerTagColor = (tokenId) => {
  const status = getConnectionStatus(tokenId);
  // 连接成功时服务器标签使用绿色，其他状态保持红色
  return status === "connected" ? "green" : "red";
};

const getTokenActions = (token) => {
  const actions = [
    {
      label: "编辑",
      key: "edit",
      icon: () => h(NIcon, null, { default: () => h(Create) }),
    },
    {
      label: "复制Token",
      key: "copy",
      icon: () => h(NIcon, null, { default: () => h(Copy) }),
    },
  ];

  // 根据Token类型添加刷新选项
  if (token.importMethod === "url" && token.sourceUrl) {
    actions.push({
      label: "从URL刷新",
      key: "refresh-url",
      icon: () => h(NIcon, null, { default: () => h(SyncCircle) }),
    });
  } else {
    actions.push({
      label: "重新获取",
      key: "refresh",
      icon: () => h(NIcon, null, { default: () => h(Refresh) }),
    });
  }

  // BIN/wxQrcode/sms 类型显示导出/导入BIN选项
  if (
    token.importMethod === "bin" ||
    token.importMethod === "wxQrcode" ||
    token.importMethod === "sms"
  ) {
    actions.push({ type: "divider" });
    actions.push({
      label: "导出BIN",
      key: "export-bin",
      icon: () => h(NIcon, null, { default: () => h(CloudDownload) }),
    });
    actions.push({
      label: "导入BIN",
      key: "import-bin",
      icon: () => h(NIcon, null, { default: () => h(CloudUpload) }),
    });
  }

  actions.push(
    { type: "divider" },
    {
      label: wsLogEnabled(token.id) ? "关闭WS日志" : "开启WS日志",
      key: "toggle-ws-log",
      icon: () => h(NIcon, null, { default: () => h(RadioOutline) }),
    },
    { type: "divider" },
    {
      label: "删除",
      key: "delete",
      icon: () => h(NIcon, null, { default: () => h(TrashBin) }),
      props: { style: { color: "#e74c3c" } },
    },
  );

  return actions;
};

const handleTokenAction = async (key, token) => {
  switch (key) {
    case "edit":
      editToken(token);
      break;
    case "copy":
      copyToken(token);
      break;
    case "refresh":
      // 重新获取Token
      refreshToken(token);
      break;
    case "refresh-url":
      // URL获取的Token刷新
      refreshToken(token);
      break;
    case "delete":
      deleteToken(token);
      break;
    case "export-bin":
      exportSingleBin(token);
      break;
    case "import-bin":
      importSingleBin(token);
      break;
    case "toggle-ws-log":
      toggleWsLog(token);
      break;
  }
};

const editToken = (token) => {
  editingToken.value = token;
  Object.assign(editForm, {
    name: token.name,
    token: token.token,
    server: token.server || "",
    wsUrl: token.wsUrl || "",
    remark: token.remark || "",
  });
  showEditModal.value = true;
};

const saveEdit = async () => {
  if (!editFormRef.value || !editingToken.value) return;

  try {
    await editFormRef.value.validate();

    tokenStore.updateToken(editingToken.value.id, {
      name: editForm.name,
      token: editForm.token,
      server: editForm.server,
      wsUrl: editForm.wsUrl,
      remark: editForm.remark,
    });

    message.success("Token信息已更新");
    showEditModal.value = false;
    editingToken.value = null;
  } catch (error) {
    // 验证失败
  }
};

const copyToken = async (token) => {
  try {
    await navigator.clipboard.writeText(token.token);
    message.success("Token已复制到剪贴板");
  } catch (error) {
    message.error("复制失败");
  }
};

// 快速编辑备注功能
const startEditRemark = (token) => {
  editingRemark.value = token.id;
  tempRemarks.value[token.id] = token.remark || "";
};

// 保存备注的通用函数
const saveCurrentRemark = () => {
  if (!editingRemark.value) return;

  const editingTokenId = editingRemark.value;
  const remark = tempRemarks.value[editingTokenId] || "";
  tokenStore.updateToken(editingTokenId, {
    remark: remark,
  });
  editingRemark.value = null;
  message.success("备注已保存");
};

const saveRemark = (token) => {
  saveCurrentRemark();
};

const cancelEditRemark = () => {
  editingRemark.value = null;
};

const deleteToken = (token) => {
  dialog.warning({
    title: "删除Token",
    content: `确定要删除Token "${token.name}" 吗？此操作无法恢复。`,
    positiveText: "确定删除",
    negativeText: "取消",
    onPositiveClick: async () => {
      await tokenStore.removeToken(token.id);
      message.success("Token已删除");
    },
  });
};

// 批量刷新所有URLToken
const refreshAllTokens = async () => {
  // 选中分组时只刷新分组内Token，否则刷新全部
  const targetTokens = getTargetTokens();
  if (!targetTokens.length) {
    message.warning("没有可刷新的Token");
    return;
  }

  const tokensToRefresh = targetTokens.filter(
    (token) =>
      token.importMethod === "url" ||
      token.importMethod === "wxQrcode" ||
      token.importMethod === "bin" ||
      token.importMethod === "sms",
  );
  const manualTokens = targetTokens.filter(
    (token) => token.importMethod === "manual",
  );

  if (tokensToRefresh.length === 0) {
    message.warning("没有支持自动刷新的Token");
    return;
  }

  // 显示确认对话框
  dialog.warning({
    title: "批量刷新Token",
    content: "确定要刷新所有支持自动刷新的Token吗?",
    positiveText: "开始刷新",
    negativeText: "取消",
    onPositiveClick: async () => {
      try {
        let successCount = 0;
        let failCount = 0;

        // 显示进度提示
        const loadingMessage = message.loading(
          `正在批量刷新Token (0/${tokensToRefresh.length})`,
          {
            duration: 0,
          },
        );

        for (let i = 0; i < tokensToRefresh.length; i++) {
          const token = tokensToRefresh[i];

          try {
            // 更新进度显示
            loadingMessage.content = `正在刷新Token (${i + 1}/${tokensToRefresh.length}): ${token.name}`;

            // 调用单个刷新函数（限流器会自动处理等待）
            await refreshToken(token);
            successCount++;
          } catch (error) {
            console.error(`刷新Token "${token.name}" 失败:`, error);
            failCount++;
          }
        }

        // 关闭进度提示
        loadingMessage.destroy();

        // 关闭限流等待提示
        rateLimitWaiting.value = false;

        // 显示结果
        if (failCount === 0) {
          message.success(`批量刷新完成！成功刷新 ${successCount} 个Token`);
        } else {
          message.warning(
            `批量刷新完成，成功 ${successCount} 个，失败 ${failCount} 个`,
          );
        }

        // 如果有手动导入的Token，提示用户
        if (manualTokens.length > 0) {
          message.info(`${manualTokens.length} 个手动导入的Token需要手动刷新`);
        }
      } catch (error) {
        message.error("批量刷新过程中发生错误: " + error.message);
      }
    },
  });
};

const handleBulkAction = (key) => {
  switch (key) {
    case "refreshAll":
      refreshAllTokens();
      break;
    case "updateInfo":
      updateAllTokenInfo();
      break;
    case "export":
      exportTokens();
      break;
    case "exportBin":
      exportBinBulk();
      break;
    case "exportWithBin":
      exportTokensWithBin();
      break;
    case "import":
      importTokenFile();
      break;
    case "importBin":
      importBinBulk();
      break;
    case "importWithBin":
      importTokenFile();
      break;
    case "clean":
      cleanExpiredTokens();
      break;
    case "disconnect":
      disconnectAll();
      break;
    case "clear":
      clearAllTokens();
      break;
  }
};

const exportTokens = async () => {
  try {
    const targetIds = getExportTargetTokens().map((t) => t.id);
    const data = await tokenStore.exportTokens(false, targetIds);
    const dataStr = JSON.stringify(data, null, 2);
    const dataBlob = new Blob([dataStr], { type: "application/json" });

    const link = document.createElement("a");
    link.href = URL.createObjectURL(dataBlob);
    link.download = `tokens_backup_${new Date().toISOString().split("T")[0]}.json`;
    link.click();

    message.success(`Token数据已导出（${targetIds.length} 个）`);
  } catch (error) {
    message.error("导出失败");
  }
};

const exportTokensWithBin = async () => {
  try {
    const targetIds = getExportTargetTokens().map((t) => t.id);
    const data = await tokenStore.exportTokens(true, targetIds);
    const dataStr = JSON.stringify(data, null, 2);
    const dataBlob = new Blob([dataStr], { type: "application/json" });

    const link = document.createElement("a");
    link.href = URL.createObjectURL(dataBlob);
    link.download = `tokens_backup_with_bin_${new Date().toISOString().split("T")[0]}.json`;
    link.click();

    message.success(`Token及BIN数据已导出（${targetIds.length} 个）`);
  } catch (error) {
    message.error("导出失败: " + (error.message || "未知错误"));
  }
};

const importTokenFile = () => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json";
  input.onchange = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          const data = JSON.parse(e.target.result);
          const result = await tokenStore.importTokens(data);
          if (result.success) {
            message.success(result.message);
          } else {
            message.error(result.message);
          }
        } catch (error) {
          message.error("文件格式错误");
        }
      };
      reader.readAsText(file);
    }
  };
  input.click();
};

const exportSingleBin = async (token) => {
  let buffer = await getArrayBuffer(token.id);
  if (!buffer) buffer = await getArrayBuffer(token.name);
  if (!buffer) {
    message.error("未找到BIN数据");
    return;
  }
  const blob = new Blob([buffer], { type: "application/octet-stream" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${token.name || "token"}.bin`;
  link.click();
  URL.revokeObjectURL(link.href);
  message.success("BIN数据已导出");
};

const importSingleBin = (token) => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".bin";
  input.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const buffer = await file.arrayBuffer();
      await storeArrayBuffer(token.id, buffer);
      message.success("BIN数据已导入，刷新Token后可重新使用");
    } catch (err) {
      message.error("导入BIN失败: " + (err.message || "未知错误"));
    }
  };
  input.click();
};

// 辅助：ArrayBuffer ↔ Base64
const arrayBufferToBase64 = (buffer) => {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
};
const base64ToArrayBuffer = (base64) => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
};

// 批量导出BIN（仅BIN数据）
const exportBinBulk = async () => {
  try {
    const binTokens = getExportTargetTokens().filter(
      (t) =>
        t.importMethod === "bin" ||
        t.importMethod === "wxQrcode" ||
        t.importMethod === "sms",
    );
    const binBuffers = {};
    for (const token of binTokens) {
      let buffer = await getArrayBuffer(token.id);
      if (!buffer) buffer = await getArrayBuffer(token.name);
      if (buffer) binBuffers[token.id] = arrayBufferToBase64(buffer);
    }
    if (Object.keys(binBuffers).length === 0) {
      message.warning("没有BIN类型Token可导出");
      return;
    }
    const dataStr = JSON.stringify({ binBuffers, exportedAt: new Date().toISOString() }, null, 2);
    const blob = new Blob([dataStr], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `bin_backup_${new Date().toISOString().split("T")[0]}.json`;
    link.click();
    message.success(`已导出 ${Object.keys(binBuffers).length} 个BIN数据`);
  } catch (error) {
    message.error("导出BIN失败: " + (error.message || "未知错误"));
  }
};

// 批量导入BIN（仅BIN数据）
const importBinBulk = () => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json";
  input.onchange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = JSON.parse(e.target.result);
        // 兼容两种格式：{ binBuffers: {...} } 或扁平 { tokenId: base64, ... }
        const binBuffers = data.binBuffers || data;
        if (!binBuffers || typeof binBuffers !== "object") {
          message.error("文件中没有BIN数据");
          return;
        }
        let count = 0;
        for (const [tokenId, base64] of Object.entries(binBuffers)) {
          if (tokenId === "exportedAt" || tokenId === "version") continue;
          if (typeof base64 !== "string") continue;
          try {
            const buffer = base64ToArrayBuffer(base64);
            await storeArrayBuffer(tokenId, buffer);
            count++;
          } catch (e) {
            console.warn(`恢复BIN数据失败 [${tokenId}]:`, e);
          }
        }
        message.success(`成功导入 ${count} 个BIN数据`);
      } catch (error) {
        message.error("文件格式错误");
      }
    };
    reader.readAsText(file);
  };
  input.click();
};

const cleanExpiredTokens = async () => {
  const targetIds = [...selectedGroupTokenIds.value];
  const count = await tokenStore.cleanExpiredTokens(targetIds);
  message.success(`已清理 ${count} 个过期Token`);
};

const disconnectAll = () => {
  const targetTokens = getTargetTokens();
  targetTokens.forEach((token) => {
    tokenStore.closeWebSocketConnection(token.id);
  });
  message.success("连接已断开");
};

const clearAllTokens = () => {
  const targetIds = [...selectedGroupTokenIds.value];
  const hasSelection = targetIds.length > 0;
  dialog.error({
    title: hasSelection ? "清除选中的Token" : "清除所有Token",
    content: hasSelection
      ? `确定要清除选中的 ${targetIds.length} 个Token吗？此操作无法恢复！`
      : "确定要清除所有Token吗？此操作无法恢复！",
    positiveText: "确定清除",
    negativeText: "取消",
    onPositiveClick: async () => {
      await tokenStore.clearAllTokens(targetIds);
      message.success(hasSelection ? "选中的Token已清除" : "所有Token已清除");
    },
  });
};

// 一键连接更新所有token信息
const updateAllTokenInfo = async () => {
  // 选中分组时只更新分组内Token，否则更新全部
  const targetTokens = getTargetTokens();
  if (targetTokens.length === 0) {
    message.warning("没有可更新的Token");
    return;
  }

  const hasSelection = selectedGroupTokenIds.value.size > 0;
  dialog.warning({
    title: hasSelection ? "更新选中的Token信息" : "更新所有Token信息",
    content:
      (hasSelection
        ? `将更新选中的 ${targetTokens.length} 个Token`
        : "此操作将逐个连接所有Token") +
      "，获取最新的角色名称和服务器信息，完成后自动断开连接。\n\n预计耗时：约3-5秒/个Token",
    positiveText: "开始更新",
    negativeText: "取消",
    onPositiveClick: async () => {
      try {
        let successCount = 0;
        let failCount = 0;
        const totalTokens = targetTokens.length;

        // 显示进度提示
        const loadingMessage = message.loading(
          `正在更新Token信息 (0/${totalTokens})`,
          {
            duration: 0,
          },
        );

        // 顺序处理每个token
        for (let i = 0; i < totalTokens; i++) {
          const token = targetTokens[i];

          // 更新进度显示
          loadingMessage.content = `正在更新Token信息 (${i + 1}/${totalTokens}): ${token.name}`;

          try {
            // 连接token获取角色信息
            await tokenStore.selectToken(token.id);

            // 等待1秒确保角色信息已获取（可根据实际情况调整）
            await new Promise((resolve) => setTimeout(resolve, 1000));

            // 断开连接
            tokenStore.closeWebSocketConnection(token.id);

            successCount++;
            message.success(`Token "${token.name}" 信息更新成功`);
          } catch (error) {
            console.error(`更新Token "${token.name}" 失败:`, error);
            failCount++;
            message.error(`Token "${token.name}" 信息更新失败`);
          }

          // 添加短暂延迟，避免服务器压力过大
          if (i < totalTokens - 1) {
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
        }

        // 关闭进度提示
        loadingMessage.destroy();

        // 显示结果
        if (failCount === 0) {
          message.success(
            `所有Token信息更新完成！成功更新 ${successCount} 个Token`,
          );
        } else {
          message.warning(
            `Token信息更新完成，成功 ${successCount} 个，失败 ${failCount} 个`,
          );
        }
      } catch (error) {
        message.error("更新过程中发生错误: " + error.message);
      }
    },
  });
};

const maskToken = (token) => {
  if (!token) return "";
  const len = token.length;
  if (len <= 8) return token;
  return token.substring(0, 4) + "***" + token.substring(len - 4);
};

// 格式化战斗力
const formatPower = (power) => {
  if (!power) return "0";
  const yi = 100000000;
  const wan = 10000;
  if (power >= yi) return (power / yi).toFixed(2) + "亿";
  if (power >= wan) return (power / wan).toFixed(2) + "万";
  return power.toString();
};

const formatTime = (timestamp) => {
  return new Date(timestamp).toLocaleString("zh-CN");
};

// ============ BIN 格式转换（来自 convertBin.mjs） ============

function extractKey(bytes) {
  return (
    (((bytes[2] >> 6) & 1) << 7) |
    (((bytes[2] >> 4) & 1) << 6) |
    (((bytes[2] >> 2) & 1) << 5) |
    ((bytes[2] & 1) << 4) |
    (((bytes[3] >> 6) & 1) << 3) |
    (((bytes[3] >> 4) & 1) << 2) |
    (((bytes[3] >> 2) & 1) << 1) |
    (bytes[3] & 1)
  );
}

function encodeKey(bytes, r) {
  bytes[2] =
    (bytes[2] & 0b10101010) |
    (((r >> 7) & 1) << 6) |
    (((r >> 6) & 1) << 4) |
    (((r >> 5) & 1) << 2) |
    ((r >> 4) & 1);
  bytes[3] =
    (bytes[3] & 0b10101010) |
    (((r >> 3) & 1) << 6) |
    (((r >> 2) & 1) << 4) |
    (((r >> 1) & 1) << 2) |
    (r & 1);
}

function xDecrypt(buf) {
  const e = new Uint8Array(buf);
  const t = extractKey(e);
  const out = new Uint8Array(e);
  for (let n = out.length; --n >= 4; ) out[n] ^= t;
  return out.subarray(4);
}

function lxEncrypt(plain) {
  const compressed = lz4.compress(plain);
  const out = new Uint8Array(compressed.length);
  out.set(compressed);
  const r = 2 + ~~(Math.random() * 248);
  for (let n = Math.min(out.length, 100); --n >= 0; ) out[n] ^= r;
  out[0] = 112; // 'p'
  out[1] = 108; // 'l'
  encodeKey(out, r);
  return out;
}

function convertBinToLx(buf) {
  const e = new Uint8Array(buf);
  // 已经是 lx 格式
  if (e.length > 4 && e[0] === 112 && e[1] === 108) return e;
  // x 格式，转换为 lx
  if (e.length > 4 && e[0] === 112 && e[1] === 120) {
    const plain = xDecrypt(e);
    return lxEncrypt(plain);
  }
  // 其他格式原样返回
  return e;
}

// 游戏版本选择弹窗: v1=原版本(public/game, 抖音H5渠道) / v2=新游戏壳(public/game2, 微信渠道) / v3=暴风引擎壳(public/game3, 微信渠道, PR#452)
function showGameVersionDialog(title, onPick) {
  const d = dialog.warning({
    title,
    // 限制宽度: 移动端上默认对话框会超出屏幕导致按钮被截断
    style: "width: min(440px, calc(100vw - 32px))",
    content: () =>
      h("div", { style: "line-height:2" }, [
        h("p", { style: "margin:0" }, "V1：原版本（抖音 H5 渠道）"),
        h(
          "p",
          { style: "margin:0" },
          "V2：新游戏壳（微信渠道，盐场/蟠桃无版本异常）",
        ),
        h(
          "p",
          { style: "margin:0" },
          "V3：暴风引擎壳（微信渠道，内置增强脚本与上号器桥接）",
        ),
      ]),
    action: () =>
      h(
        "div",
        {
          style:
            "display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap",
        },
        [
          h(
            NButton,
            {
              onClick: () => {
                d.destroy();
                onPick("v1");
              },
            },
            { default: () => "V1 · 原版本" },
          ),
          h(
            NButton,
            {
              onClick: () => {
                d.destroy();
                onPick("v2");
              },
            },
            { default: () => "V2 · 新游戏壳" },
          ),
          h(
            NButton,
            {
              type: "primary",
              onClick: () => {
                d.destroy();
                onPick("v3");
              },
            },
            { default: () => "V3 · 暴风引擎" },
          ),
        ],
      ),
  });
}

async function openSelectedGames() {
  if (selectedMultiGameTokens.value.length === 0 || isOpeningMultiGame.value) return;
  showGameVersionDialog("批量游戏 - 选择版本", (env) => launchSelectedGames(env));
}

async function launchSelectedGames(env) {
  const tokensToOpen = [...selectedMultiGameTokens.value];
  isOpeningMultiGame.value = true;
  try {
    const { launch, failures } = await prepareMultiGameLaunch({
      tokens: tokensToOpen,
      getArrayBuffer,
      localStorage: window.localStorage,
      sessionStorage: window.sessionStorage,
    });

    if (launch.sessions.length === 0) {
      message.error("所选账号均准备失败，请检查 BIN 数据后重试");
      return;
    }
    if (failures.length > 0) {
      const failedNames = failures.map((failure) => failure.name).join("、");
      message.warning(`已跳过 ${failures.length} 个账号：${failedNames}`);
    }
    await router.push(
      env === "v1"
        ? "/multi-game"
        : { path: "/multi-game", query: { env } },
    );
  } catch (error) {
    console.error("Batch game launch failed:", error);
    message.error("批量进入游戏失败，请重试");
  } finally {
    isOpeningMultiGame.value = false;
  }
}

const openGame = () => {
  if (!tokenStore.selectedToken) {
    message.warning("请先选择一个Token");
    return;
  }
  showGameVersionDialog("单个游戏 - 选择版本", (env) => prepareSingleGameLaunch(env));
};

const prepareSingleGameLaunch = async (env) => {
  const token = tokenStore.selectedToken;
  if (!token) {
    message.warning("请先选择一个Token");
    return;
  }
  // 从 IndexedDB 获取 BIN 数据(优先 id key, 兜底名字 key, 与其他登录路径一致)，同步到 localStorage
  let binData = await getArrayBuffer(token.id);
  if (!binData && token.name) binData = await getArrayBuffer(token.name);
  if (!binData) {
    message.error("未找到该Token的BIN数据");
    return;
  }
  // 转换为 lx 格式后存入 localStorage
  const converted = convertBinToLx(binData);
  const hex = Array.from(converted)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  localStorage.setItem("bin_data_" + token.id, hex);
  localStorage.setItem("current_bin_id", token.id);
  let binList = [];
  try {
    binList = JSON.parse(localStorage.getItem("bin_file_list") || "[]");
  } catch (e) {}
  if (!binList.find((i) => i.id === token.id)) {
    binList.push({
      id: token.id,
      name: token.name || "Token",
      byteLength: binData.byteLength,
      size: (binData.byteLength / 1024).toFixed(1) + " KB",
      order: binList.length,
    });
    localStorage.setItem("bin_file_list", JSON.stringify(binList));
  }
  router.push(
    env === "v1"
      ? { path: "/game", query: { bin: token.id } }
      : { path: "/game", query: { env, bin: token.id } },
  );
};

// 开始任务管理 - 直接跳转到控制台
const startTaskManagement = (token) => {
  // 选择token
  tokenStore.selectToken(token.id);
  // 直接跳转到控制台，不等待连接
  message.success(`正在进入 ${token.name} 的控制台`);
  router.push("/admin/dashboard");
};

// URL参数处理函数
const handleUrlParams = async () => {
  // 检查是否通过URL传递了token参数
  if (props.token || props.api) {
    try {
      isImporting.value = true;
      let tokenResult = null;

      if (props.api) {
        // 通过API获取token
        // 降噪
        message.info("正在从API获取token...");

        const response = await fetch(props.api, {
          method: "GET",
          headers: {
            Accept: "application/json",
          },
          mode: "cors",
        });

        if (!response.ok) {
          throw new Error(
            `API请求失败: ${response.status} ${response.statusText}`,
          );
        }

        const data = await response.json();

        if (!data.token) {
          throw new Error("API返回数据中未找到token字段");
        }

        // 使用API获取的token
        tokenResult = tokenStore.importBase64Token(
          props.name || data.name || "通过API导入的Token",
          data.token,
          {
            server: props.server || data.server,
            wsUrl: props.wsUrl,
            sourceUrl: props.api,
            importMethod: "url",
          },
        );
      } else if (props.token) {
        // 直接使用URL中的token
        // 降噪
        message.info("正在导入token...");

        tokenResult = tokenStore.importBase64Token(
          props.name || "通过URL导入的Token",
          props.token,
          {
            server: props.server,
            wsUrl: props.wsUrl,
            importMethod: "url",
          },
        );
      }

      if (tokenResult && tokenResult.success) {
        message.success(`Token "${tokenResult.tokenName}" 导入成功！`);

        // 如果auto=true，自动选择并跳转到控制台
        if (props.auto && tokenResult.token) {
          tokenStore.selectToken(tokenResult.token.id);
          message.success("正在跳转到控制台...");
          setTimeout(() => {
            router.push("/admin/dashboard");
          }, 1500);
        } else {
          // 清除URL参数，避免重复处理
          router.replace("/tokens");
        }
      } else {
        throw new Error(tokenResult?.message || "Token导入失败");
      }
    } catch (error) {
      console.error("URL参数处理失败:", error);
      message.error(`导入失败: ${error.message}`);
      // 清除URL参数
      router.replace("/tokens");
    } finally {
      isImporting.value = false;
    }
  }
};

// 监听路由参数变化
watch(() => [props.token, props.api], handleUrlParams, { immediate: false });

// 限流等待事件处理
const handleRateLimitWaiting = (data) => {
  rateLimitWaiting.value = true;
  rateLimitMessage.value = `Token刷新限流等待中，预计等待 ${data.waitSeconds} 秒（队列: ${data.queueSize}）`;
};

// ==================== 游戏崩溃日志入口 ====================
// 游戏页(public/game/crash-capture.js)把崩溃/异常写入 localStorage, 刷新后不丢;
// 这里读取展示, 方便移动端没有控制台时排查"游戏崩溃刷新/进不去"。
const CRASH_LOG_KEY = "xyzw_crash_log_v1";
// 触发红叹号的"异常类"事件 (boot/beforeunload/pagehide/reload-call 属于常规流转, 不告警)
const CRASH_ALERT_TYPES = new Set([
  "js-error",
  "promise-rejection",
  "console-error",
  "webgl-context-lost",
  "res-error",
  "boot-error",
  "session-restart",
]);
const crashEntries = ref([]);
const showCrashModal = ref(false);
const crashErrorCount = computed(
  () => crashEntries.value.filter((e) => CRASH_ALERT_TYPES.has(e.type)).length,
);
// 新日志在上
const crashEntriesDesc = computed(() => [...crashEntries.value].reverse());

const isCrashErrorType = (type) => CRASH_ALERT_TYPES.has(type);
const formatCrashTime = (t) => {
  const d = new Date(t);
  return isNaN(d) ? t : d.toLocaleString();
};
const formatCrashExtra = (extra) => {
  try {
    return Object.entries(extra)
      .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`)
      .join("  ");
  } catch {
    return String(extra);
  }
};

function refreshCrashLog() {
  try {
    const raw = JSON.parse(localStorage.getItem(CRASH_LOG_KEY) || "[]");
    crashEntries.value = Array.isArray(raw) ? raw : [];
  } catch {
    crashEntries.value = [];
  }
}

function openCrashLog() {
  refreshCrashLog();
  showCrashModal.value = true;
}

function clearCrashLog() {
  try {
    localStorage.removeItem(CRASH_LOG_KEY);
  } catch {}
  crashEntries.value = [];
}

// 生命周期
onMounted(async () => {
  tokenStore.initTokenStore();

  // 读取游戏页崩溃日志, 有异常时页面头部显示红叹号入口
  refreshCrashLog();

  // 监听限流等待事件
  $emit.on("token:refresh:waiting", handleRateLimitWaiting);

  // 处理URL参数
  await handleUrlParams();

  // 如果没有token且没有URL参数，显示导入表单
  if (!tokenStore.hasTokens && !props.token && !props.api) {
    showImportForm.value = true;
  }
});

onUnmounted(() => {
  // 移除限流等待事件监听
  $emit.off("token:refresh:waiting", handleRateLimitWaiting);
});
</script>

<style scoped lang="scss">
.token-import-page {
  min-height: 100vh;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  padding: var(--spacing-xl) 0;
}

/* 深色主题下的页面背景 */
[data-theme="dark"] .token-import-page {
  background: linear-gradient(135deg, #0f172a 0%, #1f2937 100%);
}

.container {
  max-width: 1200px;
  margin: 0 auto;
  padding: 0 var(--spacing-lg);
}

.page-header {
  text-align: center;
  margin-bottom: var(--spacing-2xl);
}

.header-content {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--spacing-md);
  color: white;
  text-shadow: 0 2px 4px rgba(0, 0, 0, 0.3);
}

.header-top {
  display: flex;
  align-items: center;
  gap: var(--spacing-md);
  position: relative;
  width: 100%;
  justify-content: center;
}

.theme-toggle {
  position: absolute;
  right: 0;
  background: rgba(255, 255, 255, 0.2);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.3);
}

/* 游戏崩溃日志红叹号入口: 挂在头部右上角, 与主题切换按钮并排 */
.crash-badge {
  position: absolute;
  right: 40px;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border: none;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.2);
  backdrop-filter: blur(10px);
  color: #fff;
  cursor: pointer;
  animation: crash-badge-pulse 1.5s ease-in-out infinite;
}

.crash-badge-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #e53e3e;
  color: #fff;
  font-weight: 700;
  font-size: 13px;
  line-height: 1;
}

.crash-badge-count {
  font-size: 12px;
  font-weight: 600;
}

@keyframes crash-badge-pulse {
  0%,
  100% {
    box-shadow: 0 0 0 0 rgba(229, 62, 62, 0.5);
  }
  50% {
    box-shadow: 0 0 0 6px rgba(229, 62, 62, 0);
  }
}

/* 崩溃日志弹窗 */
.crash-log-list {
  max-height: 60vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.crash-log-empty {
  color: #999;
  text-align: center;
  padding: 24px 0;
}

.crash-log-item {
  border: 1px solid rgba(128, 128, 128, 0.25);
  border-radius: 6px;
  padding: 8px 10px;
  font-size: 13px;
}

.crash-log-item-error {
  border-color: rgba(229, 62, 62, 0.55);
  background: rgba(229, 62, 62, 0.06);
}

.crash-log-item-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}

.crash-log-type {
  font-weight: 600;
  color: #e53e3e;
  word-break: break-all;
}

.crash-log-time {
  color: #888;
  white-space: nowrap;
}

.crash-log-msg {
  word-break: break-all;
  white-space: pre-wrap;
  color: var(--text-primary, #333);
}

.crash-log-extra {
  margin-top: 2px;
  font-size: 12px;
  color: #888;
  word-break: break-all;
}

.crash-log-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* 控制台入口: 固定在视口左上角, 跟随页面滚动始终停留在当前可见区域顶部。
   宽屏(>1200px)时与 .container 左边缘对齐, 窄屏时贴安全区。
   使用不透明实色 + 阴影, 使其成为清晰的独立浮层, 滚动到列表上方时
   不会透出/混同卡片底色, 并置于页面最顶层。 */
.console-entry-btn {
  position: fixed;
  left: max(
    calc(var(--spacing-lg) + env(safe-area-inset-left, 0px)),
    calc((100vw - 1200px) / 2 + var(--spacing-lg))
  );
  top: calc(var(--spacing-lg) + env(safe-area-inset-top, 0px));
  transform: none;
  z-index: var(--z-fixed);
  color: #ffffff;
  background: var(--primary-color, #667eea);
  border: 2px solid #ffffff;
  box-shadow: 0 4px 14px rgba(102, 126, 234, 0.42);
  border-radius: var(--border-radius-medium, 8px);
  padding: 6px 14px;
  font-size: 15px;
  font-weight: 600;
  white-space: nowrap;
}

.console-entry-btn:hover {
  background: var(--primary-color-hover, #5a67d8) !important;
  color: #ffffff !important;
  box-shadow: 0 6px 18px rgba(102, 126, 234, 0.5);
}

/* 控制台导航抽屉: 与 DefaultLayout 保持一致 */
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

.brand-logo {
  width: 64px;
  height: 64px;
  border-radius: var(--border-radius-medium);
  filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.2));
}

.header-content h1 {
  font-size: var(--font-size-3xl);
  font-weight: var(--font-weight-bold);
  margin: 0;
  color: #ffffff;
  text-shadow: 0 2px 8px rgba(0, 0, 0, 0.5);
}

.header-content p {
  font-size: var(--font-size-lg);
  margin: 0;
  color: rgba(255, 255, 255, 0.95);
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
}

.import-section {
  margin-bottom: var(--spacing-2xl);
}

.import-card {
  background: var(--bg-primary);
  border-radius: var(--border-radius-xl);
  padding: var(--spacing-2xl);
  box-shadow: var(--shadow-large);
  max-width: 600px;
  margin: 0 auto;
}

.card-header {
  text-align: center;
  margin-bottom: var(--spacing-xl);

  h2 {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--spacing-sm);
    color: var(--text-primary);
    font-size: var(--font-size-xl);
    margin-bottom: var(--spacing-sm);
  }

  p {
    color: var(--text-secondary);
    margin: 0 0 var(--spacing-md) 0;
  }

  .subtitle {
    font-size: var(--font-size-md);
    color: var(--text-tertiary);
    margin: 0;
    font-weight: var(--font-weight-normal);
  }

  .import-method-tabs {
    margin-top: var(--spacing-md);
    display: flex;
    justify-content: center;
  }
}

.form-tips {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-xs);
}

.form-tip {
  color: var(--text-tertiary);
  font-size: var(--font-size-sm);
}

.cors-tip {
  color: var(--warning-color);
  font-weight: var(--font-weight-medium);
}

.connection-actions {
  display: flex;
  gap: var(--spacing-xs);
  align-items: center;
}

/* 深色主题强制覆盖（与全局 data-theme 保持一致） */
[data-theme="dark"] .n-form-item-label,
[data-theme="dark"] .n-form-item-label__text {
  color: #ffffff !important;
}

[data-theme="dark"] .n-input__input,
[data-theme="dark"] .n-input__textarea {
  color: #ffffff !important;
  background-color: rgba(255, 255, 255, 0.1) !important;
}

[data-theme="dark"] .n-input__placeholder {
  color: rgba(255, 255, 255, 0.5) !important;
}

[data-theme="dark"] .n-card {
  background-color: rgba(255, 255, 255, 0.1) !important;
  color: #ffffff !important;
}

[data-theme="dark"] .import-card {
  background: rgba(45, 55, 72, 0.9) !important;
  color: #ffffff !important;
}

[data-theme="dark"] .import-card h2 {
  color: #ffffff !important;
}

[data-theme="dark"] .import-card .subtitle {
  color: rgba(255, 255, 255, 0.7) !important;
}

[data-theme="dark"] .n-collapse-item__header {
  color: #ffffff !important;
}

[data-theme="dark"] .n-collapse-item__content-wrapper {
  background-color: transparent !important;
}

[data-theme="dark"] .n-radio-button {
  color: #ffffff !important;
}

[data-theme="dark"] .n-radio-button--checked {
  background-color: rgba(16, 185, 129, 0.8) !important;
  color: #ffffff !important;
}

[data-theme="dark"] .form-tip {
  color: rgba(255, 255, 255, 0.6) !important;
}

.optional-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--spacing-md);
}

.form-actions {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-md);
  margin-top: var(--spacing-xl);
}

.tokens-section {
  background: var(--bg-primary);
  border-radius: var(--border-radius-xl);
  padding: var(--spacing-xl);
  box-shadow: var(--shadow-medium);
  display: flex;
  flex-direction: column;
}

/* 深色主题下的列表区域背景 */
[data-theme="dark"] .tokens-section {
  background: rgba(45, 55, 72, 0.9);
  color: #ffffff;
}

/* 深色主题下的固定头部 */
[data-theme="dark"] .section-header {
  background: rgba(45, 55, 72, 0.9);
  border-bottom-color: rgba(255, 255, 255, 0.1);
}

.section-header {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-sm);
  /* 列表头部(标题/工具栏/分组) 不吸顶, 随页面正常滚走;
     仅左上角的「控制台入口」按钮保持 fixed 跟随滚动 */
  background: var(--bg-primary);
  margin: calc(-1 * var(--spacing-xl)) calc(-1 * var(--spacing-xl)) var(--spacing-md);
  padding: var(--spacing-lg) var(--spacing-xl);
  border-bottom: 1px solid var(--border-light);

  h2 {
    color: var(--text-primary);
    font-size: var(--font-size-xl);
    margin: 0;
    white-space: nowrap;
  }
}

.header-row-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-md);
  flex-wrap: wrap;
}

.header-row-sub {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-sm);
  flex-wrap: wrap;
  /* 抵消 section-header 水平内边距, 让视图切换/排序贴近卡片左右边缘; 保留少量内边距避免顶死 */
  width: calc(100% + 2 * var(--spacing-xl));
  margin-left: calc(-1 * var(--spacing-xl));
  margin-right: calc(-1 * var(--spacing-xl));
  padding-left: var(--spacing-md);
  padding-right: var(--spacing-md);
}

/* 视图切换居左, 排序等靠右 */
.sub-sort-group {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
  flex-wrap: wrap;
  /* auto 外边距: 即使换行也保持贴右 */
  margin-left: auto;
}

/* 添加账号 + 批量操作 行 */
.header-row-import {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
  flex-wrap: wrap;
}

.sub-divider {
  width: 1px;
  height: 20px;
  background: var(--border-light, #e4e7ec);
  margin: 0 2px;
}

.sub-label {
  font-size: 13px;
  color: var(--text-secondary, #667085);
  white-space: nowrap;
}

/* 脚本控制弹窗: 每行 = 名称+说明 | 开关 */
.script-settings {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.script-setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-md, 12px);
  padding: 8px 0;
  border-bottom: 1px solid var(--border-light, #e4e7ec);
}

.script-setting-row:last-child {
  border-bottom: none;
}

.script-setting-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.script-setting-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary, #1d2939);
}

.script-setting-desc {
  font-size: 12px;
  color: var(--text-secondary, #667085);
}

.script-settings-tip {
  margin: 12px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-secondary, #667085);
}

.header-actions {
  display: flex;
  gap: var(--spacing-sm);
  max-width: 100%;
  flex-wrap: wrap;
  -webkit-overflow-scrolling: touch;
  align-items: center;
}

/* 当前选中账号提示 */
.selected-token-tag {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex-shrink: 0;
}

.multi-game-token-checkbox {
  display: inline-flex;
  align-items: center;
  cursor: default;
}

/* 分组选择工具条 */
.group-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 2px 0;
}

.group-toolbar-label {
  font-size: 12px;
  color: var(--text-secondary, #667085);
  white-space: nowrap;
}

.group-only-filter {
  margin-left: 4px;
  font-size: 12px;
}

.group-chip {
  border: 1px solid;
  border-radius: 999px;
  padding: 2px 10px;
  background: #fff;
  font-size: 12px;
  cursor: pointer;
  line-height: 1.4;
  transition: background-color 0.2s, color 0.2s;
  touch-action: manipulation;
}

.group-chip.selected {
  font-weight: 600;
}

.group-selected-count {
  font-size: 12px;
  color: var(--text-secondary, #667085);
  white-space: nowrap;
  margin-left: 4px;
}

.tokens-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(350px, 1fr));
  gap: var(--spacing-lg);
  overflow-y: auto;
  padding-right: var(--spacing-sm);
  scrollbar-width: thin;
  scrollbar-color: var(--border-medium) var(--bg-tertiary);
  flex: 1;

  &::-webkit-scrollbar {
    width: 6px;
  }

  &::-webkit-scrollbar-track {
    background: var(--bg-tertiary);
    border-radius: 3px;
  }

  &::-webkit-scrollbar-thumb {
    background: var(--border-medium);
    border-radius: 3px;
  }

  &::-webkit-scrollbar-thumb:hover {
    background: var(--border-dark);
  }
}

.token-card {
  border: 2px solid var(--border-light);
  border-radius: var(--border-radius-large);
  padding: var(--spacing-lg);
  cursor: pointer;
  transition: all var(--transition-normal);

  &:hover {
    box-shadow: var(--shadow-medium);
    transform: translateY(-2px);
  }

  &.active {
    border-color: var(--primary-color);
    box-shadow: 0 0 0 4px rgba(102, 126, 234, 0.1);
  }

  &.connected {
    border-left: 4px solid var(--success-color);
  }
}

.tokens-list {
  overflow-y: auto;
  padding-right: var(--spacing-sm);
  scrollbar-width: thin;
  scrollbar-color: var(--border-medium) var(--bg-tertiary);
  flex: 1;

  :deep(.n-card.active) {
    border: 2px solid var(--primary-color);
    background: rgba(102, 126, 234, 0.08);
  }

  &::-webkit-scrollbar {
    width: 6px;
  }

  &::-webkit-scrollbar-track {
    background: var(--bg-tertiary);
    border-radius: 3px;
  }

  &::-webkit-scrollbar-thumb {
    background: var(--border-medium);
    border-radius: 3px;
  }

  &::-webkit-scrollbar-thumb:hover {
    background: var(--border-dark);
  }
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: var(--spacing-md);
}

.token-info {
  flex: 1;
}

.token-name {
  font-size: var(--font-size-md);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  margin: 0 0 var(--spacing-xs) 0;
}

.token-meta {
  display: flex;
  gap: var(--spacing-sm);
  flex-wrap: wrap;
}

.meta-item {
  background: var(--bg-tertiary);
  color: var(--text-secondary);
  font-size: var(--font-size-xs);
  padding: var(--spacing-xs) var(--spacing-sm);
  border-radius: var(--border-radius-small);
}

.card-body {
  margin-bottom: var(--spacing-md);
}

.token-display {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
  margin-bottom: var(--spacing-md);
  padding: var(--spacing-sm);
  background: var(--bg-tertiary);
  border-radius: var(--border-radius-medium);
}

.token-label {
  color: var(--text-secondary);
  font-size: var(--font-size-sm);
  font-weight: var(--font-weight-medium);
}

.token-value {
  font-family: monospace;
  font-size: var(--font-size-sm);
  color: var(--text-primary);
  flex: 1;
}

.connection-status {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: var(--spacing-md);
}

.status-indicator {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
}

.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--text-tertiary);

  &.connected {
    background: var(--success-color);
  }

  &.connecting {
    background: var(--warning-color);
  }

  &.error {
    background: var(--error-color);
  }
}

.status-text {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
}

.token-remark {
  margin: var(--spacing-sm) 0;
  padding: var(--spacing-sm);
  background: var(--bg-tertiary);
  border-radius: var(--border-radius-small);
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  cursor: pointer;
  transition: all var(--transition-fast);
  display: flex;
  align-items: flex-start;
  gap: var(--spacing-xs);

  &:hover {
    background: var(--bg-secondary);
  }
}

.token-remark-edit {
  cursor: default;
  background: var(--bg-primary);
  border: 1px solid var(--border-medium);

  &:hover {
    background: var(--bg-primary);
  }
}

.remark-label {
  font-weight: var(--font-weight-medium);
  margin-right: var(--spacing-xs);
  color: var(--text-primary);
  flex-shrink: 0;
}

.remark-value {
  font-style: italic;
  flex: 1;
}

.token-timestamps {
  display: flex;
  justify-content: space-between;
  gap: var(--spacing-sm);
}

.timestamp-item {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-xs);
}

.timestamp-label {
  font-size: var(--font-size-xs);
  color: var(--text-tertiary);
}

.timestamp-value {
  font-size: var(--font-size-xs);
  color: var(--text-secondary);
}

.card-footer {
  border-top: 1px solid var(--border-light);
  padding-top: var(--spacing-md);
}

/* 连接状态指示器样式 */
.connection-indicator {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-left: var(--spacing-xs);
  position: relative;

  &.connected {
    background-color: #10b981;
    /* 绿色 - 已连接 */
    animation: pulse-green 2s infinite;
  }

  &.connecting {
    background-color: #f59e0b;
    /* 黄色 - 连接中 */
    animation: pulse-yellow 1s infinite;
  }

  &.disconnected {
    background-color: #6b7280;
    /* 灰色 - 已断开 */
  }

  &.error {
    background-color: #ef4444;
    /* 红色 - 连接错误 */
    animation: pulse-red 1s infinite;
  }
}

.connection-status {
  font-size: var(--font-size-xs);
  font-weight: 500;
  padding: 2px 6px;
  border-radius: 4px;

  &.connected {
    color: #10b981;
    background-color: rgba(16, 185, 129, 0.1);
  }

  &.connecting {
    color: #f59e0b;
    background-color: rgba(245, 158, 11, 0.1);
  }

  &.disconnected {
    color: #6b7280;
    background-color: rgba(107, 114, 128, 0.1);
  }

  &.error {
    color: #ef4444;
    background-color: rgba(239, 68, 68, 0.1);
  }
}

@keyframes pulse-green {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.5;
  }
}

@keyframes pulse-yellow {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.3;
  }
}

@keyframes pulse-red {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.6;
  }
}

.empty-state {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 400px;
  background: var(--bg-primary);
  border-radius: var(--border-radius-xl);
  box-shadow: var(--shadow-medium);
}

.modal-actions {
  display: flex;
  gap: var(--spacing-md);
  justify-content: flex-end;
}

@media (max-width: 768px) {
  .container {
    padding: 0 var(--spacing-md);
  }

  .tokens-grid {
    grid-template-columns: 1fr;
  }

  .optional-fields {
    grid-template-columns: 1fr;
  }

  .section-header {
    padding: var(--spacing-md);
    margin: calc(-1 * var(--spacing-md)) calc(-1 * var(--spacing-md)) var(--spacing-sm);
  }

  .header-row-top {
    flex-direction: column;
    align-items: stretch;
    gap: var(--spacing-sm);

    h2 {
      font-size: var(--font-size-lg);
      text-align: center;
    }
  }

  /* 移动端操作按钮：等宽铺满一行，保证触控面积 */
  .header-actions {
    gap: 8px;
    width: 100%;
  }

  .selected-token-tag {
    width: 100%;
    max-width: none;
    text-align: center;
  }

  .header-actions :deep(.n-button) {
    flex: 1 1 auto;
    min-height: 38px;
    padding: 0 8px;
    font-size: 13px;
    margin: 0;
  }

  .header-row-sub {
    width: calc(100% + 2 * var(--spacing-md));
    margin-left: calc(-1 * var(--spacing-md));
    margin-right: calc(-1 * var(--spacing-md));
  }

  .header-row-import :deep(.n-button) {
    flex: 1 1 auto;
    min-height: 38px;
    font-size: 13px;
  }

  .header-row-sub :deep(.n-button) {
    min-height: 34px;
  }

  .sub-divider {
    display: none;
  }

  /* 移动端分组chip保持紧凑，兼顾触控 */
  .group-toolbar {
    gap: 6px;
  }

  .group-chip {
    padding: 5px 12px;
    font-size: 12px;
  }

  .token-timestamps {
    flex-direction: column;
  }

  .storage-info {
    flex-direction: column;
    gap: var(--spacing-sm);
  }
}

/* 存储信息样式 */
.storage-info {
  margin-top: var(--spacing-md);
  padding-top: var(--spacing-md);
  border-top: 1px solid var(--border-light);
}

.storage-item {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
  margin-bottom: var(--spacing-sm);
}

.storage-label {
  font-size: var(--font-size-sm);
  color: var(--text-secondary);
  font-weight: var(--font-weight-medium);
  min-width: 70px;
}

.storage-upgrade {
  margin-top: var(--spacing-xs);
}

:global([data-theme="dark"] .token-import-modal .arco-modal) {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%) !important;
}

[data-theme="dark"] .token-card {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
}
</style>
