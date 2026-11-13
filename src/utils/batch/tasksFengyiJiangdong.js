/**
 * 凤仪江东（通行证活动）批量任务
 * 接口以 2026-11-13 抓包为准（actId=2611131）：
 *  - 签到：activity_claimsignreward { activityId: <日期前缀>5, patchDay: 0 }（patchDay 固定 0；天数只用于判断今日是否已签）
 *  - 抽奖：activity_lottery { times: 1 | 10 }（单抽 times:1、十连 times:10，同一命令，仅 times 不同）
 *    抽奖券道具ID=5295（单抽响应 role.items["5295"].quantity 由 9 变 8，1 抽消耗 1 张）
 *  - 抽奖次数达标：activity_claimlotterycumulative { id }（接口无档位列表；getlotteryinfo 的 cumulativeClaimedMap 可能不全，
 *    且档位ID不连续（实领 72 可领而 70/71 不可领），按“已领最大值+1”作为起点向上探测，成功即停）
 *  - 每日任务：activity_warordertaskclaim { actId, missionId }（missionId 出现在 taskClaimed 中，如 261113101~105）
 *  - 本期任务：activity_warordertaskclaim { actId, missionId }（complete 中不属于 taskClaimed 的条目，如 261113141~159）
 *  - 玄鱼通行证达标奖励：activity_warorderrewardclaim { actId }（一次返回 1281/1282/1283 三档）
 */

import { getXuanwuActBase } from "@/utils/towerActId";

// 通行证活动ID后缀（前缀为日期 YYMMDD）
const WAR_ORDER_SUFFIX = "1";
// 签到活动ID后缀
const SIGN_SUFFIX = "5";

// 签到活动总天数（record 键为第几天）
const SIGN_MAX_DAY = 7;

// 通行证达标奖励最大领取轮数（抓包一次领取 3 档）
const PASS_REWARD_MAX_ROUNDS = 3;

// 抽奖达标档位起始ID（无任何已领记录时从这里起探测）
const CUMULATIVE_START_ID = 68;

// 档位ID并非连续（实测已领 68/69 时 70/71 不可领、72 可领），
// 因此从推导起点向上探测，最多探测档数
const CUMULATIVE_PROBE_LIMIT = 5;

// 抽奖券道具ID（2026-11-13 抓包：单抽后 role.items["5295"].quantity 由 9 → 8，1 抽消耗 1 张）
const LOTTERY_TICKET_ITEM_ID = 5295;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const formatReward = (reward = []) =>
  reward
    .map((r) => {
      if (r.type === 2) return `金砖x${r.value}`;
      if (r.type === 3) return `道具${r.itemId}x${r.value}`;
      return `类型${r.type}x${r.value}`;
    })
    .join(", ");

/**
 * 创建凤仪江东批量任务执行器
 * @param {Object} deps - 依赖项
 * @returns {Object} 任务函数集合
 */
export function createTasksFengyiJiangdong(deps) {
  const {
    selectedTokens,
    tokens,
    tokenStatus,
    isRunning,
    shouldStop,
    ensureConnection,
    releaseConnectionSlot,
    tokenStore,
    addLog,
    message,
    currentRunningTokenId,
    delayConfig,
  } = deps;

  const commandDelay = delayConfig?.command || delayConfig?.action || 300;

  const log = (msg, type = "info") =>
    addLog({ time: new Date().toLocaleTimeString(), message: msg, type });

  /** 拉取通行证活动信息 */
  const fetchWarOrder = async (tokenId, actId) => {
    try {
      const res = await tokenStore.sendMessageWithPromise(
        tokenId,
        "activity_warorderget",
        { actId },
        8000,
      );
      const info =
        res?.activity?.warOrderActivityInfo?.[actId] ||
        res?.warOrderActivityInfo?.[actId] ||
        null;
      if (info) return { info, error: null };
      const keys = res ? Object.keys(res).join("/") : "空响应";
      return { info: null, error: `无该活动数据(响应字段: ${keys})` };
    } catch (error) {
      return { info: null, error: error.message || "请求失败" };
    }
  };

  /** 从活动列表中枚举通行证活动ID */
  const listWarOrderActIds = async (tokenId) => {
    try {
      const res = await tokenStore.sendMessageWithPromise(
        tokenId,
        "activity_get",
        {},
        8000,
      );
      const activity = res?.activity || res || {};
      const map = activity.warOrderActivityInfo || {};
      return Object.keys(map)
        .map(Number)
        .filter((n) => Number.isFinite(n) && n > 0);
    } catch {
      return [];
    }
  };

  /** 解析凤仪江东活动ID：先按日期推导，再回退到活动列表枚举 */
  const resolveFengyi = async (tokenId, tokenName) => {
    const candidates = [];
    const now = new Date();
    for (let i = 0; i < 7; i++) {
      const date = new Date(now);
      date.setDate(date.getDate() - i);
      candidates.push(Number(getXuanwuActBase(date) + WAR_ORDER_SUFFIX));
    }
    const listed = await listWarOrderActIds(tokenId);
    const actIds = [...new Set([...candidates, ...listed])];

    const tried = [];
    for (const actId of actIds) {
      const { info, error } = await fetchWarOrder(tokenId, actId);
      if (info) return { actId, info };
      tried.push(`${actId}: ${error}`);
      if (shouldStop.value) return null;
    }

    log(
      `${tokenName} 未找到凤仪江东活动，探测结果: ${tried.join(" | ")}`,
      "warning",
    );
    return null;
  };

  /**
   * 领取指定任务集合的奖励
   * @param {Set<string>} missionIds 目标任务ID集合
   * @param {boolean} stopOnNotReady 遇到 3200010（当前不可领取）时是否停止本轮
   */
  const claimTasks = async (
    tokenId,
    actId,
    info,
    tokenName,
    missionIds,
    stopOnNotReady = false,
  ) => {
    const complete = info?.complete || {};
    const claimedMap = info?.taskClaimed || {};
    let claimed = 0;
    let skipped = 0;
    let missing = 0;
    // 本期任务ID按数值升序，保证遇到不可领取时能安全停止（档位/阈值随ID递增）
    const orderedIds = [...missionIds].sort((a, b) => Number(a) - Number(b));

    for (const missionIdStr of orderedIds) {
      if (shouldStop.value) break;
      if (!(missionIdStr in complete)) {
        missing++;
        continue;
      }
      if (claimedMap[missionIdStr] === true) continue;
      const progress = complete[missionIdStr];
      if (!(progress > 0)) continue;

      try {
        const res = await tokenStore.sendMessageWithPromise(
          tokenId,
          "activity_warordertaskclaim",
          { actId, missionId: Number(missionIdStr) },
          8000,
        );
        if (res?.reward?.length) {
          log(
            `${tokenName} 任务${missionIdStr}领取: ${formatReward(res.reward)}`,
            "success",
          );
          claimed++;
        } else {
          skipped++;
        }
      } catch (error) {
        const msg = error?.message || "未知错误";
        // 3200010：服务端判定该任务当前不可领取（进度未达阈值或前置未完成），非脚本错误
        if (/3200010/.test(msg)) {
          if (stopOnNotReady) {
            const remain = orderedIds.filter(
              (id) =>
                id !== missionIdStr &&
                complete[id] > 0 &&
                claimedMap[id] !== true,
            ).length;
            log(
              `${tokenName} 任务${missionIdStr}不可领取（3200010：进度未达阈值或前置任务未完成），停止本轮，剩余 ${remain} 个不再尝试`,
              "warning",
            );
            break;
          }
          log(
            `${tokenName} 任务${missionIdStr}不可领取（3200010：进度未达阈值或前置任务未完成）`,
            "warning",
          );
          skipped++;
        } else {
          // 其它错误：记录真实原因后继续后续任务
          skipped++;
          log(`${tokenName} 任务${missionIdStr}领取失败: ${msg}`, "info");
        }
      }
      await delay(commandDelay);
    }

    if (missing > 0) {
      log(`${tokenName} 有 ${missing} 个任务ID不在本次活动数据中，已跳过`, "warning");
    }
    log(
      `${tokenName} 任务领取: 成功 ${claimed}, 跳过 ${skipped}`,
      claimed > 0 ? "success" : "info",
    );
    return claimed;
  };

  /** 每日任务ID：complete 中同时出现在 taskClaimed 里的条目 */
  const getDailyMissionIds = (info) => {
    const complete = info?.complete || {};
    const claimedMap = info?.taskClaimed || {};
    return new Set(Object.keys(complete).filter((id) => id in claimedMap));
  };

  /** 本期任务ID：complete 中不属于每日任务的条目 */
  const getPeriodMissionIds = (info) => {
    const complete = info?.complete || {};
    const claimedMap = info?.taskClaimed || {};
    return new Set(Object.keys(complete).filter((id) => !(id in claimedMap)));
  };

  /** 签到记录缓存：activityId -> record（键为第几天，值为签到时间戳） */
  const signRecordCache = new Map();

  /** 深度查找 commonActivityInfo（活动数据可能挂在 activity / body 等层级） */
  const findCommonActivityInfo = (node, depth = 0) => {
    if (!node || typeof node !== "object" || depth > 4) return null;
    if (node.commonActivityInfo) return node.commonActivityInfo;
    for (const key of ["activity", "body", "data"]) {
      const found = findCommonActivityInfo(node[key], depth + 1);
      if (found) return found;
    }
    return null;
  };

  /**
   * 读取签到记录 record，返回 { record, source }。
   * 数据来源优先级：本次批量流程缓存（领取响应返回）> activity_get 的 commonActivityInfo。
   */
  const readSignRecord = async (tokenId, signActivityId) => {
    if (signRecordCache.has(signActivityId)) {
      return { record: signRecordCache.get(signActivityId), source: "本次流程缓存" };
    }
    try {
      const res = await tokenStore.sendMessageWithPromise(
        tokenId,
        "activity_get",
        {},
        8000,
      );
      const record = findCommonActivityInfo(res)?.[signActivityId]?.record;
      if (record && typeof record === "object") {
        signRecordCache.set(signActivityId, record);
        return { record, source: "activity_get.commonActivityInfo" };
      }
      return { record: null, source: "activity_get 未返回该签到活动" };
    } catch (error) {
      return {
        record: null,
        source: `activity_get 失败: ${error?.message || "未知错误"}`,
      };
    }
  };

  /**
   * 依据 record 推导今天该签第几天：
   * - record 键为已签的第几天（1 基），值为该次签到的时间戳；
   * - 抓包中 record 的秒值等于「北京时间墙上时间」的 epoch（如 17:19 签到存成 UTC 17:19），
   *   因此取其 UTC 日期与北京日期比较，判断今天是否已签；
   * - 今天已签则跳过；否则下一个待签天 = 最大天 + 1（无记录时为第 1 天）。
   */
  const deriveSignDay = (record) => {
    const days = Object.keys(record || {})
      .map((key) => Number(key))
      .filter((n) => Number.isInteger(n) && n >= 1);
    if (days.length === 0) {
      return { signedToday: false, nextDay: 1, lastDay: 0 };
    }
    const lastDay = Math.max(...days);
    const lastTs = Number(record[lastDay]) || 0;
    const todayKey = new Date(Date.now() + 8 * 3600 * 1000)
      .toISOString()
      .slice(0, 10);
    const signDateKey =
      lastTs > 0 ? new Date(lastTs * 1000).toISOString().slice(0, 10) : "";
    return { signedToday: signDateKey === todayKey, nextDay: lastDay + 1, lastDay };
  };

  /** 签到：patchDay 固定 0（抓包第 1 天、第 2 天请求都是 0），并缓存响应里的 record */
  const claimSign = async (tokenId, signActivityId) => {
    const res = await tokenStore.sendMessageWithPromise(
      tokenId,
      "activity_claimsignreward",
      { activityId: signActivityId, patchDay: 0 },
      8000,
    );
    const record = findCommonActivityInfo(res)?.[signActivityId]?.record;
    if (record && typeof record === "object") {
      signRecordCache.set(signActivityId, record);
    }
    return res?.reward || [];
  };

  /** 抽奖一次：times=1 为单抽，times=10 为十连（协议只差 times） */
  const sendLottery = async (tokenId, times) => {
    const res = await tokenStore.sendMessageWithPromise(
      tokenId,
      "activity_lottery",
      { times },
      8000,
    );
    return {
      reward: res?.reward || [],
      lotteryNum: res?.lotteryInfo?.lotteryNum,
    };
  };

  /** 深度查找 role.items（role_getroleinfo 返回层级可能挂在 role/body/data 下） */
  const findRoleItems = (node, depth = 0) => {
    if (!node || typeof node !== "object" || depth > 4) return null;
    if (node.items && typeof node.items === "object") return node.items;
    for (const key of ["role", "body", "data"]) {
      const found = findRoleItems(node[key], depth + 1);
      if (found) return found;
    }
    return null;
  };

  /**
   * 读取抽奖券（道具 5295）剩余数量。
   * 读取失败或字段缺失返回 null，由调用方退化为“按所选次数直接请求，以服务端报错为准”。
   */
  const readLotteryTicketCount = async (tokenId) => {
    try {
      const res = await tokenStore.sendMessageWithPromise(
        tokenId,
        "role_getroleinfo",
        {},
        8000,
      );
      const qty = findRoleItems(res)?.[LOTTERY_TICKET_ITEM_ID]?.quantity;
      const num = Number(qty);
      return Number.isFinite(num) ? num : null;
    } catch {
      return null;
    }
  };

  // 本次批量流程内已领取的抽奖达标档位：tokenId -> Set<number>
  // 注意：领取响应里的 cumulativeClaimedMap 只包含当次领取的那一个 id，必须自行合并
  const claimedCumulativeCache = new Map();

  const mergeClaimedCumulative = (tokenId, map) => {
    if (!map || typeof map !== "object") return;
    if (!claimedCumulativeCache.has(tokenId)) {
      claimedCumulativeCache.set(tokenId, new Set());
    }
    const set = claimedCumulativeCache.get(tokenId);
    Object.keys(map).forEach((key) => {
      const id = Number(key);
      if (Number.isInteger(id) && id > 0) set.add(id);
    });
  };

  /** 领取单档，并把响应里的 cumulativeClaimedMap 合并进流程内集合 */
  const claimOneCumulative = async (tokenId, id) => {
    const res = await tokenStore.sendMessageWithPromise(
      tokenId,
      "activity_claimlotterycumulative",
      { id },
      8000,
    );
    mergeClaimedCumulative(tokenId, res?.lotteryInfo?.cumulativeClaimedMap);
    return res?.reward || [];
  };

  /**
   * 解析本次的探测起点。
   * 接口没有“档位列表/下一档位”字段（抓包核实，只返回 cumulativeClaimedMap）：
   *  - activity_getlotteryinfo.lotteryInfo.cumulativeClaimedMap 返回已领集合，但可能不含全部已领、或未随刚完成的抽奖刷新；
   *  - activity_claimlotterycumulativeresp.lotteryInfo.cumulativeClaimedMap 只含当次领取的那一档，需合并。
   * 档位ID并非连续（实测已领 68/69 时 70/71 不可领而 72 可领），
   * 因此“最大已领 + 1”只能当探测起点，实际领取由 runCumulativeClaim 向上逐档探测决定。
   */
  const resolveCumulativeStart = async (tokenId, tokenName) => {
    let queryFailed = "";
    let lotteryNum;
    try {
      const res = await tokenStore.sendMessageWithPromise(
        tokenId,
        "activity_getlotteryinfo",
        {},
        8000,
      );
      lotteryNum = res?.lotteryInfo?.lotteryNum;
      const map = res?.lotteryInfo?.cumulativeClaimedMap;
      if (map && Object.keys(map).length > 0) {
        mergeClaimedCumulative(tokenId, map);
      } else {
        queryFailed = "getlotteryinfo 未返回 cumulativeClaimedMap";
      }
    } catch (error) {
      queryFailed = error?.message || "未知错误";
    }

    const known = claimedCumulativeCache.get(tokenId);
    const ids = known ? [...known].sort((a, b) => a - b) : [];
    const startId = ids.length > 0 ? Math.max(...ids) + 1 : CUMULATIVE_START_ID;
    let source;
    if (ids.length === 0) {
      source = `无已领记录，从起始档${queryFailed ? `（${queryFailed}）` : ""}`;
    } else if (queryFailed) {
      source = `本次流程合并（getlotteryinfo: ${queryFailed}）`;
    } else {
      source = "getlotteryinfo + 本次流程合并";
    }
    log(
      `${tokenName} 档位推导: 起点 ${startId}（来源 ${source}，已领 ${ids.join(",") || "无"}，lotteryNum=${lotteryNum ?? "?"}；接口无档位列表，将向上探测 ${CUMULATIVE_PROBE_LIMIT} 档）`,
      ids.length > 0 ? "info" : "warning",
    );
    return { startId };
  };

  /** 从推导起点向上探测：逐档 +1 尝试，成功一档即记录并停止，全部被拒则停下并给出结论 */
  const runCumulativeClaim = async (tokenId, tokenName) => {
    const { startId } = await resolveCumulativeStart(tokenId, tokenName);
    const set = claimedCumulativeCache.get(tokenId);
    const tried = [];
    let claimed = 0;

    for (let offset = 0; offset < CUMULATIVE_PROBE_LIMIT; offset++) {
      if (shouldStop.value) break;
      const id = startId + offset;
      if (set?.has(id)) {
        tried.push(`${id} 已领`);
        continue;
      }
      try {
        const reward = await claimOneCumulative(tokenId, id);
        if (reward.length === 0) {
          tried.push(`${id} 无奖励`);
          log(
            `${tokenName} 抽奖达标探测 ${id} 档: 无奖励返回，继续向上`,
            "info",
          );
        } else {
          tried.push(`${id} 成功`);
          log(
            `${tokenName} 抽奖达标探测 ${id} 档: 领取成功 ${formatReward(reward)}（已记录该档，停止探测）`,
            "success",
          );
          claimed++;
          break;
        }
      } catch (error) {
        tried.push(`${id} 被拒`);
        log(
          `${tokenName} 抽奖达标探测 ${id} 档: 被拒（${error?.message || "未知错误"}），继续向上`,
          "info",
        );
      }
      await delay(commandDelay);
    }

    const conclusion = tried.join("，") || "无可探测档位";
    if (claimed > 0) {
      log(`${tokenName} 抽奖达标: 起点 ${startId}，探测结果 ${conclusion}`, "info");
    } else {
      log(
        `${tokenName} 抽奖达标: 起点 ${startId} 起连续探测 ${CUMULATIVE_PROBE_LIMIT} 档均未成功（${conclusion}），已停止，请核对档位ID/活动配置`,
        "warning",
      );
    }
    return claimed;
  };

  /** 玄鱼通行证达标奖励：重复领取直到无奖励，最多 3 轮 */
  const claimPassRewards = async (tokenId, actId, tokenName) => {
    let rounds = 0;
    for (let round = 0; round < PASS_REWARD_MAX_ROUNDS; round++) {
      if (shouldStop.value) break;
      try {
        const res = await tokenStore.sendMessageWithPromise(
          tokenId,
          "activity_warorderrewardclaim",
          { actId },
          8000,
        );
        if (!res?.reward?.length) break;
        log(
          `${tokenName} 玄鱼通行证达标奖励: ${formatReward(res.reward)}`,
          "success",
        );
        rounds++;
      } catch (error) {
        // 无更多可领取档位
        if (rounds === 0) {
          log(
            `${tokenName} 玄鱼通行证奖励领取失败: ${error?.message || "未知错误"}`,
            "info",
          );
        }
        break;
      }
      await delay(commandDelay);
    }
    return rounds;
  };

  /**
   * 批量执行外壳：建连 -> 解析活动 -> 执行 handler -> 释放连接
   * @param {string} label 任务名（用于日志）
   * @param {Function} handler (resolved, token, tokenId) => Promise<void>
   */
  const runBatch = async (label, handler) => {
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
        log(`=== 开始${label}: ${token.name} ===`);
        await ensureConnection(tokenId);
        if (shouldStop.value) return;

        const resolved = await resolveFengyi(tokenId, token.name);
        if (!resolved) {
          throw new Error("未找到凤仪江东活动，请确认活动是否开启");
        }

        await handler(resolved, token, tokenId);
        tokenStatus.value[tokenId] = "completed";
      } catch (error) {
        console.error(error);
        tokenStatus.value[tokenId] = "failed";
        log(`${token.name} ${label}失败: ${error.message || "未知错误"}`, "error");
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        log(`${token.name} 连接已关闭`);
      }
    });

    await Promise.all(taskPromises);
    isRunning.value = false;
    currentRunningTokenId.value = null;
    message.success(`${label}结束`);
  };

  // ---------------- 单账号动作（单动作按钮与「一键完成」共用） ----------------

  /** 签到：自动判定今天该签第几天，今天已签则只记日志跳过；请求 patchDay 固定 0 */
  const doSign = async (actId, token, tokenId) => {
    const signActivityId = Number(String(actId).slice(0, 6) + SIGN_SUFFIX);
    const { record, source } = await readSignRecord(tokenId, signActivityId);

    if (record) {
      const { signedToday, nextDay, lastDay } = deriveSignDay(record);
      if (signedToday) {
        log(
          `${token.name} 今日已签到（第${lastDay}天，记录来源 ${source}），跳过`,
          "info",
        );
        return;
      }
      if (nextDay > SIGN_MAX_DAY) {
        log(`${token.name} 7天签到已完成，无需签到`, "info");
        return;
      }
      log(
        `${token.name} 自动签到第${nextDay}天（记录来源 ${source}，已签 ${Object.keys(record).join(",")}）`,
        "info",
      );
    } else {
      log(`${token.name} 未读取到签到记录（${source}），直接尝试签到今日`, "info");
    }

    try {
      const reward = await claimSign(tokenId, signActivityId);
      if (reward.length === 0) {
        log(`${token.name} 签到未返回奖励`, "warning");
        return;
      }
      log(`${token.name} 签到成功: ${formatReward(reward)}`, "success");
    } catch (error) {
      const msg = error?.message || "未知错误";
      // 3200020 表示该天已签/不可重复签，属于正常业务拒绝，区别于真正的请求失败
      if (/3200020/.test(msg) || /已签|已领/.test(msg)) {
        log(
          `${token.name} 服务端拒绝签到（已签到或不可重复签），跳过: ${msg}`,
          "warning",
        );
        return;
      }
      throw new Error(msg);
    }
  };

  /**
   * 抽奖：times=1 单抽、times=10 十连。
   * 十连时先读抽奖券（道具 5295）数量再决定实际请求：
   *  - 券 >= 10 → 发一次 times:10
   *  - 0 < 券 < 10 → 按剩余张数改为单抽，循环发 times:1
   *  - 券 = 0 → 只记日志，不发请求
   *  - 数量读取失败 → 直接按所选次数请求，失败时日志显示服务端真实错误
   */
  const doLottery = async (token, tokenId, times) => {
    let plan = times;
    let useTenDraw = times === 10;

    if (times === 10) {
      const tickets = await readLotteryTicketCount(tokenId);
      if (tickets === null) {
        log(
          `${token.name} 抽奖券数量读取失败（role_getroleinfo.items[${LOTTERY_TICKET_ITEM_ID}]），直接按十连抽请求，实际结果以服务端返回为准`,
          "warning",
        );
      } else if (tickets <= 0) {
        log(`${token.name} 抽奖券不足（当前 ${tickets} 张），不发起抽奖`, "warning");
        return;
      } else if (tickets < 10) {
        plan = tickets;
        useTenDraw = false;
        log(
          `${token.name} 抽奖券不足10张（当前 ${tickets} 张），改为单抽 ${plan} 次`,
          "warning",
        );
      } else {
        log(`${token.name} 抽奖券 ${tickets} 张，执行十连抽`, "info");
      }
    }

    if (useTenDraw) {
      const res = await sendLottery(tokenId, 10);
      if (res.reward.length === 0) {
        log(
          `${token.name} 十连抽未返回奖励（抽奖券不足或服务端拒绝）`,
          "warning",
        );
        return;
      }
      log(
        `${token.name} 十连抽: ${formatReward(res.reward)} (累计${res.lotteryNum ?? "?"}次)`,
        "success",
      );
      return;
    }

    let done = 0;
    for (let i = 1; i <= plan; i++) {
      if (shouldStop.value) break;
      try {
        const res = await sendLottery(tokenId, 1);
        if (res.reward.length === 0) {
          log(
            `${token.name} 单抽第${i}/${plan}次未返回奖励（抽奖券不足或服务端拒绝）`,
            "warning",
          );
        } else {
          log(
            `${token.name} 单抽第${i}/${plan}次: ${formatReward(res.reward)} (累计${res.lotteryNum ?? "?"}次)`,
            "success",
          );
        }
        done++;
      } catch (error) {
        log(
          `${token.name} 单抽第${i}/${plan}次失败: ${error?.message || "未知错误"}，停止剩余 ${plan - i} 次`,
          "error",
        );
        break;
      }
      if (i < plan) await delay(commandDelay);
    }
    log(
      `${token.name} 抽奖完成: 单抽 ${done}/${plan} 次`,
      done > 0 ? "success" : "warning",
    );
  };

  /** 抽奖次数达标：档位自动推导，返回本次领取档数 */
  const doLotteryCumulative = async (token, tokenId) => {
    const claimed = await runCumulativeClaim(tokenId, token.name);
    log(
      `${token.name} 抽奖达标: 本次领取 ${claimed} 档`,
      claimed > 0 ? "success" : "info",
    );
    return claimed;
  };

  /**
   * 读取通行证活动状态。
   * 单动作按钮复用批次开头 resolveFengyi 拿到的 info；
   * 一键完成每一步都不传 info，重新请求 activity_warorderget，
   * 保证第二轮拿到的是第一轮抽奖/领奖之后的最新 complete/taskClaimed。
   */
  const resolveWarOrderInfo = async (actId, tokenId, tokenName, info) => {
    if (info) return info;
    const fresh = await fetchWarOrder(tokenId, actId);
    if (!fresh.info) {
      throw new Error(`重新读取活动状态失败: ${fresh.error || "未知错误"}`);
    }
    log(
      `${tokenName} 重新读取活动状态: complete ${Object.keys(fresh.info.complete || {}).length} 项、taskClaimed ${Object.keys(fresh.info.taskClaimed || {}).length} 项`,
      "info",
    );
    return fresh.info;
  };

  /** 每日任务达标奖励领取 */
  const doDailyTasks = async (actId, token, tokenId, info) => {
    const state = await resolveWarOrderInfo(actId, tokenId, token.name, info);
    const missionIds = getDailyMissionIds(state);
    const complete = state?.complete || {};
    log(
      `${token.name} 每日任务(complete + taskClaimed): ${[...missionIds].map((id) => `${id}=${complete[id] ?? "?"}`).join(",") || "无"}`,
    );
    const claimed = await claimTasks(tokenId, actId, state, token.name, missionIds);
    log(`${token.name} 每日任务: 领取 ${claimed} 个`, claimed > 0 ? "success" : "info");
    return claimed;
  };

  /** 本期任务达标奖励领取（无待办ID列表，按进度尝试；遇到不可领取即停止本轮） */
  const doPeriodTasks = async (actId, token, tokenId, info) => {
    const state = await resolveWarOrderInfo(actId, tokenId, token.name, info);
    const missionIds = getPeriodMissionIds(state);
    const complete = state?.complete || {};
    log(
      `${token.name} 本期任务(complete 中非 taskClaimed，接口无待办ID列表): ${[...missionIds].sort((a, b) => Number(a) - Number(b)).map((id) => `${id}=${complete[id] ?? "?"}`).join(",") || "无"}`,
    );
    const claimed = await claimTasks(
      tokenId,
      actId,
      state,
      token.name,
      missionIds,
      true,
    );
    log(`${token.name} 本期任务: 领取 ${claimed} 个`, claimed > 0 ? "success" : "info");
    return claimed;
  };

  /** 玄鱼通行证（战令）达标奖励领取 */
  const doPassRewards = async (actId, token, tokenId) => {
    const rounds = await claimPassRewards(tokenId, actId, token.name);
    log(
      `${token.name} 玄鱼通行证达标奖励: 领取 ${rounds} 次`,
      rounds > 0 ? "success" : "info",
    );
    return rounds;
  };

  // ---------------- 单动作批量按钮 ----------------

  /** 签到 */
  const batchFengyiSign = async () =>
    runBatch("凤仪江东签到", ({ actId }, token, tokenId) =>
      doSign(actId, token, tokenId),
    );

  /** 抽奖（1 抽 / 10 抽，十连券不足时降级为单抽循环） */
  const batchFengyiLottery = async (times = 10) =>
    runBatch(
      times === 10 ? "凤仪江东抽奖(10抽)" : "凤仪江东抽奖(1抽)",
      (_resolved, token, tokenId) => doLottery(token, tokenId, times),
    );

  /** 抽奖次数达标奖励领取（档位自动推导） */
  const batchFengyiLotteryCumulative = async () =>
    runBatch("凤仪江东抽奖达标", (_resolved, token, tokenId) =>
      doLotteryCumulative(token, tokenId),
    );

  /** 每日任务达标奖励领取 */
  const batchFengyiDailyTasks = async () =>
    runBatch("凤仪江东每日任务", ({ actId, info }, token, tokenId) =>
      doDailyTasks(actId, token, tokenId, info),
    );

  /** 本期任务达标奖励领取 */
  const batchFengyiPeriodTasks = async () =>
    runBatch("凤仪江东本期任务", ({ actId, info }, token, tokenId) =>
      doPeriodTasks(actId, token, tokenId, info),
    );

  /** 玄鱼通行证达标奖励领取 */
  const batchFengyiPassRewards = async () =>
    runBatch("凤仪江东通行证奖励", ({ actId }, token, tokenId) =>
      doPassRewards(actId, token, tokenId),
    );

  /**
   * 一键完成：同一次点击、同一条连接内按固定顺序连续执行 11 步。
   * 第一轮（签到/十连/每日/本期/战令/抽奖达标）之后，抽奖次数类任务与累计档位会变化，
   * 因此第二轮（十连/每日/本期/战令/抽奖达标）每一步都重新读取活动状态，不复用第一轮结果。
   * 单步失败只记真实错误并继续，最后汇总成功/失败步数。
   */
  const batchFengyiAll = async () =>
    runBatch("凤仪江东一键完成", async ({ actId }, token, tokenId) => {
      const steps = [
        { name: "签到", run: () => doSign(actId, token, tokenId) },
        { name: "10连抽", run: () => doLottery(token, tokenId, 10) },
        { name: "每日任务", run: () => doDailyTasks(actId, token, tokenId) },
        { name: "本期任务", run: () => doPeriodTasks(actId, token, tokenId) },
        { name: "战令通行证", run: () => doPassRewards(actId, token, tokenId) },
        { name: "抽奖达标", run: () => doLotteryCumulative(token, tokenId) },
        { name: "10连抽(第二轮)", run: () => doLottery(token, tokenId, 10) },
        { name: "每日任务(第二轮)", run: () => doDailyTasks(actId, token, tokenId) },
        { name: "本期任务(第二轮)", run: () => doPeriodTasks(actId, token, tokenId) },
        { name: "战令通行证(第二轮)", run: () => doPassRewards(actId, token, tokenId) },
        { name: "抽奖达标(第二轮)", run: () => doLotteryCumulative(token, tokenId) },
      ];

      let ok = 0;
      let failed = 0;
      for (let i = 0; i < steps.length; i++) {
        if (shouldStop.value) break;
        const step = steps[i];
        log(`${token.name} 一键完成 [${i + 1}/${steps.length}] ${step.name} 开始`, "info");
        try {
          await step.run();
          ok++;
        } catch (error) {
          failed++;
          log(
            `${token.name} 一键完成 [${i + 1}/${steps.length}] ${step.name}失败: ${error?.message || "未知错误"}，继续后续步骤`,
            "error",
          );
        }
        if (i < steps.length - 1) await delay(commandDelay);
      }
      log(
        `${token.name} 一键完成: 成功 ${ok} 步，失败 ${failed} 步`,
        failed > 0 ? "warning" : "success",
      );
    });

  return {
    batchFengyiSign,
    batchFengyiLottery,
    batchFengyiLotteryCumulative,
    batchFengyiDailyTasks,
    batchFengyiPeriodTasks,
    batchFengyiPassRewards,
    batchFengyiAll,
  };
}
