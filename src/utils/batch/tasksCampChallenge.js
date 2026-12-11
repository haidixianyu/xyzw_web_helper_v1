/**
 * 营地挑战类任务
 * 包含: batchCampChallenge, batchCampChallengePet, batchCampClaimTasks
 */

import { CAMP_TASK_CONF } from "./constants";

/** 秒级时间戳转北京时间日期 key（YYYY-MM-DD） */
const beijingDateKeyFromSeconds = (seconds) => {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) return "";
  return new Date(value * 1000 + 8 * 3600 * 1000)
    .toISOString()
    .slice(0, 10);
};

/** 当前北京时间日期 key（YYYY-MM-DD） */
const todayBeijingKey = () =>
  new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);

/** 当前北京时间日期 key（YYMMDD，对应 siege.attackMap 的 key） */
const todayBeijingCompact = () => todayBeijingKey().slice(2).replace(/-/g, "");

/** 秒级时间戳格式化为北京时间文本 */
const formatBeijingTime = (seconds) => {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) return "";
  return new Date(value * 1000 + 8 * 3600 * 1000)
    .toISOString()
    .replace("T", " ")
    .slice(0, 19);
};

/**
 * 创建营地挑战类任务执行器
 * @param {Object} deps - 依赖项
 * @returns {Object} 任务函数集合
 */
export function createTasksCampChallenge(deps) {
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
    loadSettings,
  } = deps;

  /**
   * 解析 siege 任务快照
   * taskResetTime 可能是「快照生成时间」也可能是「下次重置时间」：
   *  - 落在今天 -> 今日快照；
   *  - 在当前时间之后 24 小时内 -> 按今日快照处理（下次重置时间口径）。
   */
  const resolveCampSnapshot = (siege = {}) => {
    const resetRaw = Number(siege.taskResetTime) || 0;
    const resetSeconds =
      resetRaw > 1e12 ? Math.floor(resetRaw / 1000) : resetRaw;
    const resetDate = beijingDateKeyFromSeconds(resetSeconds);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const isTodayByDate = resetDate === todayBeijingKey();
    const isFutureWithinDay =
      resetSeconds > nowSeconds && resetSeconds - nowSeconds <= 24 * 3600;

    let reason = "非今日快照";
    if (isTodayByDate) {
      reason = "按日期判定为今日快照";
    } else if (isFutureWithinDay) {
      reason = "重置时间在未来24小时内，按今日快照处理";
    }

    return {
      resetRaw,
      resetSeconds,
      resetDate,
      isTodayByDate,
      isFutureWithinDay,
      isSnapshotToday: resetSeconds > 0 && (isTodayByDate || isFutureWithinDay),
      reason,
    };
  };

  /**
   * 由 siege 构建任务状态读取器
   * taskClaimedMap 是本次流程内的可变副本，领取成功后会更新
   */
  const createCampTaskState = (siege = {}) => {
    const snapshot = resolveCampSnapshot(siege);
    const taskProgress =
      siege.taskProgress && typeof siege.taskProgress === "object"
        ? siege.taskProgress
        : {};
    const taskClaimedMap =
      siege.taskClaimedMap && typeof siege.taskClaimedMap === "object"
        ? { ...siege.taskClaimedMap }
        : {};

    const getProgress = (task) => {
      if (!snapshot.isSnapshotToday) return 0;
      const value = Number(taskProgress[String(task.type)]);
      return Number.isFinite(value) ? value : 0;
    };
    const isClaimed = (task) =>
      snapshot.isSnapshotToday &&
      Object.prototype.hasOwnProperty.call(taskClaimedMap, String(task.id));
    const getStatus = (task) => {
      if (isClaimed(task)) return "已领";
      return getProgress(task) >= task.completeValue ? "可领" : "未达标";
    };
    // 与游戏客户端 getVisibleTasks 一致：废弃任务跳过，同任务链前序未领则后续不展示
    const getVisibleTasks = () => {
      const visible = [];
      const currentByTeam = new Map();
      for (const task of CAMP_TASK_CONF) {
        if (task.ifAbandon === 1) continue;
        const prev = currentByTeam.get(task.team);
        if (prev && !isClaimed(prev)) continue;
        visible.push(task);
        currentByTeam.set(task.team, task);
      }
      return visible;
    };
    const formatProgress = () => {
      const visibleIds = new Set(getVisibleTasks().map((task) => task.id));
      return CAMP_TASK_CONF.filter((task) => task.ifAbandon !== 1)
        .map((task) => {
          const shown = Math.min(getProgress(task), task.completeValue);
          const lock = visibleIds.has(task.id) ? "" : "(锁定)";
          return `任务${task.id} ${shown}/${task.completeValue} ${getStatus(task)}${lock}`;
        })
        .join("；");
    };

    return {
      snapshot,
      taskProgress,
      taskClaimedMap,
      getProgress,
      isClaimed,
      getStatus,
      getVisibleTasks,
      formatProgress,
    };
  };

  /** 领取营地任务奖励（复用当前连接与已取得的 siege，不新建连接） */
  const claimCampTasks = async (tokenId, token, siege) => {
    const {
      snapshot,
      taskClaimedMap,
      getProgress,
      isClaimed,
      getVisibleTasks,
      formatProgress,
    } = createCampTaskState(siege);

    addLog({
      time: new Date().toLocaleTimeString(),
      message: `${token.name} 营地任务重置时间原始值 taskResetTime=${
        snapshot.resetRaw || "空"
      }（${formatBeijingTime(snapshot.resetSeconds) || "空"}；${
        snapshot.reason
      }）`,
      type: "info",
    });
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `${token.name} 营地任务进度（快照${
        snapshot.isSnapshotToday ? "今日" : "非今日"
      }）：${formatProgress()}`,
      type: "info",
    });

    if (!snapshot.isSnapshotToday) {
      addLog({
        time: new Date().toLocaleTimeString(),
        message: `${token.name} 营地任务进度快照不是今天，本次不发起领取`,
        type: "warning",
      });
      return { claimed: 0, failed: 0 };
    }

    let claimedCount = 0;
    let failedCount = 0;
    const failedTaskIds = new Set();
    const maxRounds = CAMP_TASK_CONF.length + 1;

    for (let round = 0; round < maxRounds; round++) {
      if (shouldStop.value) break;

      // 每轮重新计算可见任务：同任务链领取后，后续任务会变为可见
      const claimable = getVisibleTasks()
        .filter(
          (task) =>
            !isClaimed(task) &&
            !failedTaskIds.has(task.id) &&
            getProgress(task) >= task.completeValue,
        )
        .sort((a, b) => a.id - b.id);

      if (claimable.length === 0) break;

      let successThisRound = 0;
      for (const task of claimable) {
        if (shouldStop.value) break;
        try {
          const res = await tokenStore.sendMessageWithPromise(
            tokenId,
            "club_taskclaim",
            { confId: task.id },
            8000,
          );
          claimedCount++;
          successThisRound++;
          // 先无条件记为已领，再用服务端返回值覆盖，避免空响应导致下一轮重复领取
          taskClaimedMap[String(task.id)] = Math.floor(Date.now() / 1000);
          const respClaimedMap = res?.siege?.taskClaimedMap;
          if (respClaimedMap && typeof respClaimedMap === "object") {
            Object.assign(taskClaimedMap, respClaimedMap);
          }
          const shown = Math.min(getProgress(task), task.completeValue);
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 领取任务${task.id}成功（进度 ${shown}/${task.completeValue}）`,
            type: "success",
          });
        } catch (err) {
          failedCount++;
          failedTaskIds.add(task.id);
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 领取任务${task.id}失败: ${err.message || "未知错误"}（后续轮次跳过）`,
            type: "error",
          });
        }
      }

      if (successThisRound === 0) break;
    }

    const pendingTasks = CAMP_TASK_CONF.filter(
      (task) => task.ifAbandon !== 1 && !isClaimed(task),
    );
    const unmetCount = pendingTasks.filter(
      (task) => getProgress(task) < task.completeValue,
    ).length;
    const stillClaimable = getVisibleTasks().filter(
      (task) =>
        !isClaimed(task) &&
        !failedTaskIds.has(task.id) &&
        getProgress(task) >= task.completeValue,
    ).length;

    addLog({
      time: new Date().toLocaleTimeString(),
      message: `${token.name} 营地任务领取完成：成功 ${claimedCount}，失败 ${failedCount}，未达标 ${unmetCount}，仍可领 ${stillClaimable}`,
      type: claimedCount > 0 ? "success" : "info",
    });
    addLog({
      time: new Date().toLocaleTimeString(),
      message: `${token.name} 营地任务最终进度：${formatProgress()}`,
      type: "info",
    });

    return { claimed: claimedCount, failed: failedCount };
  };

  /**
   * 一键营地挑战
   */
  const batchCampChallenge = async () => {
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
          message: `=== 开始营地挑战: ${token.name} ===`,
          type: "info",
        });
        await ensureConnection(tokenId);
        if (shouldStop.value) return;

        // 1. 获取我方阵容配置（参考 QuenchAnalysisCard.refreshHeroes）
        const [presetTeamResult, roleInfoResult] = await Promise.all([
          tokenStore.sendMessageWithPromise(
            tokenId,
            "presetteam_getinfo",
            {},
            5000,
          ),
          tokenStore.sendMessageWithPromise(
            tokenId,
            "role_getroleinfo",
            {},
            15000,
          ),
        ]);

        const lordWeaponId = roleInfoResult?.role?.lordWeaponId || 0;

        // 解析阵容数据，优先使用竞技场阵容
        const tokenSettings = loadSettings ? loadSettings(tokenId) : {};
        const formationId = String(tokenSettings?.arenaFormation || 1);
        const root =
          presetTeamResult?.presetTeamInfo?.presetTeamInfo ||
          presetTeamResult?.presetTeamInfo ||
          {};
        const teamInfoData =
          root[formationId]?.teamInfo || root["1"]?.teamInfo || {};

        const battleTeam = {};
        for (const [pos, hero] of Object.entries(teamInfoData)) {
          const hid = hero?.heroId ?? hero?.id;
          if (hid) {
            battleTeam[pos] = Number(hid);
          }
        }

        if (Object.keys(battleTeam).length === 0) {
          throw new Error(`无法获取阵容${formationId}数据`);
        }

        const teamSetParams = {
          lordWeaponId,
          petUId: "",
          battleTeam,
        };

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 使用阵容${formationId}: ${Object.values(battleTeam).join(", ")}`,
          type: "info",
        });

        // 2. 读取营地信息（挑战次数、任务进度、对手）
        const res = await tokenStore.sendMessageWithPromise(
          tokenId,
          "club_getinfo",
          {},
          8000,
        );

        const siege = res?.siege || {};
        const state = createCampTaskState(siege);
        const task1 = CAMP_TASK_CONF.find((task) => task.id === 1);
        const maxAttacks = 10;
        const attackCnt =
          Number(siege.attackMap?.[todayBeijingCompact()]?.attackCnt) || 0;
        const task1Progress = state.getProgress(task1);
        const task1Claimed = state.isClaimed(task1);

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 营地任务重置时间原始值 taskResetTime=${
            state.snapshot.resetRaw || "空"
          }（${formatBeijingTime(state.snapshot.resetSeconds) || "空"}；${
            state.snapshot.reason
          }）`,
          type: "info",
        });
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 今日已挑战 ${attackCnt}/${maxAttacks} 次，任务1进度 ${Math.min(
            task1Progress,
            task1.completeValue,
          )}/${task1.completeValue}${task1Claimed ? "（已领）" : ""}`,
          type: "info",
        });

        let skipReason = "";
        if (attackCnt >= maxAttacks) {
          skipReason = `今日挑战次数已达上限(${attackCnt}/${maxAttacks})`;
        } else if (task1Claimed) {
          skipReason = "任务1（挑战3次）已领取";
        } else if (task1Progress >= task1.completeValue) {
          skipReason = `任务1（挑战3次）已达标(${task1Progress}/${task1.completeValue})`;
        }

        let attackCount = 0;
        if (!skipReason) {
          const oppoMap = res?.club?.oppoMap || {};
          const opponents = Object.entries(oppoMap).sort(
            ([a], [b]) => Number(a) - Number(b),
          );

          // 收集所有未击败的防守者到一个池子
          const availableTargets = [];
          for (const [oppoKey, opponent] of opponents) {
            const defenders = opponent.defenders || {};
            for (const [nodeId, defender] of Object.entries(defenders)) {
              if (!defender.defeated) {
                availableTargets.push({
                  oppoKey,
                  opponentName: opponent.name,
                  nodeId,
                  defender,
                });
              }
            }
          }

          if (opponents.length === 0) {
            skipReason = "没有可挑战的目标";
          } else if (availableTargets.length === 0) {
            skipReason = "所有目标均已击败或无可挑战目标";
          } else {
            // 随机打乱顺序
            for (let i = availableTargets.length - 1; i > 0; i--) {
              const j = Math.floor(Math.random() * (i + 1));
              [availableTargets[i], availableTargets[j]] = [
                availableTargets[j],
                availableTargets[i],
              ];
            }

            const remainingAttacks = Math.min(maxAttacks - attackCnt, 3);
            for (const target of availableTargets) {
              if (shouldStop.value || attackCount >= remainingAttacks) break;

              const { opponentName, nodeId, defender } = target;

              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 挑战目标(${attackCount + 1}/${remainingAttacks}): ${opponentName} - ${defender.name} (节点${nodeId})`,
                type: "info",
              });

              try {
                // 获取目标阵容
                await tokenStore.sendMessageWithPromise(
                  tokenId,
                  "club_gettargetteam",
                  { targetId: defender.roleId },
                  5000,
                );

                // 发起挑战（targetIsMirror 与客户端 sendAttack 参数一致）
                const attackRes = await tokenStore.sendMessageWithPromise(
                  tokenId,
                  "club_attack",
                  {
                    nodeId: Number(nodeId),
                    targetId: defender.roleId,
                    targetIsMirror: !!defender.mirror,
                    challengeCnt: defender.challengeCnt || 0,
                    failCnt: defender.failCnt || 0,
                    useItem: false,
                    teamSetParams,
                  },
                  8000,
                );

                // 判断战斗结果
                const battleResult =
                  attackRes?.battleData?.result?.accept?.ext?.curHP;
                const isWin = battleResult === 0;
                const rewardCount = attackRes?.reward?.length || 0;

                attackCount++;
                addLog({
                  time: new Date().toLocaleTimeString(),
                  message: `${token.name} ${isWin ? "胜利" : "失败"}: ${opponentName} - ${defender.name}${rewardCount > 0 ? ` (获得${rewardCount}个奖励)` : ""}`,
                  type: isWin ? "success" : "error",
                });

                if (isWin) {
                  defender.defeated = true;
                }
              } catch (err) {
                addLog({
                  time: new Date().toLocaleTimeString(),
                  message: `${token.name} 挑战 ${defender.name} 失败: ${err.message || "未知错误"}`,
                  type: "error",
                });
              }
            }
          }
        }

        if (skipReason) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} ${skipReason}，跳过今日人员挑战`,
            type: "warning",
          });
        } else {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 营地挑战完成，共挑战 ${attackCount} 次`,
            type: "info",
          });
        }

        // 攻击后进度会变化，重新读一次；未攻击则复用当前响应
        let siegeAfter = siege;
        if (attackCount > 0 && !shouldStop.value) {
          const afterRes = await tokenStore.sendMessageWithPromise(
            tokenId,
            "club_getinfo",
            {},
            8000,
          );
          siegeAfter = afterRes?.siege || siege;
        }

        // 复用当前连接领取任务奖励
        await claimCampTasks(tokenId, token, siegeAfter);

        tokenStatus.value[tokenId] = "completed";
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 营地挑战失败: ${error.message || "未知错误"}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 连接已关闭`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量营地挑战结束");
  };

  /**
   * 一键营地挑战宠物
   */
  const batchCampChallengePet = async () => {
    if (selectedTokens.value.length === 0) return;
    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    const maxRounds = 3;
    const maxAttacks = 10;

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;
      tokenStatus.value[tokenId] = "running";
      const token = tokens.value.find((t) => t.id === tokenId);
      try {
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `=== 开始营地挑战宠物: ${token.name} ===`,
          type: "info",
        });
        await ensureConnection(tokenId);
        if (shouldStop.value) return;

        // 获取我方阵容配置（整个流程只取一次）
        const [presetTeamResult, roleInfoResult] = await Promise.all([
          tokenStore.sendMessageWithPromise(
            tokenId,
            "presetteam_getinfo",
            {},
            5000,
          ),
          tokenStore.sendMessageWithPromise(
            tokenId,
            "role_getroleinfo",
            {},
            15000,
          ),
        ]);

        const lordWeaponId = roleInfoResult?.role?.lordWeaponId || 0;

        // 解析阵容数据，优先使用竞技场阵容
        const tokenSettings = loadSettings ? loadSettings(tokenId) : {};
        const formationId = String(tokenSettings?.arenaFormation || 1);
        const root =
          presetTeamResult?.presetTeamInfo?.presetTeamInfo ||
          presetTeamResult?.presetTeamInfo ||
          {};
        const teamInfoData =
          root[formationId]?.teamInfo || root["1"]?.teamInfo || {};

        const battleTeam = {};
        for (const [pos, hero] of Object.entries(teamInfoData)) {
          const hid = hero?.heroId ?? hero?.id;
          if (hid) {
            battleTeam[pos] = Number(hid);
          }
        }

        if (Object.keys(battleTeam).length === 0) {
          throw new Error(`无法获取阵容${formationId}数据`);
        }

        const teamSetParams = {
          lordWeaponId,
          petUId: "",
          battleTeam,
        };

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 使用阵容${formationId}: ${Object.values(battleTeam).join(", ")}`,
          type: "info",
        });

        // 挑战前读取一次营地信息，判断次数与任务进度
        const res = await tokenStore.sendMessageWithPromise(
          tokenId,
          "club_getinfo",
          {},
          8000,
        );
        const siege = res?.siege || {};
        const state = createCampTaskState(siege);
        const task1 = CAMP_TASK_CONF.find((task) => task.id === 1);
        const attackCnt =
          Number(siege.attackMap?.[todayBeijingCompact()]?.attackCnt) || 0;
        const task1Progress = state.getProgress(task1);
        const task1Claimed = state.isClaimed(task1);

        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 营地任务重置时间原始值 taskResetTime=${
            state.snapshot.resetRaw || "空"
          }（${formatBeijingTime(state.snapshot.resetSeconds) || "空"}；${
            state.snapshot.reason
          }）`,
          type: "info",
        });
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 今日已挑战 ${attackCnt}/${maxAttacks} 次，任务1进度 ${Math.min(
            task1Progress,
            task1.completeValue,
          )}/${task1.completeValue}${task1Claimed ? "（已领）" : ""}`,
          type: "info",
        });

        let stopReason = "";
        if (attackCnt >= maxAttacks) {
          stopReason = `今日挑战次数已达上限(${attackCnt}/${maxAttacks})`;
        } else if (task1Claimed) {
          stopReason = "任务1（挑战3次）已领取";
        } else if (task1Progress >= task1.completeValue) {
          stopReason = `任务1（挑战3次）已达标(${task1Progress}/${task1.completeValue})`;
        }

        let attackCount = 0;
        let successCount = 0;
        let consecutiveFail = 0;

        if (!stopReason) {
          for (let round = 1; round <= maxRounds; round++) {
            if (shouldStop.value) break;
            if (attackCnt + attackCount >= maxAttacks) {
              stopReason = `今日挑战次数已用完(${attackCnt + attackCount}/${maxAttacks})`;
              break;
            }

            addLog({
              time: new Date().toLocaleTimeString(),
              message: `${token.name} 营地挑战宠物 (第${round}/${maxRounds}轮)`,
              type: "info",
            });

            try {
              const attackRes = await tokenStore.sendMessageWithPromise(
                tokenId,
                "club_attackmonster",
                {
                  useItem: false,
                  teamSetParams,
                },
                8000,
              );

              const battleResult =
                attackRes?.battleData?.result?.accept?.ext?.curHP;
              const isWin = battleResult === 0;
              const rewardCount = attackRes?.reward?.length || 0;

              attackCount++;
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 挑战宠物${isWin ? "胜利" : "失败"}${rewardCount > 0 ? ` (获得${rewardCount}个奖励)` : ""}`,
                type: isWin ? "success" : "error",
              });

              if (isWin) {
                consecutiveFail = 0;
                successCount++;
              } else {
                consecutiveFail++;
              }

              if (rewardCount === 0) {
                stopReason = "本次挑战无奖励";
                break;
              }
              if (consecutiveFail >= 2) {
                stopReason = `连续${consecutiveFail}次失败`;
                break;
              }
            } catch (err) {
              // 次数用完等业务错误会在服务端拒绝时抛出
              attackCount++;
              stopReason = `挑战宠物失败: ${err.message || "未知错误"}`;
              addLog({
                time: new Date().toLocaleTimeString(),
                message: `${token.name} 挑战宠物失败: ${err.message || "未知错误"}，提前停止`,
                type: "error",
              });
              break;
            }
          }
        }

        if (stopReason) {
          addLog({
            time: new Date().toLocaleTimeString(),
            message: `${token.name} 宠物挑战提前停止：${stopReason}`,
            type: "warning",
          });
        }
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 营地挑战宠物完成，共挑战 ${attackCount} 次（成功 ${successCount}）`,
          type: "info",
        });

        // 攻击后进度会变化，重新读一次；未攻击则复用当前响应
        let siegeAfter = siege;
        if (attackCount > 0 && !shouldStop.value) {
          const afterRes = await tokenStore.sendMessageWithPromise(
            tokenId,
            "club_getinfo",
            {},
            8000,
          );
          siegeAfter = afterRes?.siege || siege;
        }

        // 复用当前连接领取任务奖励
        await claimCampTasks(tokenId, token, siegeAfter);

        tokenStatus.value[tokenId] = "completed";
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 营地挑战宠物失败: ${error.message || "未知错误"}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 连接已关闭`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量营地挑战宠物结束");
  };

  /**
   * 领取营地挑战任务奖励
   * 数据来源：club_getinfo 响应的 siege
   *  - siege.taskProgress:   { [ClubWarTaskType]: 当前进度 }
   *  - siege.taskClaimedMap: { [confId]: 领取时间戳 }
   *  - siege.taskResetTime:  进度快照的重置时间（秒）
   * 达标判定与游戏客户端一致：进度 >= completeValue 且未在 taskClaimedMap 中。
   */
  const batchCampClaimTasks = async () => {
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
          message: `=== 开始领取营地任务奖励: ${token.name} ===`,
          type: "info",
        });
        await ensureConnection(tokenId);
        if (shouldStop.value) return;

        const clubInfoResult = await tokenStore.sendMessageWithPromise(
          tokenId,
          "club_getinfo",
          {},
          15000,
        );

        // 复用当前连接领取任务奖励
        await claimCampTasks(tokenId, token, clubInfoResult?.siege || {});

        tokenStatus.value[tokenId] = "completed";
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 领取营地任务奖励失败: ${error.message || "未知错误"}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: new Date().toLocaleTimeString(),
          message: `${token.name} 连接已关闭`,
          type: "info",
        });
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success("批量领取营地任务奖励结束");
  };

  return {
    batchCampChallenge,
    batchCampChallengePet,
    batchCampClaimTasks,
  };
}
