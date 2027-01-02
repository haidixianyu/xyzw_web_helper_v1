<template>
  <div class="batch-daily-tasks">
    <div class="main-layout">
      <!-- Left Column -->
      <div class="left-column">
        <!-- Header -->
        <div
          class="page-header"
          style="
            display: flex;
            justify-content: space-between;
            align-items: center;
            flex-wrap: wrap;
            gap: 12px;
          "
        >
          <div class="header-left-group" style="display: flex; align-items: center; gap: 16px">
            <h2>批量日常任务</h2>
            <div
              class="header-status-box"
              style="
                display: flex;
                align-items: center;
                gap: 12px;
                padding: 8px 12px;
                background-color: #f8f9fa;
                border-radius: 8px;
                border: 1px solid #e9ecef;
              "
            >
              <div style="font-size: 14px; color: #495057">
                共 {{ scheduledTasks.length }} 个定时任务
              </div>
              <div
                v-if="shortestCountdownTask"
                style="font-size: 14px; font-weight: 500; color: #1677ff"
              >
                即将执行：{{ shortestCountdownTask.task.name }} ({{
                  shortestCountdownTask.countdown.formatted
                }})
              </div>
              <div v-else style="font-size: 14px; color: #6c757d">
                暂无定时任务
              </div>
              <div class="header-status-actions" style="display: flex; gap: 8px">
                <n-button type="primary" size="small" @click="openTaskModal">
                  新增定时任务
                </n-button>
                <n-button size="small" @click="showTasksModal = true">
                  查看定时任务
                </n-button>
                <n-button size="small" @click="exportConfig">
                  导出配置
                </n-button>
                <n-upload
                  :show-file-list="false"
                  accept=".json"
                  :custom-request="importConfig"
                >
                  <n-button size="small">导入配置</n-button>
                </n-upload>
              </div>
            </div>
          </div>
          <div
            class="header-actions-box"
            style="
              display: flex;
              align-items: center;
              gap: 12px;
              padding: 8px 12px;
              background-color: #f8f9fa;
              border-radius: 8px;
              border: 1px solid #e9ecef;
            "
          >
            <n-button
              type="primary"
              @click="startBatch"
              :disabled="isRunning || selectedTokens.length === 0"
              size="medium"
            >
              {{ isRunning ? "执行中..." : "开始执行" }}
            </n-button>
            <n-button
              @click="stopBatch"
              :disabled="!isRunning"
              type="error"
              size="medium"
            >
              停止
            </n-button>
            <n-button
              @click="openTemplateManagerModal"
              type="info"
              size="medium"
            >
              任务模板
            </n-button>
            <n-button @click="openBatchSettings" type="default" size="medium">
              <template #icon>
                <n-icon>
                  <Settings />
                </n-icon>
              </template>
              设置
            </n-button>
          </div>
        </div>

        <!-- Token Selection -->
        <n-card class="token-list-card" style="padding: 8px 12px;">
          <template #header>
            <div style="display: flex; flex-direction: column; gap: 8px; width: 100%;">
              <div style="display: flex; align-items: center; gap: 2px;">
                <span>账号列表</span>
                <n-tooltip placement="bottom">
                  <template #trigger>
                    <n-button
                      size="small"
                      quaternary
                      circle
                      @click="isAccountListCollapsed = !isAccountListCollapsed"
                    >
                      <n-icon :size="20">
                        <ChevronUp v-if="!isAccountListCollapsed" />
                        <ChevronDown v-else />
                      </n-icon>
                    </n-button>
                  </template>
                  {{ isAccountListCollapsed ? `展开全部 (${sortedTokens.length})` : '收起（仅显示已选）' }}
                </n-tooltip>
                <n-tag
                  size="medium"
                  :type="currentWeekType === '黑市周' ? 'warning' : 'info'"
                  round
                  style="margin-left: 6px; font-size: 16px; font-weight: bold;"
                >
                  {{ currentWeekType }}
                </n-tag>
              </div>
              <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                <n-tooltip placement="bottom" style="display: inline-flex;">
                  <template #trigger>
                    <n-button
                      size="small"
                      type="success"
                      ghost
                      :loading="towerOverviewLoading"
                      :disabled="towerOverviewLoading || isRunning || selectedTokens.length === 0"
                      @click="fetchTowerOverview"
                    >
                      闯关信息
                      <template #icon v-if="towerOverviewLoading">
                        <n-icon style="margin-left: 4px;">
                          <Refresh />
                        </n-icon>
                      </template>
                    </n-button>
                  </template>
                  查询换皮闯关进度，标签格式：已通关数/8
                </n-tooltip>
                <n-button
                  size="small"
                  type="primary"
                  ghost
                  :loading="isRefreshingPower"
                  :disabled="isRefreshingPower || isRunning || selectedTokens.length === 0"
                  @click="refreshTokenPower"
                >
                  战力信息
                  <template #icon v-if="isRefreshingPower">
                    <n-icon style="margin-left: 4px;">
                      <Refresh />
                    </n-icon>
                  </template>
                </n-button>
                <n-button
                  size="small"
                  type="info"
                  ghost
                  :loading="shidianInfoLoading"
                  :disabled="shidianInfoLoading || isRunning || selectedTokens.length === 0"
                  @click="fetchShidianOverview"
                >
                  十殿信息
                  <template #icon v-if="shidianInfoLoading">
                    <n-icon style="margin-left: 4px;">
                      <Refresh />
                    </n-icon>
                  </template>
                </n-button>
                <n-button
                  size="small"
                  type="default"
                  ghost
                  :loading="consumptionInfoLoading"
                  :disabled="consumptionInfoLoading || isRunning || selectedTokens.length === 0"
                  @click="fetchConsumptionInfo"
                >
                  消耗信息
                  <template #icon v-if="consumptionInfoLoading">
                    <n-icon style="margin-left: 4px;">
                      <Refresh />
                    </n-icon>
                  </template>
                </n-button>
                <n-button
                  size="small"
                  type="info"
                  ghost
                  :loading="fishResourceLoading"
                  :disabled="fishResourceLoading || isRunning || selectedTokens.length === 0"
                  @click="fetchFishResource"
                >
                  金鱼资源
                  <template #icon v-if="fishResourceLoading">
                    <n-icon style="margin-left: 4px;">
                      <Refresh />
                    </n-icon>
                  </template>
                </n-button>
                <n-button
                  v-if="false"
                  size="small"
                  type="warning"
                  ghost
                  :loading="fishProgressLoading"
                  :disabled="fishProgressLoading || isRunning || selectedTokens.length === 0"
                  @click="fetchFishProgress"
                >
                  拿鱼进度
                  <template #icon v-if="fishProgressLoading">
                    <n-icon style="margin-left: 4px;">
                      <Refresh />
                    </n-icon>
                  </template>
                </n-button>
                <n-button
                  v-if="false"
                  size="small"
                  type="info"
                  ghost
                  :loading="apexScheduleInfoLoading"
                  :disabled="apexScheduleInfoLoading || isRunning || selectedTokens.length === 0"
                  @click="fetchApexScheduleInfo"
                >
                  场次信息
                  <template #icon v-if="apexScheduleInfoLoading">
                    <n-icon style="margin-left: 4px;">
                      <Refresh />
                    </n-icon>
                  </template>
                </n-button>
                <n-button
                  size="small"
                  type="success"
                  ghost
                  :loading="starInfoLoading"
                  :disabled="starInfoLoading || isRunning || selectedTokens.length === 0"
                  @click="fetchStarInfo"
                >
                  星级信息
                  <template #icon v-if="starInfoLoading">
                    <n-icon style="margin-left: 4px;">
                      <Refresh />
                    </n-icon>
                  </template>
                </n-button>
                <n-button
                  size="small"
                  type="info"
                  ghost
                  :loading="arenaInfoLoading"
                  :disabled="arenaInfoLoading || isRunning || selectedTokens.length === 0"
                  @click="fetchArenaInfo"
                >
                  竞技场信息
                  <template #icon v-if="arenaInfoLoading">
                    <n-icon style="margin-left: 4px;">
                      <Refresh />
                    </n-icon>
                  </template>
                </n-button>
                <n-button
                  v-if="false"
                  size="small"
                  type="warning"
                  ghost
                  :loading="fullInfoLoading"
                  :disabled="fullInfoLoading || isRunning || selectedTokens.length === 0"
                  @click="fetchFullInfo"
                >
                  原始数据
                  <template #icon v-if="fullInfoLoading">
                    <n-icon style="margin-left: 4px;">
                      <Refresh />
                    </n-icon>
                  </template>
                </n-button>
              </div>
            </div>
          </template>
          <div v-if="!isAccountListCollapsed" style="margin-bottom: 16px">
            <!-- 分组管理和选择 -->
            <n-space vertical style="width: 100%">
              <!-- 分组选择部分 -->
              <div
                v-if="tokenGroups.length > 0"
                class="group-selection-section"
              >
                <div
                  style="
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 12px;
                  "
                >
                  <label style="font-weight: 500; color: #333">分组选择</label>
                  <n-button
                    size="small"
                    type="error"
                    text
                    @click="clearAllGroupSelection"
                  >
                    一键清除所有分组选择
                  </n-button>
                </div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap">
                  <div
                    v-for="group in tokenGroups"
                    :key="group.id"
                    draggable="true"
                    @click="toggleGroupSelection(group.id)"
                    @dragstart="onGroupDragStart(group, $event)"
                    @dragover="onGroupDragOver(group, $event)"
                    @drop.prevent="onGroupDrop(group)"
                    @dragend="onGroupDragEnd"
                    :style="{
                      padding: '8px 12px',
                      borderRadius: '6px',
                      cursor: 'grab',
                      backgroundColor: isGroupSelected(group.id)
                        ? group.color
                        : 'transparent',
                      border: `2px solid ${group.color}`,
                      color: isGroupSelected(group.id) ? 'white' : group.color,
                      fontWeight: isGroupSelected(group.id) ? '600' : '400',
                      transition: 'all 0.3s ease',
                      userSelect: 'none',
                      opacity: draggingGroupId === group.id ? 0.4 : 1,
                      boxShadow:
                        dragOverGroupId === group.id
                          ? '0 0 0 2px rgba(64, 128, 255, 0.6)'
                          : 'none',
                    }"
                  >
                    {{ group.name }} ({{
                      getValidGroupTokenIds(group.id).length
                    }})
                  </div>
                </div>
              </div>

              <!-- 分组管理按钮 -->
              <div
                style="
                  display: flex;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <n-space align="center" :size="8">
                  <n-button
                    type="info"
                    size="small"
                    @click="showGroupManageModal = true"
                  >
                    管理分组
                  </n-button>
                  <n-button size="small" @click="exportGroups">
                    导出分组
                  </n-button>
                  <n-button size="small" @click="importGroups">
                    导入分组
                  </n-button>
                </n-space>
                <span
                  v-if="selectedGroups.length > 0"
                  style="font-size: 12px; color: #86909c"
                >
                  已选择 {{ selectedGroups.length }} 个分组，包含
                  {{ selectedTokens.length }} 个账号
                </span>
              </div>
            </n-space>
          </div>

          <!-- 排序按钮组 -->
          <div v-if="!isAccountListCollapsed" class="sort-buttons" style="margin-bottom: 12px">
            <n-space align="center">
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
                  :type="
                    sortConfig.field === 'lastUsed' ? 'primary' : 'default'
                  "
                >
                  最后使用 {{ getSortIcon("lastUsed") }}
                </n-button>
                <n-button
                  @click="toggleSort('power')"
                  :type="sortConfig.field === 'power' ? 'primary' : 'default'"
                >
                  战力 {{ getSortIcon("power") }}
                </n-button>
                <n-button
                  @click="toggleSort('group')"
                  :type="sortConfig.field === 'group' ? 'primary' : 'default'"
                >
                  分组 {{ getSortIcon("group") }}
                </n-button>
              </n-button-group>
            </n-space>
          </div>

          <!-- 收起时：只显示账号名称和状态，每行最多3个 -->
          <div
            v-if="isAccountListCollapsed"
            style="padding: 8px 0; display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px 12px; color: var(--text-secondary, #555); font-size: 14px;"
          >
            <span v-if="displayedTokens.length === 0" style="color: #999; grid-column: 1 / -1;">未选择账号</span>
            <span
              v-else
              v-for="t in displayedTokens"
              :key="t.id"
              style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;"
            >{{ t.name }}({{ getStatusText(t.id) }})</span>
          </div>

          <n-space v-if="!isAccountListCollapsed" vertical>
            <n-space align="center" :size="16">
              <n-checkbox
                :checked="isAllSelected"
                :indeterminate="isIndeterminate"
                @update:checked="handleSelectAll"
              >
                全选
              </n-checkbox>
              <n-checkbox v-model:checked="showOnlySelectedGroupTokens">
                只看已选分组
              </n-checkbox>
            </n-space>
            <n-checkbox-group v-model:value="selectedTokens">
              <n-grid
                :x-gap="12"
                :y-gap="8"
                :cols="effectiveTokenListColumns"
              >
                <n-grid-item v-for="token in displayedTokens" :key="token.id">
                  <div class="token-row">
                    <n-checkbox
                      :value="token.id"
                      class="token-checkbox"
                    >
                      <span
                        :class="{
                          'shidian-low-name': isShidianLow(token.id),
                        }"
                        :title="
                          isShidianLow(token.id)
                            ? `本周十殿仅打到 ${shidianOverview[token.id]} 层（低于8层）`
                            : ''
                        "
                        >{{ token.name }}</span
                      >
                    </n-checkbox>
                    <div v-if="!isAccountListCollapsed" class="token-tags">
                      <n-tag
                        v-if="token.power != null"
                        size="small"
                        type="info"
                        :title="`战力原始值: ${token.power}`"
                      >
                        {{ formatPower(token.power) }}
                      </n-tag>
                      <n-tag
                        size="small"
                        :type="getStatusType(token.id)"
                      >
                        {{ getStatusText(token.id) }}
                      </n-tag>
                      <!-- 换皮闯关：已通关层数/8 -->
                      <n-tag
                        v-if="towerOverview[token.id]"
                        size="small"
                        :type="towerOverview[token.id].level >= 8 ? 'success' : 'default'"
                        :bordered="towerOverview[token.id].level >= 8"
                        :title="`换皮闯关今日已通关 ${towerOverview[token.id].level}/8 层`"
                      >
                        {{ towerOverview[token.id].level }}/8
                      </n-tag>
                      <!-- 显示token所属的分组 -->
                      <n-tag
                        v-for="group in tokenStore.getTokenGroups(token.id)"
                        :key="group.id"
                        size="small"
                        :color="{ color: group.color, textColor: 'white' }"
                        style="font-size: 11px"
                      >
                        {{ group.name }}
                      </n-tag>
                    </div>
                    <n-button
                      v-if="!isAccountListCollapsed"
                      size="tiny"
                      circle
                      class="token-settings-btn"
                      @click.stop="openSettings(token)"
                    >
                      <template #icon>
                        <n-icon>
                          <Settings />
                        </n-icon>
                      </template>
                    </n-button>
                  </div>
                </n-grid-item>
              </n-grid>
            </n-checkbox-group>
          </n-space>
        </n-card>

        <!-- Batch Functions -->
        <n-card title="批量功能列表" style="margin-top: 16px">
          <n-alert
            v-if="dailyReminder"
            type="warning"
            title="今日重要提示"
            style="margin-bottom: 12px"
            :show-icon="true"
          >
            {{ dailyReminder }}
          </n-alert>
          <n-tabs type="line" animated>
            <n-tab-pane name="quickDaily" tab="每日">
              <n-space vertical>
                <!-- 常规 -->
                <n-space size="small" align="center" wrap>
                  <span class="batch-group-label">常规</span>
                  <n-button
                    size="small"
                    @click="openHangUpModal('claim')"
                    :disabled="isRunning || selectedTokens.length === 0"
                  >
                    领取挂机
                  </n-button>
                  <n-button
                    size="small"
                    @click="openHangUpModal('add')"
                    :disabled="isRunning || selectedTokens.length === 0"
                  >
                    一键加钟
                  </n-button>
                  <n-button
                    size="small"
                    @click="resetBottles"
                    :disabled="isRunning || selectedTokens.length === 0"
                  >
                    重置罐子
                  </n-button>
                  <n-button
                    size="small"
                    @click="batchLegacyClaim"
                    :disabled="isRunning || selectedTokens.length === 0"
                  >
                    功法券领取
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="showCdkModal = true"
                  >
                    兑换码
                  </n-button>
                </n-space>

                <!-- 闯关与临时玩法 -->
                <n-space size="small" align="center" wrap>
                  <span class="batch-group-label">闯关·临时</span>
                  <n-button
                    size="small"
                    @click="skinChallenge"
                    :disabled="isRunning || selectedTokens.length === 0"
                  >
                    换皮闯关
                  </n-button>
                  <n-button
                    size="small"
                    @click="claimSkinChallengeRewards"
                    :disabled="isRunning || selectedTokens.length === 0"
                  >
                    领取闯关奖励
                  </n-button>
                  <n-popselect
                    :value="campChallengeMode"
                    :options="campChallengeModeOptions"
                    trigger="click"
                    @update:value="onCampChallengeModeChange"
                  >
                    <n-button
                      size="small"
                      :disabled="isRunning || selectedTokens.length === 0"
                    >
                      营地挑战({{ campChallengeModeLabel }})
                    </n-button>
                  </n-popselect>
                  <n-button
                    size="small"
                    @click="batchPkRoomAppoint"
                    :disabled="isRunning || selectedTokens.length === 0"
                  >
                    比赛预约
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="openTiangongCheerModal"
                  >
                    天宫助威
                  </n-button>
                </n-space>

                <!-- 竞猜与十殿 -->
                <n-space size="small" align="center" wrap>
                  <span class="batch-group-label">竞猜·十殿</span>
                  <n-popselect
                    :value="footballPick"
                    :options="footballPickOptions"
                    trigger="click"
                    @update:value="onFootballPickChange"
                  >
                    <n-button
                      size="small"
                      :disabled="isRunning || selectedTokens.length === 0"
                    >
                      一键竞猜({{ footballPickLabel }})
                    </n-button>
                  </n-popselect>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchApexGuess(apexScheduleId)"
                  >
                    逐鹿盐山竞猜
                  </n-button>
                  <n-input-number
                    v-model:value="apexScheduleId"
                    size="small"
                    :min="0"
                    :max="999"
                    :step="1"
                    class="batch-count-input"
                  />
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchApexClaimRewards(apexScheduleId)"
                  >
                    逐鹿领奖
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="showApexVoteModal = true"
                  >
                    逐鹿助威
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchShidianReward"
                  >
                    十殿转盘
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="showCharmBuyModal = true"
                  >
                    十殿买符
                  </n-button>
                </n-space>

                <!-- 凤仪江东 -->
                <n-space size="small" align="center" wrap>
                  <span class="batch-group-label">凤仪江东</span>
                  <n-tooltip placement="top" style="max-width: 340px;">
                    <template #trigger>
                      <n-button
                        size="small"
                        type="primary"
                        :disabled="isRunning || selectedTokens.length === 0"
                        @click="batchFengyiAll"
                      >
                        一键完成
                      </n-button>
                    </template>
                    依次执行：① 签到 ② 10连抽 ③ 每日任务 ④ 本期任务 ⑤ 战令通行证 ⑥ 抽奖达标
                    ⑦ 再次 10连抽 ⑧ 再次 每日任务 ⑨ 再次 本期任务 ⑩ 再次 战令通行证 ⑪ 再次 抽奖达标。
                    第二轮会重新读取活动状态（第一轮抽奖会改变抽奖次数任务与累计档位）。
                    「一键完成」单账号当日抽奖上限 10 抽（单独点「抽奖」不受此限制）：
                    第一轮已抽满时第二轮十连会直接跳过，再次点击一键完成也不再抽。
                  </n-tooltip>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchFengyiSign"
                  >
                    签到
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="openFengyiLotteryModal"
                  >
                    抽奖
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchFengyiLotteryCumulative"
                  >
                    抽奖达标
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchFengyiDailyTasks"
                  >
                    每日任务
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchFengyiPeriodTasks"
                  >
                    本期任务
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchFengyiPassRewards"
                  >
                    通行证奖励
                  </n-button>
                </n-space>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="quickMon" tab="周一">
              <n-space>
                <n-button
                  size="small"
                  @click="batchStudy"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键答题
                </n-button>
                <n-button
                  size="small"
                  @click="legion_storebuygoods"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  四圣碎片
                </n-button>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="quickTue" tab="周二">
              <n-space>
                <n-button
                  size="small"
                  @click="batchStudy"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键答题
                </n-button>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="quickWed" tab="周三">
              <n-space>
                <n-button
                  size="small"
                  @click="batchStudy"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键答题
                </n-button>
                <n-button
                  size="small"
                  @click="batchBuyDreamItems"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !ismengjingActivityOpen
                  "
                >
                  梦境商品
                </n-button>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="quickSun" tab="周日">
              <n-space>
                <n-button
                  size="small"
                  @click="batchBuyDreamItems"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !ismengjingActivityOpen
                  "
                >
                  梦境商品
                </n-button>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="propsVote" tab="金鱼">
              <n-space>
                <n-button
                  size="small"
                  :loading="fishClaimLoading"
                  :disabled="fishClaimLoading || isRunning || selectedTokens.length === 0"
                  @click="claimFishRewards"
                >
                  一键领金鱼道具
                  <template #icon v-if="fishClaimLoading">
                    <n-icon style="margin-left: 4px;">
                      <Refresh />
                    </n-icon>
                  </template>
                </n-button>
              </n-space>
              <n-space align="center" style="margin-top: 12px;">
                <span class="batch-inline-label">投票数量</span>
                <n-input-number
                  v-model:value="autumnVoteCount"
                  size="small"
                  :min="1"
                  :max="9999"
                  :step="1"
                  class="batch-count-input"
                />
                <n-button
                  size="small"
                  :loading="autumnVoteLoading"
                  :disabled="autumnVoteLoading || isRunning || selectedTokens.length === 0"
                  @click="autumnVote"
                >
                  投票
                  <template #icon v-if="autumnVoteLoading">
                    <n-icon style="margin-left: 4px;">
                      <Refresh />
                    </n-icon>
                  </template>
                </n-button>
                <n-button
                  size="small"
                  :loading="autumnQueryLoading"
                  :disabled="autumnQueryLoading || isRunning || selectedTokens.length === 0"
                  @click="queryAutumnVotes"
                >
                  查询已投
                  <template #icon v-if="autumnQueryLoading">
                    <n-icon style="margin-left: 4px;">
                      <Refresh />
                    </n-icon>
                  </template>
                </n-button>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="weirdTower" tab="怪异塔">
              <n-space>
                <n-button
                  size="small"
                  @click="showWeirdTowerClimbModal = true"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isWeirdTowerActivityOpen
                  "
                >
                  一键爬怪异塔
                </n-button>
                <n-tooltip placement="top" style="max-width: 340px;">
                  <template #trigger>
                    <n-button
                      size="small"
                      type="primary"
                      @click="batchUseAndMergeItems"
                      :disabled="
                        isRunning ||
                        selectedTokens.length === 0 ||
                        !isWeirdTowerActivityOpen
                      "
                    >
                      一键完成
                    </n-button>
                  </template>
                  怪异塔一键完成（领取+使用+合成）：① 领取免费道具 ② 循环使用钥匙，棋盘满时自动合成腾位 ③ 每轮领取合成等级奖励与累计消耗奖励 ④ 顺手补领新恢复的免费道具。
                  棋盘满且无可合成物品、或连续多轮无进展时自动停止，结束后汇总使用钥匙数与合成轮数。
                </n-tooltip>
                <n-button
                  size="small"
                  @click="batchUseItems"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isWeirdTowerActivityOpen
                  "
                >
                  一键使用怪异塔道具
                </n-button>
                <n-button
                  size="small"
                  @click="batchMergeItems"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isWeirdTowerActivityOpen
                  "
                >
                  一键怪异塔合成
                </n-button>
                <n-tooltip placement="top" style="max-width: 320px;">
                  <template #trigger>
                    <n-button
                      size="small"
                      @click="batchClaimWeirdTowerAll"
                      :disabled="
                        isRunning ||
                        selectedTokens.length === 0 ||
                        !isWeirdTowerActivityOpen
                      "
                    >
                      一键领取
                    </n-button>
                  </template>
                  依次领取怪异塔奖励：① 俱乐部特权 ② 俱乐部任务奖励 ③ 爬塔之路 ④ 累计消耗奖励（钥匙） ⑤ 怪异寻宝免费钥匙（原“一键领取怪异塔免费道具”） ⑥ 合成等级奖励
                </n-tooltip>
                <n-button
                  size="small"
                  @click="openTowerShareModal"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  怪异塔助力
                </n-button>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="daily" tab="日常">
              <n-space>
                <!-- 领取挂机
                <n-button
                  size="small"
                  @click="claimHangUpRewards"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  领取挂机
                </n-button>
                一键加钟
                <n-button
                  size="small"
                  @click="batchAddHangUpTime"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键加钟
                </n-button>
                -->

                <n-button
                  size="small"
                  @click="batchFightBoss"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键打BOSS
                </n-button>
                <!-- 一键下将/上将: 记录原阵容(将/玩具/功法/宠物) → 只留关银屏; 上将按记录恢复 -->
                <n-button
                  size="small"
                  @click="batchLineupDown"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键下将
                </n-button>
                <n-button
                  size="small"
                  @click="batchLineupUp"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键上将
                </n-button>
                <!-- 重置罐子
                <n-button
                  size="small"
                  @click="resetBottles"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  重置罐子
                </n-button>
                一键领取罐子
                <n-button
                  size="small"
                  @click="batchlingguanzi"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键领取罐子
                </n-button>
                -->
                <n-button
                  size="small"
                  @click="batchclubsign"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键俱乐部签到
                </n-button>
                <!-- 一键答题
                <n-button
                  size="small"
                  @click="batchStudy"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键答题
                </n-button>
                -->
                <n-button
                  size="small"
                  @click="batcharenafight"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isarenaActivityOpen
                  "
                >
                  一键竞技场战斗3次
                </n-button>
                <!-- 智能发车 一键收车
                <n-button
                  size="small"
                  @click="batchSmartSendCar"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isCarActivityOpen
                  "
                >
                  智能发车
                </n-button>
                <n-button
                  size="small"
                  @click="batchClaimCars"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键收车
                </n-button>
                -->
                <n-button
                  size="small"
                  type="primary"
                  ghost
                  @click="openBlackMarketPurchaseModal"
                >
                  黑市采购清单配置
                </n-button>
                <n-button
                  size="small"
                  @click="store_syncpurchaseconfig"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键配置黑市清单
                </n-button>
                <n-button
                  size="small"
                  @click="store_purchase"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键黑市采购
                </n-button>
                <n-button
                  size="small"
                  @click="collection_claimfreereward"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键领取珍宝阁
                </n-button>
                <n-button
                  size="small"
                  @click="batchGenieSweep"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键灯神扫荡
                </n-button>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="dungeon" tab="副本">
              <n-space>
                <n-button
                  size="small"
                  @click="climbTower"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键爬塔
                </n-button>
                <n-button
                  size="small"
                  @click="batchmengjing"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !ismengjingActivityOpen
                  "
                >
                  一键梦境
                </n-button>
                <n-button
                  size="small"
                  @click="skinChallenge"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键换皮闯关
                </n-button>
                <n-button
                  size="small"
                  @click="batchClaimPeachTasks"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键领取蟠桃园任务
                </n-button>
                <n-button
                  size="small"
                  @click="batchSmartSendCar"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isCarActivityOpen
                  "
                >
                  智能发车
                </n-button>
                <n-button
                  size="small"
                  @click="batchClaimCars"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键收车
                </n-button>
                <n-button
                  size="small"
                  @click="batchBuyDreamItems"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !ismengjingActivityOpen
                  "
                >
                  一键购买梦境商品
                </n-button>
                <n-popselect
                  :value="footballPick"
                  :options="footballPickOptions"
                  trigger="click"
                  @update:value="onFootballPickChange"
                >
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                  >
                    一键竞猜({{ footballPickLabel }})
                  </n-button>
                </n-popselect>
              </n-space>
            </n-tab-pane>
            <!-- 宝库 tab
            <n-tab-pane name="baoku" tab="宝库">
              <n-space>
                <n-button
                  size="small"
                  @click="batchbaoku13"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isbaokuActivityOpen
                  "
                >
                  一键宝库前3层
                </n-button>
                <n-button
                  size="small"
                  @click="batchbaoku45"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isbaokuActivityOpen
                  "
                >
                  一键宝库4,5层
                </n-button>
              </n-space>
            </n-tab-pane>
            -->
            <n-tab-pane name="resource" tab="资源">
              <n-space>
                <n-button
                  size="small"
                  @click="openHelperModal('box')"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  批量开箱
                </n-button>
                <n-button
                  size="small"
                  @click="openHelperModal('pointsBox')"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  按积分开箱
                </n-button>
                <n-button
                  size="small"
                  @click="batchClaimBoxPointReward"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  领取宝箱积分
                </n-button>
                <n-button
                  size="small"
                  @click="openHelperModal('fish')"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  批量钓鱼
                </n-button>
                <n-button
                  size="small"
                  @click="openHelperModal('recruit')"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  批量招募
                </n-button>
                <n-button
                  size="small"
                  @click="batchHeroUpgrade"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键英雄升星
                </n-button>
                <n-button
                  size="small"
                  @click="batchFishUpgrade"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键鱼升星
                </n-button>
                <n-button
                  size="small"
                  @click="batchBookUpgrade"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键图鉴升星
                </n-button>
                <n-button
                  size="small"
                  @click="batchClaimStarRewards"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键领取图鉴奖励
                </n-button>
                <n-button
                  size="small"
                  @click="legion_storebuygoods"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键购买四圣碎片
                </n-button>
                <n-button
                  size="small"
                  @click="legionStoreBuySkinCoins"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键购买俱乐部5皮肤币
                </n-button>
                <n-tooltip placement="top" style="max-width: 420px;">
                  <template #trigger>
                    <n-button
                      size="small"
                      @click="batchBuyJianghuBlackMarket"
                      :disabled="isRunning || selectedTokens.length === 0"
                    >
                      一键黑市周购买
                    </n-button>
                  </template>
                  <div style="white-space: pre-line;">
                    {{ blackMarketTooltip }}
                  </div>
                </n-tooltip>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="legacy" tab="功法">
              <n-space>
                <n-button
                  size="small"
                  @click="batchLegacyClaim"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  批量功法残卷领取
                </n-button>
                <n-button
                  size="small"
                  @click="showLegacyGiftModal = true"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  批量功法残卷赠送
                </n-button>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="monthly" tab="月度">
              <n-space>
                <n-button
                  size="small"
                  @click="batchTopUpFish"
                  :disabled="isRunning || selectedTokens.length === 0"
                >
                  一键钓鱼补齐
                </n-button>
                <n-button
                  size="small"
                  @click="batchTopUpArena"
                  :disabled="
                    isRunning ||
                    selectedTokens.length === 0 ||
                    !isarenaActivityOpen
                  "
                >
                  一键竞技场补齐
                </n-button>
                <n-button size="small" @click="openWarGuessModal">
                  月赛助威
                </n-button>
                <n-tooltip placement="top" style="max-width: 420px;">
                  <template #trigger>
                    <n-button
                      size="small"
                      @click="batchMonthlyStoreBuy"
                      :disabled="isRunning || selectedTokens.length === 0"
                    >
                      月度商店购买
                    </n-button>
                  </template>
                  <div style="white-space: pre-line;">
                    {{ monthlyStoreTooltip }}
                  </div>
                </n-tooltip>
              </n-space>
            </n-tab-pane>
            <n-tab-pane name="history" tab="历史">
              <n-space vertical>
                <!-- 玄武赐福 -->
                <n-space size="small" align="center" wrap>
                  <span class="batch-group-label">玄武赐福</span>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchXuanwuBlessing"
                  >
                    任务奖励
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchXuanwuLottery"
                  >
                    连续抽奖
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchXuanwuSingleLottery"
                  >
                    单次抽奖
                  </n-button>
                </n-space>

                <!-- 周年 -->
                <n-space size="small" align="center" wrap>
                  <span class="batch-group-label">周年</span>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchCelebrateSign"
                  >
                    周年祝福
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchCelebrateClaim"
                  >
                    周年领取
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchCelebrateSingleLottery"
                  >
                    单抽
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchCelebrateTenLottery"
                  >
                    十连抽
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchCelebrateWarOrderClaim"
                  >
                    入镜任务
                  </n-button>
                  <n-button
                    size="small"
                    :disabled="isRunning || selectedTokens.length === 0"
                    @click="batchCelebratePhoto"
                  >
                    放入胶卷
                  </n-button>
                </n-space>
              </n-space>
            </n-tab-pane>
          </n-tabs>
        </n-card>
      </div>

      <!-- Right Column - Execution Log -->
      <div class="right-column">
        <n-card class="log-card">
          <template #header>
            <div class="custom-card-header">
              <div class="card-title">
                {{
                  currentRunningTokenName
                    ? `正在执行: ${currentRunningTokenName}`
                    : "执行日志"
                }}
                <span
                  style="margin-left: 12px; font-size: 12px; color: #86909c"
                >
                  {{ logs.length }}/{{ batchSettings.maxLogEntries || 1000 }}
                </span>
              </div>
              <div class="log-header-controls">
                <n-checkbox v-model:checked="autoScrollLog" size="small">
                  自动滚动
                </n-checkbox>
                <n-checkbox v-model:checked="filterErrorsOnly" size="small">
                  只看错误
                </n-checkbox>
                <n-tag v-if="errorCount > 0" type="error" size="small">
                  {{ errorCount }} 个错误
                </n-tag>
                <n-button size="small" @click="clearLogs"> 清空日志 </n-button>
                <n-button size="small" @click="copyLogs"> 复制日志 </n-button>
              </div>
            </div>
          </template>
          <div class="progress-wrapper">
            <n-tooltip placement="top" :disabled="completedTokenNames.length === 0">
              <template #trigger>
                <n-progress
                  type="line"
                  :percentage="batchProgressPercentage"
                  :indicator-placement="'inside'"
                  :status="isRunning ? 'default' : (batchProgressPercentage === 100 ? 'success' : 'default')"
                />
              </template>
              <div style="max-height: 300px; overflow-y: auto; white-space: nowrap;">
                <div style="margin-bottom: 4px; font-weight: 600;">
                  已完成 {{ completedTokenCount }}/{{ selectedTokens.length }}：
                </div>
                <div v-for="name in completedTokenNames" :key="name" style="line-height: 1.6;">
                  {{ name }}
                </div>
              </div>
            </n-tooltip>
            <span class="progress-text">
              {{ completedTokenCount }}/{{ selectedTokens.length }} 账号
            </span>
          </div>
          <div class="log-container" ref="logContainer">
            <div
              v-for="(log, index) in filteredLogs"
              :key="index"
              class="log-item"
              :class="log.type"
            >
              <span class="time">{{ log.time }}</span>
              <span class="message">{{ log.message }}</span>
              <div v-if="log.table" class="log-table-wrap">
                <div class="log-table-header">{{ log.table.header }}</div>
                <table class="log-table">
                  <thead>
                    <tr>
                      <th v-for="(col, colIndex) in log.table.columns" :key="colIndex">
                        <span
                          v-if="col && typeof col === 'object'"
                          class="log-table-cell"
                          :title="col.text || ''"
                        >
                          <img
                            v-if="col.icon"
                            :src="col.icon"
                            class="log-table-icon"
                            :alt="col.text || ''"
                          />
                          <span v-else>{{ col.text }}</span>
                        </span>
                        <template v-else>{{ col }}</template>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(row, rowIndex) in log.table.rows" :key="rowIndex">
                      <td v-for="(cell, cellIndex) in row" :key="cellIndex">
                        <span
                          v-if="cell && typeof cell === 'object' && cell.parts"
                          class="log-table-cell log-table-cell-parts"
                        >
                          <span
                            v-for="(part, partIndex) in cell.parts"
                            :key="partIndex"
                            class="log-table-part"
                            :title="part.title || part.text || ''"
                            :style="cellColorStyle(part)"
                          >
                            <img
                              v-if="part.icon"
                              :src="part.icon"
                              class="log-table-icon"
                              :alt="part.text || ''"
                            />
                            <span>{{ part.text }}</span>
                          </span>
                        </span>
                        <span
                          v-else-if="cell && typeof cell === 'object'"
                          class="log-table-cell"
                          :style="cellColorStyle(cell)"
                        >
                          <img
                            v-if="cell.icon"
                            :src="cell.icon"
                            class="log-table-icon"
                            :alt="cell.text || ''"
                          />
                          <span>{{ cell.text }}</span>
                        </span>
                        <template v-else>{{ cell }}</template>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </n-card>
      </div>
    </div>

    <!-- Settings Modal -->
    <n-modal
      v-model:show="showSettingsModal"
      preset="card"
      :title="`任务设置 - ${currentSettingsTokenName}`"
      style="width: 90%; max-width: 400px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <div class="setting-item">
            <label class="setting-label">竞技场阵容</label>
            <n-select
              v-model:value="currentSettings.arenaFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">爬塔阵容</label>
            <n-select
              v-model:value="currentSettings.towerFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">BOSS阵容</label>
            <n-select
              v-model:value="currentSettings.bossFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">BOSS次数</label>
            <n-select
              v-model:value="currentSettings.bossTimes"
              :options="bossTimesOptions"
              size="small"
            />
          </div>
          <div class="setting-switches">
            <div class="switch-row">
              <span class="switch-label">领罐子</span
              ><n-switch v-model:value="currentSettings.claimBottle" />
            </div>
            <div class="switch-row">
              <span class="switch-label">领挂机</span
              ><n-switch v-model:value="currentSettings.claimHangUp" />
            </div>
            <div class="switch-row">
              <span class="switch-label">竞技场</span
              ><n-switch v-model:value="currentSettings.arenaEnable" />
            </div>
            <div class="switch-row">
              <span class="switch-label">开宝箱</span
              ><n-switch v-model:value="currentSettings.openBox" />
            </div>
            <div class="switch-row">
              <span class="switch-label">领取邮件奖励</span
              ><n-switch v-model:value="currentSettings.claimEmail" />
            </div>
            <div class="switch-row">
              <span class="switch-label">黑市购买物品</span
              ><n-switch v-model:value="currentSettings.blackMarketPurchase" />
            </div>
            <div class="switch-row">
              <span class="switch-label">付费招募</span
              ><n-switch v-model:value="currentSettings.payRecruit" />
            </div>
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button type="primary" @click="saveSettings">保存设置</n-button>
        </div>
      </div>
    </n-modal>

    <!-- 领取挂机 / 一键加钟：选择加钟次数，点选后直接执行 -->
    <n-modal
      v-model:show="showHangUpModal"
      preset="card"
      :title="hangUpModalTitle"
      style="width: 90%; max-width: 360px"
      :auto-focus="false"
    >
      <div class="hangup-times-options">
        <n-button
          v-for="cnt in HANGUP_TIME_OPTIONS"
          :key="cnt"
          type="primary"
          secondary
          size="large"
          @click="startHangUpTask(cnt)"
        >
          {{ cnt }}
        </n-button>
      </div>
      <div class="hangup-times-hint">
        {{ hangUpModalMode === 'claim' ? '0 = 仅领取挂机奖励，不加钟' : '0 = 不加钟（不执行）' }}
      </div>
    </n-modal>

    <!-- 一键爬怪异塔：选择爬塔次数，点选后直接执行 -->
    <n-modal
      v-model:show="showWeirdTowerClimbModal"
      preset="card"
      title="一键爬怪异塔 - 选择次数"
      style="width: 90%; max-width: 360px"
      :auto-focus="false"
    >
      <div class="weird-tower-climb-options">
        <n-button
          v-for="cnt in WEIRD_TOWER_CLIMB_OPTIONS"
          :key="cnt"
          type="primary"
          secondary
          size="large"
          @click="startWeirdTowerClimb(cnt)"
        >
          {{ cnt }}
        </n-button>
      </div>
    </n-modal>

    <!-- 逐鹿助威票数选择 -->
    <n-modal
      v-model:show="showApexVoteModal"
      preset="card"
      title="逐鹿助威 - 选择票数"
      style="width: 90%; max-width: 360px"
      :auto-focus="false"
    >
      <div class="apex-vote-options">
        <n-button
          v-for="cnt in APEX_VOTE_OPTIONS"
          :key="cnt"
          type="primary"
          secondary
          size="large"
          @click="startApexVote(cnt)"
        >
          {{ cnt }} 票
        </n-button>
      </div>
    </n-modal>

    <!-- 批量兑换码 -->
    <n-modal
      v-model:show="showCdkModal"
      preset="card"
      title="批量兑换码"
      style="width: 90%; max-width: 360px"
      :auto-focus="false"
    >
      <n-space vertical :size="12">
        <div class="cdk-modal-info">
          将对已选中的 <b>{{ selectedTokens.length }}</b> 个账号执行兑换
        </div>
        <n-input
          v-model:value="cdkCode"
          size="large"
          placeholder="请输入兑换码"
          :disabled="isRunning"
        />
        <n-space justify="end" :size="12">
          <n-button :disabled="isRunning" @click="showCdkModal = false">
            取消
          </n-button>
          <n-button type="primary" :loading="isRunning" @click="confirmCdk">
            确定
          </n-button>
        </n-space>
      </n-space>
    </n-modal>

    <!-- 怪异塔助力 -->
    <n-modal
      v-model:show="showTowerShareModal"
      preset="card"
      title="怪异塔助力"
      style="width: 95%; max-width: 720px"
      :auto-focus="false"
    >
      <n-space vertical>
        <n-space align="center">
          <n-button
            size="small"
            :loading="towerShareLoading"
            @click="refreshTowerShareInfo"
          >
            刷新信息
          </n-button>
          <n-button
            size="small"
            type="primary"
            :loading="towerShareClaiming"
            @click="towerShareClaimAll"
          >
            一键领取奖励
          </n-button>
        </n-space>
        <div class="tower-share-tip">
          每人每天可助力 {{ towerShareHelpLimit }} 个不同玩家，同一玩家只能助力一次。
        </div>
        <!-- 卡片式布局：桌面多列网格，移动端单列堆叠 -->
        <div class="tower-share-list">
          <div
            v-for="row in towerShareRows"
            :key="row.tokenId"
            class="tower-share-card"
          >
            <div class="tower-share-card-head">
              <span class="tower-share-name">{{ row.name }}</span>
              <span class="tower-share-status">{{ row.status }}</span>
              <n-button
                size="small"
                :disabled="row.status !== 'OK'"
                @click="towerShareClaimRow(row)"
              >
                领取奖励
              </n-button>
            </div>
            <div class="tower-share-grid">
              <div class="tower-share-item">
                <span class="tower-share-item-label">钥匙(已耗/剩余)</span>
                <span class="tower-share-item-value tower-share-key-num">
                  {{ row.consumed }} / {{ row.lotteryLeft }}
                </span>
              </div>
              <div class="tower-share-item">
                <span class="tower-share-item-label">道具等级</span>
                <span class="tower-share-item-value">
                  {{ row.mergeLevel > 0 ? `${row.mergeLevel} 级` : "—" }}
                </span>
              </div>
              <div class="tower-share-item">
                <span class="tower-share-item-label">分享码(点击复制)</span>
                <span
                  v-if="row.shareCode"
                  class="tower-share-item-value tower-share-code"
                  :title="row.shareCode"
                  @click="copyTowerShareCode(row.shareCode)"
                >
                  {{ abbrTowerShareCode(row.shareCode) }}
                </span>
                <span v-else class="tower-share-item-value">—</span>
              </div>
              <div class="tower-share-item tower-share-item-wide">
                <span class="tower-share-item-label">谁助力了我</span>
                <span class="tower-share-item-value tower-share-item-value-left">
                  {{ row.helpersText }}
                </span>
              </div>
              <div
                class="tower-share-item tower-share-item-wide tower-share-item-column"
              >
                <span class="tower-share-item-label">
                  我助力了谁({{ row.helpedCount }}/{{ towerShareHelpLimit }})
                </span>
                <div class="tower-share-help-body">
                  <span
                    v-if="row.helpedCount > 0"
                    class="tower-share-item-value tower-share-item-value-left"
                  >
                    {{ row.helpedText }}
                  </span>
                  <div v-if="!row.helpedFull" class="tower-share-accept">
                    <n-input
                      v-model:value="row.acceptCode"
                      size="small"
                      :placeholder="`输入分享码（今日还可助力 ${row.helpRemaining} 人）`"
                    />
                    <n-button
                      size="small"
                      type="primary"
                      :loading="row.status === '助力中…'"
                      :disabled="towerShareLoading"
                      @click="towerShareAcceptRow(row)"
                    >
                      助力
                    </n-button>
                  </div>
                  <span v-else class="tower-share-help-done">
                    今日已助力 {{ towerShareHelpLimit }} 人，次数已用完
                  </span>
                </div>
              </div>
              <div class="tower-share-item tower-share-item-wide">
                <span class="tower-share-item-label">任务进度</span>
                <span class="tower-share-item-value">
                  <span
                    v-for="t in row.tasks"
                    :key="t.taskId"
                    class="tower-share-task"
                  >
                    任务{{ t.taskId }}: 进度{{ t.progress }} 已领{{ t.claimedProgress }}
                  </span>
                  <span v-if="row.tasks.length === 0">—</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </n-space>
    </n-modal>

    <!-- 十殿买符 - 选择符咒与数量 -->
    <n-modal
      v-model:show="showCharmBuyModal"
      preset="card"
      title="十殿买符 - 选择符咒与数量"
      style="width: 90%; max-width: 420px"
      :auto-focus="false"
    >
      <div style="display: flex; flex-direction: column; gap: 14px">
        <div>
          <div style="margin-bottom: 8px">
            选择符咒（可多选，按十殿编号从小到大购买，每张消耗 10 love）：
          </div>
          <n-checkbox-group v-model:value="charmBuySelection">
            <n-space size="small" wrap>
              <n-checkbox v-for="n in 6" :key="n" :value="n">
                十殿{{ n }}符
              </n-checkbox>
            </n-space>
          </n-checkbox-group>
        </div>
        <div style="display: flex; align-items: center; gap: 8px">
          <span>每种购买数量：</span>
          <n-input-number
            v-model:value="charmBuyNum"
            size="small"
            :min="1"
            :max="50"
            :step="1"
            style="width: 110px"
          />
        </div>
        <div style="text-align: right">
          <n-button
            type="primary"
            :disabled="charmBuySelection.length === 0"
            @click="startCharmBuy"
          >
            开始购买({{ charmBuySelection.length }}种×{{ charmBuyNum }}张)
          </n-button>
        </div>
      </div>
    </n-modal>

    <!-- 凤仪江东抽奖：选择单抽/十连（默认十连）；十连券不足时在任务内降级为单抽 -->
    <n-modal
      v-model:show="showFengyiLotteryModal"
      preset="card"
      title="凤仪江东 - 抽奖"
      style="width: 90%; max-width: 400px"
      :auto-focus="false"
    >
      <div style="display: flex; flex-direction: column; gap: 14px">
        <n-radio-group v-model:value="fengyiLotteryTimes">
          <n-space size="large">
            <n-radio :value="1">1 抽</n-radio>
            <n-radio :value="10">10 抽（默认）</n-radio>
          </n-space>
        </n-radio-group>
        <div style="font-size: 12px; color: #6c757d">
          选择 10 抽时若抽奖券不足 10 张，会按剩余张数改为单抽逐个执行。
          单独抽奖不受每日上限限制，10 抽封顶仅作用于「一键完成」。
        </div>
        <div style="text-align: right">
          <n-space justify="end">
            <n-button @click="showFengyiLotteryModal = false">取消</n-button>
            <n-button type="primary" @click="startFengyiLottery">
              开始抽奖({{ fengyiLotteryTimes }} 抽)
            </n-button>
          </n-space>
        </div>
      </div>
    </n-modal>

    <!-- 天宫助威：选择助威对象 -->
    <n-modal
      v-model:show="showTiangongCheerModal"
      preset="card"
      title="天宫助威 - 选择助威对象"
      style="width: 95%; max-width: 640px"
      :auto-focus="false"
    >
      <div style="display: flex; flex-direction: column; gap: 12px">
        <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap">
          <span>
            <template v-if="tiangongSelectedName">
              已选择"<span style="font-weight: 600">{{ tiangongSelectedName }}</span
              >"
            </template>
            <template v-else> 对选中账号助威（{{ selectedTokens.length }} 个） </template>
            <n-tag v-if="tiangongPhase" size="small" type="info" style="margin-left: 4px">
              期号 {{ tiangongPhase }}
            </n-tag>
          </span>
          <n-input
            v-model:value="tiangongManualPhase"
            size="small"
            placeholder="期号(如261016)，留空自动探测"
            style="width: 200px; margin-left: auto"
            @keyup.enter="loadTiangongCheerList"
          />
          <n-button
            size="small"
            :loading="tiangongLoading"
            @click="loadTiangongCheerList"
          >
            刷新名单
          </n-button>
        </div>

        <div v-if="tiangongLoading" class="tiangong-loading">
          正在拉取可助威名单…
        </div>
        <n-alert v-else-if="tiangongError" type="error" :show-icon="true">
          {{ tiangongError }}
        </n-alert>
        <n-radio-group
          v-else
          v-model:value="tiangongSelectedLegionId"
          style="width: 100%"
        >
          <div class="tiangong-candidate-list">
            <label
              v-for="row in tiangongCandidates"
              :key="row.legionId"
              class="tiangong-candidate"
              :class="{
                active: tiangongSelectedLegionId === row.legionId,
              }"
            >
              <n-radio :value="row.legionId" />
              <div class="tiangong-candidate-main">
                <span class="tiangong-candidate-name" :title="row.name">
                  {{ row.name }}
                </span>
                <span class="tiangong-candidate-tags">
                  <n-tag size="small" type="info">
                    天宫 No.{{ row.goldenRank || "?" }}
                  </n-tag>
                  <n-tag size="small">服{{ row.serverId }}</n-tag>
                  <n-tag size="small" type="warning">
                    {{ formatPower(row.power) }}
                  </n-tag>
                  <n-tag size="small" :bordered="false">
                    {{ row.goldenScore }}分·胜{{ row.sOWinCnt }}
                  </n-tag>
                  <n-tag size="small" :bordered="false">
                    第{{ row.groupId }}场·{{ row.side }}
                  </n-tag>
                </span>
              </div>
            </label>
          </div>
        </n-radio-group>

        <div style="text-align: right">
          <n-space justify="end">
            <n-button @click="showTiangongCheerModal = false">取消</n-button>
            <n-button
              type="primary"
              :disabled="!tiangongSelectedLegionId || tiangongLoading"
              @click="confirmTiangongCheer"
            >
              确认助威({{ selectedTokens.length }}个账号)
            </n-button>
          </n-space>
        </div>
      </div>
    </n-modal>

    <!-- Task Template Modal -->
    <n-modal
      v-model:show="showTaskTemplateModal"
      preset="card"
      :title="currentTemplateId ? '编辑任务模板' : '任务模板设置'"
      style="width: 90%; max-width: 400px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <div class="setting-item">
            <label class="setting-label">模板名称</label>
            <n-input
              v-model:value="currentTemplateName"
              placeholder="请输入模板名称"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">竞技场阵容</label>
            <n-select
              v-model:value="currentTemplate.arenaFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">爬塔阵容</label>
            <n-select
              v-model:value="currentTemplate.towerFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">BOSS阵容</label>
            <n-select
              v-model:value="currentTemplate.bossFormation"
              :options="formationOptions"
              size="small"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">BOSS次数</label>
            <n-select
              v-model:value="currentTemplate.bossTimes"
              :options="bossTimesOptions"
              size="small"
            />
          </div>
          <div class="setting-switches">
            <div class="switch-row">
              <span class="switch-label">领罐子</span
              ><n-switch v-model:value="currentTemplate.claimBottle" />
            </div>
            <div class="switch-row">
              <span class="switch-label">领挂机</span
              ><n-switch v-model:value="currentTemplate.claimHangUp" />
            </div>
            <div class="switch-row">
              <span class="switch-label">竞技场</span
              ><n-switch v-model:value="currentTemplate.arenaEnable" />
            </div>
            <div class="switch-row">
              <span class="switch-label">开宝箱</span
              ><n-switch v-model:value="currentTemplate.openBox" />
            </div>
            <div class="switch-row">
              <span class="switch-label">领取邮件奖励</span
              ><n-switch v-model:value="currentTemplate.claimEmail" />
            </div>
            <div class="switch-row">
              <span class="switch-label">黑市购买物品</span
              ><n-switch v-model:value="currentTemplate.blackMarketPurchase" />
            </div>
            <div class="switch-row">
              <span class="switch-label">付费招募</span
              ><n-switch v-model:value="currentTemplate.payRecruit" />
            </div>
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button
            @click="showTaskTemplateModal = false"
            style="margin-right: 12px"
            >取消</n-button
          >
          <n-button @click="saveTaskTemplate" type="primary">保存模板</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Apply Template Modal -->
    <n-modal
      v-model:show="showApplyTemplateModal"
      preset="card"
      title="应用任务模板"
      style="width: 90%; max-width: 600px"
    >
      <div class="settings-content">
        <!-- 操作按钮置于顶部: 移动端账号列表很长, 放底部难以触达 -->
        <div class="modal-actions" style="margin-bottom: 16px; text-align: right">
          <n-button @click="showApplyTemplateModal = false">取消</n-button>
          <n-button
            @click="applyTemplate"
            type="success"
            style="margin-left: 8px"
            :disabled="
              !selectedTemplateId || selectedTokensForApply.length === 0
            "
            >应用模板</n-button
          >
        </div>
        <div class="settings-grid">
          <div class="setting-item">
            <label class="setting-label">选择模板</label>
            <n-select
              v-model:value="selectedTemplateId"
              :options="taskTemplates"
              label-field="name"
              value-field="id"
              placeholder="请选择要应用的模板"
              size="small"
              style="width: 100%"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">选择账号</label>

            <!-- 分组快速选择 -->
            <div
              style="
                margin-bottom: 12px;
                border-bottom: 1px solid #eee;
                padding-bottom: 8px;
              "
            >
              <div style="font-size: 12px; color: #86909c; margin-bottom: 8px">
                快速选择分组：
              </div>
              <div style="display: flex; gap: 6px; flex-wrap: wrap">
                <n-button
                  v-for="group in tokenGroups"
                  :key="group.id"
                  size="small"
                  @click="
                    () => {
                      const groupTokenIds = getValidGroupTokenIds(group.id);
                      groupTokenIds.forEach((id) => {
                        if (!selectedTokensForApply.includes(id)) {
                          selectedTokensForApply.push(id);
                        }
                      });
                    }
                  "
                  :style="{
                    borderColor: group.color,
                    color: group.color,
                  }"
                  ghost
                >
                  {{ group.name }}
                </n-button>
                <div
                  v-if="tokenGroups.length === 0"
                  style="font-size: 12px; color: #ccc"
                >
                  暂无分组
                </div>
              </div>
            </div>

            <n-checkbox
              :checked="isAllSelectedForApply"
              :indeterminate="isIndeterminateForApply"
              @update:checked="handleSelectAllForApply"
            >
              全选
            </n-checkbox>
            <n-checkbox-group
              v-model:value="selectedTokensForApply"
              style="margin-top: 8px"
            >
              <n-grid :cols="2" :x-gap="12" :y-gap="8">
                <n-grid-item v-for="token in sortedTokens" :key="token.id">
                  <n-checkbox :value="token.id">{{ token.name }}</n-checkbox>
                </n-grid-item>
              </n-grid>
            </n-checkbox-group>
          </div>
        </div>
      </div>
    </n-modal>

    <!-- Template Manager Modal -->
    <n-modal
      v-model:show="showTemplateManagerModal"
      preset="card"
      title="任务模板管理"
      style="width: 90%; max-width: 800px"
    >
      <div class="settings-content">
        <div
          class="modal-header-actions"
          style="
            margin-bottom: 16px;
            display: flex;
            flex-wrap: wrap;
            justify-content: space-between;
            align-items: center;
            gap: 8px;
          "
        >
          <div style="display: flex; flex-wrap: wrap; gap: 8px">
            <n-button type="primary" @click="openNewTemplateModal"
              >新增模板</n-button
            >
            <n-button @click="openApplyTemplateModal" type="success"
              >应用模板</n-button
            >
            <n-button @click="openAccountTemplateModal" type="info"
              >查看账号模板引用</n-button
            >
          </div>
          <n-input
            placeholder="搜索模板"
            size="small"
            style="width: 200px; min-width: 140px; flex: 1"
          />
        </div>

        <!-- Template List -->
        <div
          class="template-list"
          style="max-height: 400px; overflow-y: auto; margin-bottom: 16px"
        >
          <n-card
            v-for="template in filteredTaskTemplates"
            :key="template.id"
            size="small"
            style="margin-bottom: 12px"
          >
            <div class="template-card-row">
              <div class="template-card-info">
                <h4 style="margin: 0; margin-bottom: 8px">
                  {{ template.name }}
                </h4>
                <div style="font-size: 12px; color: #86909c">
                  创建时间: {{ new Date(template.createdAt).toLocaleString() }}
                  <span v-if="template.updatedAt"
                    >, 更新时间:
                    {{ new Date(template.updatedAt).toLocaleString() }}</span
                  >
                </div>
              </div>
              <div class="template-card-actions">
                <n-button size="small" @click="openEditTemplateModal(template)"
                  >编辑</n-button
                >
                <n-button
                  size="small"
                  type="success"
                  @click="applyTemplateToAll(template)"
                  >应用到全部</n-button
                >
                <n-button
                  size="small"
                  type="error"
                  @click="deleteTaskTemplate(template.id)"
                  >删除</n-button
                >
              </div>
            </div>
          </n-card>
          <div
            v-if="filteredTaskTemplates.length === 0"
            style="text-align: center; padding: 24px; color: #86909c"
          >
            暂无模板
          </div>
        </div>

        <!-- Actions -->
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showTemplateManagerModal = false">关闭</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Account Template References Modal -->
    <n-modal
      v-model:show="showAccountTemplateModal"
      preset="card"
      title="账号模板引用查看"
      style="width: 90%; max-width: 800px"
    >
      <div class="settings-content">
        <div
          class="modal-header-actions"
          style="
            margin-bottom: 16px;
            display: flex;
            justify-content: space-between;
            align-items: center;
          "
        >
          <div>
            <span>共 {{ filteredAccountTemplates.length }} 个账号</span>
          </div>
          <div style="display: flex; gap: 8px; align-items: center">
            <label style="font-size: 12px; color: #86909c">按模板筛选:</label>
            <n-select
              v-model:value="selectedTemplateForFilter"
              :options="taskTemplates"
              label-field="name"
              value-field="id"
              placeholder="全部模板"
              size="small"
              @update:value="filterAccountTemplates"
              style="width: 180px"
            />
          </div>
        </div>

        <!-- Account Template List -->
        <div
          class="account-template-list"
          style="max-height: 400px; overflow-y: auto; margin-bottom: 16px"
        >
          <n-card
            v-for="item in filteredAccountTemplates"
            :key="item.tokenId"
            size="small"
            style="margin-bottom: 12px"
          >
            <div
              style="
                display: flex;
                justify-content: space-between;
                align-items: center;
              "
            >
              <div>
                <h4 style="margin: 0; margin-bottom: 4px">
                  {{ item.tokenName }}
                </h4>
              </div>
              <div>
                <n-tag
                  :type="item.templateId ? 'success' : 'default'"
                  size="small"
                >
                  {{ item.templateName }}
                </n-tag>
              </div>
            </div>
          </n-card>
          <div
            v-if="filteredAccountTemplates.length === 0"
            style="text-align: center; padding: 24px; color: #86909c"
          >
            暂无账号数据
          </div>
        </div>

        <!-- Actions -->
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showAccountTemplateModal = false">关闭</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Legacy Gift Modal -->
    <n-modal
      v-model:show="showLegacyGiftModal"
      preset="card"
      title="批量功法残卷赠送"
      style="width: 90%; max-width: 600px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <!-- 接收者ID输入 -->
          <div class="setting-item">
            <label class="setting-label">接收者ID</label>
            <n-space>
              <n-input-number
                v-model:value="recipientIdInput"
                placeholder="ID"
                :show-button="false"
                @update:value="clearRecipientError"
                style="width: 180px"
              />
              <n-input
                v-model:value="securityPassword"
                placeholder="请输入安全密码"
                type="password"
                @input="clearRecipientError"
                style="width: 180px"
              />
              <n-button
                type="primary"
                @click="queryRecipientInfo"
                :disabled="
                  !recipientIdInput || isQueryingRecipient || !securityPassword
                "
              >
                查询
              </n-button>
            </n-space>
            <n-text
              v-if="recipientIdError"
              type="error"
              style="margin-top: 5px; display: block"
            >
              {{ recipientIdError }}
            </n-text>
          </div>

          <!-- 接收者信息展示 -->
          <div class="setting-item" v-if="recipientInfo">
            <label class="setting-label">接收者信息</label>
            <div
              class="recipient-info"
              style="
                background: #f7f8fa;
                padding: 16px;
                border-radius: 8px;
                border: 1px solid #e5e7eb;
                display: flex;
                align-items: flex-start;
                gap: 16px;
                transition: all 0.3s ease;
              "
            >
              <!-- 头像部分 -->
              <div
                class="avatar-container"
                style="
                  position: relative;
                  width: 80px;
                  height: 80px;
                  border-radius: 50%;
                  overflow: hidden;
                  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
                  display: flex;
                  align-items: center;
                  justify-content: center;
                  transition: all 0.3s ease;
                "
              >
                <img
                  v-if="recipientInfo.avatarUrl && !avatarLoadError"
                  :src="recipientInfo.avatarUrl"
                  alt="角色头像"
                  style="
                    width: 100%;
                    height: 100%;
                    object-fit: cover;
                    transition: all 0.3s ease;
                  "
                  @error="handleAvatarError"
                  @load="handleAvatarLoad"
                />
                <!-- 头像加载失败或未设置时的 fallback -->
                <div
                  v-else
                  class="avatar-fallback"
                  style="
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    width: 100%;
                    height: 100%;
                    color: white;
                    font-size: 24px;
                    font-weight: bold;
                    text-shadow: 0 2px 4px rgba(0, 0, 0, 0.3);
                  "
                >
                  {{ (recipientInfo.name || "未知角色")[0] || "?" }}
                </div>
                <!-- 加载指示器 -->
                <div
                  v-if="isAvatarLoading"
                  class="avatar-loading"
                  style="
                    position: absolute;
                    top: 0;
                    left: 0;
                    width: 100%;
                    height: 100%;
                    background: rgba(0, 0, 0, 0.5);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    border-radius: 50%;
                  "
                >
                  <div
                    class="loading-spinner"
                    style="
                      width: 30px;
                      height: 30px;
                      border: 3px solid rgba(255, 255, 255, 0.3);
                      border-top: 3px solid white;
                      border-radius: 50%;
                      animation: spin 1s linear infinite;
                    "
                  ></div>
                </div>
              </div>

              <!-- 角色信息部分 -->
              <div class="role-info" style="flex: 1; min-width: 0">
                <div
                  style="
                    margin-bottom: 12px;
                    font-size: 18px;
                    font-weight: bold;
                    color: #1d2129;
                    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.1);
                  "
                >
                  {{ recipientInfo.name || "未知角色" }}
                </div>
                <div
                  class="role-info-grid"
                  style="
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 12px;
                  "
                >
                  <div class="info-item">
                    <div
                      class="info-label"
                      style="
                        font-size: 12px;
                        color: #86909c;
                        margin-bottom: 2px;
                      "
                    >
                      角色ID
                    </div>
                    <div
                      class="info-value"
                      style="font-size: 14px; font-weight: 500; color: #1d2129"
                    >
                      {{ recipientInfo.roleId }}
                    </div>
                  </div>
                  <div class="info-item">
                    <div
                      class="info-label"
                      style="
                        font-size: 12px;
                        color: #86909c;
                        margin-bottom: 2px;
                      "
                    >
                      服务器
                    </div>
                    <div
                      class="info-value"
                      style="font-size: 14px; font-weight: 500; color: #1d2129"
                    >
                      {{ recipientInfo.serverName }}
                    </div>
                  </div>
                  <div class="info-item">
                    <div
                      class="info-label"
                      style="
                        font-size: 12px;
                        color: #86909c;
                        margin-bottom: 2px;
                      "
                    >
                      战力
                    </div>
                    <div
                      class="info-value"
                      style="font-size: 16px; font-weight: 600; color: #667eea"
                    >
                      {{ recipientInfo.power }} {{ recipientInfo.powerUnit }}
                    </div>
                  </div>
                  <div class="info-item">
                    <div
                      class="info-label"
                      style="
                        font-size: 12px;
                        color: #86909c;
                        margin-bottom: 2px;
                      "
                    >
                      军团
                    </div>
                    <div
                      class="info-value"
                      style="font-size: 14px; font-weight: 500; color: #1d2129"
                    >
                      {{ recipientInfo.legionName || "无" }}
                    </div>
                  </div>
                  <div class="info-item" style="grid-column: 1 / -1">
                    <div
                      class="info-label"
                      style="
                        font-size: 12px;
                        color: #86909c;
                        margin-bottom: 2px;
                      "
                    >
                      军团ID
                    </div>
                    <div
                      class="info-value"
                      style="font-size: 14px; font-weight: 500; color: #1d2129"
                    >
                      {{ recipientInfo.legionId || "无" }}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- 赠送数量 -->
          <div class="setting-item">
            <label class="setting-label">赠送数量</label>
            <n-input-number
              v-model:value="giftQuantity"
              :min="1"
              :max="1000"
              :step="1"
              placeholder="请输入赠送数量"
            />
          </div>
        </div>

        <!-- 操作按钮 -->
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button
            @click="showLegacyGiftModal = false"
            style="margin-right: 12px"
            >取消</n-button
          >
          <n-button
            type="primary"
            @click="confirmLegacyGift"
            :disabled="!recipientIdInput || !recipientInfo"
          >
            开始赠送
          </n-button>
        </div>
      </div>
    </n-modal>

    <!-- Helper Modal (开箱/钓鱼/招募/按积分开箱) -->
    <n-modal
      v-model:show="showHelperModal"
      preset="card"
      :title="helperModalTitle"
      style="width: 90%; max-width: 400px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <div class="setting-item" v-if="helperType === 'box'">
            <label class="setting-label">宝箱类型</label>
            <n-select
              v-model:value="helperSettings.boxType"
              :options="boxTypeOptions"
              size="small"
            />
          </div>
          <div class="setting-item" v-if="helperType === 'fish'">
            <label class="setting-label">鱼竿类型</label>
            <n-select
              v-model:value="helperSettings.fishType"
              :options="fishTypeOptions"
              size="small"
            />
          </div>
          <div class="setting-item" v-if="helperType === 'pointsBox'">
            <label class="setting-label">目标积分</label>
            <n-input-number
              v-model:value="helperSettings.targetPoints"
              :min="1"
              :max="1000000"
              :step="100"
              size="small"
              style="width: 100%"
            />
          </div>
          <n-alert
            v-if="helperType === 'pointsBox'"
            type="info"
            style="margin-bottom: 12px"
          >
            开箱优先级: 木质宝箱(保留200个) → 青铜宝箱 → 黄金宝箱 → 铂金宝箱<br />
            积分: 木质=1分, 青铜=10分, 黄金=20分, 铂金=50分
          </n-alert>
          <div class="setting-item" v-if="helperType !== 'pointsBox'">
            <label class="setting-label">消耗数量（10的倍数）</label>
            <n-input-number
              v-model:value="helperSettings.count"
              :min="10"
              :max="10000"
              :step="10"
              size="small"
            />
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showHelperModal = false" style="margin-right: 12px"
            >取消</n-button
          >
          <n-button type="primary" @click="executeHelper">开始执行</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Dream Buy Modal -->
    <n-modal
      v-model:show="showDreamBuyModal"
      preset="card"
      title="梦境商品购买配置"
      style="width: 90%; max-width: 600px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <n-alert type="info" show-icon style="margin-bottom: 12px">
            请勾选需要购买的商品。只会购买列表中存在的商品。
          </n-alert>

          <div style="display: flex; gap: 12px; margin-bottom: 12px">
            <n-button size="small" type="warning" @click="selectGoldItems">
              一键勾选金币商品
            </n-button>
            <n-button size="small" @click="selectAllItems"> 全选所有 </n-button>
            <n-button size="small" @click="clearAllItems"> 清空选择 </n-button>
          </div>

          <div
            v-for="(merchant, id) in merchantConfig"
            :key="id"
            style="margin-bottom: 16px"
          >
            <div style="font-weight: bold; margin-bottom: 8px">
              {{ merchant.name }}
            </div>
            <n-grid :cols="3" :x-gap="12" :y-gap="8">
              <n-grid-item v-for="(item, index) in merchant.items" :key="index">
                <n-checkbox
                  :value="`${id}-${index}`"
                  :checked="dreamBuyList.includes(`${id}-${index}`)"
                  @update:checked="
                    (checked) => toggleDreamItem(`${id}-${index}`, checked)
                  "
                >
                  {{ item }}
                </n-checkbox>
              </n-grid-item>
            </n-grid>
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button
            @click="showDreamBuyModal = false"
            style="margin-right: 12px"
            >取消</n-button
          >
          <n-button type="primary" @click="saveDreamBuyConfig"
            >保存配置</n-button
          >
        </div>
      </div>
    </n-modal>

    <!-- Black Market Purchase Modal -->
    <n-modal
      v-model:show="showBlackMarketPurchaseModal"
      preset="card"
      title="黑市采购清单配置"
      style="width: 92%; max-width: 900px"
    >
      <div class="bm-config">
        <n-alert type="info" show-icon class="bm-config-tip">
          本地保存要下发到游戏服务器的黑市采购清单，点「保存配置」后需执行「一键配置黑市清单」才会写入服务器。
          物品优先从下拉框选择，会自动带出 itemId 与推荐折扣；下拉里没有的可直接手填 itemId。
          原价服务器不下发，需本地填写，填写后自动按游戏算法计算折扣价（折扣价 = 向上取整(折扣 ÷ 10 × 原价)）。
        </n-alert>

        <div class="bm-config-reader">
          <span class="bm-config-reader-label">读取配置</span>
          <n-select
            v-model:value="blackMarketSourceTokenId"
            :options="blackMarketTokenOptions"
            placeholder="选择账号"
            clearable
            filterable
            size="small"
            class="bm-config-reader-select"
          />
          <n-button
            size="small"
            type="primary"
            :loading="blackMarketReadLoading"
            :disabled="blackMarketReadLoading || !blackMarketSourceTokenId"
            @click="readBlackMarketPurchaseConfigFromServer"
          >
            读取该账号清单
          </n-button>
          <span class="bm-config-reader-hint">
            读取服务器清单并覆盖下方编辑内容（不会自动保存）
          </span>
        </div>

        <div class="bm-config-toolbar">
          <n-button size="small" type="primary" @click="addBlackMarketPurchaseItem">
            新增条目
          </n-button>
          <n-button size="small" @click="resetBlackMarketPurchaseList">
            恢复默认
          </n-button>
          <span class="bm-config-count">
            共 {{ blackMarketPurchaseList.length }} 项
          </span>
        </div>

        <div class="bm-config-table">
          <div class="bm-config-head">
            <span>常用物品</span>
            <span>itemId</span>
            <span>原价</span>
            <span>折扣</span>
            <span>折扣价</span>
            <span>备注</span>
            <span class="bm-config-head-action">操作</span>
          </div>

          <div
            v-for="(item, index) in blackMarketPurchaseList"
            :key="`${index}-${item.itemId ?? 'new'}`"
            class="bm-config-row"
          >
            <n-select
              :value="item.itemId"
              :options="blackMarketItemOptions"
              placeholder="选择常用物品"
              clearable
              filterable
              size="small"
              @update:value="(value) => applyBlackMarketCatalogItem(index, value)"
            />
            <n-input-number
              v-model:value="item.itemId"
              placeholder="itemId"
              :min="1"
              size="small"
              :show-button="false"
            />
            <n-input-number
              v-model:value="item.price"
              placeholder="原价"
              :min="0"
              size="small"
              :show-button="false"
            />
            <n-input-number
              v-model:value="item.discount"
              placeholder="折扣"
              :min="1"
              :max="10"
              size="small"
            />
            <span class="bm-config-price">
              <template v-if="getBlackMarketDiscountedPrice(item) !== null">
                {{ getBlackMarketDiscountedPrice(item) }}
              </template>
              <template v-else>—</template>
            </span>
            <n-input
              v-model:value="item.note"
              placeholder="备注（可选）"
              size="small"
            />
            <n-button
              size="small"
              type="error"
              tertiary
              @click="removeBlackMarketPurchaseItem(index)"
            >
              删除
            </n-button>
          </div>

          <div v-if="blackMarketPurchaseList.length === 0" class="bm-config-empty">
            暂无条目，点击「新增条目」添加，或从上方账号读取服务器清单
          </div>
        </div>

        <div class="bm-config-summary">
          <span>
            折扣价合计：
            <strong>{{ blackMarketTotalPrice }}</strong>
          </span>
          <span>
            已填原价 {{ blackMarketPricedCount }} /
            {{ blackMarketPurchaseList.length }} 项
          </span>
        </div>

        <div class="bm-config-actions">
          <n-button size="small" @click="showBlackMarketPurchaseModal = false">
            取消
          </n-button>
          <n-button
            size="small"
            type="primary"
            @click="saveBlackMarketPurchaseConfig"
          >
            保存配置
          </n-button>
        </div>
      </div>
    </n-modal>

    <!-- Tasks List Modal -->
    <n-modal
      v-model:show="showTasksModal"
      preset="card"
      title="定时任务列表"
      style="width: 90%; max-width: 800px"
    >
      <div class="tasks-list" style="max-height: 600px; overflow-y: auto">
        <div
          v-for="task in scheduledTasks"
          :key="task.id"
          class="task-item"
          style="
            margin-bottom: 16px;
            padding: 12px;
            border: 1px solid #e5e7eb;
            border-radius: 8px;
          "
        >
          <div
            style="
              display: flex;
              justify-content: space-between;
              align-items: center;
              margin-bottom: 8px;
            "
          >
            <div style="font-weight: bold">{{ task.name }}</div>
            <n-switch
              v-model:value="task.enabled"
              @update:value="toggleTaskEnabled(task.id, $event)"
            >
            </n-switch>
          </div>
          <div style="margin-bottom: 4px">
            <span style="color: #6b7280">运行类型：</span>
            <span>{{
              task.runType === "daily" ? "每天固定时间" : "Cron表达式"
            }}</span>
          </div>
          <div style="margin-bottom: 4px">
            <span style="color: #6b7280">运行时间：</span>
            <span>{{
              task.runType === "daily" ? task.runTime : task.cronExpression
            }}</span>
          </div>
          <div style="margin-bottom: 4px">
            <span style="color: #6b7280">下次执行：</span>
            <span
              :style="{
                fontWeight: 'bold',
                color: taskCountdowns[task.id]?.isNearExecution
                  ? '#ff4d4f'
                  : '#1677ff',
              }"
            >
              {{
                task.enabled
                  ? taskCountdowns[task.id]?.formatted || "计算中..."
                  : "已禁用"
              }}
            </span>
          </div>
          <div style="margin-bottom: 4px">
            <span style="color: #6b7280">选中账号：</span>
            <span>{{ task.selectedTokens.length }} 个</span>
          </div>
          <div style="margin-bottom: 8px">
            <span style="color: #6b7280">选中任务：</span>
            <span>{{ task.selectedTasks.length }} 个</span>
          </div>
          <div style="display: flex; gap: 8px">
            <n-button size="tiny" @click="editTask(task)"> 编辑 </n-button>
            <n-button size="tiny" type="error" @click="deleteTask(task.id)">
              删除
            </n-button>
            <n-button
              size="tiny"
              type="info"
              secondary
              :loading="executingTaskIds.includes(task.id)"
              @click="manualExecuteTask(task)"
            >
              立即执行
            </n-button>
          </div>
        </div>
        <div
          v-if="scheduledTasks.length === 0"
          style="text-align: center; padding: 24px; color: #6b7280"
        >
          暂无定时任务
        </div>
      </div>
    </n-modal>

    <!-- Task Modal -->
    <n-modal
      v-model:show="showTaskModal"
      preset="card"
      :title="editingTask ? '编辑定时任务' : '新增定时任务'"
      style="width: 90%; max-width: 600px"
    >
      <div class="settings-content">
        <div class="settings-grid">
          <div class="setting-item">
            <label class="setting-label">任务名称</label>
            <n-input
              v-model:value="taskForm.name"
              placeholder="请输入任务名称"
            />
          </div>
          <div class="setting-item">
            <label class="setting-label">运行类型</label>
            <n-radio-group
              v-model:value="taskForm.runType"
              @update:value="resetRunType"
            >
              <n-radio value="daily">每天固定时间</n-radio>
              <n-radio value="cron">Cron表达式</n-radio>
            </n-radio-group>
          </div>
          <div class="setting-item" v-if="taskForm.runType === 'daily'">
            <label class="setting-label">运行时间</label>
            <n-time-picker v-model:value="taskForm.runTime" format="HH:mm" />
          </div>
          <div class="setting-item" v-if="taskForm.runType === 'cron'">
            <label class="setting-label">Cron表达式</label>
            <n-input
              v-model:value="taskForm.cronExpression"
              placeholder="请输入Cron表达式"
              @input="parseCronExpression"
            />

            <!-- Cron表达式解析结果 -->
            <div class="cron-parser" v-if="taskForm.cronExpression">
              <div v-if="cronValidation.valid" class="cron-validation success">
                <n-text type="success">✓ {{ cronValidation.message }}</n-text>
              </div>
              <div v-else class="cron-validation error">
                <n-text type="error">✗ {{ cronValidation.message }}</n-text>
              </div>

              <!-- 未来执行时间 -->
              <div
                v-if="cronValidation.valid && cronNextRuns.length > 0"
                class="cron-next-runs"
              >
                <h4>未来5次执行时间：</h4>
                <ul>
                  <li v-for="(run, index) in cronNextRuns" :key="index">
                    {{ run }}
                  </li>
                </ul>
              </div>
            </div>
          </div>
          <div class="setting-item">
            <div
              style="
                display: flex;
                justify-content: space-between;
                align-items: center;
                margin-bottom: 8px;
              "
            >
              <label class="setting-label">选择账号</label>
              <n-space size="small">
                <n-button size="small" @click="selectAllTokens">
                  全选
                </n-button>
                <n-button size="small" @click="deselectAllTokens">
                  全不选
                </n-button>
              </n-space>
            </div>

            <!-- 分组快速选择 (仅在定时任务中显示) -->
            <div style="margin-bottom: 12px">
              <div
                style="
                  display: flex;
                  justify-content: space-between;
                  align-items: center;
                  margin-bottom: 8px;
                "
              >
                <div style="font-size: 12px; color: #86909c">
                  快速选择分组：
                </div>
                <n-button
                  type="primary"
                  size="tiny"
                  text
                  @click="showGroupManageModal = true"
                >
                  管理分组
                </n-button>
              </div>
              <div
                v-if="tokenGroups.length === 0"
                style="font-size: 12px; color: #ccc"
              >
                暂无分组
              </div>
              <div style="display: flex; gap: 6px; flex-wrap: wrap">
                <n-button
                  v-for="group in tokenGroups"
                  :key="group.id"
                  size="small"
                  :type="
                    taskScheduleSelectedGroupIds.includes(group.id)
                      ? 'primary'
                      : 'default'
                  "
                  @click="
                    () => {
                      const index = taskScheduleSelectedGroupIds.indexOf(
                        group.id,
                      );
                      const groupTokenIds = getValidGroupTokenIds(group.id);

                      if (index > -1) {
                        // 取消选择该分组
                        taskScheduleSelectedGroupIds.splice(index, 1);
                        taskForm.selectedTokens =
                          taskForm.selectedTokens.filter(
                            (id) => !groupTokenIds.includes(id),
                          );
                      } else {
                        // 选择该分组
                        taskScheduleSelectedGroupIds.push(group.id);
                        groupTokenIds.forEach((id) => {
                          if (!taskForm.selectedTokens.includes(id)) {
                            taskForm.selectedTokens.push(id);
                          }
                        });
                      }
                    }
                  "
                  :style="{
                    borderColor: group.color,
                  }"
                >
                  {{ group.name }}
                </n-button>
              </div>
            </div>

            <n-checkbox-group v-model:value="taskForm.selectedTokens">
              <n-grid :cols="2" :x-gap="12" :y-gap="8">
                <n-grid-item v-for="token in sortedTokens" :key="token.id">
                  <n-checkbox :value="token.id">{{ token.name }}</n-checkbox>
                </n-grid-item>
              </n-grid>
            </n-checkbox-group>
          </div>
          <div class="setting-item">
            <div
              style="
                display: flex;
                justify-content: space-between;
                align-items: center;
                margin-bottom: 8px;
              "
            >
              <label class="setting-label">选择任务</label>
              <n-space size="small">
                <n-button size="small" @click="selectAllTasks"> 全选 </n-button>
                <n-button size="small" @click="deselectAllTasks">
                  全不选
                </n-button>
              </n-space>
            </div>

            <n-checkbox-group v-model:value="taskForm.selectedTasks">
              <n-tabs
                type="line"
                animated
                size="small"
                pane-style="padding-top: 12px;"
                default-value="daily"
              >
                <n-tab-pane
                  v-for="group in taskGroupDefinitions"
                  :key="group.name"
                  :name="group.name"
                  :tab="group.label"
                >
                  <n-grid :cols="2" :x-gap="12" :y-gap="8">
                    <n-grid-item
                      v-for="task in groupedAvailableTasks[group.name]"
                      :key="task.value"
                    >
                      <n-checkbox :value="task.value">{{
                        task.label
                      }}</n-checkbox>
                    </n-grid-item>
                  </n-grid>
                </n-tab-pane>

                <n-tab-pane
                  v-if="
                    groupedAvailableTasks['other'] &&
                    groupedAvailableTasks['other'].length > 0
                  "
                  name="other"
                  tab="其他"
                >
                  <n-grid :cols="2" :x-gap="12" :y-gap="8">
                    <n-grid-item
                      v-for="task in groupedAvailableTasks['other']"
                      :key="task.value"
                    >
                      <n-checkbox :value="task.value">{{
                        task.label
                      }}</n-checkbox>
                    </n-grid-item>
                  </n-grid>
                </n-tab-pane>
              </n-tabs>
            </n-checkbox-group>
          </div>
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showTaskModal = false" style="margin-right: 12px"
            >取消</n-button
          >
          <n-button type="primary" @click="saveTask">保存</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Batch Settings Modal -->
    <n-modal
      v-model:show="showBatchSettingsModal"
      preset="card"
      title="任务设置"
      style="width: 90%; max-width: 700px"
    >
      <div class="settings-content">
        <n-grid :cols="2" :x-gap="24">
          <!-- 左列：批量操作设置 -->
          <n-grid-item>
            <n-divider title-placement="left" style="margin: 1px 0 8px 0"
              >批量操作设置</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">开箱数量(10倍)</label>
                <n-input-number
                  v-model:value="batchSettings.boxCount"
                  :min="10"
                  :max="10000"
                  :step="10"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">钓鱼数量(10倍)</label>
                <n-input-number
                  v-model:value="batchSettings.fishCount"
                  :min="10"
                  :max="10000"
                  :step="10"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">招募数量(10倍)</label>
                <n-input-number
                  v-model:value="batchSettings.recruitCount"
                  :min="10"
                  :max="10000"
                  :step="10"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">默认宝箱类型</label>
                <n-select
                  v-model:value="batchSettings.defaultBoxType"
                  :options="boxTypeOptions"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">默认鱼竿类型</label>
                <n-select
                  v-model:value="batchSettings.defaultFishType"
                  :options="fishTypeOptions"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">按积分开箱目标</label>
                <n-input-number
                  v-model:value="batchSettings.targetBoxPoints"
                  :min="1"
                  :max="1000000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">梦境商品购买配置</label>
                <n-button size="small" @click="openDreamBuyModal"
                  >点击配置</n-button
                >
              </div>
            </div>
            <n-divider title-placement="left" style="margin: 12px 0 8px 0"
              >智能发车条件设置(0为不限制)</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">保底车辆颜色</label>
                <n-select
                  v-model:value="batchSettings.carMinColor"
                  :options="[
                    { label: '绿·普通', value: 1 },
                    { label: '蓝·稀有', value: 2 },
                    { label: '紫·史诗', value: 3 },
                    { label: '橙·传说', value: 4 },
                    { label: '红·神话', value: 5 },
                    { label: '金·传奇', value: 6 },
                  ]"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">车辆强制刷新保底</label>
                <n-switch
                  v-model:value="batchSettings.useGoldRefreshFallback"
                />
              </div>
            </div>
            <div
              class="settings-grid"
              v-if="batchSettings.useGoldRefreshFallback"
              style="margin-top: 12px"
            >
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">需同时满足所有条件</label>
                <n-switch
                  v-model:value="batchSettings.smartDepartureMatchAll"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">金砖 >=</label>
                <n-input-number
                  v-model:value="batchSettings.smartDepartureGoldThreshold"
                  :min="0"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">招募令 >=</label>
                <n-input-number
                  v-model:value="batchSettings.smartDepartureRecruitThreshold"
                  :min="0"
                  :step="10"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">白玉 >=</label>
                <n-input-number
                  v-model:value="batchSettings.smartDepartureJadeThreshold"
                  :min="0"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">刷新卷 >=</label>
                <n-input-number
                  v-model:value="batchSettings.smartDepartureTicketThreshold"
                  :min="0"
                  :step="1"
                  size="small"
                  style="width: 100px"
                />
              </div>
            </div>
            <n-divider title-placement="left" style="margin: 12px 0 8px 0"
              >指定护卫设置</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: column;
                  align-items: stretch;
                  gap: 8px;
                "
              >
                <label class="setting-label"
                  >指定护卫（从账号列表多选）</label
                >
                <n-select
                  v-model:value="batchSettings.designatedGuards"
                  :options="designatedGuardOptions"
                  multiple
                  filterable
                  clearable
                  placeholder="选择一个或多个账号作为指定护卫"
                  size="small"
                />
                <span class="setting-hint"
                  >已设置逻辑：发车账号所在俱乐部含有指定护卫时，仅用指定护卫（按红数排序优先），全部满4辆即停止发车。未设置逻辑（俱乐部无指定护卫）：用全部成员（按红数最多优先），护卫满4辆时也停止发车。留空则全部按未设置逻辑。</span
                >
              </div>
            </div>
            <n-divider title-placement="left" style="margin: 12px 0 8px 0"
              >功法赠送设置</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">接收者ID</label>
                <n-input-number
                  v-model:value="batchSettings.receiverId"
                  placeholder="ID"
                  size="small"
                  style="width: 100px"
                  :show-button="false"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">密码</label>
                <n-input
                  v-model:value="batchSettings.password"
                  type="password"
                  placeholder="密码"
                  size="small"
                  style="width: 100px"
                />
              </div>
            </div>
          </n-grid-item>
          <!-- 右列：延迟与连接设置 -->
          <n-grid-item>
            <n-divider title-placement="left" style="margin: 1px 0 8px 0"
              >延迟设置(ms)</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">命令延迟</label>
                <n-input-number
                  v-model:value="batchSettings.commandDelay"
                  :min="100"
                  :max="2000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">任务间延迟</label>
                <n-input-number
                  v-model:value="batchSettings.taskDelay"
                  :min="100"
                  :max="2000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">操作延迟</label>
                <n-input-number
                  v-model:value="batchSettings.actionDelay"
                  :min="100"
                  :max="2000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">战斗延迟</label>
                <n-input-number
                  v-model:value="batchSettings.battleDelay"
                  :min="100"
                  :max="2000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">刷新延迟</label>
                <n-input-number
                  v-model:value="batchSettings.refreshDelay"
                  :min="500"
                  :max="3000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">长延迟</label>
                <n-input-number
                  v-model:value="batchSettings.longDelay"
                  :min="1000"
                  :max="10000"
                  :step="500"
                  size="small"
                  style="width: 100px"
                />
              </div>
            </div>
            <n-divider title-placement="left" style="margin: 12px 0 8px 0"
              >连接设置</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">最大并发数</label>
                <n-input-number
                  v-model:value="batchSettings.maxActive"
                  :min="1"
                  :max="20"
                  :step="1"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">连接超时(ms)</label>
                <n-input-number
                  v-model:value="batchSettings.connectionTimeout"
                  :min="1000"
                  :max="30000"
                  :step="1000"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">重连等待(ms)</label>
                <n-input-number
                  v-model:value="batchSettings.reconnectDelay"
                  :min="100"
                  :max="5000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
            </div>
            <n-divider title-placement="left" style="margin: 12px 0 8px 0"
              >系统设置</n-divider
            >
            <div class="settings-grid">
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">列表每行数量</label>
                <n-input-number
                  v-model:value="batchSettings.tokenListColumns"
                  :min="1"
                  :max="10"
                  :step="1"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">最大日志条目</label>
                <n-input-number
                  v-model:value="batchSettings.maxLogEntries"
                  :min="100"
                  :max="5000"
                  :step="100"
                  size="small"
                  style="width: 100px"
                />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
              >
                <label class="setting-label">定时刷新页面</label>
                <n-switch v-model:value="batchSettings.enableRefresh" />
              </div>
              <div
                class="setting-item"
                style="
                  flex-direction: row;
                  justify-content: space-between;
                  align-items: center;
                "
                v-if="batchSettings.enableRefresh"
              >
                <label class="setting-label">刷新间隔(分钟)</label>
                <n-input-number
                  v-model:value="batchSettings.refreshInterval"
                  :min="10"
                  :max="1440"
                  :step="30"
                  size="small"
                  style="width: 100px"
                />
              </div>
            </div>
          </n-grid-item>
        </n-grid>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button
            @click="showBatchSettingsModal = false"
            style="margin-right: 12px"
            >取消</n-button
          >
          <n-button type="primary" @click="saveBatchSettings"
            >保存设置</n-button
          >
        </div>
      </div>
    </n-modal>

    <!-- War Guess Modal -->
    <n-modal
      v-model:show="showWarGuessModal"
      preset="card"
      title="月赛助威"
      style="width: 90%; max-width: 800px"
    >
      <div class="settings-content">
        <div class="settings-grid" style="display: block">
          <div
            style="
              margin-bottom: 16px;
              display: flex;
              align-items: center;
              gap: 12px;
            "
          >
            <span style="font-size: 16px">拍手器:</span>
            <n-input-number
              v-model:value="warGuessCoin"
              placeholder="拍手器"
              :min="1"
              :max="20"
              style="width: 120px"
            >
            </n-input-number>
            <n-button type="primary" @click="handleWarGuessCheer">
              助威
            </n-button>
            <n-button @click="fetchWarGuessRank" :loading="warGuessLoading">
              刷新数据
            </n-button>
          </div>

          <n-data-table
            :columns="warGuessColumns"
            :data="warGuessList"
            :loading="warGuessLoading"
            :row-key="(row) => row.id"
            :checked-row-keys="
              selectedWarGuessLegionId ? [selectedWarGuessLegionId] : []
            "
            @update:checked-row-keys="
              (keys) => (selectedWarGuessLegionId = keys[0])
            "
            :row-props="warGuessRowProps"
            style="height: 400px; flex: 1"
            flex-height
          />
        </div>
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showWarGuessModal = false">关闭</n-button>
        </div>
      </div>
    </n-modal>

    <!-- Token Group Management Modal -->
    <n-modal
      v-model:show="showGroupManageModal"
      preset="card"
      title="分组管理"
      style="width: 90%; max-width: 800px"
    >
      <div class="settings-content">
        <!-- 创建新分组 -->
        <n-divider title-placement="left" style="margin: 0 0 16px 0">
          创建新分组
        </n-divider>
        <div style="margin-bottom: 24px">
          <div
            style="
              display: flex;
              gap: 12px;
              align-items: center;
              margin-bottom: 12px;
              flex-wrap: wrap;
            "
          >
            <n-input
              v-model:value="newGroupName"
              placeholder="输入分组名称"
              style="width: 200px"
              size="small"
            />
            <div style="display: flex; gap: 8px; align-items: center">
              <span style="font-size: 12px">选择颜色:</span>
              <div style="display: flex; gap: 6px">
                <div
                  v-for="color in groupColors"
                  :key="color"
                  :style="{
                    width: '24px',
                    height: '24px',
                    backgroundColor: color,
                    borderRadius: '4px',
                    border:
                      newGroupColor === color
                        ? '3px solid #000'
                        : '2px solid #ddd',
                    cursor: 'pointer',
                    transition: 'transform 0.2s',
                  }"
                  @click="newGroupColor = color"
                  @mouseover="$event.target.style.transform = 'scale(1.1)'"
                  @mouseleave="$event.target.style.transform = 'scale(1)'"
                />
              </div>
            </div>
            <n-button type="primary" size="small" @click="createNewGroup">
              创建分组
            </n-button>
          </div>

          <!-- 选择包含的账号 -->
          <div
            style="
              background: #f9f9f9;
              padding: 12px;
              border-radius: 8px;
              border: 1px solid #eee;
            "
          >
            <div
              style="
                display: flex;
                justify-content: space-between;
                margin-bottom: 8px;
              "
            >
              <span style="font-size: 13px; font-weight: bold"
                >包含账号 ({{ newGroupSelectedTokens.length }})</span
              >
              <n-space size="small">
                <n-button size="tiny" @click="selectAllNewGroup">全选</n-button>
                <n-button size="tiny" @click="deselectAllNewGroup"
                  >全不选</n-button
                >
              </n-space>
            </div>
            <div style="max-height: 150px; overflow-y: auto">
              <n-checkbox-group v-model:value="newGroupSelectedTokens">
                <n-grid :cols="3" :x-gap="12" :y-gap="8">
                  <n-grid-item v-for="token in sortedTokens" :key="token.id">
                    <n-checkbox :value="token.id">{{ token.name }}</n-checkbox>
                  </n-grid-item>
                </n-grid>
              </n-checkbox-group>
            </div>
          </div>
        </div>

        <!-- 分组列表 -->
        <n-divider title-placement="left" style="margin: 0 0 16px 0">
          分组列表
        </n-divider>
        <div
          style="
            max-height: 500px;
            overflow-y: auto;
            border: 1px solid #e5e7eb;
            border-radius: 8px;
            padding: 12px;
          "
        >
          <div
            v-for="group in tokenGroups"
            :key="group.id"
            style="
              padding: 12px;
              border: 1px solid #e5e7eb;
              border-radius: 6px;
              margin-bottom: 12px;
              background: #fafafa;
            "
          >
            <div
              style="
                display: flex;
                justify-content: space-between;
                align-items: flex-start;
                gap: 12px;
              "
            >
              <div style="flex: 1">
                <!-- 编辑模式 -->
                <div
                  v-if="editingGroupId === group.id"
                  style="display: flex; gap: 8px"
                >
                  <n-input
                    v-model:value="editingGroupName"
                    placeholder="分组名称"
                    size="small"
                    style="width: 150px"
                  />
                  <div style="display: flex; gap: 6px; align-items: center">
                    <div
                      v-for="color in groupColors"
                      :key="color"
                      :style="{
                        width: '20px',
                        height: '20px',
                        backgroundColor: color,
                        borderRadius: '4px',
                        border:
                          editingGroupColor === color
                            ? '3px solid #000'
                            : '2px solid #ddd',
                        cursor: 'pointer',
                      }"
                      @click="editingGroupColor = color"
                    />
                  </div>
                  <n-button
                    size="small"
                    type="primary"
                    @click="saveEditGroup"
                    style="width: 60px"
                  >
                    保存
                  </n-button>
                  <n-button
                    size="small"
                    @click="cancelEditGroup"
                    style="width: 60px"
                  >
                    取消
                  </n-button>
                </div>
                <!-- 显示模式 -->
                <div v-else>
                  <div
                    style="
                      display: flex;
                      align-items: center;
                      gap: 8px;
                      margin-bottom: 8px;
                    "
                  >
                    <div
                      :style="{
                        width: '16px',
                        height: '16px',
                        backgroundColor: group.color,
                        borderRadius: '3px',
                      }"
                    />
                    <span style="font-weight: 500; font-size: 14px">
                      {{ group.name }}
                    </span>
                    <n-tag size="small" type="info">
                      {{ getValidGroupTokenIds(group.id).length }} 个账号
                    </n-tag>
                  </div>
                  <div
                    style="
                      display: flex;
                      gap: 4px;
                      flex-wrap: wrap;
                      margin-bottom: 8px;
                    "
                  >
                    <div
                      v-for="tokenId in getValidGroupTokenIds(group.id)"
                      :key="tokenId"
                      style="
                        padding: 2px 8px;
                        background: white;
                        border: 1px solid #ddd;
                        border-radius: 4px;
                        font-size: 12px;
                        display: flex;
                        align-items: center;
                        gap: 4px;
                      "
                    >
                      {{ tokens.find((t) => t.id === tokenId)?.name }}
                      <n-button
                        size="tiny"
                        type="error"
                        text
                        @click="removeTokenFromSelectedGroup(group.id, tokenId)"
                      >
                        ×
                      </n-button>
                    </div>
                  </div>
                  <!-- 添加token到分组 -->
                  <div style="margin-bottom: 8px">
                    <n-select
                      placeholder="添加账号到分组"
                      size="small"
                      filterable
                      :options="
                        tokens
                          .filter(
                            (t) =>
                              !getValidGroupTokenIds(group.id).includes(t.id),
                          )
                          .map((t) => ({ label: t.name, value: t.id }))
                      "
                      @update:value="
                        (tokenId) => {
                          if (tokenId) {
                            addTokenToSelectedGroup(group.id, tokenId);
                          }
                        }
                      "
                    />
                  </div>
                </div>
              </div>

              <!-- 操作按钮 -->
              <div
                style="display: flex; gap: 8px"
                v-if="editingGroupId !== group.id"
              >
                <n-button size="small" @click="startEditGroup(group.id)">
                  编辑
                </n-button>
                <n-button
                  size="small"
                  type="error"
                  @click="deleteGroup(group.id)"
                >
                  删除
                </n-button>
              </div>
            </div>
          </div>

          <div
            v-if="tokenGroups.length === 0"
            style="text-align: center; padding: 24px; color: #86909c"
          >
            暂无分组，请创建一个新分组
          </div>
        </div>

        <!-- 关闭按钮 -->
        <div class="modal-actions" style="margin-top: 20px; text-align: right">
          <n-button @click="showGroupManageModal = false">关闭</n-button>
        </div>
      </div>
    </n-modal>
  </div>
</template>

<script setup>
// Import required dependencies
import {
  ref,
  computed,
  nextTick,
  reactive,
  watch,
  onMounted,
  onBeforeUnmount,
  h,
  triggerRef,
} from "vue";
import { useTokenStore, gameTokens, tokenGroups } from "@/stores/tokenStore";
import { $emit } from "@/stores/events/index.ts";
import { DailyTaskRunner } from "@/utils/dailyTaskRunner";
import { preloadQuestions } from "@/utils/studyQuestionsFromJSON.js";
import { useMessage } from "naive-ui";
import { copyToClipboard } from "@/utils/clubBattleUtils.js";
import { Settings, ChevronDown, ChevronUp } from "@vicons/ionicons5";
import { workerSleep } from "@/utils/workerTimer.js";
import { DEFAULT_WEIRD_TOWER_MAX_CLIMB } from "@/utils/towerClimbLimit.js";
import { getTowerActId } from "@/utils/towerActId.js";

// Import batch task modules
import {
  // Constants
  boxTypeOptions,
  fishTypeOptions,
  formationOptions,
  bossTimesOptions,
  availableTasks,
  CarresearchItem,
  FISH_TARGET,
  ARENA_TARGET,
  blackMarketWeekShops,
  blackMarketWeekTotalPrice,
  taskColumns,
  defaultSettings,
  defaultBatchSettings,
  defaultTemplate,
  defaultTaskForm,
  defaultHelperSettings,
  // Cron utilities
  validateCronField,
  validateCronExpression,
  parseCronField,
  calculateNextRuns,
  calculateNextExecutionTime,
  formatTimeDifference,
  matchesCronExpression,
  // Connection manager
  createConnectionManager,
  getActivityStatus,
  getTodayStartSec,
  isTodayAvailable,
  calculateMonthProgress,
  pickArenaTargetId,
  // Log utilities
  createLogManager,
  addTaskSaveLog,
  // Car utilities
  normalizeCars,
  gradeLabel,
  isBigPrize,
  countRacingRefreshTickets,
  shouldSendCar,
  canClaim,
  // Task factories
  createTasksHangUp,
  createTasksBottle,
  createTasksTower,
  createTasksCar,
  createTasksItem,
  createTasksDungeon,
  createTasksArena,
  createTasksStore,
  createTasksLegacy,
  createTasksFootball,
  createTasksApex,
  createTasksSaltroad,
  createTasksShidian,
  createTasksCampChallenge,
  createTasksXuanwuBlessing,
  createTasksCelebrate,
  createTasksFengyiJiangdong,
  createTasksPkRoom,
  createTasksLineupDownUp,
} from "@/utils/batch";
import {
  blackMarketItemCatalog,
  createBlackMarketPurchaseEntry,
  defaultBlackMarketPurchaseList,
  getBlackMarketDiscountedPrice,
  getBlackMarketTotalPrice,
  normalizeBlackMarketPurchaseList,
} from "@/utils/batch/blackMarketConfig";

import { merchantConfig, goldItemsConfig } from "@/utils/dreamConstants";

// Initialize token store, message service, and task runner
const tokenStore = useTokenStore();
const message = useMessage();
const weirdTowerMaxClimb = ref(DEFAULT_WEIRD_TOWER_MAX_CLIMB);
// 一键爬怪异塔：不再手动输入次数，点击按钮后弹框选择次数，点选后立即执行
const showWeirdTowerClimbModal = ref(false);
const WEIRD_TOWER_CLIMB_OPTIONS = [1, 3, 10, 99];
const startWeirdTowerClimb = (cnt) => {
  showWeirdTowerClimbModal.value = false;
  weirdTowerMaxClimb.value = cnt;
  climbWeirdTower();
};

// 排序配置（从localStorage读取，与TokenImport共享）
const savedSortConfig = localStorage.getItem("tokenSortConfig");
const sortConfig = ref(
  savedSortConfig
    ? JSON.parse(savedSortConfig)
    : {
        field: "createdAt", // 排序字段：name, server, createdAt, lastUsed, power
        direction: "asc", // 排序方向：asc, desc
      },
);

// 计算属性 - 从gameData中获取塔相关信息
const evoTowerInfo = computed(() => {
  const data = tokenStore.gameData?.evoTowerInfo || null;
  return data;
});

const weirdTowerData = computed(() => {
  return evoTowerInfo.value?.evoTower || null;
});

const currentTowerId = computed(() => {
  return weirdTowerData.value?.towerId || 0;
});

const towerEnergy = computed(() => {
  return weirdTowerData.value?.energy || 0;
});

// 获取 token 所属分组中成员最少的分组信息（用于分组排序）
const getTokenGroupSortInfo = (tokenId) => {
  const groups = tokenGroups.value.filter((g) => g.tokenIds?.includes(tokenId));
  if (groups.length === 0) return { memberCount: Infinity, groupId: "" };
  let minGroup = groups[0];
  for (const g of groups) {
    const cnt = g.tokenIds?.length || 0;
    if (cnt < (minGroup.tokenIds?.length || 0)) {
      minGroup = g;
    }
  }
  return { memberCount: minGroup.tokenIds?.length || 0, groupId: minGroup.id };
};

// 排序后的游戏角色Token列表
const sortedTokens = computed(() => {
  const result = [...gameTokens.value].sort((tokenA, tokenB) => {
    // 分组排序：按组内成员数升序，同组内按战力降序
    if (sortConfig.value.field === "group") {
      const infoA = getTokenGroupSortInfo(tokenA.id);
      const infoB = getTokenGroupSortInfo(tokenB.id);
      if (infoA.memberCount !== infoB.memberCount) {
        return infoA.memberCount - infoB.memberCount;
      }
      if (infoA.groupId !== infoB.groupId) {
        return infoA.groupId < infoB.groupId ? -1 : 1;
      }
      const powerA = tokenA.power || 0;
      const powerB = tokenB.power || 0;
      return sortConfig.value.direction === "asc"
        ? powerA - powerB
        : powerB - powerA;
    }

    let valueA, valueB;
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
      case "power":
        valueA = tokenA.power || 0;
        valueB = tokenB.power || 0;
        break;
      default:
        valueA = tokenA.name?.toLowerCase() || "";
        valueB = tokenB.name?.toLowerCase() || "";
    }

    if (valueA < valueB) {
      return sortConfig.value.direction === "asc" ? -1 : 1;
    }
    if (valueA > valueB) {
      return sortConfig.value.direction === "asc" ? 1 : -1;
    }
    return 0;
  });
  return result;
});

// 收起时只显示已选中的账号；可按已选分组过滤
const displayedTokens = computed(() => {
  let list = sortedTokens.value;
  if (
    showOnlySelectedGroupTokens.value &&
    selectedGroups.value.length > 0
  ) {
    list = list.filter((t) =>
      tokenStore
        .getTokenGroups(t.id)
        .some((g) => selectedGroups.value.includes(g.id)),
    );
  }
  if (!isAccountListCollapsed.value) return list;
  const selectedSet = new Set(selectedTokens.value);
  return list.filter((t) => selectedSet.has(t.id));
});

// 切换排序
const toggleSort = (field) => {
  if (sortConfig.value.field === field) {
    // 如果点击的是当前排序字段，则切换排序方向
    sortConfig.value.direction =
      sortConfig.value.direction === "asc" ? "desc" : "asc";
  } else {
    // 如果点击的是新的排序字段，则默认升序（分组排序默认降序：高战力优先）
    sortConfig.value.field = field;
    sortConfig.value.direction = field === "group" ? "desc" : "asc";
  }

  // 保存排序设置到localStorage
  localStorage.setItem("tokenSortConfig", JSON.stringify(sortConfig.value));
};

// 获取排序图标
const getSortIcon = (field) => {
  if (sortConfig.value.field !== field) return null;
  return sortConfig.value.direction === "asc" ? "↑" : "↓";
};

const tokens = computed(() => gameTokens.value);
const isCarActivityOpen = computed(() => {
  const now = new Date();
  const day = now.getDay();
  const hour = now.getHours();
  // 1=Mon, 2=Tue, 3=Wed; 6点之后
  return day >= 1 && day <= 3 && hour >= 6;
});
const ismengjingActivityOpen = computed(() => {
  const day = new Date().getDay();
  return day === 0 || day === 1 || day === 3 || day === 4;
});
const isbaokuActivityOpen = computed(() => {
  const day = new Date().getDay();
  return day != 1 && day != 2;
});
const isarenaActivityOpen = computed(() => {
  const hour = new Date().getHours();
  return hour >= 6 && hour < 22;
});
const getCurrentActivityWeek = computed(() => {
  const now = new Date();
  const start = new Date("2025-12-12T12:00:00"); // 起始时间：黑市周开始
  const weekDuration = 7 * 24 * 60 * 60 * 1000; // 一周毫秒数
  const cycleDuration = 3 * weekDuration; // 三周期毫秒数

  const elapsed = now - start;
  if (elapsed < 0) return null; // 活动开始前

  const cyclePosition = elapsed % cycleDuration;

  if (cyclePosition < weekDuration) {
    return "黑市周";
  } else if (cyclePosition < 2 * weekDuration) {
    return "招募周";
  } else {
    return "宝箱周";
  }
});

const isWeirdTowerActivityOpen = computed(() => {
  if (getCurrentActivityWeek.value !== "黑市周") return false;

  const now = new Date();
  const day = now.getDay();
  const hour = now.getHours();
  // 如果是周五，必须在12点之后
  if (day === 5) {
    return hour >= 12;
  }
  return true;
});

const selectedTokens = ref([]);
const tokenStatus = ref({}); // { tokenId: 'waiting' | 'running' | 'completed' | 'failed' }
const isRunning = ref(false);
const shouldStop = ref(false);
const isAccountListCollapsed = ref(false);

// =====================
// 屏幕常亮（防止iOS熄屏）
// =====================
let wakeLockSentinel = null;
let silentAudioEl = null;
const wakeLockActive = ref(false);

// 创建静音音频元素（后备方案，兼容不支持 Wake Lock API 的浏览器）
const SILENT_AUDIO_SRC =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";

const requestWakeLock = async () => {
  // 方案1：Screen Wake Lock API（iOS 16.4+ / 现代浏览器）
  if ("wakeLock" in navigator) {
    try {
      wakeLockSentinel = await navigator.wakeLock.request("screen");
      wakeLockSentinel.addEventListener("release", () => {
        console.log("[WakeLock] 已释放");
        wakeLockActive.value = false;
      });
      wakeLockActive.value = true;
      console.log("[WakeLock] Screen wake lock 已获取");
    } catch (err) {
      console.warn("[WakeLock] Wake Lock API 失败:", err.message);
    }
  }

  // 方案2：静音音频循环播放（后备方案，兼容旧版iOS）
  // iOS 不会在播放音频时自动锁屏
  if (!wakeLockActive.value) {
    try {
      if (!silentAudioEl) {
        silentAudioEl = new Audio(SILENT_AUDIO_SRC);
        silentAudioEl.loop = true;
        silentAudioEl.volume = 0.001; // 极低音量
      }
      await silentAudioEl.play();
      wakeLockActive.value = true;
      console.log("[WakeLock] 静音音频已启动（后备方案）");
    } catch (err) {
      console.warn("[WakeLock] 静音音频失败:", err.message);
    }
  }
};

const releaseWakeLock = async () => {
  if (wakeLockSentinel) {
    try {
      await wakeLockSentinel.release();
      wakeLockSentinel = null;
    } catch (err) {
      console.warn("[WakeLock] 释放失败:", err);
    }
  }
  if (silentAudioEl) {
    try {
      silentAudioEl.pause();
      silentAudioEl.currentTime = 0;
    } catch (err) {
      console.warn("[WakeLock] 停止音频失败:", err);
    }
  }
  wakeLockActive.value = false;
};

// 页面恢复可见时重新获取 wake lock（任务运行中）
const handleWakeLockVisibility = async () => {
  if (document.visibilityState === "visible" && isRunning.value) {
    await requestWakeLock();
  }
};

// 任务运行状态变化时获取/释放 wake lock
watch(isRunning, async (running) => {
  if (running) {
    await requestWakeLock();
  } else {
    await releaseWakeLock();
  }
});

// 每日重要提示（按星期）
const dailyReminder = (() => {
  const reminders = {
    0: "梦境商品",           // 周日
    1: "四圣碎片、答题、刷车", // 周一
    3: "梦境商品、答题",      // 周三
  };
  return reminders[new Date().getDay()] || "";
})();

// 换皮闯关信息
const towerOverview = ref({}); // { [tokenId]: { cleared, total } }
const towerOverviewLoading = ref(false);
const shidianOverview = ref({}); // { [tokenId]: 本周已打层数 }

// 本周十殿已打层数低于8层（仅在查询过该账号后判断）
const isShidianLow = (tokenId) =>
  Object.prototype.hasOwnProperty.call(shidianOverview.value, tokenId) &&
  shidianOverview.value[tokenId] < 8;

// 原始数据
const fullInfoLoading = ref(false);

// 场次信息（逐鹿盐山竞猜赛季）
const apexScheduleInfoLoading = ref(false);

// 十殿信息
const shidianInfoLoading = ref(false);

// 解析十殿周奖励日期键 (YYYYMMDD)
const parseDateString = (s) => {
  if (!s || s.length < 8) return null;
  return new Date(
    parseInt(s.substring(0, 4)),
    parseInt(s.substring(4, 6)) - 1,
    parseInt(s.substring(6, 8)),
  );
};

// 是否同一周（周一为一周开始）
const isSameWeek = (a, b) => {
  if (!a || !b) return false;
  const startOfWeek = (d) => {
    const c = new Date(d);
    const day = (c.getDay() + 6) % 7;
    c.setDate(c.getDate() - day);
    c.setHours(0, 0, 0, 0);
    return c;
  };
  return startOfWeek(a).getTime() === startOfWeek(b).getTime();
};

// 查询选中账号本周十殿层数并写入日志
const fetchShidianOverview = async () => {
  const targetIds =
    selectedTokens.value.length > 0
      ? [...selectedTokens.value]
      : tokens.value.map((t) => t.id);
  if (targetIds.length === 0) {
    message.warning("没有可查询的账号");
    return;
  }
  shidianInfoLoading.value = true;
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始查询十殿信息(${targetIds.length}个账号) ===`,
    type: "info",
  });
  const rows = [];
  try {
    for (const tokenId of targetIds) {
      if (shouldStop.value) break;
      const token = tokens.value.find((t) => t.id === tokenId);
      const name = token ? token.name : tokenId;
      try {
        await ensureConnection(tokenId);
        const roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
        const roleId = roleInfo?.role?.roleId
          ? String(roleInfo.role.roleId)
          : tokenId;
        const res = await tokenStore.sendMessageWithPromise(
          tokenId,
          "nightmare_getroleinfo",
          { roleId: parseInt(roleId) },
          8000,
        );
        const nm = res?.nightMareData || res?.nightmareData || {};
        const weekAward = nm.weekAward || res?.weekAward;
        // 仅统计属于本周的周奖励数据（与 ShiDianCard 一致），跨周数据清零
        let finalLevel = 0;
        if (weekAward && typeof weekAward === "object") {
          for (const key of Object.keys(weekAward).sort().reverse()) {
            const date = parseDateString(key);
            if (date && isSameWeek(new Date(), date)) {
              finalLevel = Number(weekAward[key]?.maxLevel) || 0;
              break;
            }
          }
        }
        shidianOverview.value = { ...shidianOverview.value, [tokenId]: finalLevel };
        rows.push([name, finalLevel < 8 ? `${finalLevel} ⚠️` : `${finalLevel}`]);
      } catch (e) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${name} 查询十殿信息失败: ${e?.message || e}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    }
  } finally {
    shidianInfoLoading.value = false;
    if (rows.length > 0) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `【十殿信息】${rows.length} 个账号`,
        table: {
          header: "本周已打到的最高层数（⚠️ 未满 8 层）",
          columns: ["账号", "本周层数"],
          rows,
        },
        type: "info",
      });
    }
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 十殿信息查询完成 ===`,
      type: "info",
    });
  }
};

// 消耗信息
const consumptionInfoLoading = ref(false);

// 在对象中递归查找名为 key 的属性值（兼容该字段位于响应不同层级的情况）
const deepFindKey = (obj, key, depth = 0) => {
  if (!obj || typeof obj !== "object" || depth > 6) return undefined;
  if (Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
  for (const v of Object.values(obj)) {
    if (v && typeof v === "object") {
      const r = deepFindKey(v, key, depth + 1);
      if (r !== undefined) return r;
    }
  }
  return undefined;
};

// 数值按「万」显示，保留 1 位小数（如 50000 → 5.0w）
const formatWan = (value) => {
  const n = Number(value) || 0;
  return `${(n / 10000).toFixed(1)}w`;
};

// 查询选中账号的消耗活动进度并写入日志（读取 activity_get 的 commonActivityInfo）
const fetchConsumptionInfo = async () => {
  const targetIds =
    selectedTokens.value.length > 0
      ? [...selectedTokens.value]
      : tokens.value.map((t) => t.id);
  if (targetIds.length === 0) {
    message.warning("没有可查询的账号");
    return;
  }
  consumptionInfoLoading.value = true;
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始查询消耗信息(${targetIds.length}个账号) ===`,
    type: "info",
  });
  const weekType = currentWeekType.value;
  const isBoxWeek = weekType === "宝箱周";
  const isRecruitWeek = weekType === "招募周";
  const rows = [];
  try {
    for (const tokenId of targetIds) {
      if (shouldStop.value) break;
      const token = tokens.value.find((t) => t.id === tokenId);
      const name = token ? token.name : tokenId;
      try {
        await ensureConnection(tokenId);
        // 拉取角色信息：金砖库存 + 本周活动消耗
        const roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
        const diamond = roleInfo?.role?.diamond ?? 0;

        // 宝箱周：宝箱消耗(activity:open:box) + 白玉消耗(wa:wd)，递归查找兼容字段位置
        if (isBoxWeek) {
          const boxConsumption =
            Number(deepFindKey(roleInfo, "activity:open:box")) || 0;
          const wdConsumption = Number(deepFindKey(roleInfo, "wa:wd")) || 0;

          // 宝箱达标仅一档 8000
          const boxTiers = [8000];
          let boxReached = 0;
          for (const t of boxTiers) {
            if (boxConsumption >= t) boxReached = t;
            else break;
          }
          const boxCurrentTier = boxReached
            ? `${boxReached}`
            : "未达到最低档";

          // 白玉达标档位：10w-100w、125w、150w
          const wdTiers = [
            100000, 200000, 300000, 400000, 500000, 600000, 700000, 800000,
            900000, 1000000, 1250000, 1500000,
          ];
          let wdReached = 0;
          for (const t of wdTiers) {
            if (wdConsumption >= t) wdReached = t;
            else break;
          }
          const wdCurrentTier = wdReached
            ? `${wdReached / 10000}w`
            : "未达到最低档";

          rows.push([
            name,
            `${boxConsumption}`,
            boxCurrentTier,
            `${wdConsumption}`,
            wdCurrentTier,
            formatWan(diamond),
          ]);
        } else {
          // 招募周显示贝壳消耗(wa:pearl)，其余周维持金砖消耗(wa:diamond)
          const weekConsumption =
            Number(
              deepFindKey(roleInfo, isRecruitWeek ? "wa:pearl" : "wa:diamond"),
            ) || 0;
          // 档位信息：招募周贝壳仅 200 一档；金砖为多档
          const tiers = isRecruitWeek
            ? [200]
            : [1000, 5000, 10000, 15000, 20000, 35000, 50000, 75000, 100000];
          let reached = 0;
          for (const t of tiers) {
            if (weekConsumption >= t) reached = t;
            else break;
          }
          const currentTier = reached
            ? `${isRecruitWeek ? "" : "￥"}${reached}`
            : "未达到最低档";
          const nextTierObj = tiers.find((t) => t > weekConsumption);
          const nextInfo = nextTierObj
            ? `${nextTierObj}（差 ${Math.max(0, nextTierObj - weekConsumption)}）`
            : "已满档";
          rows.push([
            name,
            `${weekConsumption}`,
            currentTier,
            nextInfo,
            formatWan(diamond),
          ]);
        }
      } catch (e) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${name} 查询消耗信息失败: ${e?.message || e}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    }
  } finally {
    consumptionInfoLoading.value = false;
    if (rows.length > 0) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `【消耗信息】${weekType} · ${rows.length} 个账号`,
        table: {
          header: isBoxWeek
            ? "本周消耗与达标档位"
            : `本周${isRecruitWeek ? "贝壳" : "金砖"}消耗与达标档位`,
          columns: isBoxWeek
            ? ["账号", "宝箱消耗", "宝箱档位", "白玉消耗", "白玉档位", "金砖"]
            : [
                "账号",
                isRecruitWeek ? "贝壳消耗" : "金砖消耗",
                "当前档位",
                "下一档",
                "金砖",
              ],
          rows,
        },
        type: "info",
      });
    }
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 消耗信息查询完成 ===`,
      type: "info",
    });
  }
};

// =====================
// 金鱼资源：金鱼竿 / 招募令 / 宝箱积分(格内展示各宝箱数量 + 总积分) / 金砖
// =====================
const fishResourceLoading = ref(false);

// 资源图标（金砖为项目内置 SVG，其余复用现有图标资源）
const resourceIcon = (path) =>
  import.meta.env.BASE_URL + path.replace(/^\//, "");

// 宝箱积分折算权重：木质 1 / 青铜 10 / 黄金 20 / 铂金 50
const BOX_POINT_WEIGHTS = [
  [2001, 1, "木质宝箱", "/box/mzbx.png"],
  [2002, 10, "青铜宝箱", "/box/qtbx.png"],
  [2003, 20, "黄金宝箱", "/box/hjbx.png"],
  [2004, 50, "铂金宝箱", "/box/bjbx.png"],
];

// 数值按「万」显示，保留 2 位小数（如 123456 → 12.35w）
const formatWan2 = (value) => `${((Number(value) || 0) / 10000).toFixed(2)}w`;

// 从 role.items 中读取道具数量（兼容 number / {quantity|num|count} 结构）
const pickItemQuantity = (items, itemId) => {
  if (!items || typeof items !== "object") return 0;
  const node = items[String(itemId)] ?? items[itemId];
  if (node == null) return 0;
  if (typeof node === "number") return Number(node) || 0;
  if (typeof node === "object") {
    return Number(node.quantity ?? node.num ?? node.count ?? 0) || 0;
  }
  return Number(node) || 0;
};

// 查询选中账号的金鱼资源并以表格写入日志（表格表头带资源图标）
const fetchFishResource = async () => {
  const targetIds =
    selectedTokens.value.length > 0 ? [...selectedTokens.value] : [];
  if (targetIds.length === 0) {
    message.warning("没有可查询的账号");
    return;
  }
  fishResourceLoading.value = true;
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始查询金鱼资源(${targetIds.length}个账号) ===`,
    type: "info",
  });
  const rows = new Array(targetIds.length);
  try {
    // 并发查询（连接槽位由 ensureConnection 内部按 maxActive 限流）
    await Promise.all(
      targetIds.map(async (tokenId, index) => {
        if (shouldStop.value) return;
        const token = tokens.value.find((t) => t.id === tokenId);
        const name = token ? token.name : tokenId;
        try {
          await ensureConnection(tokenId);
          const roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
          const role = roleInfo?.role || {};
          const items = role.items || {};

          const diamond = Number(role.diamond ?? 0) || 0;
          const goldRod = pickItemQuantity(items, 1012);
          const recruitOrder = pickItemQuantity(items, 1001);
          const boxCounts = BOX_POINT_WEIGHTS.map(([id]) =>
            pickItemQuantity(items, id),
          );
          const boxPoints = BOX_POINT_WEIGHTS.reduce(
            (sum, [, weight], i) => sum + boxCounts[i] * weight,
            0,
          );

          rows[index] = [
            name,
            `${goldRod}`,
            `${recruitOrder}`,
            // 宝箱积分格内并排展示各类宝箱数量 + 总积分(可换行)
            {
              parts: [
                ...BOX_POINT_WEIGHTS.map(([, , text, icon], i) => ({
                  icon: resourceIcon(icon),
                  text: `${boxCounts[i]}`,
                  title: text,
                })),
                {
                  // zsbx.png 本身就是宝箱造型，和前面4种箱子图标视觉上分不清，
                  // 总积分改用文字前缀区分
                  text: `总积分 ${formatWan2(boxPoints)}`,
                  title: "宝箱积分",
                },
              ],
            },
            formatWan2(diamond),
          ];
        } catch (e) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${name} 查询金鱼资源失败: ${e?.message || e}`,
            type: "error",
          });
        } finally {
          tokenStore.closeWebSocketConnection(tokenId);
          releaseConnectionSlot();
        }
      }),
    );
  } finally {
    fishResourceLoading.value = false;
    const finalRows = rows.filter((row) => Array.isArray(row));
    if (finalRows.length > 0) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `【金鱼资源】${finalRows.length} 个账号`,
        table: {
          header: "金鱼资源（金鱼竿 / 招募令 / 宝箱积分[各宝箱数量·总积分] / 金砖）",
          columns: [
            "账号",
            { text: "金鱼竿", icon: resourceIcon("/fish/hjyg.png") },
            { text: "招募令", icon: resourceIcon("/icons/zml.png") },
            { text: "宝箱积分", icon: resourceIcon("/box/zsbx.png") },
            { text: "金砖", icon: resourceIcon("/icons/jinzhuan.svg") },
          ],
          rows: finalRows,
        },
        type: "info",
      });
    }
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 金鱼资源查询完成 ===`,
      type: "info",
    });
  }
};

// =====================
// 拿鱼进度：悬赏活动 5 项累计任务（招募/宝箱/捕获/盐罐/金砖）
// 数据来源 activity_get 的 commonActivityInfo[活动ID].task（键为 MissionType：1招募 2宝箱 3捕获 4盐罐 5金砖）
// =====================
const fishProgressLoading = ref(false);

// 各任务档位阈值（与游戏内任务配置一致，20 档/项）
const BOUNTY_TASKS = [
  {
    id: 1,
    name: "招募",
    tiers: [80, 160, 240, 320, 400, 560, 720, 880, 1040, 1200, 1440, 1680, 1920, 2160, 2400, 2720, 3040, 3360, 3680, 4000],
  },
  {
    id: 2,
    name: "宝箱",
    tiers: [2000, 4000, 6000, 8000, 10000, 14000, 18000, 22000, 26000, 30000, 36000, 42000, 48000, 54000, 60000, 68000, 76000, 84000, 92000, 100000],
  },
  {
    id: 3,
    name: "捕获",
    tiers: [25, 50, 75, 125, 175, 225, 300, 375, 450, 525, 625, 725, 825, 925, 1050, 1175, 1300, 1450, 1600, 1750],
  },
  {
    id: 4,
    name: "盐罐",
    tiers: [3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36, 39, 42, 45, 48, 51, 54, 57, 60],
  },
  {
    id: 5,
    name: "金砖",
    tiers: [10000, 20000, 30000, 40000, 50000, 70000, 90000, 110000, 130000, 150000, 180000, 210000, 240000, 270000, 300000, 340000, 380000, 420000, 460000, 500000],
  },
];
const BOUNTY_TIER_TOTAL = BOUNTY_TASKS.reduce(
  (sum, task) => sum + task.tiers.length,
  0,
);

// 物品字典（与 ClubCarKing.vue / CarTaskCard.vue 的 itemMapping 保持一致，未收录的回退显示原始 itemId）
const ITEM_NAMES = {
  1001: "招募令",
  1003: "进阶石",
  1006: "精铁",
  1007: "竞技场门票",
  1008: "木柴火把",
  1009: "青铜火把",
  1010: "咸神火把",
  1011: "普通鱼竿",
  1012: "黄金鱼竿",
  1013: "珍珠",
  1014: "军团币",
  1016: "晶石",
  1017: "复活丹",
  1019: "盐靛",
  1020: "皮肤币",
  1021: "扫荡魔毯",
  1022: "白玉",
  1023: "彩玉",
  1026: "扳手",
  1033: "贝壳",
  1035: "金盐靛",
  10002: "蓝玉",
  10003: "红玉",
  10101: "四圣碎片",
  2001: "木制宝箱",
  2002: "青铜宝箱",
  2003: "黄金宝箱",
  2004: "铂金宝箱",
  2005: "钻石宝箱",
  2101: "助威币",
  3001: "金币袋子",
  3002: "金砖袋子",
  3005: "紫色随机碎片",
  3006: "橙色随机碎片",
  3007: "红色随机碎片",
  3008: "精铁袋子",
  3009: "进阶袋子",
  3010: "梦魇袋子",
  3011: "白玉袋子",
  3012: "扳手袋子",
  3020: "聚宝盆",
  3021: "豪华聚宝盆",
  3201: "红色万能碎片",
  3302: "橙色万能碎片",
  35002: "刷新券",
  35009: "零件",
  5286: "蜜饯",
  5287: "玉盏",
  5303: "蜜饯",
  5304: "盐罐",
  37001: "怪异塔钥匙",
};

// 从 Map 或普通对象中按数字键取值
const readNumberKey = (container, key) => {
  if (!container) return undefined;
  if (typeof container.get === "function") {
    const byNumber = container.get(key);
    return byNumber !== undefined ? byNumber : container.get(String(key));
  }
  return container[key] !== undefined ? container[key] : container[String(key)];
};

// 读取 Map / 普通对象的键列表
const readKeyList = (container) => {
  if (!container) return [];
  if (typeof container.get === "function") return Array.from(container.keys());
  return Object.keys(container);
};

// 深度查找 commonActivityInfo（活动数据可能挂在 activity / body 等不同层级）
const findCommonActivityInfo = (node, depth = 0) => {
  if (!node || typeof node !== "object" || depth > 4) return null;
  if (node.commonActivityInfo) return node.commonActivityInfo;
  for (const value of Object.values(node)) {
    if (value && typeof value === "object") {
      const found = findCommonActivityInfo(value, depth + 1);
      if (found) return found;
    }
  }
  return null;
};

const readActivityEntries = (common) =>
  typeof common?.get === "function"
    ? Array.from(common.entries())
    : Object.entries(common || {});

// 定位悬赏/金鱼活动（task 的键即 MissionType：1招募 2宝箱 3捕获 4盐罐 5金砖）。
// 服务端可能省略进度为 0 / 未变化的任务键（实测有账号只返回 2~5），
// 所以只要命中任意一个已知任务键即视为候选，按命中数打分取最优，
// 再兜底用 record 的 missionId 范围（旧悬赏 1~100、元旦盐罐 161~220）识别。
const pickBountyActivity = (result) => {
  const common = findCommonActivityInfo(result);
  if (!common) return null;
  let best = null;
  for (const [rawId, item] of readActivityEntries(common)) {
    const knownCount = readKeyList(item?.task)
      .map((key) => Number(key))
      .filter((key) => BOUNTY_TASKS.some((task) => task.id === key)).length;
    const recordKeys = readKeyList(item?.record).map((key) => Number(key));
    const recordInBountyRange =
      recordKeys.length > 0 &&
      recordKeys.every(
        (key) => (key >= 1 && key <= 100) || (key >= 161 && key <= 220),
      );
    if (knownCount === 0 && !recordInBountyRange) continue;
    const score = knownCount * 2 + (recordInBountyRange ? 1 : 0);
    if (!best || score > best.score) best = { score, rawId, item };
  }
  if (!best) return null;
  return {
    activityId: Number.isNaN(Number(best.rawId))
      ? best.rawId
      : Number(best.rawId),
    task: best.item?.task,
    record: best.item?.record,
  };
};

// 定位失败时输出实际结构，便于排查（活动ID / 任务键 / 已领记录数）
const describeActivityShape = (result) => {
  const common = findCommonActivityInfo(result);
  if (!common) {
    return `未找到 commonActivityInfo（顶层键: ${Object.keys(result || {}).join(",") || "无"}）`;
  }
  const entries = readActivityEntries(common);
  const detail = entries
    .map(([id, item]) => {
      const taskKeys = readKeyList(item?.task).join("/") || "-";
      const recordCount = readKeyList(item?.record).length;
      return `${id}(task:${taskKeys} record:${recordCount})`;
    })
    .join("；");
  return `共${entries.length}个活动: ${detail}`;
};

// 单项进度：已完成档数 + 下一档目标
const calcBountyProgress = (tiers, current) => {
  let done = 0;
  for (const tier of tiers) {
    if (current >= tier) done++;
    else break;
  }
  const next = tiers.find((tier) => tier > current);
  return { done, next };
};

// 查询选中账号的拿鱼（悬赏）进度并以表格写入日志
const fetchFishProgress = async () => {
  const targetIds =
    selectedTokens.value.length > 0 ? [...selectedTokens.value] : [];
  if (targetIds.length === 0) {
    message.warning("没有可查询的账号");
    return;
  }
  fishProgressLoading.value = true;
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始查询拿鱼进度(${targetIds.length}个账号) ===`,
    type: "info",
  });
  const rows = new Array(targetIds.length);
  try {
    // 并发查询（连接槽位由 ensureConnection 内部按 maxActive 限流）
    await Promise.all(
      targetIds.map(async (tokenId, index) => {
        if (shouldStop.value) return;
        const token = tokens.value.find((t) => t.id === tokenId);
        const name = token ? token.name : tokenId;
        try {
          await ensureConnection(tokenId);
          const result = await tokenStore.sendMessageWithPromise(
            tokenId,
            "activity_get",
            {},
            10000,
          );
          const activity = pickBountyActivity(result);
          const tasks = activity?.task;
          if (!tasks) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${name} 未获取到悬赏活动数据（活动可能未开启）: ${describeActivityShape(result)}`,
              type: "warning",
            });
            return;
          }

          let tierDone = 0;
          const cells = BOUNTY_TASKS.map((task) => {
            const current = Number(readNumberKey(tasks, task.id)) || 0;
            const { done, next } = calcBountyProgress(task.tiers, current);
            tierDone += done;
            return next === undefined ? `${current}/已满` : `${current}/${next}`;
          });
          rows[index] = [name, ...cells, `${tierDone}/${BOUNTY_TIER_TOTAL}`];
        } catch (e) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${name} 查询拿鱼进度失败: ${e?.message || e}`,
            type: "error",
          });
        } finally {
          tokenStore.closeWebSocketConnection(tokenId);
          releaseConnectionSlot();
        }
      }),
    );
  } finally {
    fishProgressLoading.value = false;
    const finalRows = rows.filter((row) => Array.isArray(row));
    if (finalRows.length > 0) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `【拿鱼进度】${finalRows.length} 个账号`,
        table: {
          header: "拿鱼进度（悬赏：当前/下一档）",
          columns: [
            "账号",
            ...BOUNTY_TASKS.map((task) => task.name),
            "已完成档位",
          ],
          rows: finalRows,
        },
        type: "info",
      });
    }
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 拿鱼进度查询完成 ===`,
      type: "info",
    });
  }
};

// =====================
// 一键领金鱼道具：领取悬赏已达成但未领取的档位奖励
// 命令 activity_claimtaskreward {activityId, missionId}
// missionId = (任务类型-1)*20 + 档位序号
// =====================
const fishClaimLoading = ref(false);

// 汇总响应里的奖励道具
const sumRewardItems = (resp) => {
  const gained = new Map();
  const list = resp?.reward || resp?.body?.reward || [];
  for (const item of list) {
    const itemId = item?.itemId;
    if (!itemId) continue;
    const value = Number(item?.value) || 0;
    gained.set(itemId, (gained.get(itemId) || 0) + value);
  }
  return gained;
};

// 批量领取选中账号的金鱼道具（盐罐达标奖励）
// 服务端档位 missionId 为分段连续 id（旧悬赏 1~100、元旦盐罐 161 起，实测 161~167 连领）,
// 已领记录(record)是段内前缀。逐个尝试领取, 服务端拒绝(档位未解锁)即认为该段已领完, 跳下一段。
const FISH_CLAIM_BLOCKS = [
  [1, 100],
  [161, 220],
];
const claimFishRewards = async () => {
  const targetIds =
    selectedTokens.value.length > 0 ? [...selectedTokens.value] : [];
  if (targetIds.length === 0) {
    message.warning("没有可操作的账号");
    return;
  }
  fishClaimLoading.value = true;
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始一键领取金鱼道具(${targetIds.length}个账号) ===`,
    type: "info",
  });
  const rows = [];
  try {
    for (const tokenId of targetIds) {
      if (shouldStop.value) break;
      const token = tokens.value.find((t) => t.id === tokenId);
      const name = token ? token.name : tokenId;
      try {
        await ensureConnection(tokenId);
        const result = await tokenStore.sendMessageWithPromise(
          tokenId,
          "activity_get",
          {},
          10000,
        );
        const activity = pickBountyActivity(result);
        if (!activity) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${name} 未获取到悬赏活动数据（活动可能未开启）: ${describeActivityShape(result)}`,
            type: "warning",
          });
          continue;
        }

        const claimedIds = new Set(
          readKeyList(activity.record).map((key) => Number(key)),
        );
        const gained = new Map();
        let claimed = 0;
        for (const [start, end] of FISH_CLAIM_BLOCKS) {
          for (let missionId = start; missionId <= end; missionId++) {
            if (shouldStop.value) break;
            if (claimedIds.has(missionId)) continue;
            try {
              const resp = await tokenStore.sendMessageWithPromise(
                tokenId,
                "activity_claimtaskreward",
                { activityId: activity.activityId, missionId },
                8000,
              );
              for (const [itemId, value] of sumRewardItems(resp)) {
                gained.set(itemId, (gained.get(itemId) || 0) + value);
              }
              claimed++;
              claimedIds.add(missionId);
            } catch (e) {
              // 该段首个领不了的档位出现, 说明后续档位均未解锁, 结束此段
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, 150));
          }
          if (shouldStop.value) break;
        }

        if (claimed === 0) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${name} 无待领取档位（已达成均已领取）`,
            type: "info",
          });
          continue;
        }

        const gainedText =
          gained.size === 0
            ? "—"
            : Array.from(gained.entries())
                .map(
                  ([itemId, value]) =>
                    `${ITEM_NAMES[itemId] || itemId}×${value}`,
                )
                .join("、");
        rows.push([name, `${claimed}`, gainedText]);
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${name} 金鱼道具领取完成: ${claimed} 档`,
          type: "success",
        });
      } catch (e) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${name} 一键领取金鱼道具失败: ${e?.message || e}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    }
  } finally {
    fishClaimLoading.value = false;
    if (rows.length > 0) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `【一键领金鱼道具】${rows.length} 个账号`,
        table: {
          header: "一键领金鱼道具（盐罐达标奖励）",
          columns: ["账号", "本次领取", "获得道具"],
          rows,
        },
        type: "info",
      });
    }
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 金鱼道具领取结束 ===`,
      type: "info",
    });
  }
};

// =====================
// 道具投票：消耗蜜饯（元旦活动 itemId 5303）投票
// 命令 autumn_useitem {itemNum}，响应的 roleAutumn.distance 为投后距离
// =====================
const AUTUMN_ITEM_ID = 5303;
const AUTUMN_VOTE_LOG_KEY = "autumn_vote_log_v1";
const autumnVoteCount = ref(1);
const autumnVoteLoading = ref(false);

// 按天记录本工具投出的蜜饯数：{ "2026-09-25": { [tokenId]: 3 } }
const autumnVoteLog = ref({});
try {
  autumnVoteLog.value =
    JSON.parse(localStorage.getItem(AUTUMN_VOTE_LOG_KEY) || "{}") || {};
} catch {
  autumnVoteLog.value = {};
}

const autumnTodayKey = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const autumnTodayVotes = (tokenId) =>
  Number(autumnVoteLog.value?.[autumnTodayKey()]?.[tokenId] || 0);

const addAutumnTodayVotes = (tokenId, count) => {
  const day = autumnTodayKey();
  const dayLog = { ...(autumnVoteLog.value?.[day] || {}) };
  dayLog[tokenId] = Number(dayLog[tokenId] || 0) + count;
  autumnVoteLog.value = { ...autumnVoteLog.value, [day]: dayLog };
  try {
    localStorage.setItem(
      AUTUMN_VOTE_LOG_KEY,
      JSON.stringify(autumnVoteLog.value),
    );
  } catch {}
};

const autumnQueryLoading = ref(false);

// 排行榜里找本人记录（distance/score 即已投蜜饯数; 排名优先取响应顶层的 myRank）
const pickAutumnRankEntry = (resp, roleId) => {
  const list = resp?.list || resp?.roleList || resp?.rankList || [];
  if (!Array.isArray(list)) return null;
  const rid = String(roleId);
  const index = list.findIndex(
    (item) =>
      String(item?.roleId ?? item?.roleID ?? "") === rid ||
      String(item?.id ?? "") === rid,
  );
  if (index === -1) return null;
  return { entry: list[index], index: index + 1 };
};

// 查询当前排名（未上榜/查询失败返回 "—"）
const fetchAutumnRank = async (tokenId) => {
  try {
    const rankResp = await tokenStore.sendMessageWithPromise(
      tokenId,
      "autumn_getrolerank",
      {},
      10000,
    );
    const mine = rankResp?.myRank || rankResp?.body?.myRank || null;
    const rankNo = Number(mine?.rank ?? NaN);
    if (Number.isFinite(rankNo) && rankNo > 0) return `${rankNo}`;
  } catch (e) {}
  return "—";
};

// 查询已选账号的：剩余蜜饯（服务端道具 5303）+ 已投蜜饯 + 当前排名（服务端排行榜）
const queryAutumnVotes = async () => {
  const targetIds =
    selectedTokens.value.length > 0 ? [...selectedTokens.value] : [];
  if (targetIds.length === 0) {
    message.warning("没有可查询的账号");
    return;
  }
  autumnQueryLoading.value = true;
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始查询道具投票已投(${targetIds.length}个账号) ===`,
    type: "info",
  });
  const rows = new Array(targetIds.length);
  try {
    // 并发查询（连接槽位由 ensureConnection 内部按 maxActive 限流）
    await Promise.all(
      targetIds.map(async (tokenId, index) => {
        if (shouldStop.value) return;
        const token = tokens.value.find((t) => t.id === tokenId);
        const name = token ? token.name : tokenId;
        try {
          await ensureConnection(tokenId);
          const roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
          const role = roleInfo?.role || {};
          const remain = pickItemQuantity(role.items, AUTUMN_ITEM_ID);
          const roleId = role.roleId ? String(role.roleId) : null;

          let voted = "—";
          let rank = "—";
          if (roleId) {
            const rankResp = await tokenStore.sendMessageWithPromise(
              tokenId,
              "autumn_getrolerank",
              {},
              10000,
            );
            // 未上榜时响应为空对象; 上榜后 myRank 恒存在(可能不在 list 里), 优先用它
            const found = pickAutumnRankEntry(rankResp, roleId);
            const mine = rankResp?.myRank || null;
            const dist = Number(
              mine?.distance ??
                found?.entry?.distance ??
                found?.entry?.score ??
                rankResp?.roleAutumn?.distance ??
                NaN,
            );
            const rankNo = Number(mine?.rank ?? found?.entry?.rank ?? NaN);
            if (Number.isFinite(dist)) voted = `${dist}`;
            if (Number.isFinite(rankNo) && rankNo > 0) rank = `${rankNo}`;
          }
          rows[index] = [name, `${remain}`, voted, rank];
        } catch (e) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${name} 查询道具投票失败: ${e?.message || e}`,
            type: "error",
          });
        } finally {
          tokenStore.closeWebSocketConnection(tokenId);
          releaseConnectionSlot();
        }
      }),
    );
  } finally {
    autumnQueryLoading.value = false;
    const finalRows = rows.filter((row) => Array.isArray(row));
    if (finalRows.length > 0) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `【道具投票】${finalRows.length} 个账号（已投取自服务端排行榜 distance，排名为当前队伍在榜名次，不在榜则显示 —）`,
        table: {
          header: "道具投票已投查询",
          columns: ["账号", "剩余", "已投", "当前排名"],
          rows: finalRows,
        },
        type: "info",
      });
    }
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 道具投票查询完成 ===`,
      type: "info",
    });
  }
};

const autumnVote = async () => {
  const targetIds =
    selectedTokens.value.length > 0 ? [...selectedTokens.value] : [];
  const itemNum = Math.floor(Number(autumnVoteCount.value) || 0);
  if (targetIds.length === 0) {
    message.warning("没有可操作的账号");
    return;
  }
  if (itemNum <= 0) {
    message.warning("请输入投票数量");
    return;
  }
  autumnVoteLoading.value = true;
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始道具投票(${targetIds.length}个账号, 每个 ${itemNum} 票) ===`,
    type: "info",
  });
  const rows = [];
  try {
    for (const tokenId of targetIds) {
      if (shouldStop.value) break;
      const token = tokens.value.find((t) => t.id === tokenId);
      const name = token ? token.name : tokenId;
      try {
        await ensureConnection(tokenId);
        const roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
        const owned = Number(
          roleInfo?.role?.items?.[AUTUMN_ITEM_ID]?.quantity || 0,
        );
        if (owned <= 0) {
          const rank = await fetchAutumnRank(tokenId);
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${name} 投票道具不足(现有 ${owned})，已跳过${rank === "—" ? "" : `，当前排名 第${rank}`}`,
            type: "warning",
          });
          rows.push([
            name,
            `${autumnTodayVotes(tokenId)}`,
            "—",
            `${owned}`,
            "道具不足",
            rank,
          ]);
          continue;
        }
        // 输入数量超过剩余蜜饯时，以剩余数量为上限（不终止投票）
        const useNum = Math.min(itemNum, owned);
        if (useNum < itemNum) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${name} 输入 ${itemNum} 票超过剩余 ${owned}，本次按 ${useNum} 票投票`,
            type: "warning",
          });
        }

        const resp = await tokenStore.sendMessageWithPromise(
          tokenId,
          "autumn_useitem",
          { itemNum: useNum },
          8000,
        );
        const roleAutumn = resp?.roleAutumn || resp?.body?.roleAutumn || {};
        const distance = Number(roleAutumn.distance) || 0;
        const remain = Number(
          resp?.role?.items?.[AUTUMN_ITEM_ID]?.quantity ?? owned - useNum,
        );
        const gained = sumRewardItems(resp);
        const gainedText =
          gained.size === 0
            ? "—"
            : Array.from(gained.entries())
                .map(
                  ([itemId, value]) => `${ITEM_NAMES[itemId] || itemId}×${value}`,
                )
                .join("、");
        addAutumnTodayVotes(tokenId, useNum);
        // 投票响应不带排名, 补一次排行榜查询（游戏客户端同款流程）
        const rank = await fetchAutumnRank(tokenId);
        rows.push([
          name,
          `${autumnTodayVotes(tokenId)}`,
          `${distance}`,
          `${remain}`,
          gainedText,
          rank,
        ]);
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${name} 投票成功: 投出 ${useNum} 票，今日已投 ${autumnTodayVotes(tokenId)}，当前距离 ${distance}，剩余 ${remain}${rank === "—" ? "，未上榜" : `，当前排名 第${rank}`}（服务端 itemNum=${roleAutumn.itemNum ?? "-"}, lastUseItemNum=${roleAutumn.lastUseItemNum ?? "-"}）`,
          type: "success",
        });
      } catch (e) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${name} 道具投票失败: ${e?.message || e}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    }
  } finally {
    autumnVoteLoading.value = false;
    if (rows.length > 0) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `【道具投票】${rows.length} 个账号`,
        table: {
          header: "道具投票",
          columns: [
            "账号",
            "今日已投",
            "当前距离",
            "剩余",
            "获得道具",
            "当前排名",
          ],
          rows,
        },
        type: "info",
      });
    }
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 道具投票结束 ===`,
      type: "info",
    });
  }
};

// =====================
// 领取挂机：加钟次数（默认2，0=仅领取不加钟）
// =====================
const hangUpAddTimes = ref(2);
// 领取挂机 / 一键加钟：不再在工具栏输入次数，改为点击按钮后弹框选择 0~4，
// 点选数字后立即执行整个操作。
const showHangUpModal = ref(false);
const hangUpModalMode = ref("claim"); // claim = 领取挂机, add = 一键加钟
const HANGUP_TIME_OPTIONS = [0, 1, 2, 3, 4];
const hangUpModalTitle = computed(() =>
  hangUpModalMode.value === "claim" ? "领取挂机 - 选择加钟次数" : "一键加钟 - 选择次数",
);
const openHangUpModal = (mode) => {
  hangUpModalMode.value = mode;
  showHangUpModal.value = true;
};
const startHangUpTask = (times) => {
  showHangUpModal.value = false;
  hangUpAddTimes.value = times;
  if (hangUpModalMode.value === "claim") {
    claimHangUpRewards(times);
  } else {
    batchAddHangUpTime(times);
  }
};
// 兑换码（批量兑换，默认 wuzhounian2026）
const cdkCode = ref("wuzhounian2026");

// =====================
// 金砖周（黑市周）判断
// 以 2026-06-19（周五）为基准，3周循环：黑市周(金砖)→招募周→宝箱周
// =====================
const getWeekOffset = () => {
  const baseFriday = new Date("2026-06-19T00:00:00").getTime();
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  const now = new Date();
  const day = now.getDay(); // 0=Sun, 5=Fri
  const diffToFriday = (day - 5 + 7) % 7;
  const cycleFriday = new Date(now);
  cycleFriday.setHours(0, 0, 0, 0);
  cycleFriday.setDate(cycleFriday.getDate() - diffToFriday);
  return Math.round((cycleFriday.getTime() - baseFriday) / weekMs);
};

const isGoldBrickWeek = () => getWeekOffset() % 3 === 0;

// 当前周类型文字
const currentWeekType = computed(() => {
  const mod = ((getWeekOffset() % 3) + 3) % 3;
  const types = ["黑市周", "招募周", "宝箱周"];
  return types[mod];
});

// =====================
// 战斗力缓存（按账号）
// =====================
const tokenPowerMap = ref({}); // { [tokenId]: { power, powerText, updatedAt } }
const isRefreshingPower = ref(false);

// 写入战斗力缓存（同时持久化到 tokenStore，确保页面刷新后仍可读取）
const updateTokenPower = (tokenId, power) => {
  if (!tokenId || power == null) return;
  tokenPowerMap.value[tokenId] = {
    power,
    powerText: formatPower(power),
    updatedAt: new Date().toLocaleString(),
  };
  // 同步写入 tokenStore（useLocalStorage 会自动持久化到 localStorage）
  tokenStore.updateToken(tokenId, {
    power,
    powerUpdatedAt: new Date().toISOString(),
  });
  // 显式触发 gameTokens ref 的依赖更新，确保 sortedTokens 等 computed 重新计算
  triggerRef(gameTokens);
};

// 刷新选中账号的战斗力（若无选中则刷新全部）
const refreshTokenPower = async () => {
  const targetIds =
    selectedTokens.value.length > 0
      ? [...selectedTokens.value]
      : tokens.value.map((t) => t.id);

  if (targetIds.length === 0) {
    message.warning("没有可刷新的账号");
    return;
  }

  isRefreshingPower.value = true;
  let successCount = 0;
  let failCount = 0;
  const rows = [];

  // 串行处理，受连接池限流（avoidConnectionSlot 内部已限制并发）
  for (const tokenId of targetIds) {
    if (shouldStop.value) break;
    const token = tokens.value.find((t) => t.id === tokenId);
    if (!token) {
      failCount++;
      continue;
    }
    try {
      await ensureConnection(tokenId);
      const roleInfoResp = await tokenStore.sendGetRoleInfo(tokenId);
      const roleData = roleInfoResp?.role || roleInfoResp?.roleInfo;
      const power = roleData?.power ?? roleData?.role?.power ?? 0;
      updateTokenPower(tokenId, power);
      rows.push([token.name || tokenId, formatPower(power)]);
      successCount++;
    } catch (e) {
      failCount++;
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `刷新战力失败 ${token?.name || tokenId}: ${e.message}`,
        type: "warning",
      });
    } finally {
      // 查询完即可关闭连接，释放槽位
      tokenStore.closeWebSocketConnection(tokenId);
      releaseConnectionSlot();
    }
  }

  isRefreshingPower.value = false;
  if (rows.length > 0) {
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `【战力信息】${rows.length} 个账号`,
      table: {
        header: "角色战斗力",
        columns: ["账号", "战力"],
        rows,
      },
      type: "info",
    });
  }
  message.success(`刷新战力完成: 成功 ${successCount}，失败 ${failCount}`);
};

// =====================
// Token分组管理状态
// =====================
const showGroupManageModal = ref(false);
const showGroupSelectModal = ref(false);
const selectedGroups = ref([]); // 选中的分组ID列表
const newGroupName = ref("");
const newGroupColor = ref("#1677ff");
const newGroupSelectedTokens = ref([]); // 新建分组时选中的Token ID列表
const editingGroupId = ref(null);
const editingGroupName = ref("");
const editingGroupColor = ref("");
const taskScheduleSelectedGroupIds = ref([]); // 定时任务中通过分组按钮选中的分组ID列表
// 仅显示已选择分组的账号（勾选状态持久化, 刷新后保持）
const GROUP_ONLY_KEY = "batchOnlySelectedGroup";
const showOnlySelectedGroupTokens = ref(
  localStorage.getItem(GROUP_ONLY_KEY) === "1",
);
watch(showOnlySelectedGroupTokens, (v) => {
  localStorage.setItem(GROUP_ONLY_KEY, v ? "1" : "0");
});
const groupColors = [
  "#1677ff", // 蓝色
  "#52c41a", // 绿色
  "#faad14", // 橙色
  "#f5222d", // 红色
  "#722ed1", // 紫色
  "#13c2c2", // 青色
  "#eb2f96", // 粉色
  "#fa8c16", // 赤红色
];

// ======================
// War Guess Feature
// ======================
const showWarGuessModal = ref(false);
const warGuessList = ref([]);
const warGuessLoading = ref(false);
const warGuessCoin = ref(20);
const selectedWarGuessLegionId = ref(null);
const currentGuessCount = ref(0);

const formatPower = (power) => {
  if (!power) return "0";
  if (power >= 100000000) {
    return (power / 100000000).toFixed(2) + "亿";
  }
  if (power >= 10000) {
    return (power / 10000).toFixed(2) + "万";
  }
  return power.toString();
};

const warGuessColumns = [
  {
    type: "selection",
    multiple: false,
  },
  { title: "ID", key: "id", width: 100 },
  {
    title: "头像",
    key: "logo",
    render(row) {
      return h("img", {
        src: row.logo,
        style: { width: "30px", height: "30px", borderRadius: "50%" },
      });
    },
    width: 60,
  },
  { title: "区服", key: "serverId", width: 80 },
  { title: "俱乐部", key: "name", width: 120 },
  {
    title: "战力",
    key: "power",
    render(row) {
      return formatPower(row.power);
    },
    width: 100,
  },
  { title: "红淬", key: "quenchNum" },
  { title: "已助威", key: "guessNum" },
  {
    title: "总热度",
    key: "totalNum",
    render(row) {
      return formatPower(row.totalNum || 0);
    },
    width: 100,
  },
];

const warGuessRowProps = (row) => {
  return {
    style: "cursor: pointer",
    onClick: () => {
      selectedWarGuessLegionId.value = row.id;
    },
  };
};

const openWarGuessModal = () => {
  showWarGuessModal.value = true;
  // Reset selection
  selectedWarGuessLegionId.value = null;
  warGuessList.value = [];

  // Auto fetch if tokens selected
  if (selectedTokens.value.length > 0) {
    fetchWarGuessRank();
  }
};

const fetchWarGuessRank = async () => {
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择一个账号用于获取月赛助威数据");
    return;
  }

  const tokenId = selectedTokens.value[0];
  const token = tokens.value.find((t) => t.id === tokenId);

  warGuessLoading.value = true;
  try {
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `正在使用 ${token.name} 获取月赛助威数据...`,
      type: "info",
    });

    // Ensure connection
    const status = tokenStore.getWebSocketStatus(tokenId);
    if (status !== "connected") {
      tokenStore.createWebSocketConnection(tokenId, token.token, token.wsUrl);
      await workerSleep(2000); // Wait for connection
    }

    // Fetch rank
    const res = await tokenStore.sendMessageWithPromise(
      tokenId,
      "warguess_getrank",
      { bfId: "" },
      5000,
    );

    if (res && res.list) {
      let list = [];
      if (Array.isArray(res.list)) {
        list = res.list;
      } else {
        list = Object.values(res.list);
      }

      // Sort by totalNum desc
      warGuessList.value = list
        .sort((a, b) => (b.totalNum || 0) - (a.totalNum || 0))
        .slice(0, 20);
    } else {
      message.warning("获取月赛助威数据为空");
    }
  } catch (error) {
    console.error("Fetch rank error:", error);
    message.error("获取月赛助威数据失败: " + error.message);
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `获取月赛助威数据失败: ${error.message}`,
      type: "error",
    });
  } finally {
    warGuessLoading.value = false;
  }
};

const handleWarGuessCheer = async () => {
  if (!selectedWarGuessLegionId.value) {
    message.warning("请先选择一个俱乐部");
    return;
  }
  // Close modal
  showWarGuessModal.value = false;
  // Call the batch function
  await batchWarGuessCheer(selectedWarGuessLegionId.value, warGuessCoin.value);
};

// Settings Modal State
const showSettingsModal = ref(false);
const currentSettingsTokenId = ref(null);
const currentSettingsTokenName = ref("");
const currentSettings = reactive({
  arenaFormation: 1,
  towerFormation: 1,
  bossFormation: 1,
  bossTimes: 2,
  claimBottle: true,
  payRecruit: true,
  openBox: true,
  arenaEnable: true,
  claimHangUp: true,
  claimEmail: true,
  blackMarketPurchase: true,
});

// Task Template State
const showTaskTemplateModal = ref(false);
const showApplyTemplateModal = ref(false);
const showTemplateManagerModal = ref(false);
const showAccountTemplateModal = ref(false);
const taskTemplates = ref([]);
const selectedTemplateId = ref(null);
const selectedTokensForApply = ref([]);
const currentTemplateName = ref("");
const currentTemplateId = ref(null); // 用于编辑现有模板
const currentTemplate = reactive({
  arenaFormation: 1,
  towerFormation: 1,
  bossFormation: 1,
  bossTimes: 2,
  claimBottle: true,
  payRecruit: true,
  openBox: true,
  arenaEnable: true,
  claimHangUp: true,
  claimEmail: true,
  blackMarketPurchase: true,
});

// Account Template References
const accountTemplateReferences = ref([]);
const filteredAccountTemplates = ref([]);
const selectedTemplateForFilter = ref(null);

// Computed for Apply Template
const isAllSelectedForApply = computed(() => {
  return (
    selectedTokensForApply.value.length === sortedTokens.value.length &&
    sortedTokens.value.length > 0
  );
});

const isIndeterminateForApply = computed(() => {
  return (
    selectedTokensForApply.value.length > 0 &&
    selectedTokensForApply.value.length < sortedTokens.value.length
  );
});

// Computed for Template Manager
const filteredTaskTemplates = computed(() => {
  return taskTemplates.value;
});

// Helper Modal State
const showHelperModal = ref(false);
const helperType = ref("box"); // 'box' | 'fish' | 'recruit'
const helperSettings = reactive({
  boxType: 2001,
  fishType: 1,
  count: 100,
  targetPoints: 1000,
});

const helperModalTitle = computed(() => {
  const titles = {
    box: "批量开宝箱",
    fish: "批量钓鱼",
    recruit: "批量招募",
    pointsBox: "按积分开箱",
  };
  return titles[helperType.value] || "批量助手";
});

// Batch Settings State
const showBatchSettingsModal = ref(false);

const defaultDreamPurchaseList = [];
for (const merchantId in goldItemsConfig) {
  goldItemsConfig[merchantId].forEach((index) => {
    defaultDreamPurchaseList.push(`${merchantId}-${index}`);
  });
}

const createDefaultBlackMarketPurchaseList = () =>
  defaultBlackMarketPurchaseList.map((item) => ({ ...item }));

const blackMarketItemOptions = blackMarketItemCatalog.map((item) => ({
  label: `${item.label} (${item.itemId})`,
  value: item.itemId,
}));

const batchSettings = reactive({
  dreamPurchaseList: defaultDreamPurchaseList,
  blackMarketPurchaseList: createDefaultBlackMarketPurchaseList(),
  boxCount: 100,
  fishCount: 100,
  recruitCount: 100,
  defaultBoxType: 2001,
  defaultFishType: 1,
  targetBoxPoints: 1000,
  receiverId: "",
  password: "",
  tokenListColumns: 2,
  useGoldRefreshFallback: false,
  // 延迟配置（毫秒）
  commandDelay: 500, // 命令间延迟
  taskDelay: 500, // 任务间延迟
  actionDelay: 300, // 一般操作延迟（开箱、钓鱼、招募等）
  battleDelay: 500, // 战斗延迟（宝库、竞技场等）
  refreshDelay: 1000, // 刷新延迟（发车刷新等）
  longDelay: 3000, // 长延迟（功法赠送等）
  // 其他配置
  maxActive: 2,
  carMinColor: 4,
  connectionTimeout: 10000,
  reconnectDelay: 1000,
  maxLogEntries: 1000,
  // 页面刷新配置
  enableRefresh: false,
  refreshInterval: 360, // 分钟
  smartDepartureGoldThreshold: 0,
  smartDepartureRecruitThreshold: 0,
  smartDepartureJadeThreshold: 0,
  smartDepartureTicketThreshold: 0,
  smartDepartureMatchAll: false,
  // 指定护卫：成员ID或名称列表（批量智能发车优先从同俱乐部指定人员中选择护卫）
  designatedGuards: [],
});

// 指定护卫：从账号列表多选（存账号名称），批量智能发车优先从同俱乐部指定人员中选择护卫
const designatedGuardOptions = computed(() =>
  [...gameTokens.value]
    .map((t) => ({
      label: t.name ? `${t.name}${t.server ? ` (${t.server})` : ""}` : t.id,
      value: t.name || t.id,
    })),
);

// 移动端检测：iOS/Android 等小屏设备自动切换为单列布局
const isMobile = ref(false);
const checkMobile = () => {
  const ua = navigator.userAgent || navigator.vendor || window.opera;
  const isMobileUA = /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(ua.toLowerCase());
  isMobile.value = isMobileUA || window.innerWidth <= 768;
};
const effectiveTokenListColumns = computed(() => {
  return isMobile.value ? 1 : batchSettings.tokenListColumns;
});


// Load batch settings from localStorage
const loadBatchSettings = () => {
  try {
    const saved = localStorage.getItem("batchSettings");
    if (saved) {
      const parsed = JSON.parse(saved);
      Object.assign(batchSettings, parsed);
    }
    batchSettings.blackMarketPurchaseList = normalizeBlackMarketPurchaseList(
      batchSettings.blackMarketPurchaseList?.length
        ? batchSettings.blackMarketPurchaseList
        : createDefaultBlackMarketPurchaseList(),
    );
  } catch (error) {
    console.error("Failed to load batch settings:", error);
  }
};

// Save batch settings to localStorage
const saveBatchSettings = () => {
  try {
    localStorage.setItem("batchSettings", JSON.stringify(batchSettings));
    message.success("定时批量任务设置已保存");
    showBatchSettingsModal.value = false;
  } catch (error) {
    console.error("Failed to save batch settings:", error);
    message.error("保存设置失败");
  }
};

// Open batch settings modal
const openBatchSettings = () => {
  loadBatchSettings();
  showBatchSettingsModal.value = true;
};

// Load settings on component mount
loadBatchSettings();

// ======================
// Legacy Gift Feature
// ======================

// Legacy Gift Modal State
const showLegacyGiftModal = ref(false);
const recipientIdInput = ref("");
const recipientIdError = ref("");
const recipientInfo = ref(null);
const isQueryingRecipient = ref(false);
const giftQuantity = ref(10);
const securityPassword = ref(""); // 安全密码
// 头像加载状态
const isAvatarLoading = ref(false);
const avatarLoadError = ref(false);

// ======================
// Scheduled Tasks Feature
// ======================

// Scheduled Tasks State Management
const scheduledTasks = ref([]); // List of all scheduled tasks
const showTaskModal = ref(false); // Control the visibility of the add/edit task modal
const showTasksModal = ref(false); // Control the visibility of the tasks list modal
const editingTask = ref(null); // Currently editing task
const taskForm = reactive({
  name: "", // Task name
  runType: "daily", // 'daily' or 'cron'
  runTime: null, // Daily run time (HH:mm format)
  cronExpression: "", // Cron expression for complex scheduling
  selectedTokens: [], // Selected token IDs
  selectedTasks: [], // Selected task function names
  enabled: true, // Whether the task is enabled
});

// 任务分组定义
const taskGroupDefinitions = [
  {
    name: "daily",
    label: "日常",
    tasks: [
      "startBatch",
      "claimHangUpRewards",
      "batchAddHangUpTime",
      "resetBottles",
      "batchlingguanzi",
      "batchclubsign",
      "batchStudy",
      "batchClaimCdk",
      "batcharenafight",
      "batchSmartSendCar",
      "batchClaimCars",
      "batchCampChallenge",
      "batchCampChallengePet",
      "batchCampClaimTasks",
      "store_syncpurchaseconfig",
      "store_purchase",
      "collection_claimfreereward",
      "batchGenieSweep",
      "batchXuanwuBlessing",
      "batchXuanwuLottery",
      "batchXuanwuSingleLottery",
      "batchPkRoomAppoint",
      "batchCelebrateSign",
      "batchCelebrateClaim",
      "batchCelebrateSingleLottery",
      "batchCelebrateTenLottery",
      "batchCelebrateWarOrderClaim",
      "batchCelebratePhoto",
      "batchFengyiSign",
      "batchFengyiLottery",
      "batchFengyiLotteryCumulative",
      "batchFengyiDailyTasks",
      "batchFengyiPeriodTasks",
      "batchFengyiPassRewards",
      "batchFengyiAll",
    ],
  },
  {
    name: "dungeon",
    label: "副本",
    tasks: [
      "climbTower",
      "batchmengjing",
      "skinChallenge",
      "batchClaimPeachTasks",
      "batchBuyDreamItems",
    ],
  },
  { name: "baoku", label: "宝库", tasks: ["batchbaoku13", "batchbaoku45"] },
  {
    name: "weirdTower",
    label: "怪异塔",
    tasks: [
      "climbWeirdTower",
      "batchUseItems",
      "batchMergeItems",
      "batchUseAndMergeItems",
      "batchClaimWeirdTowerAll",
    ],
  },
  {
    name: "resource",
    label: "资源",
    tasks: [
      "batchOpenBox",
      "batchOpenBoxByPoints",
      "batchClaimBoxPointReward",
      "batchFish",
      "batchRecruit",
      "legion_storebuygoods",
      "batchBuyJianghuBlackMarket",
    ],
  },
  {
    name: "legacy",
    label: "功法",
    tasks: ["batchLegacyClaim", "batchLegacyGiftSendEnhanced"],
  },
  {
    name: "monthly",
    label: "月度",
    tasks: ["batchTopUpFish", "batchTopUpArena", "batchMonthlyStoreBuy"],
  },
];

// 计算属性，根据 taskGroupDefinitions 将 availableTasks 分组
const groupedAvailableTasks = computed(() => {
  const groups = {};
  taskGroupDefinitions.forEach((group) => {
    groups[group.name] = availableTasks.filter((task) =>
      group.tasks.includes(task.value),
    );
  });

  // 处理未分组的任务
  const groupedTaskValues = taskGroupDefinitions.flatMap((g) => g.tasks);
  const otherTasks = availableTasks.filter(
    (task) => !groupedTaskValues.includes(task.value),
  );
  if (otherTasks.length > 0) {
    groups["other"] = otherTasks;
  }

  return groups;
});

// Cron表达式解析相关变量
const cronValidation = ref({ valid: true, message: "" });
const cronNextRuns = ref([]);

// 注: availableTasks, CarresearchItem, taskColumns 已从 @/utils/batch 导入

// ======================
// Scheduled Tasks Storage
// ======================

// Track executing tasks for UI loading state
const executingTaskIds = ref([]);

// Manual execute task
const manualExecuteTask = async (task) => {
  if (executingTaskIds.value.includes(task.id)) return;

  // Reset stop flag if not running, to allow manual execution
  if (!isRunning.value && shouldStop.value) {
    shouldStop.value = false;
  }

  executingTaskIds.value.push(task.id);
  try {
    message.info(`开始执行任务: ${task.name}`);
    await executeScheduledTask(task);
    message.success(`任务 ${task.name} 执行完成`);
  } catch (e) {
    console.error(`执行任务 ${task.name} 失败:`, e);
    message.error(`任务 ${task.name} 执行失败`);
  } finally {
    executingTaskIds.value = executingTaskIds.value.filter(
      (id) => id !== task.id,
    );
  }
};

// Load scheduled tasks from localStorage
const loadScheduledTasks = () => {
  try {
    const saved = localStorage.getItem("scheduledTasks");

    if (saved) {
      const parsed = JSON.parse(saved);

      // Ensure we have an array
      scheduledTasks.value = Array.isArray(parsed) ? parsed : [];
    } else {
      scheduledTasks.value = [];
    }
  } catch (error) {
    console.error("Failed to load scheduled tasks:", error);
    scheduledTasks.value = [];
  }
};

// Save scheduled tasks to localStorage
const saveScheduledTasks = () => {
  try {
    const dataToSave = JSON.stringify(scheduledTasks.value);

    localStorage.setItem("scheduledTasks", dataToSave);
    // Verify save was successful
    const saved = localStorage.getItem("scheduledTasks");
  } catch (error) {
    console.error("Failed to save scheduled tasks:", error);
  }
};

// Open task modal for adding new task
const openTaskModal = () => {
  editingTask.value = null;
  Object.assign(taskForm, {
    name: "",
    runType: "daily",
    runTime: undefined,
    cronExpression: "",
    selectedTokens: [],
    selectedTasks: [],
    enabled: true,
  });
  taskScheduleSelectedGroupIds.value = [];
  showTaskModal.value = true;
};

// Edit existing task
const editTask = (task) => {
  editingTask.value = task;
  const taskData = { ...task };
  if (
    task.runType === "daily" &&
    task.runTime &&
    typeof task.runTime === "string"
  ) {
    const [hours, minutes] = task.runTime.split(":").map(Number);
    const now = new Date();
    taskData.runTime = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      hours,
      minutes,
    );
  }
  Object.assign(taskForm, taskData);
  taskScheduleSelectedGroupIds.value = [];
  showTaskModal.value = true;
};

// 注: validateCronExpression 已从 @/utils/batch 导入

// Parse cron expression and calculate next execution times
const parseCronExpression = (expression) => {
  // Validate the expression first
  const validation = validateCronExpression(expression);
  cronValidation.value = validation;

  if (!validation.valid) {
    cronNextRuns.value = [];
    return;
  }

  // Parse the expression and calculate next runs
  const cronParts = expression.split(" ").filter(Boolean);
  const [minuteField, hourField, dayOfMonthField, monthField, dayOfWeekField] =
    cronParts;

  // Calculate next 5 execution times
  const nextRuns = calculateNextRuns(
    minuteField,
    hourField,
    dayOfMonthField,
    monthField,
    dayOfWeekField,
    5,
  );
  cronNextRuns.value = nextRuns;
};

// 注: calculateNextRuns 已从 @/utils/batch 导入

// Save task (create or update)
const saveTask = () => {
  if (!taskForm.name) {
    message.warning("请输入任务名称");
    return;
  }

  if (taskForm.runType === "daily" && !taskForm.runTime) {
    message.warning("请选择运行时间");
    return;
  }

  if (taskForm.runType === "cron") {
    if (!taskForm.cronExpression) {
      message.warning("请输入Cron表达式");
      return;
    }

    // Validate cron expression
    const validation = validateCronExpression(taskForm.cronExpression);
    if (!validation.valid) {
      message.warning(validation.message);
      return;
    }
  }

  if (taskForm.selectedTokens.length === 0) {
    message.warning("请选择至少一个账号");
    return;
  }

  if (taskForm.selectedTasks.length === 0) {
    message.warning("请选择至少一个任务");
    return;
  }

  // Format runTime as string for storage
  let formattedRunTime = null;
  if (taskForm.runType === "daily" && taskForm.runTime) {
    const time = new Date(taskForm.runTime);
    formattedRunTime = time.toLocaleTimeString("zh-CN", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  const taskData = {
    id: editingTask.value?.id || "task_" + Date.now(),
    name: taskForm.name,
    runType: taskForm.runType,
    runTime: formattedRunTime,
    cronExpression: taskForm.runType === "cron" ? taskForm.cronExpression : "",
    selectedTokens: [...taskForm.selectedTokens],
    selectedTasks: [...taskForm.selectedTasks],
    enabled: taskForm.enabled,
  };

  let isNew = !editingTask.value;

  if (editingTask.value) {
    // Update existing task
    const index = scheduledTasks.value.findIndex(
      (t) => t.id === editingTask.value.id,
    );
    if (index !== -1) {
      scheduledTasks.value[index] = taskData;
    }
  } else {
    // Add new task
    scheduledTasks.value.push(taskData);
  }

  saveScheduledTasks();

  // Add log entry for task save
  addTaskSaveLog(taskData, isNew, addLog);

  showTaskModal.value = false;
  message.success("定时任务已保存");
};

// Delete task
const deleteTask = (taskId) => {
  const task = scheduledTasks.value.find((t) => t.id === taskId);
  if (task) {
    scheduledTasks.value = scheduledTasks.value.filter((t) => t.id !== taskId);
    saveScheduledTasks();
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 定时任务 ${task.name} 已删除 ===`,
      type: "info",
    });
    message.success("定时任务已删除");
  }
};

// Toggle task enabled state
const toggleTaskEnabled = (taskId, enabled) => {
  const task = scheduledTasks.value.find((t) => t.id === taskId);
  if (task) {
    task.enabled = enabled;
    saveScheduledTasks();
    message.success(`定时任务已${enabled ? "启用" : "禁用"}`);
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 定时任务 ${task.name} 已${enabled ? "启用" : "禁用"} ===`,
      type: "info",
    });
  }
};

// 注: addTaskSaveLog 已从 @/utils/batch 导入，调用时需传入 addLog

// Reset run type related fields
const resetRunType = () => {
  if (taskForm.runType === "daily") {
    taskForm.cronExpression = "";
  } else {
    taskForm.runTime = undefined;
  }
};

// Select all tokens
const selectAllTokens = () => {
  taskForm.selectedTokens = tokens.value.map((token) => token.id);
};

// Deselect all tokens
const deselectAllTokens = () => {
  taskForm.selectedTokens = [];
};

// Select all tasks
const selectAllTasks = () => {
  taskForm.selectedTasks = availableTasks.map((task) => task.value);
};

// Deselect all tasks
const deselectAllTasks = () => {
  taskForm.selectedTasks = [];
};

// ======================
// Import/Export Config
// ======================

// Export all tokens and scheduled tasks configuration
const exportConfig = () => {
  try {
    // Get all valid token IDs
    const validTokenIds = new Set(tokens.value.map((t) => t.id));

    // Filter scheduled tasks: remove invalid token IDs from selectedTokens
    const filteredScheduledTasks = scheduledTasks.value
      .map((task) => ({
        ...task,
        selectedTokens:
          task.selectedTokens?.filter((tokenId) =>
            validTokenIds.has(tokenId),
          ) || [],
      }))
      .filter((task) => task.selectedTokens.length > 0); // Remove tasks with no valid tokens

    // Gather token settings
    const tokenSettings = [];
    tokens.value.forEach((token) => {
      const settings = localStorage.getItem(`daily-settings:${token.id}`);
      if (settings) {
        try {
          tokenSettings.push({
            tokenId: token.id,
            settings: JSON.parse(settings),
          });
        } catch (e) {
          console.warn(`Failed to parse settings for token ${token.id}`, e);
        }
      }
    });

    const exportData = {
      version: "1.1",
      exportTime: new Date().toISOString(),
      tokens: tokens.value.map((t) => ({
        id: t.id,
        name: t.name,
        token: t.token,
        server: t.server,
        wsUrl: t.wsUrl,
        remark: t.remark,
        importMethod: t.importMethod,
        sourceUrl: t.sourceUrl,
        upgradedToPermanent: true,
        upgradedAt: t.upgradedAt,
        updatedAt: t.updatedAt,
      })),
      scheduledTasks: filteredScheduledTasks,
      batchSettings: {
        boxCount: batchSettings.boxCount,
        fishCount: batchSettings.fishCount,
        recruitCount: batchSettings.recruitCount,
        defaultBoxType: batchSettings.defaultBoxType,
        defaultFishType: batchSettings.defaultFishType,
        blackMarketPurchaseList: batchSettings.blackMarketPurchaseList,
        carMinColor: batchSettings.carMinColor,
        commandDelay: batchSettings.commandDelay,
        taskDelay: batchSettings.taskDelay,
        actionDelay: batchSettings.actionDelay,
        battleDelay: batchSettings.battleDelay,
        refreshDelay: batchSettings.refreshDelay,
        longDelay: batchSettings.longDelay,
        maxActive: batchSettings.maxActive,
        tokenListColumns: batchSettings.tokenListColumns,
        useGoldRefreshFallback: batchSettings.useGoldRefreshFallback,
        smartDepartureGoldThreshold: batchSettings.smartDepartureGoldThreshold,
        smartDepartureRecruitThreshold:
          batchSettings.smartDepartureRecruitThreshold,
        smartDepartureJadeThreshold: batchSettings.smartDepartureJadeThreshold,
        smartDepartureTicketThreshold:
          batchSettings.smartDepartureTicketThreshold,
        smartDepartureMatchAll: batchSettings.smartDepartureMatchAll,
        designatedGuards: batchSettings.designatedGuards || [],
      },
      tokenSettings: tokenSettings,
    };

    const blob = new Blob([JSON.stringify(exportData, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `xyzw_config_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    message.success(
      `导出成功: ${exportData.tokens.length} 个账号, ${exportData.scheduledTasks.length} 个定时任务`,
    );
  } catch (error) {
    console.error("Export failed:", error);
    message.error("导出失败: " + error.message);
  }
};

// Import tokens and scheduled tasks configuration
const importConfig = async ({ file }) => {
  try {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const importData = JSON.parse(e.target.result);

        // Validate structure
        if (
          !importData.version ||
          !importData.tokens ||
          !importData.scheduledTasks
        ) {
          message.error("无效的配置文件格式");
          return;
        }

        let importedTokens = 0;
        let importedTasks = 0;

        // Import tokens
        if (Array.isArray(importData.tokens)) {
          importData.tokens.forEach((token) => {
            // Check if token already exists
            const exists = gameTokens.value.some(
              (t) => t.token === token.token || t.id === token.id,
            );
            if (!exists && token.token) {
              // Add new token directly to gameTokens (useLocalStorage)
              gameTokens.value.push({
                id:
                  token.id ||
                  "token_" + Date.now() + Math.random().toString(36).slice(2),
                name: token.name || "",
                token: token.token,
                server: token.server || "",
                wsUrl: token.wsUrl || null,
                remark: token.remark || "",
                importMethod: "import",
                sourceUrl: token.sourceUrl || null,
                upgradedToPermanent: true,
                upgradedAt: token.upgradedAt || null,
                updatedAt: token.updatedAt || new Date().toISOString(),
                createdAt: new Date().toISOString(),
                lastUsed: new Date().toISOString(),
              });
              importedTokens++;
            }
          });
        }

        // Import scheduled tasks
        if (Array.isArray(importData.scheduledTasks)) {
          importData.scheduledTasks.forEach((task) => {
            // Check if task already exists
            const exists = scheduledTasks.value.some((t) => t.id === task.id);
            if (!exists && task.id) {
              scheduledTasks.value.push(task);
              importedTasks++;
            }
          });
          saveScheduledTasks();
        }

        // Import batch settings if provided
        if (importData.batchSettings) {
          Object.assign(batchSettings, importData.batchSettings);
          batchSettings.blackMarketPurchaseList =
            normalizeBlackMarketPurchaseList(
              batchSettings.blackMarketPurchaseList?.length
                ? batchSettings.blackMarketPurchaseList
                : createDefaultBlackMarketPurchaseList(),
            );
          saveBatchSettings();
        }

        // Import token settings
        if (Array.isArray(importData.tokenSettings)) {
          importData.tokenSettings.forEach((item) => {
            if (item.tokenId && item.settings) {
              localStorage.setItem(
                `daily-settings:${item.tokenId}`,
                JSON.stringify(item.settings),
              );
            }
          });
        }

        message.success(
          `导入成功: ${importedTokens} 个新账号, ${importedTasks} 个新定时任务`,
        );
      } catch (parseError) {
        console.error("Parse error:", parseError);
        message.error("解析配置文件失败");
      }
    };
    reader.readAsText(file.file);
  } catch (error) {
    console.error("Import failed:", error);
    message.error("导入失败: " + error.message);
  }
};

// ======================
// Scheduled Tasks Countdown
// ======================

// 注: parseCronField, calculateNextExecutionTime, formatTimeDifference 已从 @/utils/batch 导入

// Task countdowns ref
const taskCountdowns = ref({});
const nextExecutionTimes = ref({});

// Update countdowns for all tasks
const updateCountdowns = () => {
  const now = Date.now();

  scheduledTasks.value.forEach((task) => {
    if (!task.enabled) {
      // Clear countdown for disabled tasks
      delete taskCountdowns.value[task.id];
      return;
    }

    if (
      !nextExecutionTimes.value[task.id] ||
      nextExecutionTimes.value[task.id] <= now
    ) {
      // Calculate next execution time if not set or passed
      nextExecutionTimes.value[task.id] = calculateNextExecutionTime(task);
    }

    if (nextExecutionTimes.value[task.id]) {
      const timeDiff = nextExecutionTimes.value[task.id] - now;
      taskCountdowns.value[task.id] = {
        remainingTime: Math.max(0, timeDiff),
        formatted: formatTimeDifference(Math.max(0, timeDiff)),
        isNearExecution: timeDiff < 5 * 60 * 1000, // Less than 5 minutes
      };
    }
  });
};

// 计算最短倒计时任务
const shortestCountdownTask = computed(() => {
  if (scheduledTasks.value.length === 0) return null;

  let shortestTask = null;
  let shortestTime = Infinity;

  // 遍历所有任务，找到倒计时最短的任务
  scheduledTasks.value.forEach((task) => {
    if (!task.enabled) return;

    const countdown = taskCountdowns.value[task.id];
    if (countdown && countdown.remainingTime < shortestTime) {
      shortestTime = countdown.remainingTime;
      shortestTask = {
        task,
        countdown,
      };
    }
  });

  return shortestTask;
});

// Start countdown interval
let countdownInterval = null;

const startCountdown = () => {
  // Clear any existing interval
  if (countdownInterval) {
    clearInterval(countdownInterval);
  }

  // Update countdowns immediately
  updateCountdowns();

  // Update countdowns every second
  countdownInterval = setInterval(updateCountdowns, 1000);
};

// ======================
// Scheduled Tasks Scheduler
// ======================

// Initialize scheduled tasks from localStorage
loadScheduledTasks();

// Watch for changes to scheduledTasks for debugging
watch(
  scheduledTasks,
  (newVal) => {
    // Reset countdowns when tasks change
    nextExecutionTimes.value = {};
    taskCountdowns.value = {};
    updateCountdowns();
  },
  { deep: true },
);

// 修复TimePicker的"Invalid time value"错误：确保runTime的初始值不是null
watch(
  () => showTaskModal.value,
  (isVisible) => {
    if (isVisible && !taskForm.runTime) {
      // 当模态框显示且runTime为null时，将其设置为undefined
      taskForm.runTime = undefined;
    }
  },
);

// Task scheduler variables - moved to component level scope
const intervalId = ref(null);
let lastTaskExecution = null;
let healthCheckInterval = null;
const pageLoadTime = Date.now();

// Health check for the scheduler
const healthCheck = () => {
  // If interval is not running, restart it
  if (!intervalId.value) {
    console.error(
      `[${new Date().toISOString()}] Task scheduler interval is not running, restarting...`,
    );
    startScheduler();
  }

  // Add a safety mechanism to prevent isRunning from being stuck
  if (isRunning.value) {
    const now = Date.now();
    const tenMinutesAgo = now - 10 * 60 * 1000; // 10 minutes ago
    if (lastTaskExecution && lastTaskExecution < tenMinutesAgo) {
      console.error(
        `[${new Date().toISOString()}] isRunning has been true for more than 10 minutes, resetting to false`,
      );
      isRunning.value = false;
      addLog({
        time: new Date().toLocaleTimeString(),
        message: "=== 检测到任务执行超时，已重置isRunning状态 ===",
        type: "warning",
      });
    }
  }

  // Check for page refresh
  if (batchSettings.enableRefresh && batchSettings.refreshInterval > 0) {
    const elapsedMinutes = (Date.now() - pageLoadTime) / 1000 / 60;
    if (elapsedMinutes >= batchSettings.refreshInterval) {
      if (!isRunning.value) {
        console.log(
          `[${new Date().toISOString()}] Refreshing page as scheduled (Interval: ${batchSettings.refreshInterval}m, Elapsed: ${elapsedMinutes.toFixed(1)}m)`,
        );
        window.location.reload();
      } else {
        console.log(
          `[${new Date().toISOString()}] Scheduled refresh postponed due to running task`,
        );
      }
    }
  }
};

// Start the scheduler
const startScheduler = () => {
  // Clear any existing interval first
  if (intervalId.value) {
    clearInterval(intervalId.value);
  }

  // Check every 10 seconds instead of 60 seconds for more timely task execution
  intervalId.value = setInterval(() => {
    try {
      const now = new Date();
      const currentTime = now.toLocaleTimeString("zh-CN", {
        hour12: false,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });

      // Don't skip all tasks if isRunning is true, just skip individual task execution if already running
      const tasksToRun = scheduledTasks.value.filter((task) => task.enabled);

      if (tasksToRun.length === 0) {
        return;
      }

      tasksToRun.forEach((task) => {
        let shouldRun = false;
        let reason = "";

        if (task.runType === "daily") {
          // Check if current time matches the scheduled time
          const taskTime = task.runTime;
          const nowTime = now.toLocaleTimeString("zh-CN", {
            hour12: false,
            hour: "2-digit",
            minute: "2-digit",
          });
          shouldRun = nowTime === taskTime;
          reason = `currentTime=${nowTime}, taskTime=${taskTime}, match=${shouldRun}`;
        } else if (task.runType === "cron") {
          // Improved cron expression parsing using shared utility
          try {
            shouldRun = matchesCronExpression(task.cronExpression, now);
          } catch (error) {
            console.error(
              `[${new Date().toISOString()}] Error parsing cron expression ${task.cronExpression}:`,
              error,
            );
            addLog({
              time: currentTime,
              message: `=== 解析定时任务 ${task.name} 的Cron表达式失败: ${error.message} ===`,
              type: "error",
            });
            return;
          }
        }

        if (shouldRun) {
          // Check if the task was already executed in the last minute to avoid duplicate execution
          const taskExecutionKey = `${task.id}_${now.getDate()}_${now.getHours()}_${now.getMinutes()}`;
          const lastExecutionKey = localStorage.getItem(
            `lastTaskExecution_${task.id}`,
          );

          if (lastExecutionKey !== taskExecutionKey) {
            // Update last execution time
            localStorage.setItem(
              `lastTaskExecution_${task.id}`,
              taskExecutionKey,
            );

            // Execute the task
            lastTaskExecution = Date.now();
            executeScheduledTask(task);
          } else {
            // Only log once per minute to avoid spamming logs
            // But since we check every 10s, this might log multiple times if we don't track logged state
            // For now, we can skip logging "already executed" to keep logs clean
          }
        }
      });
    } catch (error) {
      console.error(
        `[${new Date().toISOString()}] Error in task scheduler:`,
        error,
      );
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `=== 定时任务调度服务发生错误: ${error.message} ===`,
        type: "error",
      });
    }
  }, 10000); // Check every 10 seconds
};

// Token刷新等待处理函数
const handleTokenRefreshWaiting = (data) => {
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `Token刷新限流等待中，预计等待 ${data.waitSeconds} 秒（队列: ${data.queueSize}）`,
    type: "warning",
  });
};

// Debug: Log initial state when component mounts
onMounted(() => {
  // Start the task scheduler after all functions are initialized
  scheduleTaskExecution();
  // Start countdown timer
  startCountdown();
  loadTaskTemplates();
  // 监听Token刷新等待事件
  $emit.on("token:refresh:waiting", handleTokenRefreshWaiting);
  // 移动端检测
  checkMobile();
  window.addEventListener("resize", checkMobile);
  // 监听页面可见性变化，恢复 wake lock
  document.addEventListener("visibilitychange", handleWakeLockVisibility);
});

// Cleanup countdown interval on unmount
onBeforeUnmount(() => {
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }

  // 移除Token刷新等待事件监听
  $emit.off("token:refresh:waiting", handleTokenRefreshWaiting);

  // 移除移动端检测监听
  window.removeEventListener("resize", checkMobile);

  // 移除 wake lock 可见性监听，并释放 wake lock
  document.removeEventListener("visibilitychange", handleWakeLockVisibility);
  releaseWakeLock();

  // Cleanup task scheduler intervals
  if (intervalId.value) {
    clearInterval(intervalId.value);
    intervalId.value = null;
    addLog({
      time: new Date().toLocaleTimeString(),
      message: "=== 定时任务调度服务已停止 ===",
      type: "info",
    });
  }

  if (healthCheckInterval) {
    clearInterval(healthCheckInterval);
    healthCheckInterval = null;
  }
});

// Task scheduler - ensure it runs properly
const scheduleTaskExecution = () => {
  // Log the start of the scheduler
  addLog({
    time: new Date().toLocaleTimeString(),
    message: "=== 定时任务调度服务已启动 ===",
    type: "info",
  });

  // Start the scheduler
  startScheduler();

  // Health check every 5 minutes instead of 1 hour for more frequent safety checks
  if (healthCheckInterval) {
    clearInterval(healthCheckInterval);
  }
  healthCheckInterval = setInterval(healthCheck, 5 * 60 * 1000);

  // Initial health check
  healthCheck();
};

// Verify task dependencies - 只验证基础依赖，WebSocket连接由具体任务函数处理
const verifyTaskDependencies = async (task) => {
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始验证定时任务 ${task.name} 的依赖 ===`,
    type: "info",
  });

  // Verify localStorage is available
  try {
    localStorage.setItem("test", "test");
    localStorage.removeItem("test");
    addLog({
      time: new Date().toLocaleTimeString(),
      message: "✅ localStorage可用",
      type: "info",
    });
  } catch (error) {
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `❌ localStorage不可用: ${error.message}`,
      type: "error",
    });
    return false;
  }

  // Verify token store is available
  if (!tokenStore || !tokenStore.gameTokens) {
    addLog({
      time: new Date().toLocaleTimeString(),
      message: "❌ Token存储不可用",
      type: "error",
    });
    return false;
  }

  // Verify task functions exist
  for (const taskName of task.selectedTasks) {
    const taskFunction = eval(taskName);
    if (typeof taskFunction !== "function") {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `❌ 任务函数不存在: ${taskName}`,
        type: "error",
      });
      return false;
    }
  }

  // 直接使用所有选中的token，WebSocket连接由具体任务函数内部管理
  // ensureConnection函数会自动处理并行连接和连接池管理
  const connectedTokens = task.selectedTokens.map((tokenId) => {
    const tokenName =
      tokenStore.gameTokens.find((t) => t.id === tokenId)?.name || tokenId;
    return { id: tokenId, name: tokenName };
  });

  // Log connection status
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `✅ 将使用 ${connectedTokens.length} 个账号执行任务`,
    type: "info",
  });

  // Store connected tokens for execution
  task.connectedTokens = connectedTokens.map((t) => t.id);

  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 定时任务 ${task.name} 的依赖验证通过，将执行 ${connectedTokens.length} 个账号 ===`,
    type: "success",
  });
  return true;
};

// Execute a scheduled task with dependency verification
const executeScheduledTask = async (task) => {
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始执行定时任务: ${task.name} ===`,
    type: "info",
  });

  try {
    // Verify dependencies before executing task
    const dependenciesValid = await verifyTaskDependencies(task);
    if (!dependenciesValid) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `=== 定时任务 ${task.name} 依赖验证失败，取消执行 ===`,
        type: "error",
      });
      return;
    }

    // Filter out tokens that don't exist in current tokens.value
    const availableTokens = (
      task.connectedTokens || task.selectedTokens
    ).filter((tokenId) => {
      return tokens.value.some((t) => t.id === tokenId);
    });

    const missingTokens = (task.connectedTokens || task.selectedTokens).filter(
      (tokenId) => {
        return !tokens.value.some((t) => t.id === tokenId);
      },
    );

    if (missingTokens.length > 0) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `⚠️  跳过不存在的Token: ${missingTokens.join(", ")}`,
        type: "warning",
      });
    }

    if (availableTokens.length === 0) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `=== 定时任务 ${task.name} 没有可用的Token，取消执行 ===`,
        type: "error",
      });
      return;
    }

    // Always use the latest selectedTokens from the task that exist in current tokens.value
    selectedTokens.value = [...availableTokens];

    // Execute selected tasks in parallel
    const taskPromises = task.selectedTasks.map(async (taskName) => {
      if (shouldStop.value) return;

      if (
        ["batchbaoku45", "batchbaoku13"].includes(taskName) &&
        !isbaokuActivityOpen.value
      ) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `跳过任务: ${availableTasks.find((t) => t.value === taskName)?.label || taskName} (不在宝库开放时间)`,
          type: "warning",
        });
        return;
      }

      if (
        ["batchmengjing", "batchBuyDreamItems"].includes(taskName) &&
        !ismengjingActivityOpen.value
      ) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `跳过任务: ${availableTasks.find((t) => t.value === taskName)?.label || taskName} (不在梦境开放时间)`,
          type: "warning",
        });
        return;
      }

      if (
        ["batchSmartSendCar"].includes(taskName) &&
        !isCarActivityOpen.value
      ) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `跳过任务: ${availableTasks.find((t) => t.value === taskName)?.label || taskName} (不在发车开放时间)`,
          type: "warning",
        });
        return;
      }

      if (
        ["batchTopUpArena", "batcharenafight"].includes(taskName) &&
        !isarenaActivityOpen.value
      ) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `跳过任务: ${availableTasks.find((t) => t.value === taskName)?.label || taskName} (不在竞技场开放时间)`,
          type: "warning",
        });
        return;
      }

      if (
        [
          "climbWeirdTower",
          "batchUseItems",
          "batchMergeItems",
          "batchUseAndMergeItems",
          "batchClaimWeirdTowerAll",
        ].includes(taskName) &&
        !isWeirdTowerActivityOpen.value
      ) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `跳过任务: ${availableTasks.find((t) => t.value === taskName)?.label || taskName} (不在怪异塔开放时间)`,
          type: "warning",
        });
        return;
      }

      addLog({
        time: new Date().toLocaleTimeString(),
        message: `执行任务: ${availableTasks.find((t) => t.value === taskName)?.label || taskName}`,
        type: "info",
      });

      // Call the task function dynamically
      const taskFunction = eval(taskName);
      if (typeof taskFunction === "function") {
        // For batch operations, pass isScheduledTask = true
        // 具体的batch任务函数内部会使用ensureConnection管理并行连接
        if (
          [
            "batchOpenBox",
            "batchOpenBoxByPoints",
            "batchFish",
            "batchRecruit",
            "batchLegacyGiftSendEnhanced",
          ].includes(taskName)
        ) {
          await taskFunction(true);
        } else {
          await taskFunction();
        }
      } else {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `任务函数不存在: ${taskName}`,
          type: "error",
        });
      }
    });

    // Wait for all tasks to complete
    await Promise.all(taskPromises);

    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 定时任务执行完成: ${task.name} ===`,
      type: "success",
    });
  } catch (error) {
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 定时任务执行失败: ${error.message} ===`,
      type: "error",
    });
    console.error(
      `[${new Date().toISOString()}] Error executing scheduled task ${task.name}:`,
      error,
    );
  }
};

// 注: boxTypeOptions, fishTypeOptions 已从 @/utils/batch 导入

const openHelperModal = (type) => {
  helperType.value = type;
  showHelperModal.value = true;
};

// 批量功法残卷赠送相关方法
const clearRecipientError = () => {
  recipientIdError.value = "";
};

const validateRecipientId = (value) => {
  if (!value || value === "") {
    return true; // 允许为空，由按钮禁用控制
  }
  if (!Number.isInteger(Number(value)) || Number(value) <= 0) {
    recipientIdError.value = "请输入有效的数字ID";
    return false;
  }
  return true;
};

// 头像处理方法
const handleAvatarLoad = () => {
  isAvatarLoading.value = false;
  avatarLoadError.value = false;
};

const handleAvatarError = () => {
  isAvatarLoading.value = false;
  avatarLoadError.value = true;
};

const resetAvatarState = () => {
  isAvatarLoading.value = true;
  avatarLoadError.value = false;
};

const queryRecipientInfo = async () => {
  // 1. 输入验证
  if (!recipientIdInput.value || recipientIdInput.value === "") {
    recipientIdError.value = "请输入接收者ID";
    return;
  }

  const recipientId = Number(recipientIdInput.value);
  if (!Number.isInteger(recipientId) || recipientId <= 0) {
    recipientIdError.value = "请输入有效的数字ID";
    return;
  }

  // 2. 检查选中账号
  if (selectedTokens.value.length === 0) {
    recipientIdError.value = "请先选择要操作的角色";
    return;
  }

  // 3. 初始化状态
  isQueryingRecipient.value = true;
  recipientIdError.value = "";
  recipientInfo.value = null;
  // 重置头像状态
  resetAvatarState();

  const firstTokenId = selectedTokens.value[0];
  const token = tokens.value.find((t) => t.id === firstTokenId);

  // 记录开始查询
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始查询接收者信息: 使用账号 ${token.name} (ID: ${firstTokenId}) ===`,
    type: "info",
  });

  try {
    // 确保WebSocket连接
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `正在建立WebSocket连接...`,
      type: "info",
    });

    // 使用现有的ensureConnection函数，它已经包含了重连机制
    await ensureConnection(firstTokenId);

    addLog({
      time: new Date().toLocaleTimeString(),
      message: `WebSocket连接成功`,
      type: "success",
    });

    // 发送查询命令
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `正在发送查询命令，接收者ID: ${recipientId}`,
      type: "info",
    });

    // 延长超时时间到10秒，确保有足够时间处理
    const resp = await tokenStore.sendMessageWithPromise(
      firstTokenId,
      "rank_getroleinfo",
      {
        bottleType: 0,
        includeBottleTeam: false,
        isSearch: false,
        roleId: recipientId,
      },
      10000,
    );

    addLog({
      time: new Date().toLocaleTimeString(),
      message: `查询命令发送成功，正在处理响应...`,
      type: "info",
    });

    // 处理查询结果
    console.log("rank_getroleinfo 响应结果:", resp);

    // 兼容不同的响应结构
    const roleData = resp?.role || resp?.roleInfo;

    if (roleData) {
      // 构建完整的角色信息，移除等级和VIP字段
      recipientInfo.value = {
        roleId: roleData.roleId || roleData.role?.roleId,
        name: roleData.name || roleData.role?.name,
        // 添加头像URL
        avatarUrl:
          resp?.roleInfo?.headImg ||
          roleData?.headImg ||
          roleData?.role?.headImg ||
          "",
        // 战力转换为亿为单位
        power: (function (p) {
          const billion = 100000000;
          return (p / billion).toFixed(2);
        })(roleData.power || roleData.role?.power || 0),
        powerUnit: "亿",
        // 扩展更多角色信息
        serverName: roleData.serverName || roleData.role?.serverName || "",
        legionName: resp?.legionInfo?.name || "",
        legionId: resp?.legionInfo?.id || 0,
      };

      // 格式化角色名，处理特殊字符
      const displayName = recipientInfo.value.name || "未知角色";

      addLog({
        time: new Date().toLocaleTimeString(),
        message: `=== 查询成功: 找到角色 ${displayName} (ID: ${recipientInfo.value.roleId})，战力: ${recipientInfo.value.power}${recipientInfo.value.powerUnit} ===`,
        type: "success",
      });

      message.success("查询成功");
    } else {
      const errorMsg = "未找到该角色信息";
      recipientIdError.value = errorMsg;

      addLog({
        time: new Date().toLocaleTimeString(),
        message: `=== 查询失败: ${errorMsg} ===`,
        type: "error",
      });

      message.error(errorMsg);
    }
  } catch (error) {
    // 详细的错误处理
    console.error("查询接收者信息失败:", error);

    let errorMsg = "查询失败";
    let logType = "error";

    // 根据错误类型提供更友好的错误信息
    if (error.message.includes("连接失败")) {
      errorMsg = "WebSocket连接失败，请检查网络或账号状态";
    } else if (
      error.message.includes("timeout") ||
      error.message.includes("超时")
    ) {
      errorMsg = "查询超时，请稍后重试";
      logType = "warning";
    } else if (error.message.includes("200160")) {
      errorMsg = "功法系统未开启";
    } else {
      errorMsg = `查询失败: ${error.message}`;
    }

    recipientIdError.value = errorMsg;

    // 记录错误日志
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== ${errorMsg} ===`,
      type: logType,
    });

    // 显示用户友好的错误提示
    message.error(errorMsg);
  } finally {
    isQueryingRecipient.value = false;

    // 释放连接槽位（与 ensureConnection 中 waitForConnectionSlot 配对）
    releaseConnectionSlot();

    // 记录查询完成
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 查询操作完成 ===`,
      type: "info",
    });
  }
};

const confirmLegacyGift = async () => {
  if (!recipientIdInput.value || !recipientInfo.value) {
    message.error("请先查询并确认接收者信息");
    return;
  }

  if (!securityPassword.value) {
    message.error("请输入安全密码");
    return;
  }

  // 调用增强版批量赠送功能
  await batchLegacyGiftSendEnhanced();

  // 关闭模态框
  showLegacyGiftModal.value = false;
  // 清空安全密码
  securityPassword.value = "";
};

const executeHelper = () => {
  if (helperType.value !== "pointsBox") {
    if (helperSettings.count % 10 !== 0 || helperSettings.count < 10) {
      message.warning("消耗数量必须是10的整数倍，最小为10");
      return;
    }
  }
  showHelperModal.value = false;
  if (helperType.value === "box") {
    batchOpenBox();
  } else if (helperType.value === "fish") {
    batchFish();
  } else if (helperType.value === "recruit") {
    batchRecruit();
  } else if (helperType.value === "pointsBox") {
    batchOpenBoxByPoints();
  }
};

// Dream Buy Modal Logic
const showDreamBuyModal = ref(false);
const dreamBuyList = ref([]);

// Black Market Purchase Modal Logic
const showBlackMarketPurchaseModal = ref(false);
const blackMarketPurchaseList = ref(createDefaultBlackMarketPurchaseList());
const blackMarketSourceTokenId = ref(null);
const blackMarketReadLoading = ref(false);

const blackMarketTokenOptions = computed(() =>
  tokens.value.map((token) => ({ label: token.name, value: token.id })),
);

const openBlackMarketPurchaseModal = () => {
  blackMarketPurchaseList.value = normalizeBlackMarketPurchaseList(
    batchSettings.blackMarketPurchaseList?.length
      ? batchSettings.blackMarketPurchaseList
      : createDefaultBlackMarketPurchaseList(),
  ).map((item) => ({ ...item }));

  // 默认选中账号列表中已勾选的第一个账号
  blackMarketSourceTokenId.value = selectedTokens.value[0] ?? null;

  showBlackMarketPurchaseModal.value = true;
};

// 读取指定账号在服务器上的采购清单，覆盖到当前编辑中的清单
const readBlackMarketPurchaseConfigFromServer = async () => {
  const tokenId = blackMarketSourceTokenId.value;

  if (!tokenId) {
    message.warning("请先选择要读取配置的账号");
    return;
  }

  const token = tokens.value.find((t) => t.id === tokenId);
  const tokenName = token ? token.name : tokenId;

  blackMarketReadLoading.value = true;
  try {
    await ensureConnection(tokenId);

    const currentPurchaseConfig = await readBlackMarketPurchaseConfig(tokenId);

    if (currentPurchaseConfig.purchaseItemList.length === 0) {
      message.warning(`${tokenName} 服务器上的黑市清单为空`);
      return;
    }

    // 服务器不下发原价，读取时按 itemId 保留本地已填的原价，未填写的回退内置价格表
    const localPriceMap = new Map(
      blackMarketPurchaseList.value.map((item) => [item.itemId, item.price]),
    );

    blackMarketPurchaseList.value = normalizeBlackMarketPurchaseList(
      currentPurchaseConfig.purchaseItemList.map((item) => ({
        ...item,
        price: localPriceMap.get(item.itemId) ?? 0,
      })),
    );

    message.success(
      `已读取 ${tokenName} 的黑市清单 ${currentPurchaseConfig.purchaseItemList.length} 项，点击「保存配置」后生效`,
    );
  } catch (error) {
    message.error(`读取黑市清单失败: ${error?.message || error}`);
  } finally {
    blackMarketReadLoading.value = false;
    tokenStore.closeWebSocketConnection(tokenId);
    releaseConnectionSlot();
  }
};

const blackMarketTotalPrice = computed(() =>
  getBlackMarketTotalPrice(blackMarketPurchaseList.value),
);

const blackMarketPricedCount = computed(
  () =>
    blackMarketPurchaseList.value.filter((item) => item.price > 0).length,
);

const addBlackMarketPurchaseItem = () => {
  blackMarketPurchaseList.value.push(createBlackMarketPurchaseEntry());
};

const applyBlackMarketCatalogItem = (index, itemId) => {
  const current = blackMarketPurchaseList.value[index];
  const next = createBlackMarketPurchaseEntry(itemId);

  blackMarketPurchaseList.value[index] = {
    ...current,
    ...next,
    // 原价是本地手工维护的，已填写过的值切换物品时不清空
    price: current?.price || next.price,
  };
};

const removeBlackMarketPurchaseItem = (index) => {
  blackMarketPurchaseList.value.splice(index, 1);
};

const resetBlackMarketPurchaseList = () => {
  blackMarketPurchaseList.value = createDefaultBlackMarketPurchaseList().map(
    (item) => ({ ...item }),
  );
};

const saveBlackMarketPurchaseConfig = () => {
  const normalized = normalizeBlackMarketPurchaseList(
    blackMarketPurchaseList.value,
  );

  if (normalized.length === 0) {
    message.error("请至少配置一项黑市采购条目");
    return;
  }

  batchSettings.blackMarketPurchaseList = normalized;
  saveBatchSettings();

  showBlackMarketPurchaseModal.value = false;
  message.success("黑市采购清单已保存");
};

const openDreamBuyModal = () => {
  // Load saved settings
  dreamBuyList.value = batchSettings.dreamPurchaseList || [];
  showDreamBuyModal.value = true;
};

const toggleDreamItem = (itemKey, checked) => {
  if (checked) {
    if (!dreamBuyList.value.includes(itemKey)) {
      dreamBuyList.value.push(itemKey);
    }
  } else {
    dreamBuyList.value = dreamBuyList.value.filter((k) => k !== itemKey);
  }
};

const saveDreamBuyConfig = () => {
  // Save settings
  batchSettings.dreamPurchaseList = [...dreamBuyList.value];
  saveBatchSettings();

  showDreamBuyModal.value = false;
  message.success("梦境购买配置已保存");
};

const selectGoldItems = () => {
  const newSelection = new Set(dreamBuyList.value);

  for (const merchantId in goldItemsConfig) {
    const items = goldItemsConfig[merchantId];
    items.forEach((index) => {
      newSelection.add(`${merchantId}-${index}`);
    });
  }

  dreamBuyList.value = Array.from(newSelection);
};

const selectAllItems = () => {
  const newSelection = new Set(dreamBuyList.value);

  for (const merchantId in merchantConfig) {
    const items = merchantConfig[merchantId].items;
    items.forEach((_, index) => {
      newSelection.add(`${merchantId}-${index}`);
    });
  }

  dreamBuyList.value = Array.from(newSelection);
};

const clearAllItems = () => {
  dreamBuyList.value = [];
};

// 注: formationOptions, bossTimesOptions 已从 @/utils/batch 导入

const loadSettings = (tokenId) => {
  try {
    const raw = localStorage.getItem(`daily-settings:${tokenId}`);
    const defaultSettings = {
      arenaFormation: 1,
      towerFormation: 1,
      bossFormation: 1,
      bossTimes: 2,
      claimBottle: true,
      payRecruit: true,
      openBox: true,
      arenaEnable: true,
      claimHangUp: true,
      claimEmail: true,
      blackMarketPurchase: true,
    };
    return raw ? { ...defaultSettings, ...JSON.parse(raw) } : defaultSettings;
  } catch (error) {
    console.error("Failed to load settings:", error);
    return null;
  }
};

const openSettings = (token) => {
  currentSettingsTokenId.value = token.id;
  currentSettingsTokenName.value = token.name;
  const saved = loadSettings(token.id);
  Object.assign(currentSettings, saved);
  showSettingsModal.value = true;
};

const saveSettings = () => {
  if (currentSettingsTokenId.value) {
    localStorage.setItem(
      `daily-settings:${currentSettingsTokenId.value}`,
      JSON.stringify(currentSettings),
    );
    message.success(`已保存 ${currentSettingsTokenName.value} 的设置`);
    showSettingsModal.value = false;
  }
};

// Task Template Functions
const openTaskTemplateModal = () => {
  // 加载模板列表
  loadTaskTemplates();
  // 重置当前模板
  Object.assign(currentTemplate, {
    arenaFormation: 1,
    towerFormation: 1,
    bossFormation: 1,
    bossTimes: 2,
    claimBottle: true,
    payRecruit: true,
    openBox: true,
    arenaEnable: true,
    claimHangUp: true,
    claimEmail: true,
    blackMarketPurchase: true,
  });
  currentTemplateName.value = "";
  showTaskTemplateModal.value = true;
};

const loadTaskTemplates = () => {
  const templates = localStorage.getItem("task-templates");
  const parsed = templates ? JSON.parse(templates) : [];
  taskTemplates.value = parsed;
  return parsed;
};

const openApplyTemplateModal = () => {
  // 加载模板列表
  loadTaskTemplates();
  // 重置选择
  selectedTemplateId.value = null;
  selectedTokensForApply.value = [];
  showApplyTemplateModal.value = true;
};

const handleSelectAllForApply = (checked) => {
  if (checked) {
    selectedTokensForApply.value = sortedTokens.value.map((token) => token.id);
  } else {
    selectedTokensForApply.value = [];
  }
};

const applyTemplate = () => {
  if (!selectedTemplateId.value || selectedTokensForApply.value.length === 0) {
    message.error("请选择模板和要应用的账号");
    return;
  }

  // 找到选中的模板
  const templates = loadTaskTemplates();
  const template = templates.find((t) => t.id === selectedTemplateId.value);
  if (!template) {
    message.error("模板不存在");
    return;
  }

  // 应用模板到选中的账号
  let successCount = 0;
  selectedTokensForApply.value.forEach((tokenId) => {
    // 保存账号设置时同时保存模板ID
    const accountSettings = {
      ...template.settings,
      templateId: template.id, // 记录模板ID
    };
    localStorage.setItem(
      `daily-settings:${tokenId}`,
      JSON.stringify(accountSettings),
    );
    successCount++;
  });

  message.success(`已成功应用模板到 ${successCount} 个账号`);
  showApplyTemplateModal.value = false;
};

// 一键把模板应用到全部账号（覆盖所有账号现有任务配置）
const applyTemplateToAll = (template) => {
  const allTokenIds = gameTokens.value.map((t) => t.id);
  if (allTokenIds.length === 0) {
    message.error("当前没有可用账号");
    return;
  }

  let successCount = 0;
  allTokenIds.forEach((tokenId) => {
    const accountSettings = {
      ...template.settings,
      templateId: template.id,
    };
    localStorage.setItem(
      `daily-settings:${tokenId}`,
      JSON.stringify(accountSettings),
    );
    successCount++;
  });

  message.success(`已将模板「${template.name}」应用到全部 ${successCount} 个账号`);
};

// Template Manager Functions
const openTemplateManagerModal = () => {
  // 加载模板列表
  loadTaskTemplates();
  showTemplateManagerModal.value = true;
};

const openEditTemplateModal = (template) => {
  // 加载模板数据到当前编辑模板
  currentTemplateId.value = template.id;
  currentTemplateName.value = template.name;
  Object.assign(currentTemplate, template.settings);
  showTaskTemplateModal.value = true;
};

const updateTaskTemplate = () => {
  if (!currentTemplateName.value.trim()) {
    message.error("请输入模板名称");
    return;
  }

  // 找到并更新模板
  const templates = loadTaskTemplates();
  const templateIndex = templates.findIndex(
    (t) => t.id === currentTemplateId.value,
  );
  if (templateIndex === -1) {
    message.error("模板不存在");
    return;
  }

  // 更新模板
  templates[templateIndex] = {
    ...templates[templateIndex],
    name: currentTemplateName.value.trim(),
    settings: {
      ...currentTemplate,
    },
    updatedAt: new Date().toISOString(),
  };

  // 保存模板到localStorage
  localStorage.setItem("task-templates", JSON.stringify(templates));

  // 更新模板列表
  taskTemplates.value = templates;

  message.success(`已更新模板 "${templates[templateIndex].name}"`);
  showTaskTemplateModal.value = false;

  // 重置编辑状态
  resetTemplateForm();
};

const deleteTaskTemplate = (templateId) => {
  // 直接删除（原生 confirm 在移动端 WebView 不返回，会导致点击无反应）
  const templates = loadTaskTemplates();
  const filteredTemplates = templates.filter((t) => t.id !== templateId);

  // 保存模板到localStorage
  localStorage.setItem("task-templates", JSON.stringify(filteredTemplates));

  // 更新模板列表
  taskTemplates.value = filteredTemplates;

  message.success("模板已删除");
};

const resetTemplateForm = () => {
  currentTemplateId.value = null;
  currentTemplateName.value = "";
  Object.assign(currentTemplate, {
    arenaFormation: 1,
    towerFormation: 1,
    bossFormation: 1,
    bossTimes: 2,
    claimBottle: true,
    payRecruit: true,
    openBox: true,
    arenaEnable: true,
    claimHangUp: true,
    claimEmail: true,
    blackMarketPurchase: true,
  });
};

const openAccountTemplateModal = () => {
  // 加载账号模板引用关系
  loadAccountTemplateReferences();
  showAccountTemplateModal.value = true;
};

const loadAccountTemplateReferences = () => {
  const templates = loadTaskTemplates();
  const references = [];

  // 遍历所有账号，获取其模板引用
  sortedTokens.value.forEach((token) => {
    const settingsStr = localStorage.getItem(`daily-settings:${token.id}`);
    if (settingsStr) {
      try {
        const settings = JSON.parse(settingsStr);
        const templateId = settings.templateId;
        const template = templates.find((t) => t.id === templateId);

        references.push({
          tokenId: token.id,
          tokenName: token.name,
          templateId: templateId,
          templateName: template ? template.name : "未引用模板",
        });
      } catch (e) {
        console.error(`解析账号 ${token.name} 的设置失败:`, e);
      }
    } else {
      // 没有设置的账号
      references.push({
        tokenId: token.id,
        tokenName: token.name,
        templateId: null,
        templateName: "未引用模板",
      });
    }
  });

  accountTemplateReferences.value = references;
  filteredAccountTemplates.value = references;
};

const filterAccountTemplates = () => {
  if (!selectedTemplateForFilter.value) {
    filteredAccountTemplates.value = accountTemplateReferences.value;
  } else {
    filteredAccountTemplates.value = accountTemplateReferences.value.filter(
      (item) => item.templateId === selectedTemplateForFilter.value,
    );
  }
};

const openNewTemplateModal = () => {
  // 重置表单，准备创建新模板
  resetTemplateForm();
  showTaskTemplateModal.value = true;
};

// 修改saveTaskTemplate函数，支持新增和编辑
const saveTaskTemplate = () => {
  if (!currentTemplateName.value.trim()) {
    message.error("请输入模板名称");
    return;
  }

  const templates = loadTaskTemplates();

  if (currentTemplateId.value) {
    // 更新现有模板
    updateTaskTemplate();
  } else {
    // 创建新模板
    const template = {
      id: Date.now().toString(),
      name: currentTemplateName.value.trim(),
      settings: {
        ...currentTemplate,
      },
      createdAt: new Date().toISOString(),
    };

    // 添加新模板
    templates.push(template);
    localStorage.setItem("task-templates", JSON.stringify(templates));

    // 更新模板列表
    taskTemplates.value = templates;

    message.success(`已保存模板 "${template.name}"`);
    showTaskTemplateModal.value = false;

    // 重置表单
    resetTemplateForm();
  }
};

const currentRunningTokenId = ref(null);
const logs = ref([]);
const logContainer = ref(null);
const autoScrollLog = ref(true);
const filterErrorsOnly = ref(false);
const errorCount = computed(() => {
  return logs.value.filter((log) => log.type === "error").length;
});

const filteredLogs = computed(() => {
  if (filterErrorsOnly.value) {
    return logs.value.filter((log) => log.type === "error");
  }
  return logs.value;
});

const currentRunningTokenName = computed(() => {
  const t = tokens.value.find((x) => x.id === currentRunningTokenId.value);
  return t ? t.name : "";
});

// 批量任务进度：已完成账号数 / 已选中账号数
const completedTokenCount = computed(() => {
  return selectedTokens.value.filter((id) => {
    const s = tokenStatus.value[id];
    return s === "completed" || s === "failed";
  }).length;
});

const batchProgressPercentage = computed(() => {
  const total = selectedTokens.value.length;
  if (total === 0) return 0;
  return Math.round((completedTokenCount.value / total) * 100);
});

// 已完成账号名称列表（用于进度条 tooltip 展示）
const completedTokenNames = computed(() => {
  return selectedTokens.value
    .filter((id) => {
      const s = tokenStatus.value[id];
      return s === "completed" || s === "failed";
    })
    .map((id) => {
      const t = tokens.value.find((x) => x.id === id);
      const status = tokenStatus.value[id];
      const suffix = status === "failed" ? " (失败)" : "";
      return `${t?.name || id}${suffix}`;
    });
});

// 选中账号变化时，清空进度状态（重置进度条）
watch(
  () => [...selectedTokens.value],
  () => {
    if (!isRunning.value) {
      tokenStatus.value = {};
    }
  },
);

// Selection logic（全选/半选基于当前可见账号，配合分组过滤）
const isAllSelected = computed(
  () =>
    selectedTokens.value.length === displayedTokens.value.length &&
    displayedTokens.value.length > 0,
);
const isIndeterminate = computed(
  () =>
    selectedTokens.value.length > 0 &&
    selectedTokens.value.length < displayedTokens.value.length,
);

const handleSelectAll = (checked) => {
  if (checked) {
    selectedTokens.value = displayedTokens.value.map((t) => t.id);
  } else {
    selectedTokens.value = [];
  }
};

const getStatusType = (tokenId) => {
  const status = tokenStatus.value[tokenId];
  if (status === "completed") return "success";
  if (status === "failed") return "error";
  if (status === "running") return "info";
  return "default";
};

const getStatusText = (tokenId) => {
  const status = tokenStatus.value[tokenId];
  if (status === "completed") return "已完成";
  if (status === "failed") return "失败";
  if (status === "running") return "执行中";
  return "等待中";
};

// =====================
// Token分组管理相关方法
// =====================

/**
 * 创建新分组
 */
const createNewGroup = () => {
  if (!newGroupName.value.trim()) {
    message.warning("请输入分组名称");
    return;
  }

  const newGroup = tokenStore.createTokenGroup(
    newGroupName.value.trim(),
    newGroupColor.value,
  );

  // 添加选中的Token到新分组
  if (newGroupSelectedTokens.value.length > 0) {
    newGroupSelectedTokens.value.forEach((tokenId) => {
      tokenStore.addTokenToGroup(newGroup.id, tokenId);
    });
  }

  message.success("分组创建成功");
  newGroupName.value = "";
  newGroupColor.value = "#1677ff";
  newGroupSelectedTokens.value = [];
};

const selectAllNewGroup = () => {
  newGroupSelectedTokens.value = sortedTokens.value.map((t) => t.id);
};

const deselectAllNewGroup = () => {
  newGroupSelectedTokens.value = [];
};

/**
 * 删除分组
 */
const deleteGroup = (groupId) => {
  // 直接删除（原生 confirm 在移动端 WebView 不返回，会导致点击无反应）
  tokenStore.deleteTokenGroup(groupId);
  message.success("分组已删除");
};

/**
 * 保存编辑的分组
 */
const saveEditGroup = () => {
  if (!editingGroupId.value) return;

  if (!editingGroupName.value.trim()) {
    message.warning("请输入分组名称");
    return;
  }

  tokenStore.updateTokenGroup(editingGroupId.value, {
    name: editingGroupName.value.trim(),
    color: editingGroupColor.value,
  });

  message.success("分组已更新");
  editingGroupId.value = null;
  editingGroupName.value = "";
  editingGroupColor.value = "";
};

/**
 * 开始编辑分组
 */
const startEditGroup = (groupId) => {
  const group = tokenGroups.value.find((g) => g.id === groupId);
  if (group) {
    editingGroupId.value = groupId;
    editingGroupName.value = group.name;
    editingGroupColor.value = group.color;
  }
};

/**
 * 取消编辑分组
 */
const cancelEditGroup = () => {
  editingGroupId.value = null;
  editingGroupName.value = "";
  editingGroupColor.value = "";
};

/**
 * 切换分组选择状态
 */
const toggleGroupSelection = (groupId) => {
  const index = selectedGroups.value.indexOf(groupId);
  if (index > -1) {
    selectedGroups.value.splice(index, 1);
  } else {
    selectedGroups.value.push(groupId);
  }

  // 更新selectedTokens
  updateSelectedTokensFromGroups();
};

/**
 * 判断分组是否被选中
 */
const isGroupSelected = (groupId) => {
  return selectedGroups.value.includes(groupId);
};

/**
 * 根据选中的分组更新selectedTokens
 */
const updateSelectedTokensFromGroups = () => {
  const tokenIds = new Set();

  selectedGroups.value.forEach((groupId) => {
    const validTokenIds = tokenStore.getValidGroupTokenIds(groupId);
    validTokenIds.forEach((id) => tokenIds.add(id));
  });

  selectedTokens.value = Array.from(tokenIds);
};

/**
 * 一键清除所有分组选择
 */
const clearAllGroupSelection = () => {
  selectedGroups.value = [];
  selectedTokens.value = [];
};

/**
 * 分组拖动排序（拖拽分组标签改变顺序，顺序自动持久化到 localStorage）
 */
const draggingGroupId = ref(null);
const dragOverGroupId = ref(null);

const onGroupDragStart = (group, e) => {
  draggingGroupId.value = group.id;
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(group.id));
  }
};

const onGroupDragOver = (group, e) => {
  if (e) e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
  if (draggingGroupId.value && draggingGroupId.value !== group.id) {
    dragOverGroupId.value = group.id;
  }
};

const onGroupDrop = (group) => {
  const sourceId = draggingGroupId.value;
  const targetId = group.id;
  dragOverGroupId.value = null;
  draggingGroupId.value = null;
  if (!sourceId || sourceId === targetId) return;
  const list = tokenGroups.value;
  const from = list.findIndex((g) => g.id === sourceId);
  const to = list.findIndex((g) => g.id === targetId);
  if (from === -1 || to === -1) return;
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved);
};

const onGroupDragEnd = () => {
  draggingGroupId.value = null;
  dragOverGroupId.value = null;
};

/**
 * 从token name中提取短ID（最后一段数字，如"哇哇笑-0-545630303"→"545630303"）
 */
const extractShortId = (tokenName) => {
  const match = String(tokenName).match(/(\d+)$/);
  return match ? match[1] : String(tokenName);
};

/**
 * 根据短ID查找当前gameTokens中的token
 */
const findTokenByShortId = (shortId) => {
  const sid = String(shortId);
  return gameTokens.value.find((t) => extractShortId(t.name) === sid);
};

/**
 * 导出分组为JSON文件
 * 格式: [{ groupName, color, tokenIds: [短ID, ...] }]（color 可选，兼容旧格式）
 */
const exportGroups = () => {
  if (tokenGroups.value.length === 0) {
    message.warning("没有分组可导出");
    return;
  }
  const data = tokenGroups.value.map((g) => ({
    groupName: g.name,
    color: g.color || "#2080f0",
    tokenIds: g.tokenIds.map((tid) => {
      const token = gameTokens.value.find((t) => t.id === tid);
      return token ? extractShortId(token.name) : tid;
    }),
  }));
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `token_groups_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  message.success(`已导出 ${data.length} 个分组`);
};

/**
 * 从JSON文件导入分组
 */
const importGroups = () => {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!Array.isArray(data)) {
        message.error("JSON格式错误：应为数组");
        return;
      }
      let groupCount = 0;
      let matchCount = 0;
      let missCount = 0;
      for (const item of data) {
        if (!item.groupName || !Array.isArray(item.tokenIds)) continue;
        // 查找或创建分组
        let group = tokenGroups.value.find((g) => g.name === item.groupName);
        if (!group) {
          group = tokenStore.createTokenGroup(
            item.groupName,
            typeof item.color === "string" && item.color ? item.color : "#2080f0",
          );
        } else if (typeof item.color === "string" && item.color) {
          // 已有分组且文件带颜色：同步颜色
          if (group.color !== item.color) {
            tokenStore.updateTokenGroup(group.id, { color: item.color });
          }
        }
        // 根据短ID匹配token
        for (const shortId of item.tokenIds) {
          const token = findTokenByShortId(shortId);
          if (token) {
            tokenStore.addTokenToGroup(group.id, token.id);
            matchCount++;
          } else {
            missCount++;
          }
        }
        groupCount++;
      }
      message.success(
        `导入完成：${groupCount}个分组，匹配${matchCount}个账号` +
          (missCount > 0 ? `，未匹配${missCount}个` : ""),
      );
    } catch (err) {
      message.error("导入失败：" + err.message);
    }
  };
  input.click();
};

/**
 * 添加token到分组
 */
const addTokenToSelectedGroup = (groupId, tokenId) => {
  tokenStore.addTokenToGroup(groupId, tokenId);
  message.success("已将token添加到分组");
};

/**
 * 从分组移除token
 */
const removeTokenFromSelectedGroup = (groupId, tokenId) => {
  tokenStore.removeTokenFromGroup(groupId, tokenId);
  message.success("已将token从分组移除");
};

/**
 * 获取分组中有效的token ID列表（用于模板中展示）
 */
const getValidGroupTokenIds = (groupId) => {
  return tokenStore.getValidGroupTokenIds(groupId);
};

/**
 * 获取分组中的token列表
 */
const getGroupTokenList = (groupId) => {
  const tokenIds = tokenStore.getValidGroupTokenIds(groupId);
  return tokens.value.filter((t) => tokenIds.includes(t.id));
};

// 注: pickArenaTargetId, FISH_TARGET, ARENA_TARGET, getTodayStartSec, isTodayAvailable, calculateMonthProgress 已从 @/utils/batch 导入

const addLog = (log) => {
  // 添加日志数据到数组
  logs.value.push(log);

  // 限制logs数组大小，防止内存占用过大
  const maxLogEntries = batchSettings.maxLogEntries || 1000;
  if (logs.value.length > maxLogEntries) {
    logs.value = logs.value.slice(-maxLogEntries);
  }

  // 尝试DOM操作，但不依赖nextTick确保日志显示
  // 在后台运行时，浏览器可能会限制DOM操作
  try {
    if (logContainer.value && autoScrollLog.value) {
      // 直接尝试滚动，不使用nextTick
      logContainer.value.scrollTop = logContainer.value.scrollHeight;
    }
  } catch (error) {
    // 忽略DOM操作错误，确保日志数据仍然被记录
    console.warn("Failed to scroll log container:", error);
  }

  // 同时使用nextTick作为后备，确保在页面回到前台时能正确滚动
  nextTick(() => {
    try {
      if (logContainer.value && autoScrollLog.value) {
        logContainer.value.scrollTop = logContainer.value.scrollHeight;
      }
    } catch (error) {
      // 忽略错误
    }
  });
};

watch(autoScrollLog, (newValue) => {
  if (newValue && logContainer.value) {
    nextTick(() => {
      try {
        logContainer.value.scrollTop = logContainer.value.scrollHeight;
      } catch (error) {
        // 忽略DOM操作错误
        console.warn("Failed to scroll log container:", error);
      }
    });
  }
});

// 日志表格单元格/分段的着色：{color, bold} 为可选字段，配合既有 {text, icon, parts} 结构
const cellColorStyle = (o) =>
  o?.color || o?.bold
    ? {
        color: o.color || undefined,
        fontWeight: o.bold ? "600" : undefined,
      }
    : undefined;

const copyLogs = () => {
  if (logs.value.length === 0) {
    message.warning("没有可复制的日志");
    return;
  }
  // 表格表头/单元格可能是 {icon,text} 或 {parts:[...]} 对象，复制时只取文本
  const cellToText = (cell) => {
    if (!cell || typeof cell !== "object") return `${cell ?? ""}`;
    if (cell.parts) return cell.parts.map((part) => part.text).join("/");
    return `${cell.text ?? ""}`;
  };
  const logText = logs.value
    .map((log) => {
      let text = `${log.time} ${log.message}`;
      if (log.table) {
        text += `\n${log.table.header}`;
        text += `\n${log.table.columns.map(cellToText).join("\t")}`;
        text += `\n${log.table.rows
          .map((row) => row.map(cellToText).join("\t"))
          .join("\n")}`;
      }
      return text;
    })
    .join("\n");
  navigator.clipboard
    .writeText(logText)
    .then(() => {
      message.success("日志已复制到剪贴板");
    })
    .catch((err) => {
      message.error("复制日志失败: " + err.message);
    });
};

const clearLogs = () => {
  logs.value = [];
  message.success("日志已清空");
};

const waitForConnection = async (
  tokenId,
  timeout = batchSettings.connectionTimeout,
) => {
  const start = Date.now();
  let sawConnecting = false;
  while (Date.now() - start < timeout) {
    const status = tokenStore.getWebSocketStatus(tokenId);
    if (status === "connected") return true;
    // 记录是否进入过连接中状态
    if (status === "connecting") sawConnecting = true;
    // 仅当"确认进入过 connecting 后又失败"才提前返回（缩短阻塞）。
    // 初始状态(connecting/disconnected都还没真正建连)不做提前返回，
    // 否则会误把初始 disconnected 当成失败导致瞬间超时。
    if (sawConnecting && (status === "error" || status === "disconnected")) {
      return false;
    }
    await workerSleep(500);
  }
  return false;
};

// 全局连接队列控制 - 限制并发连接数
const connectionQueue = { active: 0 };

const waitForConnectionSlot = async () => {
  while (connectionQueue.active >= batchSettings.maxActive) {
    await workerSleep(1000);
  }
  connectionQueue.active++;
};

const releaseConnectionSlot = () => {
  if (connectionQueue.active > 0) {
    connectionQueue.active--;
  }
};

const formatConnectionFailure = (tokenId, info) => {
  const parts = [`状态: ${info?.status || "未知"}`];
  if (info?.crossTab) {
    const time = info.crossTab.timestamp
      ? new Date(info.crossTab.timestamp).toLocaleTimeString()
      : "";
    parts.push(`其他标签页已连接${time ? ` (${time})` : ""}`);
  }
  if (info?.lock) parts.push("连接锁被占用");
  if (info?.lastError) {
    const err =
      typeof info.lastError === "string"
        ? info.lastError
        : info.lastError.error || JSON.stringify(info.lastError);
    parts.push(`最后错误: ${err}`);
  }
  return parts.join("，");
};

const ensureConnection = async (tokenId, maxRetries = 2) => {
  const latestToken = tokens.value.find((t) => t.id === tokenId);
  if (!latestToken) {
    throw new Error(`Token not found: ${tokenId}`);
  }

  let status = tokenStore.getWebSocketStatus(tokenId);
  let connected = status === "connected";

  if (!connected) {
    // 等待连接槽位，限制并发连接数
    await waitForConnectionSlot();

    // 优化：若已知该账号 token 已过期（上次连接记录的 lastError），
    // 先用新 token 建连，避免拿过期 token 干等 connectionTimeout(10s) 超时
    const connInfo = tokenStore.getConnectionInfo?.(tokenId);
    const knownExpired =
      connInfo?.lastError?.error &&
      String(connInfo.lastError.error).toLowerCase().includes("token expired");
    if (knownExpired) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${latestToken.name} token已过期，先刷新Token再连接`,
        type: "warning",
      });
      try {
        await tokenStore.attemptTokenRefresh(tokenId, false, true);
      } catch (refreshErr) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `预刷新Token异常: ${refreshErr?.message || refreshErr}`,
          type: "warning",
        });
      }
    }

    // 刷新成功后 tokens.value 已更新，重新读取最新 token
    const connectToken =
      tokens.value.find((t) => t.id === tokenId) || latestToken;

    addLog({
      time: new Date().toLocaleTimeString(),
      message: `${latestToken.name} 正在连接... (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
      type: "info",
    });

    // 必须 await 并检查返回值：返回 null 表示本次根本没发起连接
    // (未拿到连接锁 / 其他标签页已有连接)，否则会被误判为"连接超时"
    // managed: 连接生命周期由批量执行器接管，握手失败时不由 store 自动重连(避免抢锁)
    const createdClient = await tokenStore.createWebSocketConnection(
      tokenId,
      connectToken.token,
      connectToken.wsUrl,
      { managed: true },
    );
    if (!createdClient) {
      const info = tokenStore.getConnectionInfo?.(tokenId);
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${latestToken.name} 连接未创建: ${formatConnectionFailure(tokenId, info)}`,
        type: "warning",
      });
    }
    connected = await waitForConnection(tokenId);

    if (!connected && maxRetries > 0) {
      const info = tokenStore.getConnectionInfo?.(tokenId);
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${latestToken.name} 连接超时，尝试重连... (${formatConnectionFailure(tokenId, info)})`,
        type: "warning",
      });

      tokenStore.closeWebSocketConnection(tokenId);
      await workerSleep(batchSettings.reconnectDelay);

      // 清除残留的连接锁：若上次连接卡在 connecting 超时，其 connect 锁可能一直未释放，
      // 否则下面的 createWebSocketConnection 会再被锁阻塞10秒导致“连接锁被占用”
      tokenStore.releaseConnectionLock(tokenId, "connect");

      // 主动触发一次Token刷新（在批量页 attemptTokenRefresh 仅刷新token值、不会自动重连，
      // bin/wxQrcode 重读IndexedDB里的BIN重新变换，url 重新fetch，manual无来源则刷新失败）
      let activeRefreshOk = false;
      try {
        activeRefreshOk =
          (await tokenStore.attemptTokenRefresh(tokenId, false, true)) === true;
      } catch (refreshErr) {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `主动刷新Token异常: ${refreshErr?.message || refreshErr}`,
          type: "warning",
        });
      }

      // 等待自动刷新完成（最多等 3 秒），避免竞态
      const oldToken = tokens.value.find((t) => t.id === tokenId)?.token;
      // 主动刷新已成功则视为 Token 已刷新
      let tokenChanged = activeRefreshOk;
      const refreshWaitStart = Date.now();
      while (Date.now() - refreshWaitStart < 3000) {
        await workerSleep(200);
        const current = tokens.value.find((t) => t.id === tokenId);
        if (current && current.token !== oldToken) {
          tokenChanged = true;
          break;
        }
      }

      const currentToken = tokens.value.find((t) => t.id === tokenId);
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${latestToken.name} 正在重连...${tokenChanged ? " (Token已刷新)" : ` (Token未变化, 最后刷新: ${currentToken?.lastRefreshed ? new Date(currentToken.lastRefreshed).toLocaleTimeString() : '无'})`}`,
        type: "info",
      });

      const refreshedToken = currentToken || tokens.value.find((t) => t.id === tokenId);
      const recreatedClient = await tokenStore.createWebSocketConnection(
        tokenId,
        refreshedToken.token,
        refreshedToken.wsUrl,
        { managed: true },
      );
      if (!recreatedClient) {
        const info = tokenStore.getConnectionInfo?.(tokenId);
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${latestToken.name} 重连未创建: ${formatConnectionFailure(tokenId, info)}`,
          type: "warning",
        });
      }

      connected = await waitForConnection(tokenId);
    }

    if (!connected) {
      // 连接失败：槽位由调用方 finally 中的 releaseConnectionSlot 统一释放，
      // 此处不再重复释放（否则 active 会被多减一次，导致并发上限失效）
      const info = tokenStore.getConnectionInfo?.(tokenId);
      const reason = formatConnectionFailure(tokenId, info);
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `连接失败: ${reason}`,
        type: "error",
      });
      throw new Error(`连接失败 (${reason})`);
    }
  }

  // 连接成功，槽位保持占用，直到任务完成后手动释放

  // Initialize Game Data (Critical for Battle Version and Session)
  try {
    // Fetch Role Info first (Standard flow)
    await tokenStore.sendMessageWithPromise(
      tokenId,
      "role_getroleinfo",
      {},
      5000,
    );

    // Fetch Battle Version
    const res = await tokenStore.sendMessageWithPromise(
      tokenId,
      "fight_startlevel",
      {},
      5000,
    );
    if (res?.battleData?.version) {
      tokenStore.setBattleVersion(res.battleData.version);
    }
  } catch (e) {
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `初始化数据失败: ${e.message}`,
      type: "warning",
    });
  }

  return true;
};

// ===== 临时: 模拟 token 过期，用于本地验证重连/刷新修复 =====
// 用法: window.__simulateTokenExpired('账号id')
// 会断开并篡改该账号的token为无效值, 模拟服务器判定过期。
// 之后运行任一批量任务(如重置罐子), 应看到:
//   连接超时 -> 正在重连...(Token已刷新) -> 成功
// 验证完可删除本函数。
window.__simulateTokenExpired = function (tokenId) {
  const t = tokens.value.find((x) => x.id === tokenId);
  if (!t) {
    message.error(`未找到账号: ${tokenId}`);
    return;
  }
  // 断开当前连接(模拟服务端因过期掉线)
  if (tokenStore.getWebSocketStatus(tokenId) === "connected") {
    tokenStore.closeWebSocketConnection(tokenId);
  }
  // 篡改token为无效值, 使下次连接握手必被判定 token expired
  tokenStore.updateToken(tokenId, {
    token: `EXPIRED_SIM_${Date.now()}`,
    lastRefreshed: Date.now(),
  });
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `[模拟] 已将 ${t.name} 的token篡改为无效值, 下一次批量任务将触发过期+重连自愈`,
    type: "warning",
  });
  message.warning(`已模拟 ${t.name} 的 token 过期`);
};

// 查询换皮闯关关数
// 今日开放 BOSS 类型映射（周五=1, 周六=2, 周日=3, 周一=4, 周二=5, 周三=6, 周四=全部）
const todayTowerTypes = (() => {
  const dayMap = { 5: [1], 6: [2], 0: [3], 1: [4], 2: [5], 3: [6], 4: [1, 2, 3, 4, 5, 6] };
  return dayMap[new Date().getDay()] || [];
})();

// 从 levelRewardMap 计算今日 BOSS 的已通关层数（0-8，8=全部通关）
const getTowerClearedLevel = (levelRewardMap, towerType) => {
  for (let i = 8; i >= 1; i--) {
    const key1 = `${towerType}00${i}`;
    const key2 = Number(key1);
    if (levelRewardMap[key1] || levelRewardMap[key2]) {
      return i; // 最高已通关层
    }
  }
  return 0; // 一层都没通关
};

const fetchTowerOverview = async () => {
  const targetIds =
    selectedTokens.value.length > 0
      ? [...selectedTokens.value]
      : tokens.value.map((t) => t.id);

  if (targetIds.length === 0) {
    message.warning("没有可查询的账号");
    return;
  }

  towerOverviewLoading.value = true;
  let successCount = 0;
  let failCount = 0;
  const computedActId = getTowerActId();

  for (const tokenId of targetIds) {
    if (shouldStop.value) break;
    const token = tokens.value.find((t) => t.id === tokenId);
    if (!token) {
      failCount++;
      continue;
    }
    try {
      await ensureConnection(tokenId);
      const res = await tokenStore.sendMessageWithPromise(
        tokenId,
        "towers_getinfo",
        { actId: computedActId },
        10000,
      );
      const data = res?.actId ? res : (res?.towerData?.actId ? res.towerData : res);
      const levelRewardMap = data?.levelRewardMap || {};
      // 取今日开放 BOSS 中的最高已通关层数
      let todayLevel = 0;
      for (const type of todayTowerTypes) {
        const level = getTowerClearedLevel(levelRewardMap, type);
        if (level > todayLevel) todayLevel = level;
      }
      towerOverview.value[tokenId] = {
        level: todayLevel,
        total: 8,
        updatedAt: new Date().toLocaleTimeString(),
      };
      successCount++;
    } catch (e) {
      failCount++;
      towerOverview.value[tokenId] = {
        level: 0,
        total: 8,
        error: e.message,
        updatedAt: new Date().toLocaleTimeString(),
      };
    } finally {
      tokenStore.closeWebSocketConnection(tokenId);
      releaseConnectionSlot();
    }
  }

  towerOverviewLoading.value = false;
  message.success(`闯关信息查询完成: 成功 ${successCount}，失败 ${failCount}`);
};

// 查询逐鹿盐山竞猜场次信息
const fetchApexScheduleInfo = async () => {
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择要查询的账号");
    return;
  }

  const targetIds = [...selectedTokens.value];
  apexScheduleInfoLoading.value = true;
  let successCount = 0;
  let failCount = 0;
  const scheduleCounter = {};

  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始查询场次信息(${targetIds.length}个账号) ===`,
    type: "info",
  });

  for (const tokenId of targetIds) {
    if (shouldStop.value) break;
    const token = tokens.value.find((t) => t.id === tokenId);
    if (!token) {
      failCount++;
      continue;
    }
    try {
      await ensureConnection(tokenId);
      const roleResp = await tokenStore.sendMessageWithPromise(
        tokenId,
        "apex_getroleinfo",
        {},
        8000,
      );
      const apexInfo = roleResp?.apexRoleInfo || {};
      const guessMap = apexInfo.guessMap || {};
      const guessClaimMap = apexInfo.guessClaimMap || {};

      // 探测活跃场次：向服务端请求对阵数据，能返回的即为当前场次
      const resolved = await tasksApex.resolveActiveScheduleId(
        tokenId,
        guessClaimMap,
        apexScheduleId.value,
      );
      const activeId = resolved.scheduleId;
      // 拉取该场次全部对阵（探测仅取第一页5组）
      const allGroups = activeId
        ? await tasksApex.fetchAllGuessGroups(tokenId, activeId, resolved.groups)
        : [];
      const guessedCount = activeId ? (guessMap[activeId] || []).length : 0;
      if (activeId) {
        scheduleCounter[activeId] = (scheduleCounter[activeId] || 0) + 1;
      }

      // 验证假设：apex_getguesslist 是否只返回"未竞猜"的对阵
      // （返回的 teamId 应全部不在 guessMap[activeId] 中）
      const guessedSet = new Set(guessMap[activeId] || []);
      let overlap = 0;
      for (const g of allGroups) {
        for (const t of g || []) {
          if (guessedSet.has(t?.teamId)) overlap++;
        }
      }
      const totalGroups = activeId
        ? overlap === 0
          ? allGroups.length + guessedCount
          : allGroups.length
        : 0;

      addLog({
        time: new Date().toLocaleTimeString(),
        message: activeId
          ? `${token.name} 场次信息：当前场次 ${activeId}，未竞猜 ${allGroups.length} 组 + 已竞猜 ${guessedCount} 队 = 总 ${totalGroups} 组${overlap === 0 ? "（接口仅返回未竞猜对阵）" : `（含 ${overlap} 队已竞猜数据）`}，历史场次 [${Object.keys(guessClaimMap).join(", ")}]`
          : `${token.name} 场次信息：未找到有效场次（${resolved.reason || "无对阵信息"}，历史场次 [${Object.keys(guessClaimMap).join(", ") || "无"}]），请在输入框手动指定场次`,
        type: activeId ? "success" : "warning",
      });
      successCount++;
    } catch (e) {
      failCount++;
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${token.name} 查询场次信息失败: ${e?.message || e}`,
        type: "warning",
      });
    } finally {
      tokenStore.closeWebSocketConnection(tokenId);
      releaseConnectionSlot();
    }
  }

  const summary = Object.keys(scheduleCounter)
    .map((id) => `${id}: ${scheduleCounter[id]}个账号`)
    .join("，");
  apexScheduleInfoLoading.value = false;
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 场次信息查询完成: 成功 ${successCount}，失败 ${failCount}${summary ? `。场次分布 ${summary}` : ""} ===`,
    type: "info",
  });
  message.success(`场次信息查询完成: 成功 ${successCount}，失败 ${failCount}`);
};

// 查询完整角色信息
const fetchFullInfo = async () => {
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择要查询的账号");
    return;
  }

  const targetIds = [...selectedTokens.value];
  fullInfoLoading.value = true;
  let successCount = 0;
  let failCount = 0;

  for (const tokenId of targetIds) {
    if (shouldStop.value) break;
    const token = tokens.value.find((t) => t.id === tokenId);
    if (!token) {
      failCount++;
      continue;
    }
    try {
      await ensureConnection(tokenId);
      const roleInfoResp = await tokenStore.sendGetRoleInfo(tokenId);
      // 自动缓存战斗力
      const roleData = roleInfoResp?.role || {};
      if (roleData.power) updateTokenPower(tokenId, roleData.power);

      // 将完整响应体转为 JSON 输出
      const fullJson = JSON.stringify(roleInfoResp, null, 2);
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `【原始数据】${token.name}\n${fullJson}`,
        type: "info",
      });
      successCount++;
    } catch (e) {
      failCount++;
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${token.name} 查询原始数据失败: ${e.message}`,
        type: "warning",
      });
    } finally {
      tokenStore.closeWebSocketConnection(tokenId);
      releaseConnectionSlot();
    }
  }

  fullInfoLoading.value = false;
  message.success(`原始数据查询完成: 成功 ${successCount}，失败 ${failCount}`);
};

// ==================== 星级信息 ====================
const starInfoLoading = ref(false);

// 本周星数周期：北京时间当周周一（键后缀 yyMMDD + 零点时间戳），如 key=261005 → 2026-10-05(周一)
// 依据: nmext_getinforesp.starResetTime=1791129600=2026-10-05 00:00(+08:00)，每周一零点刷新
const starWeekInfo = () => {
  const DAY = 86400000;
  const bjMs = Date.now() + 8 * 3600 * 1000; // 平移后用 UTC 方法即北京时间挂钟
  const days = Math.floor(bjMs / DAY);
  const mondayMs = (days - ((days + 3) % 7)) * DAY; // 1970-01-01 为周四，(days+3)%7 即距周一的天数
  const d = new Date(mondayMs);
  return {
    key:
      String(d.getUTCFullYear() % 100).padStart(2, "0") +
      String(d.getUTCMonth() + 1).padStart(2, "0") +
      String(d.getUTCDate()).padStart(2, "0"),
    startSec: mondayMs / 1000 - 8 * 3600,
  };
};

// 从成员 extParam 解析本周星数：严格读本周键 nmExtStarCnt_<本周一>，
// 无键 = 本周未录星，按 0 计（与游戏内功德簿"总星级"口径一致，不得回落到上期键值）
const pickStarCount = (extParam) => {
  const star = Number(extParam?.[`nmExtStarCnt_${starWeekInfo().key}`]);
  return Number.isFinite(star) ? star : 0;
};

// 竞技场信息：积分/名次（arena_getarearank.myRank）+ 当日战斗次数
// 注意查询顺序：arena_startarea/arena_getbattlerecord 有报名副作用（会把账号塞进
// 竞技场队伍），故先只读排行榜查名次；未上榜（本周未参战）则不再调用后续命令
const arenaInfoLoading = ref(false);

const fmtArenaScore = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? String(Math.round(n)) : "-";
};

// 北京时间（UTC+8）今日0点的秒级时间戳
const bjMidnightSec = () => {
  const bjNow = Math.floor(Date.now() / 1000) + 8 * 3600;
  return Math.floor(bjNow / 86400) * 86400 - 8 * 3600;
};

const buildArenaInfoTable = (rows, failCount) => ({
  header: `竞技场信息　|　账号 ${rows.length} 个${failCount > 0 ? `　|　失败 ${failCount} 个` : ""}`,
  columns: ["账号", "积分", "名次", "当日挑战", "当日防守", "当日战绩"],
  rows: rows.map((r) => [
    r.name,
    r.score,
    r.rankCell,
    r.attackCnt,
    r.defendCnt,
    `${r.winCnt}胜${r.loseCnt}负`,
  ]),
});

const fetchArenaInfo = async () => {
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择要查询的账号");
    return;
  }

  const targetIds = [...selectedTokens.value];
  arenaInfoLoading.value = true;
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始查询竞技场信息(${targetIds.length}个账号) ===`,
    type: "info",
  });

  const rows = [];
  let failCount = 0;

  for (const tokenId of targetIds) {
    if (shouldStop.value) break;
    const token = tokens.value.find((t) => t.id === tokenId);
    const name = token ? token.name : tokenId;
    try {
      await ensureConnection(tokenId);

      // 1. 先查实时名次（仅读排行榜，无报名副作用）
      const rankRes = await tokenStore.sendMessageWithPromise(
        tokenId,
        "arena_getarearank",
        { rankType: 0, minRank: 1, maxRank: 1 },
        8000,
      );
      const myRank = rankRes?.myRank || {};
      const rank = Number(myRank.rank) || 0;
      const total = rankRes?.total ?? "-";
      // 接口未返回榜单数据（如账号尚未参与竞技场）时，视为无竞技场信息
      const noArenaData = !rankRes?.myRank || Object.keys(myRank).length === 0;

      if (noArenaData || !rank) {
        // 本周还未战斗或未参与竞技场（-/-）：跳过后续竞技场查询，避免 startarea/battlerecord
        // 的报名副作用把账号塞进竞技场队伍
        // 注意必须用 continue 而不是 return，否则单个账号会中断整批查询
        rows.push({
          name,
          score: "-",
          rankCell: {
            text: noArenaData ? "未参与" : "-/-",
            color: "#f0a020",
            bold: true,
            title: noArenaData ? "未参与竞技场/无竞技场数据" : "本周还未战斗",
          },
          attackCnt: 0,
          defendCnt: 0,
          winCnt: 0,
          loseCnt: 0,
        });
        addLog({
          time: new Date().toLocaleTimeString(),
          message: noArenaData
            ? `${name} 竞技场: 未参与竞技场（接口无数据），已跳过`
            : `${name} 竞技场: 本周还未战斗（-/-），跳过后续查询以免误报名`,
          type: noArenaData ? "warning" : "info",
        });
        continue;
      }

      // 2. 当日结算点（已参战账号查询安全）：服务端时间戳可能滞后一天，
      //    与北京时间今日0点兜底取较晚者
      const areaRes = await tokenStore.sendMessageWithPromise(
        tokenId,
        "arena_startarea",
        {},
        8000,
      );
      const dayStartSec = Math.max(
        Number(areaRes?.areaArena?.dailySettlementStamp) || 0,
        bjMidnightSec(),
      );

      // 3. 当日战斗次数：created >= 当日边界即当日
      const recRes = await tokenStore.sendMessageWithPromise(
        tokenId,
        "arena_getbattlerecord",
        {},
        8000,
      );
      const records = Array.isArray(recRes?.list) ? recRes.list : [];
      const today = records.filter((r) => Number(r.created) >= dayStartSec);
      const attackCnt = today.filter((r) => r.isAttack).length;
      const defendCnt = today.filter((r) => !r.isAttack).length;
      const winCnt = today.filter((r) => r.isWin).length;

      rows.push({
        name,
        score: fmtArenaScore(myRank.score),
        rankCell: `${rank}/${total}`,
        attackCnt,
        defendCnt,
        winCnt,
        loseCnt: today.length - winCnt,
      });
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${name} 竞技场: 积分 ${fmtArenaScore(myRank.score)}，名次 ${rank}/${total}，当日挑战 ${attackCnt} / 防守 ${defendCnt}`,
        type: "info",
      });
    } catch (e) {
      failCount++;
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${name} 竞技场信息查询失败: ${e?.message || e}`,
        type: "warning",
      });
    } finally {
      tokenStore.closeWebSocketConnection(tokenId);
      releaseConnectionSlot();
    }
  }

  if (rows.length > 0) {
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `【竞技场信息】${rows.length} 个账号`,
      type: "success",
      table: buildArenaInfoTable(rows, failCount),
    });
  }
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 竞技场信息查询完成: 成功 ${rows.length}，失败 ${failCount} ===`,
    type: "info",
  });
  message.success(`竞技场信息查询完成: 成功 ${rows.length}，失败 ${failCount}`);
  arenaInfoLoading.value = false;
};

// 把单支队伍的成员整理成日志内可渲染的表格（队长用图标前缀区分，未录入星数用 ⚠️ 标记）
const buildStarTeamTable = (team, selectedNamesStr) => {
  const unrecordedCount = team.members.filter((m) => !m.recorded).length;
  return {
    header:
      `队伍号 ${team.teamId}　|　成员${team.members.length}人　|　生效星数 ${team.totalStar}` +
      (unrecordedCount > 0
        ? `　|　未生效星数 ${team.unrecordedStar}　|　⚠️ 未录入 ${unrecordedCount} 人`
        : "") +
      (selectedNamesStr ? `　|　本页选中: ${selectedNamesStr}` : ""),
    columns: ["成员", "星数"],
    rows: team.members.map((m) => [
      `${m.isLeader ? "👑 " : ""}${m.name}`,
      m.recorded ? `${m.star}` : `${m.star} ⚠️`,
    ]),
  };
};

// 响应体可能是对象，也可能被包成 JSON 字符串；统一尝试解析
const safeJsonParse = (v) => {
  if (typeof v !== "string") return v;
  const s = v.trim();
  if (!s.startsWith("{") && !s.startsWith("[")) return v;
  try {
    return JSON.parse(s);
  } catch {
    return v;
  }
};

// 在常见层级里递归查找 roleNMExt（兼容 {roleNMExt} / {body:{...}} / {data:{...}} / {nmext_getinforesp:{...}}）
const findRoleNMExt = (node, depth = 0) => {
  const v = safeJsonParse(node);
  if (!v || typeof v !== "object" || depth > 3) return null;
  if (v.roleNMExt && typeof v.roleNMExt === "object") return v.roleNMExt;
  for (const key of ["body", "data", "nmext_getinforesp", "_raw"]) {
    const found = findRoleNMExt(v[key], depth + 1);
    if (found) return found;
  }
  return null;
};

// 诊断用：只输出顶层键，避免整段报文刷屏
const describeShape = (v) => {
  const parsed = safeJsonParse(v);
  if (parsed === null || parsed === undefined) return String(parsed);
  if (typeof parsed !== "object") return typeof parsed;
  return `[${Object.keys(parsed).slice(0, 8).join(",")}]`;
};

// 已完成条目判定：兼容 true/1/"1"/"true"（数字与字符串都按 1 星/条计）
const isStarDone = (v) => {
  if (v === true || v === 1) return true;
  if (typeof v === "string") {
    const s = v.toLowerCase();
    return s === "1" || s === "true";
  }
  return false;
};

// 个人功德星数：统计 starBossCompleteMap 中已完成条目数；无该字段时返回 null 表示无数据
const countPersonalStar = (starBossCompleteMap) => {
  if (!starBossCompleteMap || typeof starBossCompleteMap !== "object") {
    return null;
  }
  let count = 0;
  for (const sub of Object.values(starBossCompleteMap)) {
    if (sub && typeof sub === "object") {
      for (const done of Object.values(sub)) {
        if (isStarDone(done)) count++;
      }
    } else if (isStarDone(sub)) {
      count++;
    }
  }
  return count;
};

// 无队伍账号单独成表：沿用星级表格的列结构，星数列给出明确占位，避免出现空白行
const buildStarNoTeamTable = (noTeam) => ({
  header: `未加入队伍　|　账号 ${noTeam.length} 个`,
  columns: ["成员", "星数"],
  rows: noTeam.map((n) => [
    `${n.tokenName}（角色ID：${n.roleId}）`,
    n.starText,
  ]),
});

// 查询选中账号的星级信息：同一连接内取队伍号并拉取成员详情，按队伍号去重成表，结果以表格写入日志
const fetchStarInfo = async () => {
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择要查询的账号");
    return;
  }

  const targetIds = [...selectedTokens.value];
  starInfoLoading.value = true;
  addLog({
    time: new Date().toLocaleTimeString(),
    message: `=== 开始查询星级信息(${targetIds.length}个账号) ===`,
    type: "info",
  });

  const teams = [];
  const teamIndex = new Map(); // teamId -> teams 下标
  const teamTokens = new Map(); // teamId -> Set<tokenId>
  const noTeam = [];
  let failCount = 0;

  const selectedNamesOf = (tokenIdSet) =>
    [...tokenIdSet].map((id) => tokens.value.find((t) => t.id === id)?.name || id);

  try {
    for (const tokenId of targetIds) {
      if (shouldStop.value) break;
      const token = tokens.value.find((t) => t.id === tokenId);
      const name = token ? token.name : tokenId;
      try {
        await ensureConnection(tokenId);
        const roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
        const roleIdNum = Number(roleInfo?.role?.roleId);
        if (!Number.isInteger(roleIdNum) || roleIdNum <= 0) {
          // 不能用 tokenId 兜底：tokenId 是 MD5，不是角色ID，查错角色会被误判为无队伍
          failCount++;
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${name} 未获取到有效角色ID，已跳过（roleInfo=${JSON.stringify(roleInfo ?? {}).slice(0, 200)}）`,
            type: "warning",
          });
          continue;
        }
        const roleId = String(roleIdNum);
        const res = await tokenStore.sendMessageWithPromise(
          tokenId,
          "matchteam_getroleteaminfo",
          { roleID: roleIdNum },
          8000,
        );
        const gDMTData = res?.roleMTData?.gDMTData || res?.gDMTData || {};
        // 兼容两种结构：键为队伍ID（当前接口），或值为 { teamId } 的映射
        const teamIdOf = (v) =>
          v && typeof v === "object"
            ? v.teamId ?? v.id
            : typeof v === "string" || typeof v === "number"
              ? v
              : undefined;
        const teamIdList = Array.isArray(gDMTData)
          ? gDMTData.map(teamIdOf)
          : Object.entries(gDMTData || {}).map(([id, v]) => teamIdOf(v) || id);
        const teamIds = [
          ...new Set(
            teamIdList.filter(
              (id) => id !== undefined && id !== null && String(id) !== "",
            ),
          ),
        ].map(String);
        if (teamIds.length === 0) {
          // 无队伍账号：补查个人功德星数（nmext_getinfo.starBossCompleteMap），失败不影响整批
          let personalStar = null;
          let personalStarError = "";
          let starResetTime = 0;
          let nmextDiag = "";
          try {
            const nmRes = await tokenStore.sendMessageWithPromise(
              tokenId,
              "nmext_getinfo",
              {},
              8000,
            );
            const roleNMExt = findRoleNMExt(nmRes);
            if (!roleNMExt) {
              nmextDiag = `roleNMExt未取到，返回结构: ${describeShape(nmRes)}`;
            } else if (!roleNMExt.starBossCompleteMap) {
              nmextDiag = `roleNMExt无starBossCompleteMap，键: ${Object.keys(roleNMExt).slice(0, 8).join(",")}`;
            } else {
              starResetTime = Number(roleNMExt.starResetTime) || 0;
              personalStar = countPersonalStar(roleNMExt.starBossCompleteMap);
              nmextDiag = `starResetTime=${starResetTime}，nmext键=roleNMExt`;
            }
          } catch (e) {
            // 接口异常：计入失败数，但该账号仍以 0（无队伍）出表，不中断整批
            personalStarError = e?.message || String(e);
            failCount++;
          }
          const weekStart = starWeekInfo().startSec;
          const isPrevWeek = starResetTime > 0 && starResetTime < weekStart;
          const starText =
            personalStar === null
              ? "0（无队伍）"
              : `${personalStar}（无队伍，个人功德星）`;
          noTeam.push({ tokenName: name, roleId, starText });
          const noTeamMsg = personalStarError
            ? `${name} 未加入任何队伍；个人星数读取失败，按 0（无队伍）展示: ${personalStarError}`
            : personalStar === null
              ? `${name} 未加入任何队伍；未获取到个人功德星数数据，按 0（无队伍）展示（${nmextDiag}）`
              : `${name} 未加入任何队伍；个人功德星数：${personalStar}${personalStar === 0 ? "（确实为 0）" : ""}（口径为个人功德星，非队伍成员 nmExtStarCnt_*；${nmextDiag}）`;
          addLog({
            time: new Date().toLocaleTimeString(),
            message:
              noTeamMsg +
              (isPrevWeek
                ? `；注意 starResetTime=${starResetTime} 早于本周起点 ${weekStart}，为上一期数据，未清零`
                : "") +
              "（roleMTData.gDMTData 为空）",
            type: personalStarError || personalStar === null ? "warning" : "info",
          });
          continue;
        }

        for (const teamId of teamIds) {
          if (!teamTokens.has(teamId)) teamTokens.set(teamId, new Set());
          const tokenIdSet = teamTokens.get(teamId);
          tokenIdSet.add(tokenId);

          // 该队伍已查过，只补充本页选中账号
          const existedIdx = teamIndex.get(teamId);
          if (existedIdx !== undefined) {
            teams[existedIdx].selectedNames = selectedNamesOf(tokenIdSet);
            continue;
          }

          // 复用当前连接拉取成员，避免二次建连失败
          const teamRes = await tokenStore.sendMessageWithPromise(
            tokenId,
            "matchteam_getteaminfo",
            { teamId },
            8000,
          );
          const info = teamRes?.teamInfo || teamRes || {};
          const roleBase = info.fightRoleBase;
          const rawMembers = Array.isArray(roleBase)
            ? roleBase
            : roleBase && typeof roleBase === "object"
              ? Object.values(roleBase)
              : [];
          if (rawMembers.length === 0) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${name} 队伍 ${info.teamId || teamId} 未返回成员数据（teamRes=${JSON.stringify(teamRes ?? {}).slice(0, 300)}）`,
              type: "warning",
            });
          }
          // 本周起点（北京时间周一零点）：lockedTime 是最近一次录入时刻，早于本周起点 = 本周未录入
          const weekStart = starWeekInfo().startSec;
          const starKeyName = `nmExtStarCnt_${starWeekInfo().key}`;
          const members = rawMembers.map((m) => ({
            name: m.name || String(m.roleId),
            star: pickStarCount(m.extParam),
            starKeyHit: Number.isFinite(Number(m.extParam?.[starKeyName])),
            isLeader: String(m.roleId) === String(info.leaderId),
            recorded: Number(m.lockedTime) >= weekStart,
          }));
          members.sort((a, b) => b.star - a.star);
          const team = {
            teamId: info.teamId || teamId,
            totalStar: members
              .filter((m) => m.recorded)
              .reduce((sum, m) => sum + m.star, 0),
            unrecordedStar: members
              .filter((m) => !m.recorded)
              .reduce((sum, m) => sum + m.star, 0),
            selectedNames: selectedNamesOf(tokenIdSet),
            members,
          };
          teamIndex.set(teamId, teams.length);
          teams.push(team);
          // 诊断信息：本周星数键命中情况；全未命中时列出成员现有的周键，便于区分“本周无记录”和“周键不符”
          const starKeyHitCount = members.filter((m) => m.starKeyHit).length;
          const otherStarKeys =
            starKeyHitCount === 0
              ? [
                  ...new Set(
                    rawMembers.flatMap((m) =>
                      Object.keys(m.extParam || {}).filter((k) =>
                        k.startsWith("nmExtStarCnt_"),
                      ),
                    ),
                  ),
                ]
              : [];
          addLog({
            time: new Date().toLocaleTimeString(),
            message:
              `已获取队伍 ${team.teamId}（${members.length} 名成员，${team.totalStar} 星；本周键 ${starKeyName} 命中 ${starKeyHitCount}/${members.length}` +
              (starKeyHitCount === 0 && otherStarKeys.length > 0
                ? `，现有键: ${otherStarKeys.join("、")}`
                : "") +
              "）",
            type: "info",
          });
        }
      } catch (e) {
        failCount++;
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${name} 星级信息查询失败: ${e?.message || e}`,
          type: "warning",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    }

    // 全部账号查询完成后统一出表（同一队伍号的选中账号此时已合并）
    teams.sort((a, b) => b.totalStar - a.totalStar);
    for (const team of teams) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `【星级信息】队伍 ${team.teamId}`,
        type: "success",
        table: buildStarTeamTable(team, team.selectedNames.join("、")),
      });
    }
    if (noTeam.length > 0) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `未加入任何队伍(${noTeam.length}): ${noTeam.map((n) => `${n.tokenName}（角色ID：${n.roleId}）`).join("、")}`,
        type: "warning",
        table: buildStarNoTeamTable(noTeam),
      });
    }
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `=== 星级信息查询完成: ${teams.length} 个队伍，${noTeam.length} 个账号未入队（无队伍星数为个人功德星口径），失败 ${failCount} ===`,
      type: "info",
    });
    message.success(
      `星级信息查询完成: ${teams.length} 个队伍，${noTeam.length} 个账号未入队（按个人功德星计），失败 ${failCount}（详见日志）`,
    );
  } finally {
    starInfoLoading.value = false;
  }
};

// ==================== 怪异塔助力（批量） ====================
// 协议(2026-10-06 抓包): evotower_getshareinfo/getsharecode/acceptsharebycode/claimsharetaskreward
// inviteRoleIdMap=接受了我分享码的人(谁助力了我); helpRoleIdMap=我接受过其码的人(我助力了谁);
// shareTaskMap:{taskId:{typ,progress,claimedProgress}}, progress>claimedProgress 即可领
// 每人每天最多助力 3 个不同玩家，同一玩家只能助力一次（由游戏服最终校验）
const towerShareHelpLimit = 3;
const showTowerShareModal = ref(false);
const towerShareLoading = ref(false);
const towerShareRows = ref([]);
const towerShareClaiming = ref(false);
const towerShareNameCache = new Map();
// 本次弹窗会话内已提交过的分享码（tokenId → Set），用于前端提前拦截重复助力同一人
const towerShareUsedCodes = new Map();

// 当前合成道具等级：mergeBox.taskMap 键后两位为档位等级，值非 0 表示已达成该档
const towerShareMergeLevel = (mergeBox) => {
  const taskMap = mergeBox?.taskMap || {};
  let level = 0;
  for (const taskId of Object.keys(taskMap)) {
    if (!taskMap[taskId]) continue;
    const lv = parseInt(String(taskId).slice(-2), 10);
    if (Number.isFinite(lv) && lv > level) level = lv;
  }
  return level;
};

// roleId → 名字：role_gettargetteam 查询，失败回退显示 roleId 尾号
const resolveTowerShareRoleName = async (tokenId, roleId) => {
  const key = String(roleId);
  if (towerShareNameCache.has(key)) return towerShareNameCache.get(key);
  let name = `角色${key.slice(-6)}`;
  try {
    const res = await tokenStore.sendMessageWithPromise(
      tokenId,
      "role_gettargetteam",
      { targetId: key },
      6000,
    );
    name = res?.roleBattleTeam?.role?.name || res?.teamInfo?.name || name;
  } catch (e) {
    // 查询失败回退显示 roleId 尾号
  }
  towerShareNameCache.set(key, name);
  return name;
};

const buildTowerShareRoleText = async (tokenId, map) => {
  const entries = Object.entries(map || {});
  if (entries.length === 0) return "—";
  const names = [];
  for (const [roleId, ts] of entries) {
    const name = await resolveTowerShareRoleName(tokenId, roleId);
    names.push(
      ts
        ? `${name}(${new Date(Number(ts) * 1000).toLocaleDateString()})`
        : name,
    );
  }
  return names.join("、");
};

// 拉取单个账号的助力信息（需已建立连接），返回行数据
// 钥匙列(2026-10-06 抓包): 已消耗 = mergeboxinforesp.mergeBox.costTotalCnt; 剩余 = evotowerinforesp.evoTower.lotteryLeftCnt
const fetchTowerShareRow = async (tokenId, name) => {
  const row = {
    tokenId,
    name,
    consumed: "—",
    lotteryLeft: "—",
    mergeLevel: 0,
    shareCode: "",
    helpersText: "—",
    helpedText: "—",
    helpedCount: 0,
    helpedFull: false,
    helpRemaining: towerShareHelpLimit,
    acceptCode: "",
    tasks: [],
    status: "OK",
  };
  const [evoRes, shareRes, codeRes, boxRes] = await Promise.all([
    tokenStore.sendMessageWithPromise(tokenId, "evotower_getinfo", {}, 6000),
    tokenStore.sendMessageWithPromise(tokenId, "evotower_getshareinfo", {}, 6000),
    tokenStore.sendMessageWithPromise(tokenId, "evotower_getsharecode", {}, 6000),
    tokenStore
      .sendMessageWithPromise(tokenId, "mergebox_getinfo", { actType: 1 }, 6000)
      .catch(() => null),
  ]);
  row.consumed = boxRes?.mergeBox?.costTotalCnt ?? "—";
  row.lotteryLeft = evoRes?.evoTower?.lotteryLeftCnt ?? "—";
  row.mergeLevel = towerShareMergeLevel(boxRes?.mergeBox);
  row.shareCode = codeRes?.shareCode || "";
  const shareTask = shareRes?.shareTask || {};
  row.tasks = Object.keys(shareTask.shareTaskMap || {})
    .sort((a, b) => Number(a) - Number(b))
    .map((taskId) => {
      const t = shareTask.shareTaskMap[taskId] || {};
      return {
        taskId,
        typ: t.typ ?? "-",
        progress: t.progress || 0,
        claimedProgress: t.claimedProgress || 0,
      };
    });
  row.helpersText = await buildTowerShareRoleText(
    tokenId,
    shareTask.inviteRoleIdMap,
  );
  const helpedEntries = Object.entries(shareTask.helpRoleIdMap || {});
  row.helpedCount = helpedEntries.length;
  row.helpedFull = row.helpedCount >= towerShareHelpLimit;
  row.helpRemaining = Math.max(towerShareHelpLimit - row.helpedCount, 0);
  row.helpedText = await buildTowerShareRoleText(tokenId, shareTask.helpRoleIdMap);
  return row;
};

const openTowerShareModal = () => {
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择要查询的账号");
    return;
  }
  showTowerShareModal.value = true;
  towerShareUsedCodes.clear();
  refreshTowerShareInfo();
};

// 逐账号建立连接读取助力信息
const refreshTowerShareInfo = async () => {
  const targetIds = [...selectedTokens.value];
  towerShareLoading.value = true;
  towerShareRows.value = targetIds.map((tokenId) => ({
    tokenId,
    name: tokens.value.find((t) => t.id === tokenId)?.name || tokenId,
    consumed: "…",
    lotteryLeft: "…",
    mergeLevel: 0,
    shareCode: "",
    helpersText: "…",
    helpedText: "…",
    helpedCount: 0,
    helpedFull: false,
    helpRemaining: towerShareHelpLimit,
    acceptCode: "",
    tasks: [],
    status: "读取中…",
  }));
  let failCount = 0;
  try {
    for (const tokenId of targetIds) {
      if (shouldStop.value) break;
      const row = towerShareRows.value.find((r) => r.tokenId === tokenId);
      try {
        await ensureConnection(tokenId);
        Object.assign(row, await fetchTowerShareRow(tokenId, row.name));
      } catch (e) {
        failCount++;
        row.status = `失败: ${e?.message || e}`;
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${row.name} 怪异塔助力信息读取失败: ${e?.message || e}`,
          type: "warning",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
      }
    }
  } finally {
    towerShareLoading.value = false;
  }
  if (failCount === 0) {
    message.success(`助力信息读取完成（${targetIds.length}个账号）`);
  } else {
    message.warning(`助力信息读取完成，失败 ${failCount} 个（详见日志）`);
  }
};

// 分享码显示缩写：保留头尾各4位，中间用...（复制时仍用完整码）
const abbrTowerShareCode = (code) => {
  if (!code) return "";
  return code.length > 11
    ? `${code.slice(0, 4)}...${code.slice(-4)}`
    : code;
};

const copyTowerShareCode = async (code) => {
  try {
    await copyToClipboard(code);
    message.success("分享码已复制");
  } catch {
    message.error("复制失败，请手动复制");
  }
};

// 重新读取单行数据（行内助力成功后局部刷新）
const refreshTowerShareRow = async (row) => {
  try {
    await ensureConnection(row.tokenId);
    Object.assign(row, await fetchTowerShareRow(row.tokenId, row.name));
  } finally {
    tokenStore.closeWebSocketConnection(row.tokenId);
    releaseConnectionSlot();
  }
};

// 行内助力：该账号接受他人的分享码（未满 3 人时显示入口；同一人只能助力一次）
const towerShareAcceptRow = async (row) => {
  if (row.helpedFull) {
    message.warning(
      `${row.name}: 今日已助力 ${towerShareHelpLimit} 人，不能再助力了`,
    );
    return;
  }
  const code = (row.acceptCode || "").trim();
  if (!code) {
    message.warning(`${row.name}: 请先输入要助力的分享码`);
    return;
  }
  const usedCodes = towerShareUsedCodes.get(row.tokenId) || new Set();
  if (usedCodes.has(code)) {
    message.warning(`${row.name}: 该分享码已助力过，同一人只能助力一次`);
    return;
  }
  const beforeCount = row.helpedCount;
  row.status = "助力中…";
  try {
    await ensureConnection(row.tokenId);
    await tokenStore.sendMessageWithPromise(
      row.tokenId,
      "evotower_acceptsharebycode",
      { shareCode: code },
      6000,
    );
    usedCodes.add(code);
    towerShareUsedCodes.set(row.tokenId, usedCodes);
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `${row.name} 助力成功（接受分享码 ${code}）`,
      type: "success",
    });
    await refreshTowerShareRow(row);
    // 服务端若未新增助力对象，说明该玩家之前已助力过
    if (row.helpedCount <= beforeCount) {
      row.status = "该玩家已助力过";
      message.warning(`${row.name}: 该玩家已助力过，同一人只能助力一次`);
    }
  } catch (e) {
    row.status = `失败: ${e?.message || e}`;
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `${row.name} 助力失败: ${e?.message || e}`,
      type: "warning",
    });
  } finally {
    tokenStore.closeWebSocketConnection(row.tokenId);
    releaseConnectionSlot();
  }
};

// 领取单个账号所有可领的助力任务奖励（progress > claimedProgress 才尝试）
// taskId 编码(2026-10-07 抓包定案): taskId = (typ-1)*3 + 档位, 不是 shareTaskMap 的键
// 实抓: typ3 已领2/进度3 → 第3档 → taskId 9 → 领到 37001 钥匙×3
const towerShareClaimRow = async (row) => {
  const claimable = row.tasks.filter(
    (t) => t.progress > t.claimedProgress,
  );
  if (claimable.length === 0) {
    message.info(`${row.name} 暂无可领取的助力奖励`);
    return;
  }
  row.status = "领取中…";
  let ok = 0;
  let planned = 0;
  try {
    await ensureConnection(row.tokenId);
    for (const t of claimable) {
      const typ = Number(t.typ) || Number(t.taskId) || 1;
      // 逐档领取: 档位从 已领+1 到 进度
      // taskId 编码已实测确认(2026-10-07): typ1档1/2/3→1/2/3, typ3档1→7, 即 (typ-1)*3+档位
      for (let tier = t.claimedProgress + 1; tier <= t.progress; tier++) {
        planned++;
        const taskId = (typ - 1) * 3 + tier;
        try {
          const res = await tokenStore.sendMessageWithPromise(
            row.tokenId,
            "evotower_claimsharetaskreward",
            { taskId },
            6000,
          );
          ok++;
          const rewards = Array.isArray(res?.reward)
            ? `: ${res.reward
                .map(
                  (r) => `${ITEM_NAMES[r.itemId] || r.itemId}×${r.value}`,
                )
                .join(", ")}`
            : "";
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${row.name} 助力任务typ${typ}第${tier}档领取成功${rewards}`,
            type: "success",
          });
        } catch (e) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${row.name} 助力任务typ${typ}第${tier}档领取失败(taskId ${taskId}): ${e?.message || e}`,
            type: "warning",
          });
          // 该档失败, 后续档位大概率同样失败, 放弃该任务剩余档位
          break;
        }
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    row.status = `已领${ok}/${planned}`;
  } catch (e) {
    row.status = `失败: ${e?.message || e}`;
  } finally {
    tokenStore.closeWebSocketConnection(row.tokenId);
    releaseConnectionSlot();
  }
};

const towerShareClaimAll = async () => {
  const rows = towerShareRows.value.filter(
    (r) =>
      r.status === "OK" &&
      r.tasks.some((t) => t.progress > t.claimedProgress),
  );
  if (rows.length === 0) {
    message.info("没有可领取的助力奖励");
    return;
  }
  towerShareClaiming.value = true;
  try {
    for (const row of rows) {
      if (shouldStop.value) break;
      await towerShareClaimRow(row);
    }
    message.success(`助力奖励领取完成（${rows.length}个账号）`);
    await refreshTowerShareInfo();
  } finally {
    towerShareClaiming.value = false;
  }
};

const createTaskDeps = () => ({
  selectedTokens,
  tokens,
  tokenStatus,
  isRunning,
  shouldStop,
  ensureConnection,
  releaseConnectionSlot,
  connectionQueue,
  batchSettings,
  tokenStore,
  addLog,
  message,
  currentRunningTokenId,
  // 延迟配置
  delayConfig: {
    command: batchSettings.commandDelay,
    task: batchSettings.taskDelay,
    action: batchSettings.actionDelay,
    battle: batchSettings.battleDelay,
    refresh: batchSettings.refreshDelay,
    long: batchSettings.longDelay,
  },
  // 其他特定依赖
  logs,
  logContainer,
  autoScrollLog,
  nextTick,
  shouldSendCar,
  canClaim,
  normalizeCars,
  gradeLabel,
  // 设置相关
  currentSettings,
  helperSettings,
  weirdTowerMaxClimb,
  // 功法赠送相关
  recipientIdInput,
  recipientInfo,
  securityPassword,
  giftQuantity,
  // 领取挂机：加钟次数
  hangUpAddTimes,
  // 批量兑换码
  cdkCode,
  // 竞技场相关辅助函数
  pickArenaTargetId,
  getTodayStartSec,
  isTodayAvailable,
  calculateMonthProgress,
  // 配置加载函数
  loadSettings,
});

// 初始化任务模块
const tasksHangUp = createTasksHangUp(createTaskDeps());
const {
  claimHangUpRewards,
  batchAddHangUpTime,
  batchStudy,
  batchclubsign,
  batchClaimCdk,
  batchWarGuessCheer,
} = tasksHangUp;

const tasksBottle = createTasksBottle(createTaskDeps());
const { resetBottles, batchlingguanzi } = tasksBottle;

const tasksTower = createTasksTower(createTaskDeps());
const {
  climbTower,
  climbWeirdTower,
  batchClaimWeirdTowerAll,
  skinChallenge,
  claimSkinChallengeRewards,
  batchUseItems,
  batchMergeItems,
  batchUseAndMergeItems,
} = tasksTower;

const tasksCar = createTasksCar(createTaskDeps());
const { batchSmartSendCar, batchClaimCars } = tasksCar;

const tasksItem = createTasksItem(createTaskDeps());
const {
  batchOpenBox,
  batchOpenBoxByPoints,
  batchClaimBoxPointReward,
  batchFish,
  batchRecruit,
  batchHeroUpgrade,
  batchFishUpgrade,
  batchBookUpgrade,
  batchClaimStarRewards,
  batchClaimPeachTasks,
  batchGenieSweep,
} = tasksItem;

const tasksDungeon = createTasksDungeon(createTaskDeps());
const { batchbaoku13, batchbaoku45, batchmengjing, batchBuyDreamItems } =
  tasksDungeon;

const tasksArena = createTasksArena(createTaskDeps());
const { batcharenafight, batchTopUpFish, batchTopUpArena } = tasksArena;

const tasksStore = createTasksStore(createTaskDeps());
const {
  legion_storebuygoods,
  batchMonthlyStoreBuy,
  legionStoreBuySkinCoins,
  store_purchase,
  store_syncpurchaseconfig,
  readBlackMarketPurchaseConfig,
  collection_claimfreereward,
  batchBuyJianghuBlackMarket,
} = tasksStore;

// 「一键黑市周购买」悬浮提示：购买内容 + 金额
const blackMarketTooltip = computed(() =>
  [
    "黑市周购买清单（每周限购 1 次，已购买自动跳过）：",
    ...blackMarketWeekShops.flatMap((shop) => [
      `【${shop.shopName}】`,
      ...shop.goods.map(
        (goods) =>
          `· ${goods.name} ${
            goods.price > 0 ? `${goods.price} 金砖` : "免费领取"
          } → ${goods.rewardText}`,
      ),
    ]),
    `合计消耗 ${blackMarketWeekTotalPrice} 金砖（已购买的不再扣除）`,
  ].join("\n"),
);

// 「月度商店购买」悬浮提示：购买内容
const monthlyStoreTooltip = [
  "月度商店购买清单：",
  "· 盐晶商店-斑点蛋 ×4",
  "· 助威商店-随机红将碎片 ×100",
  "· 助威商店-白玉 ×2000",
].join("\n");

const tasksLegacy = createTasksLegacy(createTaskDeps());
const { batchLegacyClaim, batchLegacyGiftSendEnhanced } = tasksLegacy;

// 一键下将/一键上将 (按账号记录原阵容, 2026-12-20 新增)
const tasksLineupDownUp = createTasksLineupDownUp(createTaskDeps());
const { batchLineupDown, batchLineupUp } = tasksLineupDownUp;

const tasksFootball = createTasksFootball(createTaskDeps());
const { batchFootballBet } = tasksFootball;

const tasksApex = createTasksApex(createTaskDeps());
const { batchApexGuess, batchApexClaimRewards, batchApexVote } = tasksApex;

const tasksShidian = createTasksShidian(createTaskDeps());
const { batchShidianReward, batchShidianBuyCharm } = tasksShidian;

const tasksCampChallenge = createTasksCampChallenge(createTaskDeps());
const { batchCampChallenge, batchCampChallengePet, batchCampClaimTasks } = tasksCampChallenge;

const tasksXuanwuBlessing = createTasksXuanwuBlessing(createTaskDeps());
const { batchXuanwuBlessing, batchXuanwuLottery, batchXuanwuSingleLottery } =
  tasksXuanwuBlessing;

const tasksPkRoom = createTasksPkRoom(createTaskDeps());
const { batchPkRoomAppoint } = tasksPkRoom;

const tasksCelebrate = createTasksCelebrate(createTaskDeps());
const {
  batchCelebrateSign,
  batchCelebrateClaim,
  batchCelebrateSingleLottery,
  batchCelebrateTenLottery,
  batchCelebrateWarOrderClaim,
  batchCelebratePhoto,
} = tasksCelebrate;

const tasksFengyiJiangdong = createTasksFengyiJiangdong(createTaskDeps());
const {
  batchFengyiSign,
  batchFengyiLottery,
  batchFengyiLotteryCumulative,
  batchFengyiDailyTasks,
  batchFengyiPeriodTasks,
  batchFengyiPassRewards,
  batchFengyiAll,
} = tasksFengyiJiangdong;

// 凤仪江东抽奖：弹窗选择 1 抽 / 10 抽，默认 10 抽
const showFengyiLotteryModal = ref(false);
const fengyiLotteryTimes = ref(10);
const openFengyiLotteryModal = () => {
  fengyiLotteryTimes.value = 10;
  showFengyiLotteryModal.value = true;
};
const startFengyiLottery = () => {
  showFengyiLotteryModal.value = false;
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择账号");
    return;
  }
  batchFengyiLottery(fengyiLotteryTimes.value);
};

// 营地挑战模式选择
const campChallengeMode = ref("pet");
const campChallengeModeOptions = [
  { label: "挑战宠物", value: "pet" },
  { label: "随机挑战人员", value: "random" },
  { label: "领取任务奖励", value: "claim" },
];
const campChallengeModeLabel = computed(() => {
  return campChallengeModeOptions.find((o) => o.value === campChallengeMode.value)?.label || "";
});
const onCampChallengeModeChange = async (val) => {
  campChallengeMode.value = val;
  if (val === "pet") {
    await batchCampChallengePet();
  } else if (val === "claim") {
    await batchCampClaimTasks();
  } else {
    await batchCampChallenge();
  }
};

// 盐杯竞猜 pick 选择
const footballPick = ref(3);
const apexScheduleId = ref(0);
const showApexVoteModal = ref(false);
const APEX_VOTE_OPTIONS = [1, 5, 10];
const startApexVote = (cnt) => {
  showApexVoteModal.value = false;
  batchApexVote("", cnt);
};

// 兑换码：按钮弹框确认后执行（默认 wuzhounian2026）
const showCdkModal = ref(false);
const confirmCdk = () => {
  if (!(cdkCode.value || "").trim()) {
    message.warning("请输入兑换码");
    return;
  }
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择账号");
    return;
  }
  showCdkModal.value = false;
  batchClaimCdk();
};
const footballPickOptions = [
  { label: "主胜", value: 1 },
  { label: "平局", value: 2 },
  { label: "客胜", value: 3 },
];
const footballPickLabel = computed(() => {
  return footballPickOptions.find((o) => o.value === footballPick.value)?.label || "";
});
const onFootballPickChange = async (val) => {
  footballPick.value = val;
  await batchFootballBet(val);
};

// 十殿买符：弹框选择要购买的符咒（charmId=十殿编号）与数量，确认后对选中账号执行；
// 未勾选符咒时无法确认，未选中账号时按钮禁用且执行前二次校验
const showCharmBuyModal = ref(false);
const charmBuySelection = ref([]);
const charmBuyNum = ref(1);
const startCharmBuy = () => {
  showCharmBuyModal.value = false;
  if (charmBuySelection.value.length === 0) {
    message.warning("请先勾选要购买的十殿符咒");
    return;
  }
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择账号");
    return;
  }
  batchShidianBuyCharm(
    [...charmBuySelection.value].sort((a, b) => a - b),
    charmBuyNum.value,
  );
};

// 天宫助威：选中账号后弹出对话框，拉取可助威军团名单，选定目标后批量助威
const showTiangongCheerModal = ref(false);
const tiangongLoading = ref(false);
const tiangongCandidates = ref([]);
const tiangongSelectedLegionId = ref(null);
const tiangongPhase = ref("");
const tiangongManualPhase = ref("");
const tiangongError = ref("");

const tasksSaltroad = createTasksSaltroad(createTaskDeps());
const { fetchSaltroadCheerCandidates, batchSaltroadCheer } = tasksSaltroad;

// 选中助威对象后，弹窗顶部显示 已选择"xxx"
const tiangongSelectedName = computed(() => {
  const target = tiangongCandidates.value.find(
    (c) => c.legionId === tiangongSelectedLegionId.value,
  );
  return target?.name || "";
});

const openTiangongCheerModal = () => {
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择账号");
    return;
  }
  showTiangongCheerModal.value = true;
  if (tiangongCandidates.value.length === 0) {
    loadTiangongCheerList();
  }
};

const loadTiangongCheerList = async () => {
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择账号");
    return;
  }
  tiangongLoading.value = true;
  tiangongError.value = "";
  tiangongSelectedLegionId.value = null;
  try {
    const res = await fetchSaltroadCheerCandidates(tiangongManualPhase.value.trim());
    tiangongCandidates.value = res.candidates || [];
    tiangongPhase.value = res.phase || "";
    if (!res.candidates?.length) {
      tiangongError.value = res.reason || "未拉取到可助威名单";
    }
  } catch (e) {
    console.error("拉取天宫助威名单失败:", e);
    tiangongError.value = e?.message || "拉取失败";
  } finally {
    tiangongLoading.value = false;
  }
};

const confirmTiangongCheer = () => {
  const target = tiangongCandidates.value.find(
    (c) => c.legionId === tiangongSelectedLegionId.value,
  );
  if (!target) {
    message.warning("请先选择助威对象");
    return;
  }
  if (selectedTokens.value.length === 0) {
    message.warning("请先选择账号");
    return;
  }
  showTiangongCheerModal.value = false;
  batchSaltroadCheer(target, tiangongPhase.value);
};

const refreshBattleVersion = async (tokenId) => {
  const res = await tokenStore.sendMessageWithPromise(
    tokenId,
    "fight_startlevel",
    {},
    8000,
  );
  const battleVersion = res?.battleData?.version;
  if (battleVersion) {
    tokenStore.setBattleVersion(battleVersion);
  }
  return battleVersion || tokenStore.getBattleVersion?.();
};

const formatBossResponse = (response) => {
  try {
    return JSON.stringify(
      response,
      (key, value) => (typeof value === "bigint" ? value.toString() : value),
    ).slice(0, 500);
  } catch (error) {
    return String(response);
  }
};

const getRemainingLegionBossTimes = (roleData, settings) => {
  const statistics = roleData?.statistics ?? {};
  const statisticsTime = roleData?.statisticsTime ?? {};
  const configuredBossTimes = 4;
  const maxBossTimes = Math.min(
    Number.isFinite(configuredBossTimes) ? configuredBossTimes : 4,
    4,
  );

  let alreadyLegionBoss = statistics["legion:boss"] ?? 0;
  if (isTodayAvailable(statisticsTime["legion:boss"])) {
    alreadyLegionBoss = 0;
  }

  return {
    alreadyLegionBoss,
    maxBossTimes,
    remainingLegionBoss: Math.max(maxBossTimes - alreadyLegionBoss, 0),
  };
};

const batchFightBoss = async () => {
  if (selectedTokens.value.length === 0) return;

  isRunning.value = true;
  shouldStop.value = false;

  selectedTokens.value.forEach((id) => {
    tokenStatus.value[id] = "waiting";
  });

  const taskPromises = selectedTokens.value.map(async (tokenId) => {
    if (shouldStop.value) return;

    const token = tokens.value.find((t) => t.id === tokenId);
    tokenStatus.value[tokenId] = "running";
    currentRunningTokenId.value = tokenId;

    try {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `=== 开始一键打BOSS ${token?.name || tokenId} ===`,
        type: "info",
      });

      await ensureConnection(tokenId);
      if (shouldStop.value) return;

      const battleVersion = await refreshBattleVersion(tokenId);
      if (!battleVersion) {
        throw new Error("未获取到战斗版本号，无法发起BOSS战斗");
      }

      const tokenSettings = loadSettings
        ? loadSettings(tokenId) || currentSettings
        : currentSettings;

      const roleInfoResp = await tokenStore.sendGetRoleInfo(tokenId);
      const roleData = roleInfoResp?.role;
      if (!roleData) {
        throw new Error("角色数据不存在，无法判断军团BOSS剩余次数");
      }
      // 自动缓存战斗力
      updateTokenPower(tokenId, roleData?.power);
      const {
        alreadyLegionBoss,
        maxBossTimes,
        remainingLegionBoss,
      } = getRemainingLegionBossTimes(roleData, tokenSettings);

      if (remainingLegionBoss <= 0) {
        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token?.name || tokenId} 今日军团BOSS已达上限 ${alreadyLegionBoss}/${maxBossTimes}，跳过`,
          type: "warning",
        });
        return;
      }

      const teamInfo = await tokenStore.sendMessageWithPromise(
        tokenId,
        "presetteam_getinfo",
        {},
        5000,
      );

      if (teamInfo?.presetTeamInfo?.useTeamId !== tokenSettings.bossFormation) {
        await tokenStore.sendMessageWithPromise(
          tokenId,
          "presetteam_saveteam",
          { teamId: tokenSettings.bossFormation },
          5000,
        );
        await workerSleep(batchSettings.commandDelay || 500);
      }

      if (shouldStop.value) return;
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${token?.name || tokenId} 发送军团BOSS战斗请求，今日已打 ${alreadyLegionBoss}/${maxBossTimes}，battleVersion: ${battleVersion}`,
        type: "info",
      });
      const bossResponse = await tokenStore.sendMessageWithPromise(
        tokenId,
        "fight_startlegionboss",
        { battleVersion },
        12000,
      );
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${token?.name || tokenId} 军团BOSS执行成功，响应: ${formatBossResponse(bossResponse)}`,
        type: "success",
      });

      await tokenStore.sendGetRoleInfo(tokenId).then((resp) => {
        const r = resp?.role || resp?.roleInfo;
        if (r) updateTokenPower(tokenId, r?.power);
      });
      tokenStatus.value[tokenId] = "completed";
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${token?.name || tokenId} 一键打BOSS完成`,
        type: "success",
      });
    } catch (error) {
      console.error(error);
      tokenStatus.value[tokenId] = "failed";
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${token?.name || tokenId} 一键打BOSS失败: ${error.message}`,
        type: "error",
      });
    } finally {
      tokenStore.closeWebSocketConnection(tokenId);
      releaseConnectionSlot();
      currentRunningTokenId.value = null;
    }
  });

  await Promise.all(taskPromises);
  isRunning.value = false;
  currentRunningTokenId.value = null;
  message.success("一键打BOSS执行结束");
};

const startBatch = async () => {
  if (selectedTokens.value.length === 0) return;

  isRunning.value = true;
  shouldStop.value = false;
  // 不再重置logs数组，保留之前的日志
  // logs.value = [];

  // Reset status
  selectedTokens.value.forEach((id) => {
    tokenStatus.value[id] = "waiting";
  });

  // 并行执行任务，但通过connectionQueue限制并发连接数
  const taskPromises = selectedTokens.value.map(async (tokenId) => {
    if (shouldStop.value) return;

    tokenStatus.value[tokenId] = "running";

    let retryCount = 0;
    const MAX_RETRIES = 1;
    let success = false;

    while (retryCount <= MAX_RETRIES && !success) {
      if (shouldStop.value) break;

      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        if (retryCount === 0) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `=== 开始执行: ${token.name} ===`,
            type: "info",
          });
        } else {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `=== 尝试重试: ${token.name} (第${retryCount}次) ===`,
            type: "info",
          });
        }

        await ensureConnection(tokenId);

        // Create runner with delay settings
        const runner = new DailyTaskRunner(tokenStore, {
          commandDelay: batchSettings.commandDelay,
          taskDelay: batchSettings.taskDelay,
        });

        // Run tasks
        await runner.run(tokenId, {
          onLog: (log) => addLog(log),
          onProgress: (p) => {
            // 每个token维护自己的进度
          },
        });

        success = true;
        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 执行完成 ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        if (retryCount < MAX_RETRIES && !shouldStop.value) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 执行出错: ${error.message}，等待3秒后重试...`,
            type: "warning",
          });
          // Wait for potential token refresh in store
          await workerSleep(3000);
          retryCount++;
        } else {
          tokenStatus.value[tokenId] = "failed";
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 执行失败: ${error.message}`,
            type: "error",
          });
        }
      } finally {
        // 完成后关闭连接并释放槽位
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
          type: "info",
        });
      }
    }
  });

  // 等待所有任务完成
  await Promise.all(taskPromises);

  // 等待所有任务完成后再继续
  await workerSleep(1000);

  isRunning.value = false;
  currentRunningTokenId.value = null;
  message.success("批量任务执行结束");
};

const stopBatch = () => {
  shouldStop.value = true;
  addLog({
    time: new Date().toLocaleTimeString(),
    message: "正在停止...",
    type: "warning",
  });
};
</script>

<style scoped>
.batch-daily-tasks {
  padding: 20px;
  height: 100vh;
  box-sizing: border-box;
  overflow: hidden;
}

.main-layout {
  display: flex;
  gap: 20px;
  height: 100%;
  overflow: hidden;
}

.left-column {
  flex: 1;
  overflow-y: auto;
  min-width: 0;
  padding-right: 8px;
}

.right-column {
  width: 400px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  height: 700px;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
}

.token-item {
  display: flex;
  align-items: center;
}

.token-tags {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  flex: 1;
  margin-left: 8px;
}

.token-checkbox {
  flex: 0 0 auto;
}

/* 本周十殿低于8层的账号名橙色显示 */
.shidian-low-name {
  color: #f97316 !important;
  font-weight: 600;
}

.token-settings-btn {
  flex: 0 0 auto;
}

.log-card {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.progress-wrapper {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 4px 0;
}

.progress-wrapper .n-progress {
  flex: 1;
}

.progress-text {
  font-size: 13px;
  color: var(--text-secondary, #86909c);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.custom-card-header {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.card-title {
  font-size: 16px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.log-header-controls {
  display: flex;
  align-items: center;
  gap: 12px;
  justify-content: flex-end;
  flex-wrap: nowrap;
}

/* Cron Parser Styles */
.cron-parser {
  margin-top: 12px;
  padding: 12px;
  background-color: var(--bg-tertiary);
  border-radius: 8px;
}

.cron-validation {
  margin-bottom: 12px;
  padding: 8px;
  border-radius: 4px;
}

.cron-validation.success {
  background-color: rgba(24, 160, 88, 0.12);
}

.cron-validation.error {
  background-color: rgba(235, 87, 87, 0.12);
}

.cron-next-runs h4 {
  margin: 0 0 8px 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}

.cron-next-runs ul {
  list-style: none;
  padding: 0;
  margin: 0;
}

.cron-next-runs li {
  padding: 6px 0;
  font-size: 13px;
  color: var(--text-secondary);
  border-bottom: 1px solid var(--border-color);
}

.cron-next-runs li:last-child {
  border-bottom: none;
}

.log-card :deep(.n-card__content) {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.log-header-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}

.log-container {
  flex: 1;
  overflow-y: auto;
  background: #f5f5f5;
  padding: 10px;
  border-radius: 4px;
  margin-top: 10px;
  font-family: monospace;
  min-height: 200px;
}

.log-item {
  margin-bottom: 4px;
  font-size: 12px;
}

.log-item.error {
  color: #d03050;
}

.log-item.success {
  color: #18a058;
}

.log-item.warning {
  color: #f0a020;
}

.log-item.info {
  color: #333;
}

.time {
  color: #999;
  margin-right: 8px;
}

.token-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding-right: 8px;
}

/* 移动端：账号显示为两行，第一行为名称+设置按钮，第二行战斗力/状态/分组等标签 */
@media (max-width: 768px) {
  .token-row {
    flex-wrap: wrap;
    align-items: center;
  }
  .token-checkbox {
    order: 1;
    flex: 1 1 auto;
  }
  .token-settings-btn {
    order: 2;
  }
  .token-tags {
    order: 3;
    flex-basis: 100%;
    margin-left: 0;
    margin-top: 4px;
  }
}

/* Settings Modal Styles */
.settings-grid {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.setting-item {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.setting-label {
  font-size: 14px;
  color: #666;
}

.setting-hint {
  font-size: 12px;
  color: #999;
  line-height: 1.5;
}

.setting-switches {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.switch-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 0;
  border-bottom: 1px solid #eee;
}

.switch-row:last-child {
  border-bottom: none;
}

.switch-label {
  font-size: 14px;
  color: #666;
}

.weird-tower-climb-options {
  display: flex;
  gap: 10px;
}

.weird-tower-climb-options .n-button {
  flex: 1;
}

/* 每日分组排版 */
.batch-group-label {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 8px;
  font-size: 12px;
  color: var(--n-color-info, #2080f0);
  background: var(--n-color, rgba(32, 128, 240, 0.1));
  border-radius: 4px;
  white-space: nowrap;
}

/* 天宫助威候选名单 */
.tiangong-loading {
  padding: 24px 0;
  text-align: center;
  font-size: 13px;
  color: #999;
}
.tiangong-candidate-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 46vh;
  overflow-y: auto;
}
.tiangong-candidate {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border: 1px solid #e0e0e6;
  border-radius: 6px;
  cursor: pointer;
  transition:
    border-color 0.2s,
    background-color 0.2s;
}
.tiangong-candidate:hover {
  border-color: #2080f0;
}
.tiangong-candidate.active {
  border-color: #2080f0;
  background: rgba(32, 128, 240, 0.06);
}
.tiangong-candidate-main {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.tiangong-candidate-name {
  font-size: 14px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tiangong-candidate-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.batch-inline-label {
  font-size: 12px;
  color: #666;
}

.batch-count-input {
  width: 90px !important;
}

/* 领取挂机 / 一键加钟 次数选择 */
.hangup-times-options {
  display: flex;
  gap: 10px;
}

.hangup-times-options .n-button {
  flex: 1;
}

.hangup-times-hint {
  margin-top: 10px;
  font-size: 12px;
  color: #909090;
  text-align: center;
}

/* 逐鹿助威票数选择 */
.apex-vote-options {
  display: flex;
  gap: 10px;
}

.apex-vote-options .n-button {
  flex: 1;
}

/* 批量兑换码弹框 */
.cdk-modal-info {
  font-size: 13px;
  color: #909090;
  text-align: center;
}

.cdk-modal-info b {
  color: #18a058;
}

@media (max-width: 768px) {
  .cdk-modal-info {
    font-size: 12px;
  }
}

/* 日志内表格（星级信息等） */
.log-table-wrap {
  margin: 4px 0 8px;
}

.log-table-header {
  margin-bottom: 4px;
  font-size: 12px;
  font-weight: 600;
  color: #333;
  white-space: normal;
  word-break: break-all;
}

.log-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  color: #333;
  table-layout: auto;
}

.log-table th,
.log-table td {
  border: 1px solid #ddd;
  padding: 2px 6px;
  text-align: left;
  white-space: normal;
  word-break: break-all;
}

.log-table th {
  background: #e9e9e9;
  font-weight: 600;
}

/* 表格单元格内的图标 + 文字（金鱼资源等） */
.log-table-cell {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

/* 单元格内多组「图标 + 数字」(如一格展示各类宝箱数量)，允许换行 */
.log-table-cell-parts {
  flex-wrap: wrap;
  gap: 2px 8px;
}

.log-table-part {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.log-table-icon {
  width: 14px;
  height: 14px;
  object-fit: contain;
  flex-shrink: 0;
  vertical-align: middle;
}

/* 黑市采购清单配置弹窗 */
.bm-config {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.bm-config-tip {
  font-size: 12px;
  line-height: 1.6;
}

.bm-config-reader {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 12px;
  background-color: #f8f9fa;
  border: 1px solid #e9ecef;
  border-radius: 8px;
}

.bm-config-reader-label {
  font-size: 13px;
  font-weight: 600;
  color: #495057;
  white-space: nowrap;
}

.bm-config-reader-select {
  width: 220px;
  max-width: 100%;
}

.bm-config-reader-hint {
  font-size: 12px;
  color: #868e96;
}

.bm-config-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
}

.bm-config-count {
  margin-left: auto;
  font-size: 12px;
  color: #868e96;
}

.bm-config-table {
  border: 1px solid #e9ecef;
  border-radius: 8px;
  overflow: hidden;
}

.bm-config-head,
.bm-config-row {
  display: grid;
  grid-template-columns:
    minmax(140px, 1.3fr) 84px 96px 100px 82px minmax(110px, 1fr)
    60px;
  gap: 8px;
  align-items: center;
  padding: 8px 12px;
}

.bm-config-head {
  background-color: #f1f3f5;
  font-size: 12px;
  font-weight: 600;
  color: #495057;
}

.bm-config-head-action {
  text-align: center;
}

.bm-config-row + .bm-config-row {
  border-top: 1px solid #f1f3f5;
}

.bm-config-row:hover {
  background-color: #f8f9fa;
}

.bm-config-row :deep(.n-button) {
  width: 100%;
}

.bm-config-price {
  font-size: 12px;
  font-weight: 600;
  color: #d9480f;
  text-align: center;
}

.bm-config-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 12px;
  font-size: 12px;
  color: #495057;
  background-color: #f8f9fa;
  border: 1px solid #e9ecef;
  border-radius: 8px;
}

.bm-config-summary strong {
  font-size: 14px;
  color: #d9480f;
}

.bm-config-empty {
  padding: 24px 12px;
  text-align: center;
  font-size: 12px;
  color: #adb5bd;
}

.bm-config-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 4px;
  border-top: 1px solid #f1f3f5;
}

@media (max-width: 600px) {
  .bm-config-head {
    display: none;
  }

  .bm-config-row {
    grid-template-columns: 1fr 1fr;
  }

  .bm-config-row > :nth-child(1),
  .bm-config-row > :nth-child(6),
  .bm-config-row > :nth-child(7) {
    grid-column: span 2;
  }
}

/* 移动端：收紧表格字号与内边距，避免横向溢出 */
@media (max-width: 768px) {
  .log-table th,
  .log-table td {
    padding: 2px 4px;
    font-size: 11px;
  }
}

/* 任务模板管理: 模板卡片行布局 */
.template-card-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

/* 怪异塔助力弹窗（卡片式，桌面多列网格 / 移动端单列堆叠；列表内部滚动限制弹窗高度） */
.tower-share-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: calc(100vh - 220px);
  min-height: 120px;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  padding-right: 2px;
}

.tower-share-card {
  border: 1px solid #efeff5;
  border-radius: 8px;
  padding: 8px 10px;
  background: #fafafc;
}

.tower-share-card-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.tower-share-name {
  font-weight: 600;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 45%;
}

.tower-share-status {
  flex: 1;
  font-size: 12px;
  color: #999;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: right;
}

.tower-share-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 4px 14px;
}

/* 标签与值同行显示，压缩卡片高度 */
.tower-share-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  line-height: 1.5;
}

.tower-share-item-wide {
  grid-column: 1 / -1;
}

.tower-share-item-label {
  flex: 0 0 auto;
  font-size: 12px;
  color: #909090;
}

.tower-share-item-value {
  font-size: 13px;
  word-break: break-all;
  text-align: right;
  min-width: 0;
}

/* 助力对象名字居左显示 */
.tower-share-item-value-left {
  text-align: left;
}

.tower-share-key-num {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.tower-share-accept {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  /* 输入框不必占满整行，限制最大宽度 */
  max-width: 420px;
  margin-left: auto;
}

/* 助力对象列表与输入区上下排列 */
.tower-share-item-column {
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
}

.tower-share-help-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.tower-share-help-done {
  font-size: 12px;
  color: #999;
}

.tower-share-tip {
  font-size: 12px;
  color: #909090;
  line-height: 1.5;
}

.tower-share-code {
  cursor: pointer;
  font-family: monospace;
  white-space: nowrap;
  color: #2080f0;
}

.tower-share-task {
  display: inline-block;
  font-size: 12px;
  margin-right: 10px;
}

.template-card-info {
  min-width: 0;
  flex: 1;
}

.template-card-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}

@media (max-width: 640px) {
  .template-card-row {
    flex-direction: column;
    align-items: stretch;
  }

  .template-card-actions {
    justify-content: flex-end;
  }
}

/* Responsive Design */
@media (max-width: 1200px) {
  .right-column {
    width: 380px;
  }
}

@media (max-width: 992px) {
  .batch-daily-tasks {
    height: auto;
    overflow: visible;
  }

  .main-layout {
    flex-direction: column;
    height: auto;
    overflow: visible;
  }

  .left-column {
    overflow-y: visible;
    padding-right: 0;
  }

  .right-column {
    width: 100%;
    height: auto;
    flex-shrink: 0;
  }

  .log-container {
    height: 300px;
    min-height: 300px;
  }
}

@media (max-width: 768px) {
  .batch-daily-tasks {
    padding: 12px;
    /* 高度交给外层页面滚动, 避免与 layout header 叠加出双滚动条 */
    height: auto;
    min-height: 0;
    overflow: visible;
  }

  .main-layout {
    height: auto;
    overflow: visible;
    flex-direction: column;
  }

  .left-column {
    overflow: visible;
    padding-right: 0;
    flex: none;
    height: auto;
  }

  .right-column {
    height: auto;
    width: 100%;
    flex: none;
  }

  .page-header {
    flex-direction: column;
    gap: 12px;
    align-items: stretch;
  }

  .page-header .actions {
    display: flex;
    gap: 8px;
  }

  /* 页头左侧: 标题与状态盒上下堆叠 */
  .header-left-group {
    flex-direction: column !important;
    align-items: stretch !important;
    gap: 8px !important;
  }

  .header-left-group h2 {
    font-size: 18px;
  }

  /* 定时任务状态盒: 内容换行 */
  .header-status-box {
    flex-wrap: wrap !important;
    gap: 8px !important;
    padding: 8px 10px !important;
    font-size: 12px;
  }

  .header-status-actions {
    flex-wrap: wrap !important;
    gap: 6px !important;
    width: 100%;
  }

  /* 主操作按钮盒: 4 个按钮换行, 开始执行占满整行 */
  .header-actions-box {
    flex-wrap: wrap !important;
    gap: 8px !important;
    padding: 8px 10px !important;
  }

  .header-actions-box .n-button {
    flex: 1 1 auto;
  }

  /* "开始执行"为主操作, 独占一行 */
  .header-actions-box .n-button:first-child {
    flex: 1 1 100%;
  }

  /* 排序按钮组: 允许换行不溢出 */
  .sort-buttons {
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
  }

  .sort-buttons::-webkit-scrollbar {
    display: none;
  }

  /* 分组管理按钮行与统计文字换行 */
  .group-selection-section {
    padding: 10px;
  }

  /* 账号列表头部按钮区 (闯关信息/战力信息等) 保持换行 (内联已有 wrap) */
  .token-list-card {
    padding: 8px !important;
  }

  .log-card {
    height: auto !important;
  }

  .log-card :deep(.n-card__content) {
    flex: none !important;
    overflow: visible !important;
    display: block !important;
  }

  .log-container {
    height: 300px;
    min-height: 300px;
    flex: none !important;
  }

  .log-header-controls {
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
  }

  /* 批量功法残卷赠送样式 */
  .recipient-info:hover {
    transform: translateY(-2px);
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.12);
  }

  /* 头像悬停效果 */
  .avatar-container:hover {
    transform: scale(1.05);
    box-shadow: 0 6px 16px rgba(102, 126, 234, 0.3);
  }

  /* 加载动画 */
  @keyframes spin {
    0% {
      transform: rotate(0deg);
    }

    100% {
      transform: rotate(360deg);
    }
  }

  /* Token分组管理样式 */
  .group-selection-section {
    padding: 12px;
    background-color: #f5f7fa;
    border-radius: 8px;
    border: 1px solid #e5e7eb;
  }

  .group-tag {
    padding: 8px 12px;
    border-radius: 6px;
    cursor: pointer;
    transition: all 0.3s ease;
    user-select: none;
    text-align: center;
    font-weight: 500;
  }

  .group-tag:hover {
    transform: translateY(-2px);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  }

  .group-tag-selected {
    color: white;
    font-weight: 600;
  }

  /* 响应式设计 */
  @media (max-width: 600px) {
    .recipient-info {
      flex-direction: column;
      align-items: center;
      text-align: center;
    }

    .avatar-container {
      margin-bottom: 12px;
    }
  }
}
</style>
