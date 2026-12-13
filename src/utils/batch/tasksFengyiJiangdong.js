/**
 * 凤仪江东（通行证活动）批量任务
 * 接口以 2026-11-13 抓包为准（actId=2611131）：
 *  - 签到：activity_claimsignreward { activityId: <日期前缀>5, patchDay: 0 }（patchDay 固定 0；天数只用于判断今日是否已签）
 *  - 抽奖：activity_lottery { times: 1 | 10 }（单抽 times:1、十连 times:10，同一命令，仅 times 不同）
 *    抽奖券道具ID=5295（单抽响应 role.items["5295"].quantity 由 9 变 8，1 抽消耗 1 张）
 *    「一键完成」单账号每日抽奖上限 10 抽（localStorage 按 tokenId + 北京时间日期累计，仅统计一键完成发出的抽数；
 *    单独点「抽奖」不受此上限影响，也不消耗该额度）
 *  - 抽奖次数达标：activity_claimlotterycumulative { id }（接口无档位列表；getlotteryinfo 的 cumulativeClaimedMap 可能不全，
 *    档位ID不连续（实领 73 可领而 70/71 不可领），按“已领最大值+1”为起点逐档向上领取，成功继续、遇拒/无奖励停止）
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

// 抽奖达标档位起始ID（无任何已领记录时从这里起领取）
// 档位ID跨期连续递增：上一期为 68 起，本期（2026-12 新一期）实测为 135 起（日志抓包核实）
// 仅在首次运行（无落盘、无流程内记录）时使用，之后由落盘的最大已领档位自续
const CUMULATIVE_START_ID = 135;

// 单次点击领取抽奖达标时最多尝试的档数（防止异常情况下无限请求）
const CUMULATIVE_CLAIM_LIMIT = 10;

// 起点档被拒且本次尚无成功领取时，向上跳探的偏移序列
// （期与期之间档位ID存在空洞，如上期结束于 ~134 而本期从 135 起，
//  落盘值落后时用指数偏移跳过整段已领/失效档位；被拒的探测请求无副作用）
const GAP_PROBE_OFFSETS = [1, 2, 4, 8, 16, 32, 64, 128];

// 跳探成功后向下回扫的最大档数（补领跳探时越过的可领档位）
const GAP_SWEEP_MAX = 8;

// 历史最大已领档位落盘键前缀（localStorage，完整键为 前缀:tokenId，值为 {actId, id}）
// 已领状态是账号维度的：多账号共用同一浏览器，全局单份记录会把 A 账号的已领进度
// 套到 B 账号上，导致 B 的起点被推到可领区间之上而全部漏领（2026-12-13 日志核实）。
// actId 用于判断落盘是否属于当前期——期内可领档位连续（阈值随档位ID递增），
// 有本期已领记录时被拒即"未达标"无需跳探；只有无本期记录（跨期/新账号）才需要跳探
const CUMULATIVE_LAST_KEY_PREFIX = "xyzw_fengyi_cumulative_last_v2";

// 「一键完成」单账号每日抽奖上限（按北京时间日期统计，只统计一键完成发出的抽数）
const LOTTERY_DAILY_LIMIT = 10;
// 每日抽数记录键前缀（localStorage，键为 前缀:tokenId，值为 {date, count}）
const LOTTERY_DAILY_KEY_PREFIX = "xyzw_fengyi_lottery_daily_v1";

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

  /** 签到记录缓存：tokenId -> activityId -> record（键为第几天，值为签到时间戳） */
  const signRecordCache = new Map();

  const getSignRecordCache = (tokenId) => {
    if (!signRecordCache.has(tokenId)) {
      signRecordCache.set(tokenId, new Map());
    }
    return signRecordCache.get(tokenId);
  };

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
    const tokenCache = getSignRecordCache(tokenId);
    if (tokenCache.has(signActivityId)) {
      return { record: tokenCache.get(signActivityId), source: "本次流程缓存" };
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
        tokenCache.set(signActivityId, record);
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
      getSignRecordCache(tokenId).set(signActivityId, record);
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

  /** 北京时间日期键 YYYY-MM-DD（每日抽数按此日期归零） */
  const beijingDateKey = () =>
    new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);

  /**
   * 读取该账号当日「一键完成」已抽次数。
   * 记录写在 localStorage（键含 tokenId 与日期），同一天多次点击一键完成、
   * 甚至刷新页面后仍然累计；日期变化自动归零。单独点「抽奖」不读也不写这份记录。
   */
  const readDailyDraw = (tokenId) => {
    try {
      const raw = localStorage.getItem(
        `${LOTTERY_DAILY_KEY_PREFIX}:${tokenId}`,
      );
      const rec = raw ? JSON.parse(raw) : null;
      if (rec?.date === beijingDateKey() && Number.isFinite(Number(rec.count))) {
        return Math.max(0, Number(rec.count));
      }
    } catch {
      /* 记录损坏按 0 处理 */
    }
    return 0;
  };

  /** 累加该账号当日已抽次数并落盘，返回累计值 */
  const addDailyDraw = (tokenId, count) => {
    const total = readDailyDraw(tokenId) + count;
    try {
      localStorage.setItem(
        `${LOTTERY_DAILY_KEY_PREFIX}:${tokenId}`,
        JSON.stringify({ date: beijingDateKey(), count: total }),
      );
    } catch {
      /* 写入失败不影响抽奖 */
    }
    return total;
  };

  // 本次批量流程内已领取的抽奖达标档位：tokenId -> Set<number>
  // 注意：领取响应里的 cumulativeClaimedMap 只包含当次领取的那一个 id，必须自行合并
  const claimedCumulativeCache = new Map();

  /** 读取该账号落盘的历史最大已领档位（兼容旧版纯数字格式，actId 未知时为 0） */
  const readLastCumulative = (tokenId) => {
    try {
      const raw = localStorage.getItem(
        `${CUMULATIVE_LAST_KEY_PREFIX}:${tokenId}`,
      );
      if (raw) {
        try {
          const obj = JSON.parse(raw);
          if (obj && typeof obj === "object") {
            return { actId: Number(obj.actId) || 0, id: Number(obj.id) || 0 };
          }
        } catch {
          /* 旧格式：纯数字 */
        }
        const n = Number(raw);
        if (Number.isInteger(n) && n > 0) return { actId: 0, id: n };
      }
    } catch {
      /* 读取失败按无记录处理 */
    }
    return { actId: 0, id: 0 };
  };

  /** 落盘该账号历史最大已领档位及所属期号（只增不减） */
  const saveLastCumulative = (tokenId, actId, id) => {
    if (readLastCumulative(tokenId).id >= id) return;
    try {
      localStorage.setItem(
        `${CUMULATIVE_LAST_KEY_PREFIX}:${tokenId}`,
        JSON.stringify({ actId, id }),
      );
    } catch {
      /* 写入失败不影响领取 */
    }
  };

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
   * 接口没有“档位列表/下一档位”字段（抓包核实）：
   *  - activity_getlotteryinfo.lotteryInfo.cumulativeClaimedMap 返回已领集合，
   *    但可能不含全部已领、或未随刚完成的抽奖刷新；本期（2026-12）实测无任何已领时
   *    甚至完全不返回该字段；
   *  - activity_claimlotterycumulativeresp.lotteryInfo.cumulativeClaimedMap 只含当次领取的那一档，需合并。
   * 档位ID跨期连续递增（上期 68 起、本期 135 起），起点取「本次流程已领最大值、
   * 本账号落盘历史最大值」的更大者 +1，都没有时回退 CUMULATIVE_START_ID。
   * 同时判断落盘记录是否属于当前期（samePeriod）：
   *  - getlotteryinfo 返回过已领集合，或落盘期号与当前期一致 → 本期确有已领记录，
   *    期内可领档位连续，起点被拒即"未达标"，无需跳探；
   *  - 无任何本期已领记录（新账号/跨期/getlotteryinfo 不返回已领集合，2026-12-13
   *    日志核实：未领过时该字段完全缺失）→ 起点不可信，置 samePeriod=false 启用跳探。
   */
  const resolveCumulativeStart = async (tokenId, tokenName, actId) => {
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
    const { actId: persistedActId, id: persistedId } = readLastCumulative(tokenId);
    // 起点取「本次流程已领最大值、本账号落盘历史最大值」的更大者 +1；都没有时回退本期起始档
    const baseCandidates = [...ids, persistedId].filter((n) => n > 0);
    const startId =
      baseCandidates.length > 0
        ? Math.max(...baseCandidates) + 1
        : CUMULATIVE_START_ID;
    // 是否确有"本期已领"证据（决定被拒后是停止还是跳探）：
    //  - getlotteryinfo 返回过已领集合 → 服务端本期数据，期内连续；
    //  - 本账号落盘期号与当前期号一致；
    //  - 旧版纯数字落盘（期号未知）但档位 ≥ 本期起始档 → 视为本期记录。
    // 无任何证据时（新账号/跨期/字段缺失）视为无已领，起点不可信，启用跳探。
    const samePeriod =
      ids.length > 0 ||
      persistedActId === actId ||
      (persistedActId === 0 && persistedId >= CUMULATIVE_START_ID);
    let source;
    if (baseCandidates.length === 0) {
      source = `无任何已领记录，从本期起始档${queryFailed ? `（${queryFailed}）` : ""}`;
    } else if (ids.length === 0) {
      source = `本账号历史落盘（上次已领 ${persistedId}，期号 ${persistedActId || "未知"}）`;
    } else if (queryFailed) {
      source = `本次流程合并（getlotteryinfo: ${queryFailed}）`;
    } else {
      source = "getlotteryinfo + 本次流程合并";
    }
    log(
      `${tokenName} 档位推导: 起点 ${startId}（来源 ${source}，本次已领 ${ids.join(",") || "无"}，落盘上次 ${persistedId || "无"}，lotteryNum=${lotteryNum ?? "?"}；接口无档位列表，逐档向上领取，最多领 ${CUMULATIVE_CLAIM_LIMIT} 档${samePeriod ? "，同期被拒即未达标" : "，被拒时自动跳探"}）`,
      baseCandidates.length > 0 ? "info" : "warning",
    );
    return { startId, samePeriod };
  };

  /**
   * 从推导起点逐档向上领取：成功一档就继续下一档。
   * 期内可领档位连续（阈值随档位ID递增），确有本期已领记录时被拒即"未达标"，直接停止；
   * 当起点无本期已领证据（samePeriod=false：新账号、跨期空洞、getlotteryinfo 缺失
   * 已领字段）且本次尚无成功领取时，按 GAP_PROBE_OFFSETS 指数偏移向上跳探，找到可领
   * 档位后继续逐档领取，并在收尾时向下回扫，补领被跳过的可领档位。
   * 最多领取 CUMULATIVE_CLAIM_LIMIT 档，避免异常情况下无限请求。
   */
  const runCumulativeClaim = async (tokenId, tokenName, actId) => {
    const { startId, samePeriod } = await resolveCumulativeStart(
      tokenId,
      tokenName,
      actId,
    );
    const set = claimedCumulativeCache.get(tokenId);
    const tried = [];
    let claimed = 0;
    let firstClaimedId = 0;
    let gapProbeIdx = -1;
    let stopReason = `已连续领取 ${CUMULATIVE_CLAIM_LIMIT} 档，达到单次上限`;

    let cursor = startId;
    while (claimed < CUMULATIVE_CLAIM_LIMIT) {
      if (shouldStop.value) {
        stopReason = "批量任务被停止";
        break;
      }
      await delay(commandDelay);
      if (set?.has(cursor)) {
        tried.push(`${cursor} 已领`);
        stopReason = `档位${cursor}已在已领集合中`;
        break;
      }
      try {
        const reward = await claimOneCumulative(tokenId, cursor);
        if (reward.length === 0) {
          tried.push(`${cursor} 无奖励`);
          log(
            `${tokenName} 抽奖达标 ${cursor} 档: 无奖励返回（档位已领完/当前不可领），停止`,
            "info",
          );
          stopReason = `档位${cursor}无奖励返回（已领完或当前不可领）`;
          break;
        }
        tried.push(`${cursor} 成功:${formatReward(reward)}`);
        log(
          `${tokenName} 抽奖达标 ${cursor} 档: 领取成功 ${formatReward(reward)}，继续下一档`,
          "success",
        );
        claimed++;
        if (firstClaimedId === 0) firstClaimedId = cursor;
        saveLastCumulative(tokenId, actId, cursor);
        cursor++;
      } catch (error) {
        const msg = error?.message || "未知错误";
        tried.push(`${cursor} 失败:${msg}`);
        // 服务器业务错误（带错误码）→ 档位已领完/当前不可领；其它 → 请求异常
        const businessReject = /服务器错误/.test(msg);
        if (
          businessReject &&
          !samePeriod &&
          firstClaimedId === 0 &&
          gapProbeIdx < GAP_PROBE_OFFSETS.length - 1
        ) {
          gapProbeIdx++;
          const next = startId + GAP_PROBE_OFFSETS[gapProbeIdx];
          log(
            `${tokenName} 抽奖达标 ${cursor} 档: 被拒（${msg}），跳探档位${next}`,
            "info",
          );
          cursor = next;
          continue;
        }
        if (businessReject) {
          log(
            samePeriod
              ? `${tokenName} 抽奖达标 ${cursor} 档: 不可领取（${msg}：未达标或已领完），停止`
              : `${tokenName} 抽奖达标 ${cursor} 档: 被拒（${msg}：档位已领完/当前不可领），停止`,
            "info",
          );
          stopReason = samePeriod
            ? `档位${cursor}不可领取（未达标：累计抽奖次数不足，或已领完）`
            : `档位${cursor}被拒（已领完或当前不可领）`;
        } else {
          log(
            `${tokenName} 抽奖达标 ${cursor} 档: 请求异常（${msg}），停止`,
            "error",
          );
          stopReason = `档位${cursor}请求异常: ${msg}`;
        }
        break;
      }
    }

    // 跨期跳探成功后：向下回扫，补领跳探时越过的可领档位
    if (gapProbeIdx >= 0 && firstClaimedId > 0) {
      let sweepId = firstClaimedId - 1;
      let swept = 0;
      while (sweepId > startId && swept < GAP_SWEEP_MAX && !shouldStop.value) {
        try {
          const reward = await claimOneCumulative(tokenId, sweepId);
          if (reward.length === 0) break;
          tried.push(`${sweepId} 回扫成功:${formatReward(reward)}`);
          log(
            `${tokenName} 抽奖达标 ${sweepId} 档（回扫）: 领取成功 ${formatReward(reward)}`,
            "success",
          );
          claimed++;
          saveLastCumulative(tokenId, actId, sweepId);
          sweepId--;
          swept++;
          await delay(commandDelay);
        } catch {
          // 回扫遇到不可领档位即结束（可领档位通常连续）
          break;
        }
      }
    }

    log(
      `${tokenName} 抽奖达标: 起点 ${startId}，共领 ${claimed} 档（${tried.join("，") || "无可领取档位"}）；停止原因: ${stopReason}`,
      claimed > 0 ? "success" : "info",
    );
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
   * @param {boolean} enforceDailyLimit 只有一键完成传 true：按当日已抽数裁剪并累计当日额度；
   *   单独点「抽奖」传 false（默认），完全不检查/不消耗当日额度，只按券数决定实际次数。
   *  - 券 >= 计划次数时按 times:10 发一次，否则循环 times:1；
   *  - 券 = 0 → 只记日志不发请求；
   *  - 券数读取失败 → 直接按所选次数请求，失败时日志显示服务端真实错误。
   */
  const doLottery = async (token, tokenId, times, enforceDailyLimit = false) => {
    const used = enforceDailyLimit ? readDailyDraw(tokenId) : 0;
    const remainingToday = enforceDailyLimit
      ? LOTTERY_DAILY_LIMIT - used
      : Number.POSITIVE_INFINITY;
    if (enforceDailyLimit && remainingToday <= 0) {
      log(
        `${token.name} 当日已抽 ${used}/${LOTTERY_DAILY_LIMIT} 抽，达到一键完成每日上限，跳过本次抽奖`,
        "warning",
      );
      return 0;
    }

    let plan = times === 10 ? 10 : 1;
    let useTenDraw = plan === 10;
    const reasons = [];

    if (plan === 10) {
      const tickets = await readLotteryTicketCount(tokenId);
      if (tickets === null) {
        log(
          `${token.name} 抽奖券数量读取失败（role_getroleinfo.items[${LOTTERY_TICKET_ITEM_ID}]），按所选次数请求，实际结果以服务端返回为准`,
          "warning",
        );
      } else if (tickets <= 0) {
        log(
          `${token.name} 抽奖券不足（当前 ${tickets} 张），跳过抽奖${enforceDailyLimit ? `（当日已抽 ${used}/${LOTTERY_DAILY_LIMIT}）` : ""}`,
          "warning",
        );
        return 0;
      } else if (tickets < 10) {
        plan = tickets;
        reasons.push(`抽奖券仅 ${tickets} 张`);
      }
    }

    if (enforceDailyLimit && plan > remainingToday) {
      plan = remainingToday;
      reasons.push(
        `当日已抽 ${used}/${LOTTERY_DAILY_LIMIT}，仅剩 ${remainingToday} 抽`,
      );
    }
    if (plan < 10) useTenDraw = false;
    if (plan <= 0) {
      log(
        `${token.name} 当日已抽 ${used}/${LOTTERY_DAILY_LIMIT} 抽，无可抽次数，跳过`,
        "warning",
      );
      return 0;
    }

    log(
      `${token.name} ${enforceDailyLimit ? `当日已抽 ${used}/${LOTTERY_DAILY_LIMIT} 抽，` : ""}本次计划 ${plan} 抽${reasons.length ? `（${reasons.join("；")}）` : ""}`,
      "info",
    );

    if (useTenDraw) {
      const res = await sendLottery(tokenId, 10);
      if (res.reward.length === 0) {
        log(
          `${token.name} 十连抽未返回奖励（抽奖券不足或服务端拒绝）${enforceDailyLimit ? `，当日累计 ${used}/${LOTTERY_DAILY_LIMIT}` : ""}`,
          "warning",
        );
        return 0;
      }
      const total = enforceDailyLimit ? addDailyDraw(tokenId, 10) : 0;
      log(
        `${token.name} 十连抽: ${formatReward(res.reward)} (累计${res.lotteryNum ?? "?"}次)，本次执行 10 抽${enforceDailyLimit ? `，当日累计 ${total}/${LOTTERY_DAILY_LIMIT}` : ""}`,
        "success",
      );
      return 10;
    }

    let done = 0;
    for (let i = 1; i <= plan; i++) {
      if (shouldStop.value) break;
      try {
        const res = await sendLottery(tokenId, 1);
        done++;
        const total = enforceDailyLimit ? addDailyDraw(tokenId, 1) : 0;
        const dailyText = enforceDailyLimit
          ? `，当日累计 ${total}/${LOTTERY_DAILY_LIMIT}`
          : "";
        if (res.reward.length === 0) {
          log(
            `${token.name} 单抽第${i}/${plan}次未返回奖励（抽奖券不足或服务端拒绝）${dailyText}`,
            "warning",
          );
        } else {
          log(
            `${token.name} 单抽第${i}/${plan}次: ${formatReward(res.reward)} (累计${res.lotteryNum ?? "?"}次)${dailyText}`,
            "success",
          );
        }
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
      `${token.name} 抽奖完成: 本次计划 ${plan} 抽，实际执行 ${done} 抽${enforceDailyLimit ? `，当日累计 ${readDailyDraw(tokenId)}/${LOTTERY_DAILY_LIMIT}` : ""}`,
      done > 0 ? "success" : "warning",
    );
    return done;
  };

  /** 抽奖次数达标：档位自动推导，返回本次领取档数 */
  const doLotteryCumulative = async (actId, token, tokenId) => {
    const claimed = await runCumulativeClaim(tokenId, token.name, actId);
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

  /** 抽奖（1 抽 / 10 抽，十连券不足时降级为单抽循环）；单独点击不受一键完成的每日 10 抽上限影响 */
  const batchFengyiLottery = async (times = 10) =>
    runBatch(
      times === 10 ? "凤仪江东抽奖(10抽)" : "凤仪江东抽奖(1抽)",
      (_resolved, token, tokenId) => doLottery(token, tokenId, times, false),
    );

  /** 抽奖次数达标奖励领取（档位自动推导） */
  const batchFengyiLotteryCumulative = async () =>
    runBatch("凤仪江东抽奖达标", ({ actId }, token, tokenId) =>
      doLotteryCumulative(actId, token, tokenId),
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
        { name: "10连抽", run: () => doLottery(token, tokenId, 10, true) },
        { name: "每日任务", run: () => doDailyTasks(actId, token, tokenId) },
        { name: "本期任务", run: () => doPeriodTasks(actId, token, tokenId) },
        { name: "战令通行证", run: () => doPassRewards(actId, token, tokenId) },
        { name: "抽奖达标", run: () => doLotteryCumulative(actId, token, tokenId) },
        { name: "10连抽(第二轮)", run: () => doLottery(token, tokenId, 10, true) },
        { name: "每日任务(第二轮)", run: () => doDailyTasks(actId, token, tokenId) },
        { name: "本期任务(第二轮)", run: () => doPeriodTasks(actId, token, tokenId) },
        { name: "战令通行证(第二轮)", run: () => doPassRewards(actId, token, tokenId) },
        { name: "抽奖达标(第二轮)", run: () => doLotteryCumulative(actId, token, tokenId) },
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
