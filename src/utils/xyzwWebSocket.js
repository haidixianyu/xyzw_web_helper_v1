/**
 * XYZW WebSocket 客户端
 * 基于 readable-xyzw-ws.js 重构，适配本项目架构
 */

import { $CacheManager } from "@/stores/cache";
import { bonProtocol, g_utils } from "./bonProtocol.js";
import { wsLogger, gameLogger } from "./logger.js";
import {
  workerSetTimeout,
  workerSetInterval,
  workerClearTimeout,
  workerClearInterval,
} from "./workerTimer.js";

/**
 * 错误码映射表
 * 用于将服务器返回的错误码转换为可读的错误描述
 */
const errorCodeMap = {
  700010: "任务未达成完成条件",
  1400010: "没有购买该月卡,不能领取每日奖励",
  12000116: "今日已领取免费奖励",
  3300060: "扫荡条件不满足",
  1300050: "请修改您的采购次数",
  200020: "出了点小问题，请尝试重启游戏解决～",
  200160: "模块未开启",
  7500140: "请先输入密码",
  7500100: "密码输入错误",
  7500120: "密码输入错误次数已达上限",
  200400: "操作太快，请稍后再试",
  200760: "您当前看到的界面已发生变化，请重新登录",
  2300190: "今天已经签到过了",
  2300370: "俱乐部商品购买数量超出上限",
  400000: "物品不存在",
  1500020: "能量不足",
  2300070: "未加入俱乐部",
  3500020: "没有可领取的奖励",
  12000050: "今日发车次数已达上限",
  12000060: "不在发车时间内",
  400190: "没有可领取的签到奖励",
  1000020: "今天已经领取过奖励了",
  3300050: "购买数量超出限制",
  700020: "已经领取过这个任务",
  12400000: "挂机奖励领取过于频繁",
  2300250: "俱乐部BOSS今日攻打次数已用完",
  400010: "物品数量不足",
  7900023: "已达到使用次数上限",
  12300040: "没有空格子了",
  12300080: "未达到解锁条件",
  200330: "无效的ID",
  1500040: "上座塔的奖励未领取",
  1500010: "已经全部通关",
  4800080: "不在规定时间内或未到报名阶段",
  4800040: "俱乐部没有报名",
  2100010: "活动未开放",
  11800010: "怪异寻宝暂无可领取的奖励（未达新档位或已领完）",
  11700040: "抽奖达标档位当前不可领取（累计抽奖次数未达标或已领完）",
  2300080: "本轮已助威过，不可重复助威",
};

// 事件节流定义表，根据实际需要调整命令和节流时间
const CmdDebounceMap = {
  role_getroleinfo: 1000,
  system_claimhangupreward: 1000,
  system_getdatabundlever: 1000,
};

/** 为日志生成安全的 body 预览，避免控制台再次解析原始对象 */
const formatBodyForLog = (body) => {
  if (!body) return "";

  if (body instanceof Uint8Array) {
    return `[BON:${body.length}b]`;
  }

  if (Array.isArray(body)) {
    return `[Array:${body.length}]`;
  }

  if (typeof body === "object") {
    const isNumericObject = Object.keys(body).every(
      (key) => !Number.isNaN(parseInt(key)),
    );
    if (isNumericObject) {
      return `[BON:Object:${Object.keys(body).length}]`;
    }
    try {
      return JSON.stringify(body);
    } catch {
      return "[Object]";
    }
  }

  return String(body);
};

/**
 * 命令注册器：保存每个 cmd 的默认体，发送时与 params 合并
 */
export class CommandRegistry {
  constructor(encoder, enc) {
    this.encoder = encoder;
    this.enc = enc;
    this.commands = new Map();
  }

  /** 注册命令 */
  register(cmd, defaultBody = {}, options = {}) {
    const { rawBody = false } = options;
    this.commands.set(cmd, (ack = 0, seq = 0, params = {}) => ({
      cmd,
      ack,
      seq,
      time: Date.now(),
      body: rawBody
        ? params
        : this.encoder?.bon?.encode
          ? this.encoder.bon.encode({ ...defaultBody, ...params })
          : { ...defaultBody, ...params },
    }));
    return this;
  }

  /** 特例：系统心跳的 ack 用的是 "_sys/ack" */
  registerHeartbeat() {
    this.commands.set("heart_beat", (ack, seq) => ({
      cmd: "_sys/ack",
      ack,
      seq,
      time: Date.now(),
      body: {},
    }));
    return this;
  }

  /** 生成最终可发送的二进制 */
  encodePacket(raw) {
    if (this.encoder?.encode && this.enc) {
      // 使用加密编码
      return this.encoder.encode(raw, this.enc);
    } else {
      // 降级到JSON字符串
      return JSON.stringify(raw);
    }
  }

  /** 构造报文 */
  build(cmd, ack, seq, params) {
    const fn = this.commands.get(cmd);
    if (!fn) throw new Error(`Unknown cmd: ${cmd}`);
    return fn(ack, seq, params);
  }
}

/**
 * 官方 h5web 客户端版本号（role_getroleinfo 登录身份用，动态跟随官方）
 *
 * 依据(2026-10-05 抓包 log6.txt): 官方 h5web 客户端 WS 登录帧为
 *   {"platform":"hortor","platformExt":"h5web","inviteUid":0,"clientVersion":"1.90.3-h5web","scene":""}
 * 旧默认值 clientVersion:"2.34.1-...-wx" + platformExt:"mix" 是官方客户端不可能产生的
 * wx 老版本组合，触发服务端「检测到您使用的客户端数据异常，请使用官方最新客户端」，
 * 盐场/蟠桃等核验严格的玩法直接被拦截。
 *
 * official-version-sync.js（游戏 iframe 内，public/game/）每次启动会把最新官方版本写入
 * 同源 localStorage["xyzw_official_version_v1"]，此处每次发包时读取跟随官方；
 * 从未打开过游戏页（无记录）时回退到抓包基准值。
 */
function officialClientVersion() {
  try {
    const rec = JSON.parse(
      localStorage.getItem("xyzw_official_version_v1") || "null",
    );
    if (rec && rec.version) return rec.version;
  } catch {
    /* 解析失败回退基准值 */
  }
  return "1.90.3-h5web";
}

/** 预注册游戏命令 */
export function registerDefaultCommands(reg) {
  const registry = reg
    .registerHeartbeat()
    // 角色/系统
    .register("role_getroleinfo", {
      // 登录身份必须与官方 h5web 客户端一致（见 officialClientVersion 注释）。
      // clientVersion 用 getter：CommandRegistry 展开默认体时每次发包都会求值，
      // 官方 bump 版本后自动跟随，无需改代码。
      get clientVersion() {
        return officialClientVersion();
      },
      inviteUid: 0,
      platform: "hortor",
      platformExt: "h5web",
      scene: "",
    })
    .register("system_getdatabundlever", { isAudit: false })
    .register("system_buygold", { buyNum: 1 })
    .register("system_claimhangupreward")
    .register("system_hangupupgrade", { upgradeNum: 1 })
    .register("system_signinreward")
    .register("system_mysharecallback", { isSkipShareCard: true, type: 2 })
    .register("system_custom", { key: "", value: 0 })
    // CDK 兑换码（2026-10-17 抓包：{key, platformType:"h5web"}，响应 syncrewardresp）
    .register("system_claimcdkreward", { key: "", platformType: "h5web" })

    // 任务相关
    .register("task_claimdailypoint", { taskId: 1 })
    .register("task_claimdailyreward", { rewardId: 0 })
    .register("task_claimweekreward", { rewardId: 0 })

    // 好友/招募
    .register("friend_batch", { friendId: 0 })
    .register("hero_recruit", {
      byClub: false,
      recruitNumber: 1,
      recruitType: 3,
    })
    .register("item_openbox", { itemId: 2001, number: 10 })
    .register("item_batchclaimboxpointreward")
    .register("item_openpack")
    .register("item_consume")
    .register("rank_getserverrank")

    // 竞技场
    .register("arena_startarea")
    .register("fight_startlevel") // 获取 battleVersion
    .register("fight_calcleveltime") // 计算主线关卡战斗时长
    .register("fight_level", {}, { rawBody: true }) // 结算主线关卡
    .register("arena_getareatarget", { refresh: false })
    .register("arena_getarearank")

    // 商店
    .register("store_goodslist", { storeId: 1 })
    .register("store_buy", { goodsId: 1 })
    .register("store_purchase", { goodsId: 1 })
    .register("store_refresh", { storeId: 1 })
    .register("store_getpurchase")
    .register("store_setpurchase", {
      purchaseCnt: 1,
      purchaseItemList: [],
    })
    .register("store_getpurchasehistory")

    // 军团
    .register("legion_getinfo")
    .register("legion_signin")
    .register("legion_getwarrank")
    .register("legionwar_getdetails")
    .register("legion_storebuygoods")
    .register("legion_kickout")
    .register("legion_applylist")
    .register("legion_approveapply")
    .register("legion_refuseapply")
    .register("legion_agree")
    .register("legion_ignore")
    .register("legion_research")
    .register("legion_resetresearch")

    .register("legion_getinfobyid")
    .register("legion_getarearank")
    .register("saltroad_getsaltroadwartotalrank")
    .register("legionwar_getgoldmonthwarrank")
    .register("legion_getopponent")
    .register("club_attack")
    .register("club_attackmonster")
    .register("club_taskclaim")
    .register("legion_getbattlefield")
    .register("legion_claimpayloadtask")
    .register("legion_claimpayloadtaskprogress")
    .register("saltroad_getwartype")
    .register("saltroad_getsaltroadwargrouprank")
    .register("league_getbattlefield")
    .register("legion_signup") // 盐场报名
    // 营地挑战 / 俱乐部战
    .register("club_getinfo")
    .register("club_gettargetteam", { targetId: 0 })
    .register("club_getattackrecord")
    .register("club_getdefenserecord", { targetId: 0, targetIsMirror: false })
    .register("club_getgrouprank")
    .register("club_getrolerank")

    // 邮件
    .register("mail_getlist", { category: [0, 4, 5], lastId: 0, size: 60 })
    .register("mail_claimallattachment", { category: 0 })
    .register("mail_getmtlinfo")
    .register("mail_getmtlshortinfo")

    // 学习问答
    .register("study_startgame")
    .register("study_answer")
    .register("study_claimreward", { rewardId: 1 })

    // 战斗相关
    .register("fight_starttower")
    .register("fight_startboss")
    .register("fight_startlegionboss")
    .register("fight_startdungeon")
    .register("fight_startpvp")

    // 怪异咸将塔
    .register("evotower_getinfo")
    .register("evotower_fight")
    .register("evotower_getlegionjoinmembers")
    .register("evotower_readyfight")
    .register("evotower_claimreward")
    .register("mergebox_getinfo")
    .register("mergebox_claimfreeenergy")
    .register("mergebox_openbox")
    .register("mergebox_automergeitem", { actType: 1 })
    .register("mergebox_mergeitem", { actType: 1 })
    .register("mergebox_claimcostprogress", { actType: 1 })
    .register("mergebox_claimmergeprogress", { actType: 1 })
    .register("evotower_claimtask", { taskId: 1 })
    // 怪异塔一键领取: 俱乐部特权 / 俱乐部任务奖励
    .register("evotower_claimlegionprivilege")
    .register("evotower_claimlegiontask", { taskId: 1 })
    // 怪异塔助力(分享码互助): 分享信息/我的分享码/接受他人分享码/领取助力任务奖励
    .register("evotower_getshareinfo")
    .register("evotower_getsharecode")
    .register("evotower_acceptsharebycode")
    .register("evotower_claimsharetaskreward", { taskId: 1 })

    // 瓶子机器人
    .register("bottlehelper_claim")
    .register("bottlehelper_start", { bottleType: -1 })
    .register("bottlehelper_stop", { bottleType: -1 })

    // 军团匹配/营地挑战和签到
    .register("legionmatch_rolesignup")
    .register("legionmatch_signup")
    .register("legionmatch_getrank")
    .register("legionmatch_getbattlerecord")
    .register("legion_signin")

    // 钓鱼
    .register("artifact_lottery", { lotteryNumber: 1, newFree: true, type: 1 })
    .register("artifact_exchange")

    // 灯神相关
    .register("genie_sweep", { genieId: 1 })
    .register("genie_buysweep")

    // 礼包相关
    .register("discount_claimreward", { discountId: 1 })
    .register("collection_claimfreereward")
    .register("card_claimreward", { cardId: 1 })

    // 爬塔相关
    .register("tower_getinfo")
    .register("tower_claimreward")

    // 队伍相关
    .register("presetteam_getinfo")
    .register("presetteam_getinfo")
    .register("presetteam_setteam")
    .register("presetteam_saveteam", { teamId: 1 })
    .register("role_gettargetteam")
    .register("hero_exchange")
    .register("hero_gointobattle")
    .register("hero_gobackbattle")
    .register("artifact_load")
    .register("artifact_unload")
    .register("artifact_upgradestar", { heroId: -1, itemId: 0 })
    .register("lordweapon_changedefaultweapon")
    .register("pet_load") // 宠物装配/卸下 {slotUId:{slot,uId}} (2026-12-20 一键下将/上将新增)
    .register("pearl_replaceskill")
    .register("pearl_exchangeskill")
    .register("pearl_unloadskill")

    // 武将升级相关
    .register("hero_heroupgradelevel") //武将升级
    .register("hero_heroupgradeorder") //武将进阶
    .register("hero_rebirth") //武将重新birth

    // 升星相关
    .register("hero_heroupgradestar")
    .register("book_upgrade")
    .register("book_claimpointreward")

    // 排名相关
    .register("rank_getroleinfo")

    // 梦魇相关
    .register("nightmare_getroleinfo")
    .register("nightmare_claimturnrewardtimes")
    .register("nightmare_claimbook")
    .register("nightmare_claimweekreward")
    .register("nightmare_clickturntable")
    .register("nightmare_setfighter")
    .register("nightmare_fight")
    .register("nightmare_dismiss")
    // 十殿符咒购买 (nightmare_buycharmresp, params: {charmId, buyNum})
    .register("nightmare_buycharm")
    .register("dungeon_selecthero")
    .register("bosstower_gethelprank")
    .register("dungeon_buymerchant")
    // 活动/任务
    .register("activity_get")
    .register("activity_recyclewarorderrewardclaim")
    // 玄武赐福活动
    .register("activity_warorderget")
    .register("activity_warordertaskclaim")
    .register("activity_warorderrewardclaim")
    .register("activity_getlotteryinfo")
    .register("activity_lottery")
    .register("activity_claimlotterycumulative")
    .register("activity_claimsignreward")
    .register("activity_claimtaskreward")
    .register("activity_commonbuygoods")
    // 周年活动
    .register("celebrate_sign") // 周年祝福(签到)，响应 celebrate_getcelebrateinforesp
    .register("celebrate_getcelebrateinfo") // 拉取周年信息，响应 celebrate_getcelebrateinforesp
    .register("celebrate_claimpersonal", { idList: [] }) // 领取个人奖励(可含签到/分享档位)
    .register("celebrate_claimfullserver", { idList: [] }) // 领取全服签到奖励(逐档领取)
    .register("celebrate_share", { id: 0 }) // 分享领取，响应 celebrate_claimresp
    .register("activity_maydaylottery", { times: 1 }) // 周年抽奖(times: 10 十连 / 1 单抽)
    // 周年放入胶卷/兑换礼物 (activity_photo / activity_claimphotoreward)
    .register("activity_photo")
    .register("activity_claimphotoreward")
    // 活动商店购买/领取（黑市周江湖黑市等，params: {activityId, goodsIndex, buyNum}）
    .register("activity_buystoregoods")
    // 怪异塔「爬塔之路」战令奖励 (battlePassId 固定为 1003)
    .register("activity_battlepassrewardclaim", { battlePassId: 1003 })
    .register("legion_getpayloadtask")
    .register("legion_getpayloadkillrecord")
    .register("legion_getpayloadbf")
    .register("legion_getpayloadrecord")
    // 蟠桃园-战斗操作
    // 注意: 未注册的命令会在 CommandRegistry.build 抛 "Unknown cmd", 被发送队列静默吞掉,
    // 表现为"点了开始蟠桃园监控但游戏内毫无反应", 故战斗流程用到的命令必须全部注册
    .register("payload_enterbf") // 进战场 (Payload_EnterBfResp)
    .register("payload_getteaminfo") // 查询队伍 (Payload_GetTeamInfoResp)
    .register("payload_setbattleteam") // 布阵参赛 (Payload_SetBattleTeamResp)
    .register("payload_startmarch") // 行军 (Payload_StartMarchResp)
    .register("payload_startbattle") // 攻击目标 (Payload_StartBattleResp)
    .register("payload_ping") // 战场心跳保活
    .register("warguess_getrank")
    .register("warguess_startguess")
    .register("warguess_getguesscoinreward")
    .register("legion_payloadsignup") // 蟠桃报名

    // 珍宝阁相关
    .register("collection_claimfreereward")
    .register("collection_goodslist")

    // 扭蛋相关
    .register("gacha_drawreward", { num: 1, isGroup: false })
    
    // 车辆相关
    .register("car_getrolecar")
    .register("car_refresh", { carId: 0 })
    .register("car_claim", { carId: 0 })
    .register("car_send", { carId: 0, helperId: 0, text: "" })
    .register("car_getmemberhelpingcnt")
    .register("car_getmemberrank")
    .register("car_research")
    .register("car_claimpartconsumereward")

    // 功法
    .register("legacy_getinfo")
    .register("legacy_beginhangup")
    .register("legacy_claimhangup")
    .register("legacy_load") // 功法装配/卸下 {uId, load} (2026-12-20 一键下将/上将新增)
    // 功法残卷赠送
    .register("legacy_gift_getlist")
    .register("legacy_gift_send", { recipientId: 0, itemId: 0, quantity: 0 })
    .register("legacy_gift_received")
    // 安全密码验证
    .register("role_commitpassword", { password: "", passwordType: 1 })
    // 功法残卷发送
    .register("legacy_sendgift", { itemCnt: 0, legacyUIds: [], targetId: 0 })

    // 比赛房间（预约）
    .register("pkroom_getfightroominfo")
    .register("pkroom_getfightroomdetail", { roomId: 0 })
    // 预约无独立响应，结果通过 syncresp(role.statistics["pk:appoint:room:id"]) 返回
    .register("pkroom_appoint")

    // 装备淬炼相关
    .register("equipment_confirm", {
      heroId: 0,
      part: 0,
      quenchId: 0,
      quenches: {},
    })
    .register("equipment_quench", {
      heroId: 0,
      part: 0,
      quenchId: 0,
      quenches: {},
      seed: 0,
      skipOrange: false,
    })
    .register("equipment_updatequenchlock", {
      heroId: 0,
      part: 0,
      slot: 0,
      isLocked: false,
    })

    // 个人功德星数（nmext_getinforesp → roleNMExt.starBossCompleteMap）
    .register("nmext_getinfo")

    // 咸王宝库
    .register("matchteam_getroleteaminfo")
    .register("matchteam_getteaminfo")
    .register("matchteam_create")
    .register("matchteam_join")
    .register("matchteam_memberprepare")
    .register("matchteam_openteam")
    .register("bosstower_getinfo")
    .register("bosstower_startboss")
    .register("bosstower_startbox")
    .register("discount_getdiscountinfo")

    // 中秋揽月相关
    .register("autumn_useitem")
    .register("autumn_getrolerank")

    // 换皮闯关相关
    .register("towers_getinfo")
    .register("towers_start")
    .register("towers_fight")

    //发送游戏内消息
    .register("system_sendchatmessage")

    // 盐杯竞猜
    .register("saltcup26_getbetinfo")
    .register("saltcup26_placebet", { matchId: "", pick: 0 })

    // 换皮闯关领奖
    .register("activity_startactegame", { actId: 0 })
    .register("activity_takeegamereward", { actId: 0 })

    // 逐鹿盐山竞猜
    .register("apex_getroleinfo")
    .register("apex_getguesslist", { scheduleId: 0, idx: 0 })
    .register("apex_guess", { teamId: "" })
    .register("apex_guessclaim", { scheduleId: 0, teamId: "" })
    .register("apex_getvotelist", { groupId: 1, idx: 0, round: 1 })
    .register("apex_vote", { teamId: "", round: 1, voteCnt: 1 })
    .register("apex_taskclaim", { confId: 0 })
    .register("apex_get64oppomap", { scheduleId: 0, groupId: 0 })

    // 天宫助威（赛季瑞士轮军团对阵助威）
    // 2026-10-12 抓包: saltroad_getoutopponent params {"phase":"261016"}（YYMMDD 期号）
    // 助威结果通过 syncresp(role.statistics["sr:out:cheer:*"]) 返回（无独立应答包，同 pkroom_appoint）
    .register("saltroad_getoutopponent", { phase: "" })
    .register("saltroad_getseasonoutrank")
    .register("saltroad_outcheer", { legionId: 0 })

    // 竞技场信息（盐场分段赛区）
    // 2026-10-12 抓包: myRank 含 rank/score；battlerecord 按 created>=dailySettlementStamp 算当日
    .register("arena_startarea")
    .register("arena_getarearank", { rankType: 0, minRank: 1, maxRank: 1 })
    .register("arena_getbattlerecord");
  registry.commands.set(
    "fight_startareaarena",
    (ack = 0, seq = 0, params = {}) => {
      if (params?.targetId === undefined || params?.targetId === null) {
        throw new Error("fight_startareaarena requires targetId in params");
      }
      // battleVersion 由调用方通过 params 传入
      const payload = { ...params };
      const body = registry.encoder?.bon?.encode
        ? registry.encoder.bon.encode(payload)
        : payload;

      return {
        cmd: "fight_startareaarena",
        ack,
        seq,
        time: Date.now(),
        body,
      };
    },
  );

  registry.commands.set("fight_startpvp", (ack = 0, seq = 0, params = {}) => {
    // battleVersion 由调用方通过 params 传入
    const payload = { ...params };
    const body = registry.encoder?.bon?.encode
      ? registry.encoder.bon.encode(payload)
      : payload;

    return {
      cmd: "fight_startpvp",
      ack,
      seq,
      time: Date.now(),
      body,
    };
  });

  return registry;
}

/**
 * XYZW WebSocket 客户端
 */
export class XyzwWebSocketClient {
  constructor({ url, utils, heartbeatMs = 5000 }) {
    this.url = url;
    this.utils = utils || g_utils;
    this.enc = this.utils?.getEnc ? this.utils.getEnc("auto") : undefined;

    this.socket = null;
    this.ack = 0;
    this.seq = 0;
    this.wireSeq = 0; // 实际发到服务端的连续序号, 只在真正发送时占用
    this.sendQueue = [];
    this.sendQueueTimer = null;
    this.heartbeatTimer = null;
    this.heartbeatStartTimer = null;
    this.reconnectTimer = null;
    this.reconnectResetTimer = null;
    this.dialogResetTimer = null;
    this.heartbeatInterval = heartbeatMs;
    this.sendCache = $CacheManager.getCache(this.url, { timeout: 1000 });

    this.dialogStatus = false;
    this.messageListener = null;
    this.showMsg = false;
    this.connected = false;
    this.isReconnecting = false; // 重连状态标志
    this.intentionalClose = false; // 是否由本端主动关闭(主动关闭不算握手失败)

    this.promises = Object.create(null);
    this.registry = registerDefaultCommands(
      new CommandRegistry(this.utils, this.enc),
    );

    // WebSocket客户端初始化

    // 状态回调
    this.onConnect = null;
    this.onDisconnect = null;
    this.onError = null;
  }

  /** 初始化连接 */
  init() {
    wsLogger.info(`连接: ${this.url.split("?")[0]}`);

    // 清理上一轮尚未执行的延迟重连, 避免重复建连
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
      this.isReconnecting = false;
    }
    if (this.socket) this.disconnect();

    this.intentionalClose = false;
    const socket = new WebSocket(this.url);
    this.socket = socket;
    this.wireSeq = 0;
    this.ack = 0;

    socket.onopen = () => {
      // 旧连接的回调不能影响新连接
      if (this.socket !== socket) return;
      wsLogger.info("连接成功");
      this.connected = true;
      // 启动心跳机制
      this._setupHeartbeat();
      // 启动消息队列处理
      this._processQueueLoop();
      if (this.onConnect) this.onConnect();
    };

    socket.onmessage = (evt) => {
      // 旧连接的回调不能影响新连接
      if (this.socket !== socket) return;
      try {
        let packet;
        if (typeof evt.data === "string") {
          packet = JSON.parse(evt.data);
        } else if (evt.data instanceof ArrayBuffer) {
          // 二进制数据需要自动检测并解码
          packet = this.utils?.parse
            ? this.utils.parse(evt.data, "auto")
            : evt.data;

          // 移除特定命令的控制台直出日志，统一用 wsLogger/gameLogger 控制
        } else if (evt.data instanceof Blob) {
          // 处理Blob数据
          // 收到Blob数据
          evt.data.arrayBuffer().then((buffer) => {
            if (this.socket !== socket) return;
            try {
              packet = this.utils?.parse
                ? this.utils.parse(buffer, "auto")
                : buffer;
              // Blob解析完成

              // 处理消息体解码（ProtoMsg会自动解码）
              if (packet instanceof Object && packet.rawData !== undefined) {
                gameLogger.verbose(
                  "ProtoMsg Blob消息，使用rawData:",
                  packet.rawData,
                );
              } else if (packet.body && this.shouldDecodeBody(packet.body)) {
                try {
                  if (this.utils && this.utils.bon && this.utils.bon.decode) {
                    // 转换body数据为Uint8Array
                    const bodyBytes = this.convertToUint8Array(packet.body);
                    if (bodyBytes) {
                      const decodedBody = this.utils.bon.decode(bodyBytes);
                      gameLogger.debug(
                        "BON Blob解码成功:",
                        packet.cmd,
                        decodedBody,
                      );
                      // 不修改packet.body，而是创建一个新的属性存储解码后的数据
                      packet.decodedBody = decodedBody;
                    }
                  } else {
                    gameLogger.warn("BON解码器不可用 (Blob)");
                  }
                } catch (error) {
                  gameLogger.error(
                    "BON Blob消息体解码失败:",
                    error.message,
                    packet.cmd,
                  );
                }
              }

              // 更新 ack 为服务端最新的 seq（若存在）
              const actualPacket = packet._raw || packet;
              const incomingSeq =
                typeof actualPacket?.seq === "number"
                  ? actualPacket.seq
                  : typeof packet?.seq === "number"
                    ? packet.seq
                    : undefined;
              if (typeof incomingSeq === "number" && incomingSeq >= 0) {
                this.ack = incomingSeq;
              }

              if (this.showMsg) {
                // 收到Blob消息
              }

              // 回调处理
              if (this.messageListener) {
                this.messageListener(packet);
              }

              // Promise 响应处理
              if (this.socket === socket) this._handlePromiseResponse(packet);
            } catch (error) {
              gameLogger.error("Blob解析失败:", error.message);
            }
          });
          return; // 异步处理，直接返回
        } else {
          gameLogger.warn("未知数据类型:", typeof evt.data, evt.data);
          packet = evt.data;
        }

        if (this.showMsg) {
          gameLogger.verbose("收到消息:", packet);
        }

        // 处理消息体解码（ProtoMsg会自动解码）
        if (packet instanceof Object && packet.rawData !== undefined) {
          gameLogger.verbose("ProtoMsg消息，使用rawData:", packet.rawData);
        } else {
          // 处理可能存在_raw包装的情况
          const actualPacket = packet._raw || packet;

          // 更新 ack 为服务端最新的 seq（若存在）
          const incomingSeq =
            typeof actualPacket.seq === "number"
              ? actualPacket.seq
              : typeof packet.seq === "number"
                ? packet.seq
                : undefined;
          if (typeof incomingSeq === "number" && incomingSeq >= 0) {
            this.ack = incomingSeq;
          }

          if (actualPacket.body && this.shouldDecodeBody(actualPacket.body)) {
            try {
              if (this.utils && this.utils.bon && this.utils.bon.decode) {
                // 转换body数据为Uint8Array
                const bodyBytes = this.convertToUint8Array(actualPacket.body);
                if (bodyBytes) {
                  const decodedBody = this.utils.bon.decode(bodyBytes);
                  gameLogger.debug(
                    "BON解码成功:",
                    actualPacket.cmd || packet.cmd,
                    decodedBody,
                  );
                  // 将解码后的数据存储到原始packet中
                  packet.decodedBody = decodedBody;
                  // 如果有_raw结构，也存储到_raw中
                  if (packet._raw) {
                    packet._raw.decodedBody = decodedBody;
                  }
                }
              } else {
                gameLogger.warn("BON解码器不可用");
              }
            } catch (error) {
              gameLogger.error(
                "BON消息体解码失败:",
                error.message,
                actualPacket.cmd || packet.cmd,
              );
            }
          }
        }

        // 回调处理
        if (this.messageListener) {
          this.messageListener(packet);
        }

        // Promise 响应处理
        if (this.socket === socket) this._handlePromiseResponse(packet);
      } catch (error) {
        gameLogger.error("消息处理失败:", error.message);
      }
    };

    socket.onclose = (evt) => {
      if (this.socket !== socket) return;
      this.socket = null;
      wsLogger.info(`WebSocket 连接关闭: ${evt.code} ${evt.reason || ""}`);
      wsLogger.debug("关闭详情:", {
        code: evt.code,
        reason: evt.reason || "未提供原因",
        wasClean: evt.wasClean,
        timestamp: new Date().toISOString(),
      });
      this.connected = false;
      this._clearTimers();
      if (this.sendCache) {
        $CacheManager.delCache(this.url);
      }
      // 主动关闭(closeWebSocketConnection/disconnect)会导致 1006 且 connectedAt 为空，
      // 会被上层误判为握手失败并触发"刷新Token+自动重连"，与批量重连逻辑抢占连接锁。
      // 这里仍上报状态，但附带 intentional 标记，由上层决定是否跳过自动重连。
      if (this.onDisconnect) {
        this.onDisconnect(evt, { intentional: this.intentionalClose });
      }
    };

    socket.onerror = (error) => {
      if (this.socket !== socket) return;
      wsLogger.error("WebSocket 错误:", error);
      this.connected = false;
      this._clearTimers();
      if (this.onError) this.onError(error);
    };
  }

  /** 注册消息回调 */
  setMessageListener(fn) {
    this.messageListener = fn;
  }

  /** 控制台消息开关 */
  setShowMsg(val) {
    this.showMsg = !!val;
  }

  /** 判断是否需要解码body */
  shouldDecodeBody(body) {
    if (!body) return false;

    // Uint8Array或Array格式
    if (body instanceof Uint8Array || Array.isArray(body)) {
      return true;
    }

    // 对象格式的数字数组（从图片中看到的格式）
    if (typeof body === "object" && body.constructor === Object) {
      // 检查是否是数字键的对象（例如 {"0": 8, "1": 2, ...}）
      const keys = Object.keys(body);
      return keys.length > 0 && keys.every((key) => !isNaN(parseInt(key)));
    }

    return false;
  }

  /** 转换body为Uint8Array */
  convertToUint8Array(body) {
    if (!body) return null;

    if (body instanceof Uint8Array) {
      return body;
    }

    if (Array.isArray(body)) {
      return new Uint8Array(body);
    }

    // 对象格式的数字数组转换为Uint8Array
    if (typeof body === "object" && body.constructor === Object) {
      const keys = Object.keys(body)
        .map((k) => parseInt(k))
        .sort((a, b) => a - b);
      if (keys.length > 0) {
        const maxIndex = Math.max(...keys);
        const arr = new Array(maxIndex + 1).fill(0);
        for (const [key, value] of Object.entries(body)) {
          const index = parseInt(key);
          if (!isNaN(index) && typeof value === "number") {
            arr[index] = value;
          }
        }
        gameLogger.debug("转换对象格式body为Uint8Array:", arr.length, "bytes");
        return new Uint8Array(arr);
      }
    }

    return null;
  }

  /** 尝试为日志解码BON体，成功返回对象 */
  decodeBodyForLog(body) {
    if (!body) return null;
    const decoder = this.utils?.bon?.decode;
    if (typeof decoder !== "function") return null;

    let bytes = null;
    if (body instanceof Uint8Array) {
      bytes = body;
    } else if (Array.isArray(body)) {
      bytes = new Uint8Array(body);
    } else if (this.shouldDecodeBody(body)) {
      bytes = this.convertToUint8Array(body);
    }

    if (!bytes) return null;

    try {
      return decoder(bytes);
    } catch (error) {
      gameLogger.warn("日志解析BON失败:", error.message);
      return null;
    }
  }

  /** 重连（防重复连接版本） */
  reconnect() {
    // 防止重复重连
    if (this.isReconnecting) {
      wsLogger.debug("重连已在进行中，跳过此次重连请求");
      return;
    }

    wsLogger.info("开始WebSocket重连...");

    // 先取消旧会话的等待请求与队列, 再安排新的重连
    this.disconnect();
    this.isReconnecting = true;

    // 延迟重连，避免过于频繁（使用 Worker 定时器，避免后台节流）
    const reconnectTimer = workerSetTimeout(() => {
      if (this.reconnectTimer !== reconnectTimer) return;
      this.reconnectTimer = null;
      try {
        this.init();
      } finally {
        // 无论成功或失败都重置重连状态
        const resetTimer = workerSetTimeout(() => {
          if (this.reconnectResetTimer !== resetTimer) return;
          this.reconnectResetTimer = null;
          this.isReconnecting = false;
        }, 2000); // 2秒后允许下次重连
        this.reconnectResetTimer = resetTimer;
      }
    }, 1000);
    this.reconnectTimer = reconnectTimer;
  }

  /** 断开连接 */
  disconnect() {
    // 标记为主动关闭：onclose 上报时会带 intentional 标记，上层据此跳过"刷新Token+自动重连"
    this.intentionalClose = true;
    const socket = this.socket;
    this.socket = null;
    this.connected = false;
    this._clearTimers();
    socket?.close();
  }

  /** debounceSend */
  // 在 CmdDebounceMap 中的命令会被节流，
  // 避免短时间内重复发送同一命令导致服务器压力过大或逻辑错误
  // 例如 "role_getroleinfo" 这种频繁请求角色信息的命令就适合使用 debounceSend
  // 他会在第一次请求后缓存结果，在指定的 timeout 时间内如果再次请求同一命令，就直接返回缓存的结果，而不是再次发送请求
  async debounceSend(cmd, ...args) {
    if (CmdDebounceMap[cmd]) {
      gameLogger.info(`Debounce 发送命令排期: ${cmd}`);
      return this.sendCache.get(
        cmd,
        async (c) => {
          gameLogger.info(`Debounce 发送命令执行: ${c}`);
          return await this.sendWithPromise(cmd, ...args);
        },
        {
          timeout: CmdDebounceMap[cmd],
        },
      );
    } else {
      return this.sendWithPromise(cmd, ...args);
    }
  }

  /** 发送消息 */
  send(cmd, params = {}, options = {}) {
    if (!this.connected) {
      wsLogger.warn(`WebSocket 未连接，消息已入队: ${cmd}`);
      // 防止频繁重连
      if (!this.dialogStatus && !this.isReconnecting) {
        this.dialogStatus = true;
        wsLogger.info("自动触发重连...");
        this.reconnect();
        const dialogTimer = workerSetTimeout(() => {
          if (this.dialogResetTimer !== dialogTimer) return;
          this.dialogResetTimer = null;
          this.dialogStatus = false;
        }, 2000);
        this.dialogResetTimer = dialogTimer;
      }
    }

    // 移除特定命令的控制台直出日志，统一用 wsLogger 控制

    // 统一在入队时分配 seq，避免与 Promise 版本竞争导致重复
    const assignedSeq = options.request
      ? options.request.seq
      : cmd === "heart_beat"
        ? 0
        : ++this.seq;

    const task = {
      cmd,
      params,
      seq: assignedSeq,
      respKey: options.respKey || cmd,
      sleep: options.sleep || 0,
      onSent: options.onSent,
      onError: options.onError,
      request: options.request,
    };

    this.sendQueue.push(task);
    return task;
  }

  /** Promise 版发送 */
  sendWithPromise(cmd, params = {}, timeoutMs = 5000) {
    return new Promise((resolve, reject) => {
      if (!this.connected || this.socket?.readyState !== WebSocket.OPEN) {
        return reject(new Error("WebSocket 连接已关闭"));
      }

      // 为此请求生成唯一的seq值
      const requestSeq = ++this.seq;

      // 设置 Promise 状态，使用seq作为键
      // 使用 Worker 定时器，避免后台标签页节流导致超时不准确
      const request = {
        resolve,
        reject,
        originalCmd: cmd,
        seq: requestSeq,
        timer: null,
      };
      this.promises[requestSeq] = request;

      // 超时处理
      request.timer = workerSetTimeout(() => {
        this._rejectRequest(
          request.seq,
          new Error(`请求超时: ${cmd} (${timeoutMs}ms)`),
        );
      }, timeoutMs);

      // 发送消息，直接传递 seq(真正发送时会重映射为服务端 wireSeq)
      try {
        this.send(cmd, params, { request });
      } catch (error) {
        this._rejectRequest(requestSeq, error);
      }
    });
  }

  /** 发送心跳 */
  sendHeartbeat() {
    wsLogger.verbose("发送心跳消息");
    this.send("heart_beat", {}, { respKey: "_sys/ack" });
  }

  /** 获取角色信息 */
  getRoleInfo(params = {}) {
    return this.sendWithPromise("role_getroleinfo", params);
  }

  /** 获取数据版本 */
  getDataBundleVersion(params = {}) {
    return this.sendWithPromise("system_getdatabundlever", params);
  }

  /** 签到 */
  signIn() {
    return this.sendWithPromise("system_signinreward");
  }

  /** 领取日常任务奖励 */
  claimDailyReward(rewardId = 0) {
    return this.sendWithPromise("task_claimdailyreward", { rewardId });
  }

  /** =============== 内部方法 =============== */

  /** 设置心跳 */
  _setupHeartbeat() {
    const socket = this.socket;
    // 延迟3秒后开始发送第一个心跳，避免连接刚建立就发送
    const heartbeatTimer = workerSetTimeout(() => {
      if (this.heartbeatStartTimer !== heartbeatTimer) return;
      this.heartbeatStartTimer = null;
      if (
        this.socket === socket &&
        this.connected &&
        socket?.readyState === WebSocket.OPEN
      ) {
        wsLogger.debug("开始发送首次心跳");
        this.sendHeartbeat();
      }
    }, 3000);
    this.heartbeatStartTimer = heartbeatTimer;

    // 设置定期心跳（使用 Worker 定时器，避免后台标签页节流）
    this.heartbeatTimer = workerSetInterval(() => {
      if (
        this.socket === socket &&
        this.connected &&
        socket?.readyState === WebSocket.OPEN
      ) {
        this.sendHeartbeat();
      } else {
        wsLogger.warn("心跳检查失败: 连接状态异常");
      }
    }, this.heartbeatInterval);
  }

  /** 队列处理循环 */
  _processQueueLoop() {
    if (this.sendQueueTimer) workerClearInterval(this.sendQueueTimer);

    const socket = this.socket;
    // 使用 Worker 定时器，避免后台标签页节流导致消息发送延迟
    this.sendQueueTimer = workerSetInterval(async () => {
      if (!this.sendQueue.length) return;
      if (
        this.socket !== socket ||
        !this.connected ||
        socket?.readyState !== WebSocket.OPEN
      )
        return;

      const task = this.sendQueue.shift();
      if (!task) return;
      const request = task.request;
      // 请求已被取消(超时/取消)时丢弃队列中的残留
      if (request && this.promises[request.seq] !== request) return;
      // 服务端序号必须连续: 取消或未真正发出的命令不占用序号
      const wireSeq =
        task.cmd === "heart_beat" && !request ? 0 : this.wireSeq + 1;

      try {
        // 只在真正发送时占用服务端序号
        const raw = this.registry.build(
          task.cmd,
          this.ack,
          wireSeq,
          task.params,
        );

        // 发送前日志（仅标准五段）
        if (raw && raw.cmd !== "_sys/ack") {
          const decodedBody = this.decodeBodyForLog(raw.body);
          wsLogger.info("📤 发送报文", {
            cmd: raw.cmd,
            ack: raw.ack ?? 0,
            seq: raw.seq ?? 0,
            time: raw.time,
            body: decodedBody ?? formatBodyForLog(raw.body),
          });
        }

        // 编码并发送
        const bin = this.registry.encodePacket(raw);
        if (
          this.socket !== socket ||
          !this.connected ||
          socket.readyState !== WebSocket.OPEN
        ) {
          throw new Error("WebSocket 连接已关闭");
        }
        if (request) {
          delete this.promises[request.seq];
          request.seq = wireSeq;
          this.promises[wireSeq] = request;
        }
        socket.send(bin);
        if (wireSeq !== 0) this.wireSeq = wireSeq;

        if (this.showMsg || task.cmd === "heart_beat") {
          wsLogger.wsMessage("local", task.cmd, false);
          if (this.showMsg) {
            wsLogger.verbose("原始数据:", raw);
            wsLogger.verbose("编码后数据:", bin);
            wsLogger.verbose(
              "编码类型:",
              typeof bin,
              bin instanceof Uint8Array ? "Uint8Array (加密)" : "String (明文)",
            );
            if (bin instanceof Uint8Array && bin.length > 0) {
              wsLogger.verbose(
                `加密验证: 前8字节 [${Array.from(bin.slice(0, 8)).join(", ")}]`,
              );
            }
          }
        }

        // 触发发送回调
        if (task.onSent) {
          try {
            const meta = {
              respKey: task.respKey,
              cmd: task.cmd,
              seq: raw?.seq ?? task.seq,
              ack: raw?.ack ?? this.ack,
              time: raw?.time ?? Date.now(),
            };
            task.onSent(meta);
          } catch (error) {
            wsLogger.warn("发送回调执行失败:", error);
          }
        }

        // 可选延时
        if (task.sleep) await sleep(task.sleep);
      } catch (error) {
        // 通知调用方发送失败（未注册命令/编码异常等），避免 promise 悬空到超时
        if (request) this._rejectRequest(request.seq, error);
        task.onError?.(error);
        wsLogger.error(`发送消息失败: ${task.cmd}`, error);
      }
    }, 50);
  }

  /** 处理 Promise 响应 */
  _handlePromiseResponse(packet) {
    // 有编号的旧响应不能通过命令名匹配到另一笔请求, 包括未关联的 resp=0
    const responseId = packet.resp;
    const hasSequence =
      typeof responseId === "number" ||
      (typeof responseId === "string" && /^\d+$/.test(responseId));
    if (hasSequence && !this.promises[responseId]) return;

    // 优先使用resp字段进行响应匹配（新的正确方式）
    if (packet.resp !== undefined && this.promises[packet.resp]) {
      const promiseData = this.promises[packet.resp];
      delete this.promises[packet.resp];
      // 清除超时定时器
      if (promiseData.timer) {
        workerClearTimeout(promiseData.timer);
      }

      // 获取响应数据，优先使用 rawData（ProtoMsg 自动解码），然后 decodedBody（手动解码），最后 body
      const responseBody =
        packet.rawData !== undefined
          ? packet.rawData
          : packet.decodedBody !== undefined
            ? packet.decodedBody
            : packet.body;

      if (packet.code === 0 || packet.code === undefined) {
        promiseData.resolve(responseBody || packet);
      } else {
        // 获取错误描述
        const errorDesc =
          errorCodeMap[packet.code] || packet.hint || "未知错误";

        const err = new Error(`服务器错误: ${packet.code} - ${errorDesc}`);
        // 诊断用：记录究竟是哪个报文被匹配到了本次请求上
        err.packetInfo = `响应cmd=${packet.cmd ?? "-"} resp=${packet.resp ?? "-"} code=${packet.code} 请求cmd=${promiseData.originalCmd}`;
        promiseData.reject(err);
      }
      return;
    }

    // 兼容旧的基于cmd名称的匹配方式（保留为向后兼容）
    const cmd = packet.cmd || (typeof responseId === "string" ? responseId : undefined);
    if (!cmd) return;
    const respCmdKey = typeof cmd === "string" ? cmd.toLowerCase() : cmd;

    // 命令到响应的映射 - 处理响应命令与原始命令不匹配的情况
    const responseToCommandMap = {
      // 1:1 响应映射（优先级高）
      fight_startpvpresp: "fight_startpvp",
      activity_getresp: "activity_get",
      collection_goodslistresp: "collection_goodslist",
      collection_claimfreerewardresp: "collection_claimfreereward",
      legion_getarearankresp: "legion_getarearank",
      legionwar_getgoldmonthwarrankresp: "legionwar_getgoldmonthwarrank",
      nightmare_getroleinforesp: "nightmare_getroleinfo",
      nightmare_setfighterresp: "nightmare_setfighter",
      nightmare_fightresp: "nightmare_fight",
      nightmare_buycharmresp: "nightmare_buycharm",
      fight_startlevelresp: "fight_startlevel",
      fight_calcleveltimeresp: "fight_calcleveltime",
      fight_levelresp: "fight_level",
      studyresp: "study_startgame",
      role_getroleinforesp: "role_getroleinfo",
      apex_getroleinforesp: "apex_getroleinfo",
      apex_getguesslistresp: "apex_getguesslist",
      apex_guessresp: "apex_guess",
      apex_guessclaimresp: "apex_guessclaim",
      apex_getvotelistresp: "apex_getvotelist",
      apex_voteresp: "apex_vote",
      apex_taskclaimresp: "apex_taskclaim",
      apex_get64oppomapresp: "apex_get64oppomap",
      hero_recruitresp: "hero_recruit",
      friend_batchresp: "friend_batch",
      system_claimhanguprewardresp: "system_claimhangupreward",
      system_hangupupgraderesp: "system_hangupupgrade",
      item_openboxresp: ["item_openbox", "item_batchclaimboxpointreward"],
      item_consumeresp: "item_consume",
      bottlehelper_claimresp: "bottlehelper_claim",
      bottlehelper_startresp: "bottlehelper_start",
      bottlehelper_stopresp: "bottlehelper_stop",
      legion_signinresp: "legion_signin",
      fight_startbossresp: "fight_startboss",
      fight_startlegionbossresp: "fight_startlegionboss",
      fight_startareaarenaresp: "fight_startareaarena",
      arena_startarearesp: "arena_startarea",
      arena_getareatargetresp: "arena_getareatarget",
      arena_getarearankresp: "arena_getarearank",
      presetteam_saveteamresp: "presetteam_saveteam",
      presetteam_getinforesp: "presetteam_getinfo",
      mail_claimallattachmentresp: "mail_claimallattachment",
      store_buyresp: "store_purchase",
      store_getpurchaseresp: "store_getpurchase",
      store_setpurchaseresp: "store_setpurchase",
      store_getpurchasehistoryresp: "store_getpurchasehistory",
      system_getdatabundleverresp: "system_getdatabundlever",
      tower_claimrewardresp: "tower_claimreward",
      fight_starttowerresp: "fight_starttower",
      evotowerinforesp: "evotower_getinfo",
      evotower_fightresp: "evotower_fight",
      evotower_getlegionjoinmembersresp: "evotower_getlegionjoinmembers",
      mergeboxinforesp: "mergebox_getinfo",
      mergebox_claimfreeenergyresp: "mergebox_claimfreeenergy",
      mergebox_openboxresp: "mergebox_openbox",
      mergebox_automergeitemresp: "mergebox_automergeitem",
      mergebox_mergeitemresp: "mergebox_mergeitem",
      mergebox_claimcostprogressresp: "mergebox_claimcostprogress",
      mergebox_claimmergeprogressresp: "mergebox_claimmergeprogress",
      evotower_claimtaskresp: ["evotower_claimtask", "evotower_claimlegiontask"],
      evotower_claimlegionprivilegeresp: "evotower_claimlegionprivilege",
      evotower_getshareinforesp: "evotower_getshareinfo",
      evotower_getsharecoderesp: "evotower_getsharecode",
      evotower_acceptsharebycoderesp: "evotower_acceptsharebycode",
      evotower_claimsharetaskrewardresp: "evotower_claimsharetaskreward",
      item_openpackresp: "item_openpack",
      equipment_quenchresp: "equipment_quench",
      rank_getserverrankresp: "rank_getserverrank",
      legion_claimpayloadtaskresp: "legion_claimpayloadtask",
      legion_claimpayloadtaskprogressresp: "legion_claimpayloadtaskprogress",
      saltroad_getwartyperesp: "saltroad_getwartype",
      saltroad_getsaltroadwartotalrankresp: "saltroad_getsaltroadwartotalrank",
      saltroad_getoutopponentresp: "saltroad_getoutopponent",
      saltroad_getseasonoutrankresp: "saltroad_getseasonoutrank",
      saltroad_outcheerresp: "saltroad_outcheer",
      warguess_getrankresp: "warguess_getrank",
      warguess_startguessresp: "warguess_startguess",
      warguess_getguesscoinrewardresp: "warguess_getguesscoinreward",
      league_getbattlefieldresp: "league_getbattlefield",
      league_getgroupopponentresp: "league_getgroupopponent",
      legion_signupresp: "legion_signup",
      legion_payloadsignupresp: "legion_payloadsignup",
      legionmatch_rolesignupresp: "legionmatch_rolesignup",
      legionmatch_signupresp: "legionmatch_signup",
      legionmatch_getrankresp: "legionmatch_getrank",
      legionmatch_getbattlerecordresp: "legionmatch_getbattlerecord",
      pearl_replaceskillresp: "pearl_replaceskill",
      pearl_exchangeskillresp: "pearl_exchangeskill",
      pearl_unloadskillresp: "pearl_unloadskill",
      // 个人功德星数
      nmext_getinforesp: "nmext_getinfo",
      // 咸王宝库
      matchteam_getroleteaminforesp: "matchteam_getroleteaminfo",
      matchteam_getteaminforesp: "matchteam_getteaminfo",
      bosstower_getinforesp: "bosstower_getinfo",
      bosstower_startbossresp: "bosstower_startboss",
      bosstower_startboxresp: "bosstower_startbox",
      discount_getdiscountinforesp: "discount_getdiscountinfo",
      // 中秋揽月响应映射
      autumn_useitemresp: "autumn_useitem",
      autumn_getrolerankresp: "autumn_getrolerank",
      // 升星相关响应映射
      hero_heroupgradestarresp: "hero_heroupgradestar",
      hero_heroupgradelevelresp: "hero_heroupgradelevel",
      hero_heroupgradeorderresp: "hero_heroupgradeorder",
      book_upgraderesp: "book_upgrade",
      book_claimpointrewardresp: "book_claimpointreward",
      // 军团信息
      legion_getinforesp: "legion_getinfo",
      legion_getinforresp: "legion_getinfo",
      club_getinforesp: "club_getinfo",
      club_gettargetteamresp: "club_gettargetteam",
      club_attackresp: "club_attack",
      club_attackmonsterresp: "club_attackmonster",
      club_taskclaimresp: "club_taskclaim",
      // 车辆相关响应映射
      car_getrolecarresp: "car_getrolecar",
      car_refreshresp: "car_refresh",
      car_claimresp: "car_claim",
      car_sendresp: "car_send",
      car_getmemberhelpingcntresp: "car_getmemberhelpingcnt",
      car_getmemberrankresp: "car_getmemberrank",
      car_researchresp: "car_research",
      car_claimpartconsumerewardresp: "car_claimpartconsumereward",
      role_gettargetteamresp: "role_gettargetteam",
      // 玄武赐福活动响应映射
      activity_warordergetresp: "activity_warorderget",
      activity_warorderclaimresp: [
        "activity_warorderrewardclaim",
        "activity_warordertaskclaim",
        "activity_recyclewarorderrewardclaim",
      ],
      activity_getlotteryinforesp: "activity_getlotteryinfo",
      activity_lotteryresp: "activity_lottery",
      activity_claimlotterycumulativeresp: "activity_claimlotterycumulative",
      activity_rewardresp: [
        "activity_claimsignreward",
        "activity_claimtaskreward",
        "activity_claimphotoreward",
      ],
      activity_battlepassrewardclaimresp: "activity_battlepassrewardclaim",
      // 周年活动响应映射
      // celebrate_sign 与 celebrate_getcelebrateinfo 共用同一响应
      celebrate_getcelebrateinforesp: [
        "celebrate_sign",
        "celebrate_getcelebrateinfo",
      ],
      // 个人领取、分享领取与全服领取共用结果响应
      celebrate_claimresp: [
        "celebrate_claimpersonal",
        "celebrate_share",
        "celebrate_claimfullserver",
      ],
      activity_maydaylotteryresp: "activity_maydaylottery",
      // 放入胶卷响应
      activity_photoresp: "activity_photo",
      arena_getarearankresp: "arena_getarearank",
      bosstower_gethelprankresp: "bosstower_gethelprank",
      // 功法相关响应映射
      legacy_getinforesp: "legacy_getinfo",
      legacy_loadresp: "legacy_load",
      pet_loadresp: "pet_load",
      legacy_beginhangupresp: "legacy_beginhangup",
      legacy_claimhangupresp: "legacy_claimhangup",
      legacy_sendgiftresp: "legacy_sendgift",
      legacy_getgiftsresp: "legacy_getgifts",
      // 比赛房间（预约）响应映射
      pkroom_getfightroominforesp: "pkroom_getfightroominfo",
      pkroom_getfightroomdetailresp: "pkroom_getfightroomdetail",
      // 盐杯竞猜响应映射
      saltcup26_getbetinforesp: "saltcup26_getbetinfo",
      saltcup26_placebetresp: "saltcup26_placebet",
      // 换皮闯关相关响应映射
      towers_getinforesp: "towers_getinfo",
      towers_startresp: "towers_start",
      towers_fightresp: "towers_fight",
      activity_takeegamerewardresp: "activity_startactegame",
      // 特殊响应映射 - 有些命令有独立响应，有些用同步响应
      task_claimdailyrewardresp: "task_claimdailyreward",
      task_claimweekrewardresp: "task_claimweekreward",

      // 同步响应映射（优先级低）

      legion_researchresp: ["legion_research", "legion_resetresearch"],
      syncresp: [
        "system_mysharecallback",
        "task_claimdailypoint",
        "role_commitpassword",
        "hero_gointobattle",
        "hero_gobackbattle",
        "lordweapon_changedefaultweapon",
        "pkroom_appoint",
        "artifact_upgradestar",
      ],
      syncrewardresp: [
        "hero_heroupgradestar",
        "activity_commonbuygoods",
        "activity_buystoregoods",
        "system_buygold",
        "discount_claimreward",
        "card_claimreward",
        "artifact_lottery",
        "genie_sweep",
        "genie_buysweep",
        "system_signinreward",
        "dungeon_selecthero",
        "artifact_exchange",
        "hero_exchange",
        "hero_rebirth",
        "system_claimcdkreward",
      ],
    };

    // 获取原始命令名（支持一对一和一对多映射）
    // 使用小写进行映射匹配，兼容服务端大小写差异
    let originalCmds = responseToCommandMap[respCmdKey];
    if (!originalCmds) {
      originalCmds = [respCmdKey]; // 如果没有映射，使用响应命令本身（小写）
    } else if (typeof originalCmds === "string") {
      originalCmds = [originalCmds]; // 转换为数组
    }

    // 查找对应的 Promise - 遍历所有等待中的 Promise（向后兼容）
    for (const [requestId, promiseData] of Object.entries(this.promises)) {
      // 检查 Promise 是否匹配当前响应的任一原始命令
      if (originalCmds.includes(promiseData.originalCmd)) {
        delete this.promises[requestId];
        // 清除超时定时器
        if (promiseData.timer) {
          workerClearTimeout(promiseData.timer);
        }

        // 获取响应数据，优先使用 rawData（ProtoMsg 自动解码），然后 decodedBody（手动解码），最后 body
        const responseBody =
          packet.rawData !== undefined
            ? packet.rawData
            : packet.decodedBody !== undefined
              ? packet.decodedBody
              : packet.body;

        // 附加原始命令名到响应对象
        if (responseBody && typeof responseBody === "object") {
          responseBody._originalCmd = promiseData.originalCmd;
        }

        if (packet.code === 0 || packet.code === undefined) {
          promiseData.resolve(responseBody || packet);
        } else {
          // 获取错误描述
          const errorDesc =
            errorCodeMap[packet.code] || packet.hint || "未知错误";

          const err = new Error(`服务器错误: ${packet.code} - ${errorDesc}`);
          // 诊断用：记录究竟是哪个报文被匹配到了本次请求上
          err.packetInfo = `响应cmd=${packet.cmd ?? "-"} resp=${packet.resp ?? "-"} code=${packet.code} 请求cmd=${promiseData.originalCmd}`;
          promiseData.reject(err);
        }
        break;
      }
    }
  }

  /**
   * 取消一个等待中的请求, 并移除队列中尚未发送的条目
   * @param {number} requestSeq 当前请求键(发送时会重映射为服务端 wireSeq)
   * @param {Error} error 返回给调用方的错误; 已发出的报文无法撤回
   */
  _rejectRequest(requestSeq, error) {
    const request = this.promises[requestSeq];
    if (!request) return;
    workerClearTimeout(request.timer);
    delete this.promises[requestSeq];
    this.sendQueue = this.sendQueue.filter((task) => task.seq !== requestSeq);
    const msg = String(error?.message || error);
    request.reject(
      msg.includes("Unknown cmd")
        ? new Error(
            `命令未注册: ${request.originalCmd}（请在 registerDefaultCommands 中注册）`,
          )
        : error,
    );
  }

  /** 取消连接上的请求、未发送命令和所有延迟回调 */
  _clearTimers() {
    this.sendQueue.length = 0;
    for (const field of [
      "heartbeatStartTimer",
      "reconnectTimer",
      "reconnectResetTimer",
      "dialogResetTimer",
    ]) {
      workerClearTimeout(this[field]);
      this[field] = null;
    }
    this.isReconnecting = false;
    this.dialogStatus = false;
    for (const [id, request] of Object.entries(this.promises)) {
      workerClearTimeout(request.timer);
      delete this.promises[id];
      request.reject(new Error("WebSocket 连接已关闭"));
    }
    if (this.heartbeatTimer) {
      workerClearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.sendQueueTimer) {
      workerClearInterval(this.sendQueueTimer);
      this.sendQueueTimer = null;
    }
  }
}

/** 默认导出 */
export default XyzwWebSocketClient;
