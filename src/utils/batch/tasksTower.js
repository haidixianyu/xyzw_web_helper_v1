import { getTowerActCandidates } from "../towerActId.js";
import { workerSleep } from "../workerTimer.js";
import { isSameGameValue } from "../gameValue.js";

/**
 * 爬塔类任务
 * 包含: climbTower, climbWeirdTower, batchClaimWeirdTowerAll
 */
import { normalizeWeirdTowerMaxClimb } from "../towerClimbLimit.js";

/**
 * 补领怪异塔未领取的章节通关奖励
 *
 * evoTower.towerId 是层号（如 240 表示已通关第 24 章），rewardTowerId 是已领取到的章号。
 * 两者不一致说明有章节奖励未领取，此时游戏服会拒绝 evotower_readyfight 并返回 12200020，
 * 导致爬塔无法开始。故需在爬塔前按 rewardTowerId 主动补齐。
 *
 * @param {Object} tokenStore - token store
 * @param {string} tokenId - token id
 * @param {Object} evoTower - evotower_getinfo 返回的 evoTower 对象
 * @param {Function} onLog - 日志回调 (message, type) => void
 * @returns {Promise<number>} 实际补领的章节数
 */
async function claimPendingEvoTowerRewards(tokenStore, tokenId, evoTower, onLog) {
  const towerId = Number(evoTower?.towerId ?? 0);
  const rewardTowerId = Number(evoTower?.rewardTowerId ?? 0);
  if (!towerId) {
    return 0;
  }

  const clearedChapter = Math.floor(towerId / 10);
  let pending = clearedChapter - rewardTowerId;
  if (pending <= 0) {
    return 0;
  }

  onLog?.(
    `检测到 ${pending} 个未领取的章节通关奖励（已通关第 ${clearedChapter} 章，已领至第 ${rewardTowerId} 章），先行补领`,
    "warning",
  );

  let claimed = 0;
  while (pending > 0) {
    try {
      const res = await tokenStore.sendMessageWithPromise(
        tokenId,
        "evotower_claimreward",
        {},
        5000,
      );
      claimed++;
      pending--;
      onLog?.(`已领取第 ${res?.evoTower?.rewardTowerId ?? rewardTowerId + claimed} 章通关奖励`, "success");
      await new Promise((r) => setTimeout(r, 300));
    } catch (error) {
      // 领奖失败则停止：继续爬塔只会持续返回 12200020
      onLog?.(
        `领取章节奖励失败，已补领 ${claimed}/${claimed + pending} 个：${error?.message || error}`,
        "error",
      );
      break;
    }
  }
  return claimed;
}

/**
 * 创建爬塔类任务执行器
 * @param {Object} deps - 依赖项
 * @returns {Object} 任务函数集合
 */
export function createTasksTower(deps) {
  const {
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
    currentSettings,
    loadSettings,
    weirdTowerMaxClimb,
  } = deps;

  /**
   * 爬塔
   */
  const climbTower = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";

      const token = tokens.value.find((t) => t.id === tokenId);
      // 加载该Token的独立配置，如果未找到则回退到currentSettings
      const tokenSettings = loadSettings ? (loadSettings(tokenId) || currentSettings) : currentSettings;

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始爬塔: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        const teamInfo = await tokenStore.sendMessageWithPromise(
          tokenId,
          "presetteam_getinfo",
          {},
          5000,
        );
        if (!teamInfo || !teamInfo.presetTeamInfo) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `阵容信息异常: ${JSON.stringify(teamInfo)}`,
            type: "warning",
          });
        }

        const currentFormation = teamInfo?.presetTeamInfo?.useTeamId;
        let Isswitching = false;
        if (currentFormation === tokenSettings.towerFormation) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `当前已是阵容${tokenSettings.towerFormation}，无需切换`,
            type: "info",
          });
        } else {
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "presetteam_saveteam",
            { teamId: tokenSettings.towerFormation },
            5000,
          );
          Isswitching = true;
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `成功切换到阵容${tokenSettings.towerFormation}`,
            type: "info",
          });
        }

        // Initial check
        await tokenStore
          .sendMessageWithPromise(tokenId, "tower_getinfo", {}, 5000)
          .catch(() => {});
        let roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
        let energy = roleInfo?.role?.tower?.energy || 0;
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 初始体力: ${energy}`,
          type: "info",
        });

        let count = 0;
        const MAX_CLIMB = 100;
        let consecutiveFailures = 0;

        while (energy > 0 && count < MAX_CLIMB && !shouldStop.value) {
          try {
            await tokenStore.sendMessageWithPromise(
              tokenId,
              "fight_starttower",
              {},
              5000,
            );
            count++;
            consecutiveFailures = 0;
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 爬塔第 ${count} 次`,
              type: "info",
            });

            await workerSleep(1000);

            // Refresh energy
            // 默认每5次刷新一次，或体力不足时刷新
            if (count % 5 === 0) {
               try {
                  roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
                  energy = roleInfo?.role?.tower?.energy || 0;
               } catch (e) {
                 // 忽略刷新失败
               }
            } else {
               // 尝试从本地缓存获取最新的体力信息（如果其他地方更新了）
               const storeRoleInfo = tokenStore.gameData?.roleInfo;
               const storeEnergy = storeRoleInfo?.role?.tower?.energy;
               
               // 如果store中的体力大于当前预计剩余体力，说明可能有额外恢复/奖励，使用store的值
               if (storeEnergy !== undefined && storeEnergy > (energy - 1)) {
                   energy = storeEnergy;
               } else {
                   // 本地扣除体力
                   energy--;
               }
            }
          } catch (err) {
            if (err.message && err.message.includes("200400")) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 操作过快 (200400)，等待5秒后重试...`,
                type: "warning",
              });
              await workerSleep(5000);
              continue;
            }

            // 处理"上座塔奖励未领取"错误 (1500040)
            if (err.message && err.message.includes("1500040")) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 上座塔奖励未领取，尝试自动领取并等待...`,
                type: "warning",
              });
              
              // 尝试获取当前塔层数
              try {
                // 如果本地没有roleInfo，尝试获取一次
                if (!roleInfo) {
                   roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
                }
                const towerId = roleInfo?.role?.tower?.id;
                
                if (towerId !== undefined) {
                   const rewardFloor = Math.floor(towerId / 10);
                   if (rewardFloor > 0) {
                      addLog({
                        time: new Date().toLocaleTimeString(),
                        message: `${token.name} 尝试领取第 ${rewardFloor} 层奖励`,
                        type: "info",
                      });
                      // 发送领取请求，不等待响应，因为可能通过事件处理了
                      tokenStore.sendMessage(tokenId, "tower_claimreward", { rewardId: rewardFloor });
                   }
                }
              } catch (e) {
                 // 忽略获取信息失败
              }

              // 等待较长时间让领取生效
              await workerSleep(3000);
              
              // 刷新角色信息以更新状态
              try {
                 roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
                 energy = roleInfo?.role?.tower?.energy || 0;
              } catch (e) {}

              // 重置连续失败计数，因为这是一个可恢复的错误
              consecutiveFailures = 0;
              continue;
            }

            consecutiveFailures++;
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `战斗出错: ${err.message} (重试 ${consecutiveFailures}/3)`,
              type: "warning",
            });

            if (consecutiveFailures >= 3) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 连续失败次数过多，停止爬塔`,
                type: "error",
              });
              break;
            }

            await workerSleep(2000);

            try {
              roleInfo = await tokenStore.sendGetRoleInfo(tokenId);
              energy = roleInfo?.role?.tower?.energy || 0;
            } catch (e) {
              // 忽略刷新失败
            }
          }
        }
        if (Isswitching) {
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "presetteam_saveteam",
            { teamId: currentFormation },
            5000,
          );
        }
        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 爬塔结束，共 ${count} 次 ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 爬塔失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量爬塔结束");
  };

  /**
   * 爬怪异塔
   */
  const climbWeirdTower = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId, index) => {
      if (shouldStop.value) return;

      // 错峰启动：每个账号随机延迟 0~5s，让请求流在时间轴上摊开（降低批量风控风险）
      if (index > 0) {
        await workerSleep(Math.random() * 5000);
      }

      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";

      const token = tokens.value.find((t) => t.id === tokenId);
      // 加载该Token的独立配置，如果未找到则回退到currentSettings
      const tokenSettings = loadSettings ? (loadSettings(tokenId) || currentSettings) : currentSettings;

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始爬怪异塔: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        const teamInfo = await tokenStore.sendMessageWithPromise(
          tokenId,
          "presetteam_getinfo",
          {},
          5000,
        );
        if (!teamInfo || !teamInfo.presetTeamInfo) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `阵容信息异常: ${JSON.stringify(teamInfo)}`,
            type: "warning",
          });
        }

        const currentFormation = teamInfo?.presetTeamInfo?.useTeamId;
        let Isswitching = false;
        if (currentFormation === tokenSettings.towerFormation) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `当前已是阵容${tokenSettings.towerFormation}，无需切换`,
            type: "info",
          });
        } else {
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "presetteam_saveteam",
            { teamId: tokenSettings.towerFormation },
            5000,
          );
          Isswitching = true;
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `成功切换到阵容${tokenSettings.towerFormation}`,
            type: "info",
          });
        }

        // 获取怪异塔信息
        const evotowerinfo1 = await tokenStore.sendMessageWithPromise(
          tokenId,
          "evotower_getinfo",
          {},
          5000,
        );

        let currentEnergy = evotowerinfo1?.evoTower?.energy;

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 初始能量: ${currentEnergy}`,
          type: "info",
        });

        // 爬塔前先补领未领取的章节奖励，否则 evotower_readyfight 会被拒绝（12200020）
        await claimPendingEvoTowerRewards(
          tokenStore,
          tokenId,
          evotowerinfo1?.evoTower,
          (message, type) => addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} ${message}`,
            type,
          }),
        );

        let count = 0;
        const MAX_CLIMB = normalizeWeirdTowerMaxClimb(
          weirdTowerMaxClimb?.value ?? weirdTowerMaxClimb,
        );
        let consecutiveFailures = 0;
        let throttledCount = 0; // 限流退避计数

        // 人性化节奏：递增间隔 + 随机抖动（模拟真人前期快后期慢）
        const climbDelay = (round) => {
          const progress = MAX_CLIMB > 0 ? round / MAX_CLIMB : 1;
          if (progress < 0.2) return 800 + Math.random() * 700;
          if (progress < 0.7) return 1200 + Math.random() * 800;
          return 1500 + Math.random() * 1000;
        };

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 本次最多爬怪异塔 ${MAX_CLIMB} 次`,
          type: "info",
        });

        while (currentEnergy > 0 && count < MAX_CLIMB && !shouldStop.value) {
          try {
            await tokenStore.sendMessageWithPromise(
              tokenId,
              "evotower_readyfight",
              {},
              5000,
            );

            const fightRes = await tokenStore.sendMessageWithPromise(
              tokenId,
              "evotower_fight",
              {
                battleNum: 1,
                winNum: 1,
              },
              10000,
            );

            count++;
            consecutiveFailures = 0;
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 爬怪异塔第 ${count} 次`,
              type: "info",
            });

            // 人性化节奏等待
            await workerSleep(climbDelay(count));

            const evotowerinfo2 = await tokenStore.sendMessageWithPromise(
              tokenId,
              "evotower_getinfo",
              {},
              5000,
            );

            // 通关章节奖励：以 rewardTowerId 为准判断是否有未领取的章节
            // （原按 (towerId % 10) + 1 === 1 判断，towerId 为 10 的整数倍时恒成立，
            //   会重复发送领奖命令，且无法感知历史未领取的章节）
            await claimPendingEvoTowerRewards(
              tokenStore,
              tokenId,
              evotowerinfo2?.evoTower,
              (message, type) => addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} ${message}`,
                type,
              }),
            );

            // 能量直接用 fight 返回值（探测已确认响应带 evoTower.energy）
            const fightEnergy = fightRes?.evoTower?.energy;
            if (fightEnergy !== undefined) {
              currentEnergy = fightEnergy;
            } else {
              // 兜底：响应没带能量时每10轮校准一次
              if (count % 10 === 0) {
                const infoRes = await tokenStore.sendMessageWithPromise(
                  tokenId,
                  "evotower_getinfo",
                  {},
                  5000,
                ).catch(() => null);
                if (infoRes?.evoTower?.energy !== undefined) {
                  currentEnergy = infoRes.evoTower.energy;
                } else {
                  currentEnergy = Math.max(currentEnergy - 1, 0);
                }
              } else {
                currentEnergy = Math.max(currentEnergy - 1, 0);
              }
            }
          } catch (err) {
            // 限流识别：指数退避，不计入失败
            const isThrottled =
              (err.message && err.message.includes("200400")) ||
              (err.message && err.message.includes("请求超时"));
            const isDisconnected = err.message && err.message.includes("WebSocket未连接");

            if (isThrottled || isDisconnected) {
              throttledCount = Math.min(throttledCount + 1, 5);
              const backoff = Math.min(5000 * Math.pow(2, throttledCount), 60000);
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} ${isDisconnected ? "连接断开" : "疑似被限流"}，退避 ${Math.round(backoff / 1000)}s 后重试（第 ${throttledCount} 次）`,
                type: "warning",
              });
              await workerSleep(backoff);

              // 断连时尝试重连
              if (isDisconnected) {
                try {
                  tokenStore.closeWebSocketConnection(tokenId);
                  await ensureConnection(tokenId);
                  addLog({
                    time: new Date().toLocaleTimeString(),
                    message: `${token.name} 已重新建立连接`,
                    type: "info",
                  });
                } catch (e) {
                  addLog({
                    time: new Date().toLocaleTimeString(),
                    message: `${token.name} 重连失败，停止该账号爬塔`,
                    type: "error",
                  });
                  break;
                }
              }

              continue; // 退避后重试，不消耗 consecutiveFailures
            }

            // 12200020：章节奖励未领取（可恢复）
            if (err.message && err.message.includes("12200020")) {
              try {
                const infoRes = await tokenStore.sendMessageWithPromise(
                  tokenId,
                  "evotower_getinfo",
                  {},
                  5000,
                ).catch(() => null);
                await claimPendingEvoTowerRewards(
                  tokenStore,
                  tokenId,
                  infoRes?.evoTower,
                  (message, type) => addLog({
                    time: new Date().toLocaleTimeString(),
                    message: `${token.name} ${message}`,
                    type,
                  }),
                );
              } catch (e) {}
              consecutiveFailures = 0;
              continue;
            }

            consecutiveFailures++;
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `战斗出错: ${err.message} (重试 ${consecutiveFailures}/3)`,
              type: "warning",
            });

            if (consecutiveFailures >= 3) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 连续失败次数过多，停止爬怪异塔`,
                type: "error",
              });
              break;
            }

            await workerSleep(2000);

            try {
              const infoRes = await tokenStore.sendMessageWithPromise(
                tokenId,
                "evotower_getinfo",
                {},
                5000,
              );
              currentEnergy = infoRes?.evoTower?.energy || 0;
            } catch (e) {}
          }
        }
        // ============ 循环结束，统一领取奖励（替代原每轮查询） ============
        try {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 爬塔结束，统一领取奖励...`,
            type: "info",
          });

          const finalInfo = await tokenStore.sendMessageWithPromise(
            tokenId,
            "evotower_getinfo",
            {},
            5000,
          );

          // 1. 每日任务奖励（一次领完）
          if (finalInfo?.evoTower?.taskClaimMap) {
            const now = new Date();
            const dateKey = `${now.getFullYear().toString().slice(2)}${(now.getMonth() + 1).toString().padStart(2, "0")}${now.getDate().toString().padStart(2, "0")}`;
            const dailyTasks = finalInfo.evoTower.taskClaimMap[dateKey] || {};
            for (const taskId of [1, 2, 3]) {
              if (!dailyTasks[taskId]) {
                await tokenStore.sendMessageWithPromise(
                  tokenId,
                  "evotower_claimtask",
                  { taskId },
                  2000,
                ).then(() => {
                  addLog({
                    time: new Date().toLocaleTimeString(),
                    message: `${token.name} 领取每日任务奖励 ${taskId} 成功`,
                    type: "success",
                  });
                }).catch(() => {});
                await workerSleep(500);
              }
            }
          }

          // 2. 章节通关奖励（一次补齐）
          await claimPendingEvoTowerRewards(
            tokenStore,
            tokenId,
            finalInfo?.evoTower,
            (message, type) => addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} ${message}`,
              type,
            }),
          );
        } catch (e) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 统一领奖失败: ${e.message}`,
            type: "warning",
          });
        }

        if (Isswitching) {
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "presetteam_saveteam",
            { teamId: currentFormation },
            5000,
          );
        }
        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 爬怪异塔结束，共 ${count} 次 ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 爬怪异塔失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量爬怪异塔结束");
  };

  /**
   * 怪异塔「爬塔之路」战令固定 ID
   * 游戏侧 BattlePassBaseConf 中怪异塔战令活动 id 恒为 1003
   */
  const WEIRD_TOWER_BATTLE_PASS_ID = 1003;

  /**
   * 一键领取子步骤：俱乐部特权
   * 命令无参数，服务端每次只发放一档，响应 evoTower.legionPrivilege 为本次新增档位；
   * 故循环调用直到本次无新增档位或服务端拒绝。
   */
  const claimEvoTowerClubPrivilege = async (tokenId, log) => {
    const MAX_ROUNDS = 20;
    const seen = new Set();
    let count = 0;

    for (let i = 0; i < MAX_ROUNDS && !shouldStop.value; i++) {
      try {
        const res = await tokenStore.sendMessageWithPromise(
          tokenId,
          "evotower_claimlegionprivilege",
          {},
          5000,
        );
        const delta = res?.evoTower?.legionPrivilege || {};
        const newKeys = Object.keys(delta).filter((k) => !seen.has(k));
        if (newKeys.length === 0) break;
        newKeys.forEach((k) => seen.add(k));
        count += newKeys.length;
        log(`俱乐部特权领取成功（第 ${newKeys.join("/")} 档）`, "success");
        await workerSleep(300);
      } catch (e) {
        // 全部档位领完时服务端会拒绝，视为结束
        break;
      }
    }

    if (count === 0) log("俱乐部特权暂无可领取档位", "info");
    return count;
  };

  /**
   * 一键领取子步骤：俱乐部任务奖励
   * 依据 evotower_getinfo 的 legionTaskMap(进度) 与 legionTaskClaimMap(已领)，
   * 逐个尝试领取未领取任务；未达标的任务会被服务端拒绝，跳过即可。
   */
  const claimEvoTowerClubTasks = async (tokenId, evoTower, log) => {
    const taskMap = evoTower?.legionTaskMap || {};
    const claimedMap = evoTower?.legionTaskClaimMap || {};
    let claimed = 0;
    let rejected = 0;

    for (const taskId of Object.keys(taskMap)) {
      if (shouldStop.value) break;
      if (claimedMap[taskId]) continue;
      if (!(taskMap[taskId] > 0)) continue;

      try {
        await tokenStore.sendMessageWithPromise(
          tokenId,
          "evotower_claimlegiontask",
          { taskId: Number(taskId) },
          5000,
        );
        claimed++;
        log(`俱乐部任务 ${taskId} 奖励领取成功`, "success");
        await workerSleep(300);
      } catch (e) {
        rejected++;
      }
    }

    if (claimed === 0) {
      log(
        rejected > 0
          ? `俱乐部任务暂无可领取奖励（${rejected} 个未达标）`
          : "俱乐部任务暂无可领取奖励",
        "info",
      );
    }
    return claimed;
  };

  /**
   * 一键领取子步骤：爬塔之路战令奖励
   * 服务端一次会发放所有可领节点，重复调用直到无奖励返回。
   */
  const claimEvoTowerBattlePass = async (tokenId, log) => {
    const MAX_ROUNDS = 10;
    let count = 0;

    for (let i = 0; i < MAX_ROUNDS && !shouldStop.value; i++) {
      try {
        const res = await tokenStore.sendMessageWithPromise(
          tokenId,
          "activity_battlepassrewardclaim",
          { battlePassId: WEIRD_TOWER_BATTLE_PASS_ID },
          5000,
        );
        const reward = res?.reward;
        if (!Array.isArray(reward) || reward.length === 0) break;
        count += reward.length;
        log(`爬塔之路奖励领取成功（${reward.length} 项）`, "success");
        await workerSleep(300);
      } catch (e) {
        break;
      }
    }

    if (count === 0) log("爬塔之路暂无可领取奖励", "info");
    return count;
  };

  /**
   * 一键领取子步骤：怪异寻宝累计消耗奖励（钥匙）
   * costTotalCnt/costClaimCnt 只是消耗与已领计数，与档位达成不一一对应：
   * 未达新档位时服务端会拒绝(11800010)，属正常现象（单开版同样吞掉该错误），不能因此中断整个任务。
   */
  const claimEvoTowerCostProgress = async (tokenId, mergeBox, log) => {
    const total = mergeBox?.costTotalCnt || 0;
    const claimed = mergeBox?.costClaimCnt || 0;

    if (total <= claimed) {
      log("累计消耗奖励暂无可领取档位", "info");
      return 0;
    }

    try {
      const res = await tokenStore.sendMessageWithPromise(
        tokenId,
        "mergebox_claimcostprogress",
        { actType: 1 },
        5000,
      );
      const count = Array.isArray(res?.reward) ? res.reward.length : 0;
      log(`累计消耗奖励领取成功（${count} 项）`, "success");
      return count;
    } catch (e) {
      log("累计消耗奖励暂无可领取档位（未达新档位，服务端拒绝）", "info");
      return 0;
    }
  };

  /**
   * 一键领取子步骤：怪异寻宝免费钥匙
   * mergebox freeEnergy > 0 时领取，即原「一键领取怪异塔免费道具」逻辑。
   * 服务端偶尔会拒绝（如钥匙尚未真正到可领时间），吞掉拒绝不中断后续步骤。
   */
  const claimEvoTowerFreeEnergy = async (tokenId, mergeBox, log) => {
    const freeEnergy = mergeBox?.freeEnergy || 0;

    if (freeEnergy <= 0) {
      log("怪异寻宝暂无可领取的免费钥匙", "info");
      return 0;
    }

    try {
      await tokenStore.sendMessageWithPromise(
        tokenId,
        "mergebox_claimfreeenergy",
        { actType: 1 },
        5000,
      );
      log(`怪异寻宝免费钥匙领取成功（${freeEnergy} 个）`, "success");
      return freeEnergy;
    } catch (e) {
      log("怪异寻宝免费钥匙领取被服务端拒绝，跳过", "info");
      return 0;
    }
  };

  /**
   * 一键领取子步骤：怪异寻宝合成等级奖励
   * 依据 taskMap(进度) 与 taskClaimMap(已领) 逐个领取未领取的合成档位。
   */
  const claimEvoTowerMergeProgress = async (tokenId, mergeBox, log) => {
    const taskMap = mergeBox?.taskMap || {};
    const taskClaimMap = mergeBox?.taskClaimMap || {};
    let claimed = 0;

    for (const taskId of Object.keys(taskMap)) {
      if (shouldStop.value) break;
      if (taskMap[taskId] === 0 || taskClaimMap[taskId]) continue;

      try {
        await tokenStore.sendMessageWithPromise(
          tokenId,
          "mergebox_claimmergeprogress",
          { actType: 1, taskId: parseInt(taskId) },
          5000,
        );
        claimed++;
        log(`合成等级奖励领取成功（${String(taskId).slice(-2)} 级）`, "success");
        await workerSleep(300);
      } catch (e) {
        // 未达标或已领取，跳过
      }
    }

    if (claimed === 0) log("合成等级奖励暂无可领取档位", "info");
    return claimed;
  };

  /**
   * 一键领取怪异塔奖励
   * 依次领取: 俱乐部特权 -> 俱乐部任务奖励 -> 爬塔之路 -> 累计消耗奖励
   *          -> 怪异寻宝免费钥匙 -> 合成等级奖励
   */
  const batchClaimWeirdTowerAll = async () => {
    if (selectedTokens.value.length === 0) return;
    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;
      tokenStatus.value[tokenId] = "running";

      const token = tokens.value.find((t) => t.id === tokenId);
      const name = token?.name || tokenId;
      const log = (msg, type = "info") =>
        addLog({ time: new Date().toLocaleTimeString(), message: `${name} ${msg}`, type });

      try {
        log("=== 开始一键领取怪异塔奖励 ===");

        await ensureConnection(tokenId);

        const evoTowerInfo = await tokenStore.sendMessageWithPromise(
          tokenId,
          "evotower_getinfo",
          {},
          5000,
        );

        await claimEvoTowerClubPrivilege(tokenId, log);
        await claimEvoTowerClubTasks(tokenId, evoTowerInfo?.evoTower, log);
        await claimEvoTowerBattlePass(tokenId, log);

        let mergeBox = null;
        try {
          const mergeBoxInfo = await tokenStore.sendMessageWithPromise(
            tokenId,
            "mergebox_getinfo",
            { actType: 1 },
            5000,
          );
          mergeBox = mergeBoxInfo?.mergeBox;
        } catch (e) {
          log(`读取怪异寻宝数据失败，跳过寻宝相关领取: ${e?.message || "未知错误"}`, "warning");
        }

        if (mergeBox) {
          await claimEvoTowerCostProgress(tokenId, mergeBox, log);
          await claimEvoTowerFreeEnergy(tokenId, mergeBox, log);
          await claimEvoTowerMergeProgress(tokenId, mergeBox, log);
        }

        tokenStatus.value[tokenId] = "completed";
        log("=== 一键领取怪异塔奖励完成 ===", "success");
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        log(`一键领取怪异塔奖励失败: ${error?.message || "未知错误"}`, "error");
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        log(`连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`, "info");
      }
    });

    await Promise.all(taskPromises);

    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量领取怪异塔奖励结束");
  };

  /**
   * 领取换皮闯关活动奖励（循环领奖直到服务端返回错误）
   * @param {string} tokenId
   * @param {Object} token
   * @param {number} [actId] - 可选，指定活动ID；默认使用当前周期 actId
   */
  const claimTowerRewards = async (tokenId, token, actId) => {
    const towerActId = actId || getTowerActId();
    // 领奖活动ID通常为挑战活动ID+1（末尾1→2）
    const claimActId = towerActId % 10 === 1 ? towerActId + 1 : towerActId;

    addLog({
      time: new Date().toLocaleTimeString(),
      message: `${token.name} 开始领取换皮闯关奖励 (actId=${claimActId})`,
      type: "info",
    });

    let claimCount = 0;
    try {
      while (!shouldStop.value) {
        await tokenStore.sendMessageWithPromise(
          tokenId,
          "activity_startactegame",
          { actId: claimActId },
          5000,
        );
        claimCount++;
        if (claimCount % 10 === 0) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 已领取换皮闯关奖励 ${claimCount} 次`,
            type: "success",
          });
        }
        await workerSleep(300);
      }
    } catch (e) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${token.name} 换皮闯关奖励领取结束（共 ${claimCount} 次）${e?.message ? "，原因：" + e.message : ""}`,
        type: claimCount > 0 ? "success" : "info",
      });
    }
    return claimCount;
  };

  /**
   * 换皮闯关
   */
  const skinChallenge = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始换皮闯关: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        // 先发送 role_getroleinfo 以携带最新 clientVersion 建立会话
        await tokenStore.sendGetRoleInfo(tokenId).catch(() => {});

        // 探测本周真实 actId：活动后缀随周期递增（历史 1、2，当前 3），不能硬编码，
        // 逐个 towers_getinfo 试探，第一个返回有效数据的即为本周期 actId
        const resolveActId = async () => {
          for (const candidate of getTowerActCandidates()) {
            try {
              const info = await tokenStore.sendMessageWithPromise(
                tokenId,
                "towers_getinfo",
                { actId: candidate },
                3000,
              );
              const data = info?.actId
                ? info
                : info?.towerData?.actId
                  ? info.towerData
                  : null;
              if (data?.actId) return data.actId;
            } catch (e) {
              // 该后缀无活动，尝试下一个
            }
          }
          throw new Error("未探测到本周换皮闯关活动 actId");
        };

        const actId = await resolveActId();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 探测到活动 actId=${actId}`,
          type: "info",
        });

        let res = await tokenStore.sendMessageWithPromise(
          tokenId,
          "towers_getinfo",
          { actId },
          5000
        );

        let towerData = res.actId ? res : (res.towerData && res.towerData.actId ? res.towerData : res);



        // 检查活动是否有效
        if (!towerData.actId) {
           addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 换皮闯关活动信息获取失败 (actId=${actId})`,
            type: "warning",
          });
          tokenStatus.value[tokenId] = "failed";
          return;
        }
        const actIdStr = String(actId);
        if (actIdStr.length >= 6) {
           const year = "20" + actIdStr.substring(0, 2);
           const month = actIdStr.substring(2, 4);
           const day = actIdStr.substring(4, 6);
           const startDate = new Date(`${year}-${month}-${day}T00:00:00`);
           const endDate = new Date(startDate);
           endDate.setDate(startDate.getDate() + 7);
           const now = new Date();
           if (now < startDate || now >= endDate) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 换皮闯关活动已结束`,
                type: "warning",
              });
              tokenStatus.value[tokenId] = "completed";
              return;
           }
        }

        // 计算今日开放的BOSS
        const todayWeekDay = new Date().getDay(); // 0-6 (Sun-Sat)
        const openTowerMap = {
          5: [1], // Friday
          6: [2], // Saturday
          0: [3], // Sunday
          1: [4], // Monday
          2: [5], // Tuesday
          3: [6], // Wednesday
          4: [1, 2, 3, 4, 5, 6] // Thursday (All open)
        };
        const todayOpenTowers = openTowerMap[todayWeekDay] || [];

        // 辅助函数：判断是否已通关（pass 为 boolean，表示该 BOSS 全部通关）
        const isTowerCleared = (type) => {
          const typeData = towerData.towerData?.[type];
          return !!typeData?.pass;
        };

        // 辅助函数：获取当前挑战层数（actTowerLv 即当前所在层数）
        const getTowerLevel = (type) => {
          const typeData = towerData.towerData?.[type];
          return typeData?.actTowerLv ?? 1;
        };

        // 筛选未通关的BOSS
        const targetTowers = todayOpenTowers.filter(type => !isTowerCleared(type));

        if (todayWeekDay === 4) {
             addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 周四全开放，检测到需补打BOSS: ${targetTowers.length > 0 ? targetTowers.join(', ') : '无'}`,
                type: "info",
             });
        } else if (targetTowers.length === 0 && todayOpenTowers.length > 0) {
             addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 今日BOSS ${todayOpenTowers[0]} 已通关`,
                type: "info",
             });
        }

        if (targetTowers.length === 0) {
             tokenStatus.value[tokenId] = "completed";
             addLog({
                time: new Date().toLocaleTimeString(),
                message: `=== ${token.name} 换皮闯关结束 (无需挑战) ===`,
                type: "success",
             });
             return;
        }

        for (const type of targetTowers) {
            if (shouldStop.value) break;

            addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 开始挑战 BOSS ${type}`,
                type: "info",
            });

            let needStart = true;
            let loop = true;
            let failCount = 0;

            while (loop && !shouldStop.value) {
                if (needStart) {
                    await tokenStore.sendMessageWithPromise(tokenId, "towers_start", { actId, towerType: type }, 5000);
                    // 稍微等待一下
                    await workerSleep(500);
                }

                const fightRes = await tokenStore.sendMessageWithPromise(tokenId, "towers_fight", { actId, towerType: type }, 5000);
                // 胜利判断：日志实测响应结构为 battleData.result.isWin，
                // 兜底旧结构 result.accept.ext.curHP（0=胜）
                const fightResult = fightRes?.battleData?.result;
                const isWin = fightResult?.isWin ?? fightResult?.accept?.ext?.curHP === 0;

                const currentLevel = getTowerLevel(type);

                if (isWin) {
                     addLog({
                        time: new Date().toLocaleTimeString(),
                        message: `${token.name} BOSS ${type} 第 ${currentLevel} 层挑战成功`,
                        type: "success",
                     });

                     needStart = false;
                     failCount = 0;

                     // 刷新数据
                     res = await tokenStore.sendMessageWithPromise(tokenId, "towers_getinfo", { actId }, 5000);
                     towerData = res.actId ? res : (res.towerData && res.towerData.actId ? res.towerData : res);

                     if (isTowerCleared(type)) {
                        loop = false;
                        addLog({
                            time: new Date().toLocaleTimeString(),
                            message: `${token.name} BOSS ${type} 全部通关`,
                            type: "success",
                        });
                     } else {
                        await workerSleep(1000);
                     }
                } else {
                     addLog({
                        time: new Date().toLocaleTimeString(),
                        message: `${token.name} BOSS ${type} 第 ${currentLevel} 层挑战失败`,
                        type: "warning",
                     });

                     needStart = true;
                     failCount++;

                     if (failCount >= 3) {
                         addLog({
                            time: new Date().toLocaleTimeString(),
                            message: `${token.name} BOSS ${type} 连续失败3次，跳过`,
                            type: "error",
                         });
                         loop = false;
                     } else {
                        await workerSleep(1000);
                     }
                }
            }
        }

        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 换皮闯关结束 ===`,
          type: "success",
        });

      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";

        let errorMessage = error.message;
        if (errorMessage && errorMessage.includes("200330")) {
           errorMessage = "存在未完成的挑战，需要手动处理";
        }

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 换皮闯关失败: ${errorMessage}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 断开连接`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
  };

  /**
   * 单独领取换皮闯关奖励（每日 tab 用）
   */
  const claimSkinChallengeRewards = async () => {
    if (selectedTokens.value.length === 0) return;

    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;

      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始领取换皮闯关奖励: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);
        await tokenStore.sendGetRoleInfo(tokenId).catch(() => {});

        // 探测本周真实 actId 后再领奖（与闯关同一探测逻辑）
        const resolvedActId = await (async () => {
          for (const candidate of getTowerActCandidates()) {
            try {
              const info = await tokenStore.sendMessageWithPromise(
                tokenId,
                "towers_getinfo",
                { actId: candidate },
                3000,
              );
              const data = info?.actId
                ? info
                : info?.towerData?.actId
                  ? info.towerData
                  : null;
              if (data?.actId) return data.actId;
            } catch (e) {
              // 该后缀无活动，尝试下一个
            }
          }
          return null;
        })();

        if (!resolvedActId) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 未探测到本周换皮闯关活动，可能已结束`,
            type: "warning",
          });
          tokenStatus.value[tokenId] = "completed";
          return;
        }

        await claimTowerRewards(tokenId, token, resolvedActId);

        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 换皮闯关奖励领取完成 ===`,
          type: "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 领取换皮闯关奖励失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 断开连接`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
  };

  /**
   * 批量使用道具
   */
  const batchUseItems = async () => {
    if (selectedTokens.value.length === 0) return;
    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;
      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始使用道具: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        // 1. 获取活动信息
        const infoRes = await tokenStore.sendMessageWithPromise(
          tokenId,
          "mergebox_getinfo",
          { actType: 1 },
          5000
        );

        // 获取怪异塔信息以读取剩余道具数量
        const towerInfoRes = await tokenStore.sendMessageWithPromise(
          tokenId,
          "evotower_getinfo",
          {},
          5000
        );

        if (!infoRes || !infoRes.mergeBox) {
          throw new Error("获取活动信息失败");
        }

        let costTotalCnt = infoRes.mergeBox.costTotalCnt || 0;
        let lotteryLeftCnt = towerInfoRes?.evoTower?.lotteryLeftCnt || 0;

        if (lotteryLeftCnt <= 0) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 没有剩余道具可使用`,
            type: "warning",
          });
          tokenStatus.value[tokenId] = "completed";
          return;
        }

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 开始使用道具，剩余：${lotteryLeftCnt}，已用：${costTotalCnt}`,
          type: "info",
        });

        let processedCount = 0;

        while (lotteryLeftCnt > 0 && !shouldStop.value) {
          let pos = {};
          if (costTotalCnt < 2) {
            pos = { gridX: 4, gridY: 5 };
          } else if (costTotalCnt < 102) {
            pos = { gridX: 7, gridY: 3 };
          } else {
            pos = { gridX: 6, gridY: 3 };
          }

          // 2. 使用道具
          await tokenStore.sendMessageWithPromise(
            tokenId,
            "mergebox_openbox",
            {
              actType: 1,
              pos: pos
            },
            5000
          );

          costTotalCnt++;
          lotteryLeftCnt--;
          processedCount++;

          await workerSleep(500);
        }

        // 领取累计奖励
        await tokenStore.sendMessageWithPromise(
          tokenId,
          "mergebox_claimcostprogress",
          { actType: 1 },
          5000
        ).catch(() => {});
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 尝试领取累计使用奖励`,
          type: "info",
        });

        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 使用道具结束，共使用 ${processedCount} 次 ===`,
          type: "success",
        });

      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 使用道具失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 断开连接`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量使用道具结束");
  };

  // 合成进度任务的奖励说明，key 为任务等级（taskId 末两位），仅用于日志
  const mergeRewardMapping = {
    2: { name: "短裙手套", reward: "10随机红色碎片" },
    3: { name: "拽拽菜篮", reward: "2黄金鱼竿" },
    4: { name: "狂野菜板", reward: "2招募令" },
    5: { name: "大胃锅", reward: "2珍珠" },
    6: { name: "幽影茶壶", reward: "5皮肤币" },
    7: { name: "愤怒面包机", reward: "2珍珠" },
    8: { name: "惊讶榨汁机", reward: "1四圣宝珠碎片" },
    9: { name: "动感电饭锅", reward: "5000白玉" },
    10: { name: "迅捷烤炉", reward: "12珍珠" },
    11: { name: "至尊打蛋机", reward: "15彩玉" },
    12: { name: "完美烤炉", reward: "24珍珠" },
  };

  /**
   * 执行一轮合成：
   * 1. 领取已完成的合成等级奖励
   * 2. 合成棋盘上同 id 物品（8级以上走服务器智能合成）
   *
   * 从 batchMergeItems 抽取，供「领取+使用+合成」组合任务腾位复用。
   *
   * @returns {{ok: boolean, merged: boolean, claimed: boolean}}
   *   ok     - false 表示棋盘状态读取失败（由调用方决定重试或失败）
   *   merged - 实际执行过合成命令（真实棋盘进度）
   *   claimed- 至少领取过一个等级奖励
   */
  const runMergeRound = async (tokenId, tokenName) => {
    const failed = { ok: false, merged: false, claimed: false };
    let claimed = false;

    let infoRes = null;
    try {
      infoRes = await tokenStore.sendMessageWithPromise(
        tokenId,
        "mergebox_getinfo",
        { actType: 1 },
        5000
      );
    } catch (err) {
      // 与其他命令一致：瞬时失败不应拖垮整个账号，由调用方的防死循环兜底
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${tokenName} 获取活动信息失败: ${err?.message || err}`,
        type: "error",
      });
      return failed;
    }

    if (!infoRes || !infoRes.mergeBox) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${tokenName} 返回数据缺少 mergeBox`,
        type: "warning",
      });
      return failed;
    }

    // 领取已完成的合成等级奖励
    if (infoRes.mergeBox.taskMap) {
      const taskMap = infoRes.mergeBox.taskMap;
      const taskClaimMap = infoRes.mergeBox.taskClaimMap || {};

      for (const taskId in taskMap) {
        if (shouldStop.value) break;
        if (taskMap[taskId] !== 0 && !taskClaimMap[taskId]) {
          // 仅成功时计数/记日志，便于调用方区分「领到奖励」和「真实合成进度」
          const claimRes = await tokenStore
            .sendMessageWithPromise(
              tokenId,
              "mergebox_claimmergeprogress",
              { actType: 1, taskId: parseInt(taskId) },
              2000
            )
            .catch(() => null);
          if (claimRes === null) continue;

          const idStr = String(taskId);
          const lastTwo = parseInt(idStr.slice(-2));
          const taskInfo = mergeRewardMapping[lastTwo];
          const taskDesc = taskInfo
            ? `${lastTwo}级 ${taskInfo.reward ? " 奖励" + taskInfo.reward : ""}`
            : `任务${taskId}`;

          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${tokenName} 领取合成奖励: ${taskDesc}`,
            type: "success",
          });
          claimed = true;
          await workerSleep(500);
        }
      }
    }

    // 解析 gridMap，两两合成同 id 物品
    const gridMap = infoRes.mergeBox.gridMap || {};
    const items = [];

    for (const xStr in gridMap) {
      for (const yStr in gridMap[xStr]) {
        const item = gridMap[xStr][yStr];
        if (
          isSameGameValue(item.gridConfId, 0) &&
          item.gridItemId > 0 &&
          !item.isLock
        ) {
          items.push({
            x: parseInt(xStr),
            y: parseInt(yStr),
            id: item.gridItemId,
          });
        }
      }
    }

    // 按 gridItemId 分组
    const groupedItems = {};
    items.forEach((item) => {
      if (!groupedItems[item.id]) {
        groupedItems[item.id] = [];
      }
      groupedItems[item.id].push(item);
    });

    // 检查是否有可合成项
    let hasPotentialMerge = false;
    for (const id in groupedItems) {
      if (groupedItems[id].length >= 2) {
        hasPotentialMerge = true;
        break;
      }
    }

    if (!hasPotentialMerge) {
      return { ok: true, merged: false, claimed };
    }

    const isLevel8OrAbove =
      infoRes.mergeBox.taskMap &&
      infoRes.mergeBox.taskMap["251212208"] &&
      infoRes.mergeBox.taskMap["251212208"] !== 0;

    if (isLevel8OrAbove) {
      // 8级以上使用智能合成，一次调用处理整个棋盘
      const autoRes = await tokenStore
        .sendMessageWithPromise(
          tokenId,
          "mergebox_automergeitem",
          { actType: 1 },
          10000
        )
        .catch(() => null);
      await workerSleep(1500);
      return { ok: true, merged: autoRes !== null, claimed };
    }

    // 8级以下手动两两合成
    let merged = false;
    for (const id in groupedItems) {
      if (shouldStop.value) break;
      const group = groupedItems[id];
      while (group.length >= 2) {
        if (shouldStop.value) break;
        const source = group.shift();
        const target = group.shift();

        // 只统计成功的合成，保证调用方的防死循环计数反映真实进度
        const mergeRes = await tokenStore
          .sendMessageWithPromise(
            tokenId,
            "mergebox_mergeitem",
            {
              actType: 1,
              sourcePos: { gridX: source.x, gridY: source.y },
              targetPos: { gridX: target.x, gridY: target.y },
            },
            1000
          )
          .catch(() => null);
        if (mergeRes !== null) {
          merged = true;
        }
        await workerSleep(300);
      }
    }

    return { ok: true, merged, claimed };
  };

  /**
   * 批量合成
   */
  const batchMergeItems = async () => {
    if (selectedTokens.value.length === 0) return;
    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;
      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始一键合成: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        let loopCount = 0;
        const MAX_LOOPS = 20;

        while (loopCount < MAX_LOOPS && !shouldStop.value) {
          loopCount++;

          // 一轮：领取等级奖励 + 合成同 id 物品
          const round = await runMergeRound(tokenId, token.name);

          // 棋盘状态读取失败：按任务失败处理，不伪装成「无可合成物品」
          if (!round.ok) {
            throw new Error("获取合成盒子信息失败");
          }

          // 既没领取奖励也没合成 -> 没有剩余操作
          if (!round.merged && !round.claimed) {
            if (loopCount === 1) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 当前没有可合成的物品`,
                type: "info",
              });
            }
            break;
          }

          // 继续下一轮循环
          await workerSleep(500);
        }

        tokenStatus.value[tokenId] = "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 一键合成完成 ===`,
          type: "success",
        });

      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 一键合成失败: ${error.message}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 断开连接`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量一键合成结束");
  };

  /**
   * 一键怪异塔领取+使用+合成（组合任务）
   *
   * 每个账号的完整流水：
   * 1. 领取免费道具（freeEnergy），
   * 2. 主循环：用钥匙直到用完或棋盘满（服务器 12300040）→ 合成一轮腾位
   *    → 领取累计消耗奖励 → 补领新恢复的免费道具；钥匙没用完则继续下一轮，
   * 3. 结束后汇总日志。
   *
   * 防护：连续多轮「零成功使用且合成无进展」才中止；棋盘读取失败按重试
   * 处理；外层轮次上限，全程响应停止按钮。
   */
  const batchUseAndMergeItems = async () => {
    if (selectedTokens.value.length === 0) return;
    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;
      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);

      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始怪异塔领取+使用+合成: ${token.name} ===`,
          type: "info",
        });

        await ensureConnection(tokenId);

        // ---- 第 1 步：领取免费道具（尽力而为，失败不中断） ----
        try {
          const freeRes = await tokenStore.sendMessageWithPromise(
            tokenId,
            "mergebox_getinfo",
            { actType: 1 },
            5000
          );
          const freeEnergy = freeRes?.mergeBox?.freeEnergy || 0;
          if (freeEnergy > 0) {
            const claimRes = await tokenStore
              .sendMessageWithPromise(
                tokenId,
                "mergebox_claimfreeenergy",
                { actType: 1 },
                5000
              )
              .catch(() => null);
            if (claimRes !== null) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 领取免费道具 ${freeEnergy} 个`,
                type: "success",
              });
            }
          } else {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 暂无免费道具可领取`,
              type: "info",
            });
          }
        } catch {
          // 免费道具领取是尽力而为，主循环会重新拉取状态
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 查询免费道具失败，继续主流程`,
            type: "warning",
          });
        }

        // ---- 第 2 步：使用/合成主循环 ----
        let totalUsed = 0;
        let mergeRounds = 0;
        let consecutiveErrors = 0;
        let stallRounds = 0; // 连续「零成功使用」的轮数
        const MAX_ROUNDS = 50;
        const MAX_CONSECUTIVE_ERRORS = 3;
        let aborted = false;
        let costRewardClaimed = false;

        while (!shouldStop.value && !aborted) {
          // 每轮重新拉取剩余钥匙：领取免费道具和合成都会改变服务器侧数量
          let lotteryLeftCnt = 0;
          try {
            const towerInfoRes = await tokenStore.sendMessageWithPromise(
              tokenId,
              "evotower_getinfo",
              {},
              5000
            );
            lotteryLeftCnt = towerInfoRes?.evoTower?.lotteryLeftCnt || 0;
            consecutiveErrors = 0;
          } catch (err) {
            // 与 openbox 一致：重试，连续失败才中止
            consecutiveErrors++;
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 获取怪异塔信息失败(${consecutiveErrors}/${MAX_CONSECUTIVE_ERRORS}): ${err?.message || err}`,
              type: "error",
            });
            if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
              aborted = true;
              break;
            }
            await workerSleep(500);
            continue;
          }

          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 第 ${mergeRounds + 1} 轮，剩余钥匙 ${lotteryLeftCnt}`,
            type: "info",
          });

          // 内层循环：用钥匙直到用完或棋盘满
          let usedThisRound = 0;
          let costTotalCnt = null; // 惰性获取，用于选择开箱坐标
          let openFailed = false; // 本轮有 openbox 调用失败
          let gridFullThisRound = false; // 服务器本轮报 12300040

          while (lotteryLeftCnt > 0 && !shouldStop.value) {
            // 每轮获取一次累计使用次数，用于选择开箱坐标
            if (costTotalCnt === null) {
              try {
                const infoRes = await tokenStore.sendMessageWithPromise(
                  tokenId,
                  "mergebox_getinfo",
                  { actType: 1 },
                  5000
                );
                costTotalCnt = infoRes?.mergeBox?.costTotalCnt || 0;
              } catch (err) {
                consecutiveErrors++;
                addLog({
                  time: new Date().toLocaleTimeString(),
                  message: `${token.name} 获取活动信息失败(${consecutiveErrors}/${MAX_CONSECUTIVE_ERRORS}): ${err?.message || err}`,
                  type: "error",
                });
                if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
                  aborted = true;
                  break;
                }
                await workerSleep(500);
                continue;
              }
            }

            // 开箱坐标，与 batchUseItems 保持一致
            let pos = {};
            if (costTotalCnt < 2) {
              pos = { gridX: 4, gridY: 5 };
            } else if (costTotalCnt < 102) {
              pos = { gridX: 7, gridY: 3 };
            } else {
              pos = { gridX: 6, gridY: 3 };
            }

            try {
              await tokenStore.sendMessageWithPromise(
                tokenId,
                "mergebox_openbox",
                { actType: 1, pos },
                5000
              );
              costTotalCnt++;
              lotteryLeftCnt--;
              totalUsed++;
              usedThisRound++;
              consecutiveErrors = 0;
              openFailed = false;
              await workerSleep(500);
            } catch (err) {
              const msg = String(err?.message || err);
              openFailed = true;
              if (msg.includes("12300040")) {
                // 棋盘满：跳出内层循环，先合成腾位再重试
                gridFullThisRound = true;
                addLog({
                  time: new Date().toLocaleTimeString(),
                  message: `${token.name} 棋盘已满，执行合成腾位`,
                  type: "warning",
                });
                break;
              }
              // 其他失败也可能与格子有关，先合成再重试；停摆计数兜底
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 使用道具失败，合成后重试: ${msg}`,
                type: "error",
              });
              break;
            }
          }

          if (aborted) break;

          // 合成一轮：领取等级奖励 + 腾出格子
          mergeRounds++;
          const round = await runMergeRound(tokenId, token.name);

          // 统计「零成功使用」轮数：既兜底棋盘满重试，也兜底连续 openbox 失败
          if (usedThisRound > 0) {
            stallRounds = 0;
          } else {
            stallRounds++;
          }

          // 防死循环：没用到钥匙且没有真实合成
          // openbox 失败仍会先合成再重试几次
          if (usedThisRound === 0 && !round.merged) {
            if (!openFailed) {
              // 没有钥匙（或本来就没有）且棋盘已稳定
              addLog({
                time: new Date().toLocaleTimeString(),
                message: gridFullThisRound
                  ? `${token.name} 棋盘已满且无可合成物品，停止任务`
                  : `${token.name} 无钥匙可用且无可合成物品，停止任务`,
                type: "warning",
              });
              break;
            }
            if (stallRounds >= MAX_CONSECUTIVE_ERRORS) {
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 连续 ${stallRounds} 轮无法使用道具且合成无进展，停止任务`,
                type: "error",
              });
              aborted = true;
              break;
            }
          }

          // 棋盘状态读取失败：跳过本轮奖励领取，下一轮重试
          if (!round.ok) {
            await workerSleep(500);
            continue;
          }

          // 领取累计消耗奖励（幂等，失败忽略）。
          // 每轮都发请求——后续轮次可能解锁新档位——但只在首次成功时记日志
          const costRes = await tokenStore
            .sendMessageWithPromise(
              tokenId,
              "mergebox_claimcostprogress",
              { actType: 1 },
              5000
            )
            .catch(() => null);
          if (costRes !== null && !costRewardClaimed) {
            costRewardClaimed = true;
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 已领取累计消耗奖励`,
              type: "success",
            });
          }

          // 顺手补领新恢复的免费道具
          try {
            const freeCheck = await tokenStore.sendMessageWithPromise(
              tokenId,
              "mergebox_getinfo",
              { actType: 1 },
              5000
            );
            if ((freeCheck?.mergeBox?.freeEnergy || 0) > 0) {
              await tokenStore.sendMessageWithPromise(
                tokenId,
                "mergebox_claimfreeenergy",
                { actType: 1 },
                5000
              );
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 补领免费道具 ${freeCheck.mergeBox.freeEnergy} 个`,
                type: "success",
              });
            }
          } catch {
            // 免费道具补领尽力而为，忽略失败
          }

          // 外层轮次上限
          if (mergeRounds >= MAX_ROUNDS) {
            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 已达最大轮次 ${MAX_ROUNDS}，停止任务`,
              type: "warning",
            });
            break;
          }

          await workerSleep(500);
        }

        tokenStatus.value[tokenId] = aborted ? "failed" : "completed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== ${token.name} 怪异塔领取+使用+合成完成: 使用钥匙 ${totalUsed} 个，合成 ${mergeRounds} 轮 ===`,
          type: aborted ? "error" : "success",
        });
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 怪异塔领取+使用+合成失败: ${error.message || "未知错误"}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 断开连接`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量怪异塔领取+使用+合成结束");
  };

  return {
    climbTower,
    climbWeirdTower,
    batchClaimWeirdTowerAll,
    skinChallenge,
    claimSkinChallengeRewards,
    batchUseItems,
    batchMergeItems,
    batchUseAndMergeItems,
  };
}

/**
 * 批量使用道具
 * @param {Object} deps
 */
function batchUseItems(deps) {
  // logic to be implemented inside createTasksTower or moved here if refactored
  // But based on the file structure, I should add it inside createTasksTower
}
