// ==UserScript==
// @name         模拟对战(战斗模拟合并版)
// @namespace    xyzw.local
// @version      0.6.8
// @description  模拟对战: 推关模拟(真实协议循环) + 战斗迹象/进入战斗尝试 + 读客户端 fight_endlevel(isFailed) 判定 + 抓取模拟对战调用 + 主线波次怪物替换 + 日志复制
// @run-at       document-end
// ==/UserScript==

/**
 * 合并说明(2026-11):
 *   基底 = e:\XYZW\xyzw_web_helper_v1\public\game\sim-battle.js (0.3.2, 最新在用版本)
 *   增量 = 4.7.2 单行脚本中的「战斗模拟」卡片(main-level-monster-replace):
 *          开关/模板下拉/回合数 + startMainLevelMonsterReplace / stopMainLevelMonsterReplace /
 *          restartMainLevelBattle + LevelConfExt.getLevelConf 模板读取 + FightService.startLevel 重启主线。
 *   取舍:
 *     1) 保留 v1 的 BRIDGE/ADAPTER/CONF/SESSION/WS/REQ/BATTLE/ENGINE/STATS/PANEL/ACT 全量能力;
 *     2) 新增 REPLACE 模块, 统一沿用 4.7.2 的配置键(CONF 前缀 simBattle. + 同名键);
 *     3) 0.5.0 起按 4.7.2 截图重做界面: 控制台 / 阵容 / 日志 三页,
 *        推关模拟改为真实协议循环(role_getroleinfo -> fight_startlevel -> 客户端 fight_endlevel),
 *        并修正 startlevel 入参为空对象; 替换只作为推关模拟的可选前置, 失败不阻断;
 *     4) 4.7.2 的字符串表/base64 混淆层全部剥离, 只保留可读常量; 模板数值不硬编码, 运行时读 LevelConfExt。
 *     5) 0.6.0: 删除本地胜负推演(0.5.x 的 GET_LEVEL_BATTLE/CREATE_BATTLE/tick 猜参链整体移除)。
 *        离线解码 4.7.2 字符串表(自定义小写优先 base64 + 旋转 243 位, 偏移 2,726,291..4,564,317)
 *        后, 1954 条中可读的仅 373 条, 全是 atob/DecompressionStream/Blob/Response/GM_download
 *        这类加载器 API 名, 没有 fight_level/startLevel/LevelConfExt/FightService 等业务符号;
 *        正文全文也是 0 次。(0.6.7 的 ws 抓取已纠正: 结算命令是 fight_endlevel, 不是 fight_level)
 *     6) 0.6.1: 本机没有游戏本体 JS 包(public/game 只有壳: main.js/cocos2d-js-min.js,
 *        APK 里也只有璇玑 App 的页面脚本), 战斗引擎只能走运行时 manager-factory。
 *        (0.6.1 曾按名字调 QUICK_BATTLE, 但 0.5.9 日志的 bm 函数清单里没有它。)
 *     7) 0.6.2: 改为「枚举再命中」: 先扫 __require 模块注册表/缓存、模块导出与原型链、
 *        BattleManager、GET_LEVEL_BATTLE 实例原型、协议 cmd, 用 /QUICK|FAST|SKIP|SIMULATE|
 *        AUTOFIGHT|AUTO_BATTLE|INSTANT|FINISH|SETTLE/ 过滤并打印(module|method|来源)。
 *     8) 0.6.3: 0.6.2 只调了模块导出的 QUICK_BATTLE(this=导出对象), 返回 undefined 且不写
 *        battleResultStr; 该构建真正的结算是实例方法/BattleManager 原型方法。速判改为:
 *        ① 战斗实例 quickBattle(...)/endBattle(...)/endBattleAsync() ② BattleManager 真实实例
 *        quickBattle/quickBattleById/quickBattlesByType ③ 最后才试导出 QUICK_BATTLE。
 *        每次调用打印方法名(参数形态)/返回类型/异常/四项前后差异, 结尾打印「速判结论:」;
 *        未命中回落真实 battleTime, 推关继续。新增「抓取模拟对战调用」开关(CAPTURE):
 *        开启后只包装记录游戏自己调用的真实接口与参数, 不主动调用, 便于抓正式版证据。
 *     9) 0.6.4/0.6.5: 抓取能力拆为独立脚本 sim-capture.js(可单独注入正式版 4.7.2);
 *        该脚本默认零介入(加载只建悬浮条, 点「开始抓取」才白名单包装), 本脚本检测到
 *        window.SimCapture 时直接复用(enable/disable/dump/clear 委托), 不再重复包装;
 *        若外部启用失败则放弃启用, 绝不双包。v1 页面不再注入 sim-capture, 避免悬浮条遮挡「模拟」按钮。
 *    10) 0.6.6: AI之王 4.7.2 抓取日志证实正式版不调用 QUICK_BATTLE/quickBattle/endBattle,
 *        而是每 ~5s 调 manager-factory.GET_LEVEL_BATTLE(无参) 读战斗世界的 battleResultStr
 *        (稳定 3225B)。判定改为以它为主路径: fight_calcleveltime 后取战斗世界
 *        (GET_LEVEL_BATTLE() -> GET_SEASON_LEVEL_BATTLE() -> GET_BATTLE()) 读 battleResultStr;
 *        解析顺序 JSON 顶层 win/isWin/success -> result/battleResult 子对象 -> 帧日志末条 ->
 *        leftHp/rightHp 数值; 解析不出打印原文前 600 字与键名; 空串每 1s 重读最多 6 次,
 *        仍空回落真实 battleTime。可胜立即 fight_level 上报, 必败直接重置重跑。
 *        多形态猜参(tick 推进)链停用, plan() 不再调用任何速战接口。
 *    11) 0.6.7: 手动正常战斗的 ws 抓取证实: 本构建(1.90.2)既没有 fight_calcleveltime 也没有
 *        fight_level, 结算由客户端自己发 fight_endlevel{levelId,battleTime,tapTimes,
 *        autoTapTimes,outputCode,log,isFailed} -> fight_endlevelresp{code, role.levelId,
 *        role.levelReward}。胜负 = isFailed 取反, 回包 role.levelId 前进 / levelReward 为二次确认。
 *        outputCode 是 32 位 hex 完整性校验串(伪造会触发「战斗不一致」), 因此只读取客户端自己的
 *        结算参数, 绝不构造/重发结算包; 45s 内没等到结算包则明确报错(首场重置, 连续 2 场停止)。
 *        fight_calcleveltime / fight_level 两条旧路径(含 settle 内的 fight_level 调用)已删除。
 *    12) 0.6.8: 只发 fight_startlevel 不一定让客户端进入战斗场景(客户端可能只在 UI 层消费响应)。
 *        新增 battlePulse()(世界存在/帧数前进/结果串) + enterBattle()(实例 start*/Start 信号/
 *        manager START_* 白名单, 只调用开始类, END/SETTLE/QUICK 一律跳过), 并改双阈值:
 *        有战斗迹象等 45s, 完全无迹象 12s(先尝试一次进入战斗)即判「未开打」; 失败不再干等。
 *        正式版失败后约 10s 重置与本阈值一致。
 *
 * 来源: 对 故人_模拟对战.jsc (V8 字节码) 的常量表提取结果。
 * 原脚本契约(从字节码字符串表读出的真实符号):
 *   electronAPI / getGameWindow / getGameWs / ensureWsSendAsync
 *   readRoleIdFromGame / isGameSessionReady / waitForGameReady
 *   gameResults / mapId / openedByScript / scriptName
 *   openPanel / panel / panelX / panelY / panelPrefs / panelDragState / mainPanelHookInstalled
 *   playbackPanelSuppressed / gameButton / downloadTextFile
 *   配置键前缀: Conf_ | _name_ | _desc_ | ^ACT_ | ^skin_ | ^emojiConf_ | ^MULTI_
 *
 * 注意: 原脚本依赖游戏客户端的 electronAPI 桥(Electron 侧)。在雪花(浏览器)环境里
 * 这层不存在, 所以本骨架把它抽象成 ADAPTER, 由接入方提供等价通道。
 */

(function () {
  'use strict';

  var SCRIPT_NAME = '模拟对战';
  var LOG_PREFIX = '[' + SCRIPT_NAME + ']';
  // 雪花运行时提供 unsafeWindow; 兜底用 window
  var W = (typeof unsafeWindow !== 'undefined' && unsafeWindow) ? unsafeWindow : window;

  // 日志同时写 console 与面板日志区: 面板在游戏 iframe 里, 用户一般不切 console
  // 执行上下文, 只看 console 会以为「点了没反应」。
  // 同时进内存环形队列, 供「复制日志」导出全文(格式对齐 4.7.2 截图: [22:53:29][警告] ...)。
  var LOG_LINES = [];
  var LOG_MAX = 400;
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function nowHms() {
    var d = new Date();
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function logKind(kind, text) {
    var tag = kind === 'success' ? '成功' : kind === 'warn' ? '警告' : kind === 'error' ? '错误' : SCRIPT_NAME;
    var line = '[' + nowHms() + '][' + tag + '] ' + text;
    console.log(LOG_PREFIX + ' [' + tag + '] ' + text);
    LOG_LINES.push(line);
    if (LOG_LINES.length > LOG_MAX) LOG_LINES.splice(0, LOG_LINES.length - LOG_MAX);
    try { if (typeof PANEL !== 'undefined' && PANEL && PANEL.appendLog) PANEL.appendLog(line, kind); } catch (e) {}
    return line;
  }
  function log() {
    return logKind('info', Array.prototype.slice.call(arguments).join(' '));
  }
  function logWarn(text) { return logKind('warn', String(text)); }
  function logError(text) { return logKind('error', String(text)); }
  function logOk(text) { return logKind('success', String(text)); }

  // 调试: 紧凑描述对象结构(字段名+类型, 不展开大对象), 用于定位响应里 battleData 的真实路径。
  function brief(v, depth) {
    if (v === null) return 'null';
    if (v === undefined) return 'undefined';
    var t = typeof v;
    if (t !== 'object') return t === 'string' ? 'str(' + v.length + ')' : t;
    if (Array.isArray(v)) return 'Array(' + v.length + ')';
    var keys = [];
    try { keys = Object.keys(v); } catch (e) { return 'object'; }
    var parts = [];
    var n = Math.min(keys.length, depth > 0 ? 12 : 6);
    for (var i = 0; i < n; i++) {
      var k = keys[i], val;
      try { val = v[k]; } catch (e) { val = undefined; }
      parts.push(k + ':' + (depth > 0 ? brief(val, depth - 1) : (val === null ? 'null' : typeof val)));
    }
    if (keys.length > n) parts.push('…+' + (keys.length - n));
    return '{' + parts.join(',') + '}';
  }

  // ======================= 0) 游戏通道桥 (原: electronAPI / getGameWs / ensureWsSendAsync) =======================
  // 做法复用 v1 里 ws-capture.js 已验证的经验(2026-10-04 修过「挂钩后游戏卡死」):
  //   1) 包装 window.__require 只做 O(1) 入队, 启动期绝不扫描同步读模块属性(会打乱懒加载时序);
  //   2) 等首个场景启动后再分批扫描, 命中特征(原型同时具备 send/doReceive/sendHeartbeat)才挂钩;
  //   3) 队列排空仍未命中, 才用常见模块名兜底探测(此时启动已完成, 调 __require 才安全)。
  var BRIDGE = (function () {
    var protoPatched = false;
    var client = null;
    var moduleQueue = [];
    var MAX_QUEUE = 20000;
    var scanStarted = false;

    function looksLikeProto(p) {
      try {
        return !!(p && typeof p.send === 'function' && typeof p.doReceive === 'function' && typeof p.sendHeartbeat === 'function');
      } catch (e) { return false; }
    }

    function patchProto(proto) {
      if (protoPatched) return;
      protoPatched = true;
      try {
        if (proto.__sbPatched__) return;
        proto.__sbPatched__ = true;
        // 广播给同族脚本(如 ws-capture): 该原型即游戏 WebSocketClient, 对方可直接复用补丁
        try { window.__xyzwWsClientProto = proto; } catch (_) {}
        try { window.dispatchEvent(new CustomEvent('xyzw-ws-proto-found', { detail: proto })); } catch (_) {}

        var origSend = proto.send;
        proto.send = function (e) {
          try {
            client = this;
            // 记录游戏自己发出的战斗类请求参数(用于校准主动请求要带哪些字段)
            if (e && typeof e.cmd === 'string' && e.cmd.indexOf('fight_') === 0) {
              WS.lastSent = { cmd: e.cmd, params: brief(e.params || e, 1) };
              WS.cmds[e.cmd] = 1;   // 0.6.2: 记下游戏自己发出的战斗 cmd
              // 0.6.7: 结算包是客户端自己发出的 fight_endlevel, 客户端到服务端唯一可信的
              // 结果载体(带 outputCode 校验串)。这里只缓存参数, 不修改、不重发。
              if (e.cmd === 'fight_endlevel') {
                try { BATTLE.captureEndlevel(e.params || e); } catch (_) {}
              }
            }
          } catch (_) {}
          return origSend.apply(this, arguments);
        };
        if (typeof proto.sendAsync === 'function') {
          var origAsync = proto.sendAsync;
          proto.sendAsync = function (e) {
            try { client = this; } catch (_) {}
            return origAsync.apply(this, arguments);
          };
        }
        var origRecv = proto.doReceive;
        proto.doReceive = function (e) {
          try {
            client = this;
            // 心跳/ack 走 doSend 而非 send, cmd 以 _sys/ 开头, 这里不回灌业务分发
            if (e && e.cmd && !(typeof e.cmd === 'string' && e.cmd.indexOf('_sys/') === 0)) {
              var data = null;
              try { data = e.rawData; } catch (_) {}   // getter: 已解码的响应体
              var pack = { cmd: e.cmd, code: e.code, data: data === undefined ? null : data };
              // 只对战斗类包记录原始结构(doReceive 是热路径, 其余包不做任何额外开销)
              if (typeof e.cmd === 'string' && e.cmd.indexOf('fight_') === 0) pack.raw = brief(e, 1);
              WS.feed(pack);
            }
          } catch (_) {}
          return origRecv.apply(this, arguments);
        };
        log('已挂钩游戏协议客户端 send/doReceive, 通道就绪');
        WS.attach();
      } catch (e) { log('挂钩失败', e); }
    }

    function scanModule(mod) {
      if (protoPatched || !mod || typeof mod !== 'object') return;
      var keys;
      try { keys = Object.keys(mod); } catch (e) { return; }
      for (var i = 0; i < keys.length; i++) {
        var v;
        try { v = mod[keys[i]]; } catch (e) { continue; }
        if (typeof v === 'function' && v.prototype && looksLikeProto(v.prototype)) { patchProto(v.prototype); return; }
      }
    }

    function drainQueue(batch) {
      var n = 0;
      while (moduleQueue.length && n < batch) {
        scanModule(moduleQueue.shift());
        n++;
        if (protoPatched) break;
      }
      return protoPatched;
    }

    function enqueue(mod) {
      if (protoPatched || !mod || typeof mod !== 'object') return;
      if (moduleQueue.length < MAX_QUEUE) moduleQueue.push(mod);
    }

    function wrapRequire(fn) {
      if (!fn || fn.__sbWrapped__) return fn;
      var wrapped = function () {
        var mod = fn.apply(this, arguments);
        try { enqueue(mod); } catch (e) {}
        return mod;
      };
      wrapped.__sbWrapped__ = true;
      try { W.__require = wrapped; } catch (e) {}
      return wrapped;
    }

    function install() {
      if (typeof W.__require === 'function') { wrapRequire(W.__require); return; }
      try {
        var stored;
        Object.defineProperty(W, '__require', {
          configurable: true,
          get: function () { return stored; },
          set: function (fn) { stored = fn; if (typeof fn === 'function') wrapRequire(fn); }
        });
      } catch (e) {}
    }

    function sceneUp() {
      try { return !!(W.cc && W.cc.director && W.cc.director.getScene && W.cc.director.getScene()); }
      catch (e) { return false; }
    }

    function startScan() {
      if (scanStarted) return;
      scanStarted = true;
      var ticks = 0;
      var iv = setInterval(function () {
        ticks++;
        if (drainQueue(200)) { clearInterval(iv); moduleQueue.length = 0; return; }
        // 队列已排空: 每 ~3s 用常见模块名兜底探测一次(启动已完成才安全)
        if (!moduleQueue.length && ticks % 20 === 0) {
          var names = ['net', 'rpc', 'socket', 'WebSocketClient', 'network', 'ws', 'index-net'];
          for (var i = 0; i < names.length && !protoPatched; i++) {
            try { scanModule(W.__require(names[i])); } catch (e) {}
          }
          if (protoPatched) clearInterval(iv);
        }
        if (ticks > 2000) clearInterval(iv);   // 5 分钟上限, 避免长驻定时器
      }, 150);
      // 场景就绪即提前开始扫描, 不必死等定时器
      var s = setInterval(function () {
        if (!sceneUp()) return;
        clearInterval(s);
        drainQueue(200);
        if (protoPatched) clearInterval(iv);
      }, 300);
      setTimeout(function () { clearInterval(s); }, 120000);
    }

    return {
      install: install,
      startScan: startScan,
      get client() { return client; },
      isReady: function () { return !!client; },
      send: function (msg) {
        if (!client || typeof client.send !== 'function') return Promise.reject(new Error('游戏协议客户端未就绪'));
        try { client.send(msg); return Promise.resolve(true); } catch (e) { return Promise.reject(e); }
      }
    };
  })();

  var ADAPTER = {
    // 拿到的是游戏协议客户端(具备 send), 不是裸 WebSocket
    getGameWs: function () { return BRIDGE.client; },
    // 若游戏客户端是 Electron, 这里是 electronAPI; 浏览器环境返回 null
    getElectronAPI: function () { return (W && W.electronAPI) || null; },
    // 原 readRoleIdFromGame: 先取账号上下文, 再退回客户端自身字段
    readRoleId: function () {
      try { var v = localStorage.getItem('current_bin_id'); if (v) return v; } catch (e) {}
      try { var c = BRIDGE.client; if (c && c.roleId) return c.roleId; } catch (e) {}
      return null;
    },
    // 原 isGameSessionReady / waitForGameReady
    isSessionReady: function () { return BRIDGE.isReady(); },
    // 原 ensureWsSendAsync
    send: function (msg) { return BRIDGE.send(msg); }
  };

  // ======================= 1) 配置 (原: Conf_/_name_/_desc_/ACT_/skin_/emojiConf_/MULTI_) =======================
  var KEY_PREFIX = 'simBattle.';
  var CONF_PREFIXES = ['Conf_', '_name_', '_desc_', 'ACT_', 'skin_', 'emojiConf_', 'MULTI_'];

  var CONF = (function () {
    function realKey(k) { return KEY_PREFIX + k; }
    return {
      get: function (k, dft) {
        try {
          var v = (typeof GM_getValue === 'function') ? GM_getValue(realKey(k)) : localStorage.getItem(realKey(k));
          return (v === undefined || v === null || v === '') ? dft : v;
        } catch (e) { return dft; }
      },
      set: function (k, v) {
        try {
          if (typeof GM_setValue === 'function') GM_setValue(realKey(k), v);
          else localStorage.setItem(realKey(k), v);
        } catch (e) {}
      },
      del: function (k) {
        try {
          if (typeof GM_deleteValue === 'function') GM_deleteValue(realKey(k));
          else localStorage.removeItem(realKey(k));
        } catch (e) {}
      },
      // 按原脚本的前缀规则列出全部配置键
      keys: function () {
        var out = [];
        try {
          for (var i = 0; i < localStorage.length; i++) {
            var k = localStorage.key(i);
            if (!k || k.indexOf(KEY_PREFIX) !== 0) continue;
            var bare = k.slice(KEY_PREFIX.length);
            for (var j = 0; j < CONF_PREFIXES.length; j++) {
              if (bare.indexOf(CONF_PREFIXES[j].replace(/^\^/, '')) === 0) { out.push(bare); break; }
            }
          }
        } catch (e) {}
        return out;
      }
    };
  })();

  // ======================= 2) 会话: 角色/地图/就绪 (原: readRoleIdFromGame/isGameSessionReady) =======================
  var SESSION = {
    roleId: null,
    mapId: null,
    ready: false,

    refresh: function () {
      SESSION.roleId = ADAPTER.readRoleId();
      SESSION.ready = ADAPTER.isSessionReady();
      return SESSION.roleId;
    },
    // 原 waitForGameReady: 轮询直到具备会话
    waitUntilReady: function (timeoutMs) {
      timeoutMs = timeoutMs || 30000;
      var t0 = Date.now();
      return new Promise(function (resolve) {
        (function tick() {
          SESSION.refresh();
          if (SESSION.ready && SESSION.roleId) return resolve(true);
          if (Date.now() - t0 > timeoutMs) return resolve(false);
          setTimeout(tick, 500);
        })();
      });
    }
  };

  // ======================= 3) WS 通道 + 消息分发 (原: getGameWs/ensureWsSendAsync/gameResults) =======================
  var WS = {
    ready: false,
    queue: [],
    handlers: [],   // {type, fn}
    cmds: Object.create(null),   // 0.6.2: 已见协议命令名(供速战 cmd 枚举, 只读不发)

    // 桥接层挂钩成功(拿到游戏协议客户端)后调用
    attach: function () {
      if (WS.ready) return;
      WS.ready = true;
      log('游戏通道就绪, 冲刷待发队列', WS.queue.length);
      var q = WS.queue.splice(0);
      q.forEach(function (m) { WS.send(m).catch(function () {}); });
    },
    send: function (msg) {
      if (!WS.ready || !BRIDGE.isReady()) { WS.queue.push(msg); return Promise.resolve(false); }
      return ADAPTER.send(msg);
    },
    on: function (type, fn) {
      var h = { type: type, fn: fn };
      WS.handlers.push(h);
      return h;   // 返回句柄, 便于 stop 时精确解绑(替换模块用)
    },
    off: function (type, fn) {
      if (!type && !fn) { WS.handlers.length = 0; return; }
      for (var i = WS.handlers.length - 1; i >= 0; i--) {
        var h = WS.handlers[i];
        if (!h) continue;
        if ((!type || h.type === type) && (!fn || h.fn === fn)) WS.handlers.splice(i, 1);
      }
    },
    // 桥接层把 doReceive 的响应回灌进来 (原: gameResults / mapId)
    feed: function (m) {
      if (!m) return;
      if (m.cmd) WS.cmds[m.cmd] = 1;   // 0.6.2: 记录已见 cmd, 供速战候选枚举
      if (m.raw) WS.lastRaw = m;
      if (m.raw && (m.data === null || m.data === undefined)) {
        log('战斗响应无数据: ' + m.cmd + ' code=' + m.code + ' 原始包=' + m.raw);
      }
      if (m.data && typeof m.data === 'object' && m.data.mapId !== undefined) SESSION.mapId = m.data.mapId;
      REQ.resolve(m.cmd, m.data, m.code);
      BATTLE.observe(m.cmd, m.data, m.code);
      WS.dispatch({ cmd: m.cmd, code: m.code, data: m.data });
    },
    dispatch: function (raw) {
      var msg = raw;
      if (typeof raw === 'string') { try { msg = JSON.parse(raw); } catch (e) { return; } }
      if (!msg || typeof msg !== 'object') return;
      var type = msg.type || msg.cmd || msg.act || msg.ACT;
      if (!type) return;
      // 响应包通常带 resp 后缀(如 fight_endlevelresp), 解绑/订阅时统一用基础名匹配
      var baseType = String(type).replace(/resp$/i, '');
      // 原脚本: mapId 与 gameResults 的追踪
      if (msg.mapId !== undefined) SESSION.mapId = msg.mapId;
      WS.handlers.forEach(function (h) {
        if (!h.type || h.type === type || h.type === baseType) { try { h.fn(msg); } catch (e) {} }
      });
    }
  };

  // ======================= 3.5) 主动请求 + 等响应 (原: ensureWsSendAsync) =======================
  var REQ = {
    pending: Object.create(null),
    seq: 0,
    _remove: function (cmd, item) {
      var list = REQ.pending[cmd];
      if (!list) return;
      var i = list.indexOf(item);
      if (i >= 0) list.splice(i, 1);
      if (!list.length) delete REQ.pending[cmd];
    },
    // doReceive 回灌时调用: 精确 cmd 与去 resp 后缀的 base 都尝试唤醒
    resolve: function (cmd, data, code) {
      if (!cmd) return;
      var hit = function (key) {
        var list = REQ.pending[key];
        if (!list || !list.length) return false;
        var item = list.shift();
        if (!list.length) delete REQ.pending[key];
        clearTimeout(item.timer);
        item.resolve({ cmd: key, data: data, code: code });
        return true;
      };
      if (hit(cmd)) return;
      var base = String(cmd).replace(/resp$/i, '');
      if (base !== cmd) hit(base);
    },
    call: function (cmd, params, timeoutMs) {
      return new Promise(function (resolve, reject) {
        var c = BRIDGE.client;
        if (!c || typeof c.send !== 'function') return reject(new Error('游戏连接未就绪'));
        var item = { resolve: resolve, timer: null };
        (REQ.pending[cmd] || (REQ.pending[cmd] = [])).push(item);
        item.timer = setTimeout(function () {
          REQ._remove(cmd, item);
          reject(new Error('请求超时: ' + cmd));
        }, timeoutMs || 15000);
        try {
          var pkt = { ack: 0, cmd: cmd, params: params || {}, seq: Date.now() + (REQ.seq++ % 1000) };
          var ret = typeof c.send === 'function' ? c.send(pkt) : (c.sendAsync ? c.sendAsync(pkt) : null);
          if (ret && typeof ret.catch === 'function') ret.catch(function () {});
        } catch (err) {
          REQ._remove(cmd, item);
          reject(err);
        }
      });
    }
  };

  // ======================= 3.6) 战斗观察: calcleveltime / level 响应捕获 =======================
  function pickField(source, keys) {
    var objs = [source, source && source.body, source && source.role, source && source.body && source.body.role];
    for (var i = 0; i < objs.length; i++) {
      var o = objs[i];
      if (!o || typeof o !== 'object') continue;
      for (var k = 0; k < keys.length; k++) {
        var v = o[keys[k]];
        if (v !== undefined && v !== null && v !== '') return v;
      }
    }
    return undefined;
  }

  // 深层找字段: battleData 可能挂在 data / body / body.data 等任意一层(0.5.2 只查了顶层)
  function deepFind(obj, key, maxDepth) {
    var seen = 0;
    function walk(o, d) {
      if (!o || typeof o !== 'object' || d > (maxDepth || 3) || seen++ > 300) return null;
      var v = null;
      try { v = o[key]; } catch (e) { v = null; }
      if (v !== undefined && v !== null && v !== '') return v;
      var ks;
      try { ks = Object.keys(o); } catch (e) { return null; }
      for (var i = 0; i < ks.length; i++) {
        var r = null;
        try { r = walk(o[ks[i]], d + 1); } catch (e) { r = null; }
        if (r !== null && r !== undefined) return r;
      }
      return null;
    }
    return walk(obj, 0);
  }

  var BATTLE = {
    lastStart: null,  // fight_startlevelresp 原始 data(带 battleData.version)
    lastInput: null,  // battleData(本地模拟的输入)
    lastEnd: null,    // 0.6.7: 客户端自己发出的 fight_endlevel 参数 {params, at, levelId}
    lastEndResp: null,// 0.6.7: fight_endlevelresp 摘要 {at, code, nextLevel, rewarded, data}
    version: null,
    lastLevel: 0,
    battleTime: 0,
    src: '',

    // 从任意响应里抓 battleData: 4.7.2/PushingLevels 均以 fight_startlevel 返回的 battleData.version 为准
    captureInput: function (from, data) {
      if (!data || typeof data !== 'object') return null;
      var bd = null;
      try { bd = data.battleData || deepFind(data, 'battleData'); } catch (e) { bd = null; }
      if (!bd || typeof bd !== 'object') return null;
      var same = BATTLE.lastInput === bd;
      BATTLE.lastInput = bd;
      BATTLE.src = from;
      if (bd.version !== undefined && bd.version !== null) BATTLE.version = bd.version;
      if (!same) {
        log('战斗数据来源: ' + from + ' battleData✓ version=' + (BATTLE.version || '--') +
            ' 字段=' + brief(bd, 1));
        if (!BATTLE.shapeLogged) { BATTLE.shapeLogged = true; BATTLE.logShape(bd); }
      }
      return bd;
    },

    // 0.5.5: 打印双方队伍的真实形态(数组/对象/键/元素字段), 定位 GET_BATTLE 读 id 的来源
    logShape: function (bd) {
      function teamInfo(side) {
        if (!side || typeof side !== 'object') return 'null';
        var t = side.team;
        var n = 0, first = '--';
        if (Array.isArray(t)) {
          n = t.length;
          var it = t[0];
          first = it && typeof it === 'object' ? 'itemKeys=' + Object.keys(it).join('/') : 'itemType=' + typeof it;
        } else if (t && typeof t === 'object') {
          var ks = Object.keys(t);
          n = ks.length;
          var v0 = t[ks[0]];
          first = 'key=' + ks[0] + ' itemKeys=' +
                  (v0 && typeof v0 === 'object' ? Object.keys(v0).join('/') : 'itemType=' + typeof v0);
        }
        return 'keys=' + Object.keys(side).join('/') + ' team=' + (Array.isArray(t) ? 'Array' : typeof t) +
               '(' + n + ') ' + first;
      }
      log('battleData 结构: leftTeam{' + teamInfo(bd.leftTeam) + '} rightTeam{' + teamInfo(bd.rightTeam) + '}');
    },

    // Boss 兜底: calc 无 bossName 时, 从 battleData.options 里找(取不到就保持 --)
    bossFromInput: function () {
      var bd = BATTLE.lastInput;
      if (!bd) return '';
      var o = bd.options || {};
      var v = o.bossName || o.boss || '';
      return typeof v === 'string' ? v : '';
    },

    // 0.6.7: 缓存客户端自己发出的结算参数(只读, 不构造/不改写)
    // outputCode 是 32 位 hex 的战斗完整性校验串, 很可能被服务端校验(此前 "战斗不一致" 就是这类),
    // 所以我们绝不自己拼结算包 —— 只用客户端已经算好的这一份。
    captureEndlevel: function (params) {
      if (!params || typeof params !== 'object') return;
      var p = params;
      try { if (params.params && typeof params.params === 'object') p = params.params; } catch (e) {}
      var lv = Number(p.levelId) || 0;
      BATTLE.lastEnd = { params: p, at: Date.now(), levelId: lv };
      if (lv) BATTLE.lastLevel = lv;
      if (p.battleTime !== undefined) BATTLE.battleTime = Number(p.battleTime) || BATTLE.battleTime;
      log('捕获客户端结算 fight_endlevel: 关卡=' + (lv || '--') +
          ' isFailed=' + p.isFailed +
          ' battleTime=' + (p.battleTime || '--') + 'ms' +
          ' tapTimes=' + (Array.isArray(p.tapTimes) ? p.tapTimes.length : '--') +
          ' autoTapTimes=' + (Array.isArray(p.autoTapTimes) ? p.autoTapTimes.length : '--') +
          ' outputCode=' + (p.outputCode ? String(p.outputCode).slice(0, 8) + '…' : '--'));
    },

    observe: function (cmd, data, code) {
      if (!cmd || !data || typeof data !== 'object') return;
      var c = String(cmd);
      if (c.indexOf('fight_startlevel') >= 0) {
        BATTLE.lastStart = data;
        if (!BATTLE.captureInput('fight_startlevel', data)) {
          log('startlevel 响应无 battleData, 结构=' + brief(data, 2));
        }
      } else if (c.indexOf('fight_endlevelresp') >= 0) {
        // 0.6.7: 结算回包摘要, 用于二次确认(role.levelId 前进 / levelReward[levelId] 存在)
        var role = (data.role && typeof data.role === 'object') ? data.role : {};
        var next = Number(role.levelId) || 0;
        var lv = Number(BATTLE.lastEnd && BATTLE.lastEnd.levelId) || 0;
        var rewarded = false;
        try { rewarded = !!(lv && role.levelReward && role.levelReward[String(lv)] !== undefined); } catch (e) {}
        BATTLE.lastEndResp = { at: Date.now(), code: code, data: data, nextLevel: next, rewarded: rewarded };
        log('结算回包 fight_endlevelresp: code=' + code + ' levelId=' + (next || '--') +
            (rewarded ? ' 关卡奖励✓' : ' 关卡奖励✗'));
      } else if (!BATTLE.lastInput && c.indexOf('fight') >= 0) {
        // 其它战斗包(如 fight_getbattle)也可能带 battleData, 未拿到前顺手抓一份
        BATTLE.captureInput(c, data);
      }
    }
  };

  // ======================= 3.7) 战斗结果桥 (0.6.2: 枚举速战候选 + 立即结算探测) =======================
  // 0.6.1 直接按名字调 manager-factory.QUICK_BATTLE, 但 0.5.9 日志列出的真实导出只有
  // BattleManager/CREATE_BATTLE/GET_LEVEL_BATTLE/GET_SEASON_LEVEL_BATTLE/PAUSE_*/RESUME_*/CONTINUE_*,
  // 没有 QUICK_BATTLE。0.6.2 改为「枚举再命中」: 模块注册表/模块导出与原型、BattleManager、
  // GET_LEVEL_BATTLE 实例原型、协议 cmd 全部用 getOwnPropertyNames 扫一遍并打印候选项,
  // 只对第一个看起来是"立即结算"的候选调用一次; 没有候选就立即 fight_level 探测并给明确结论。
  var FAST_ON = true;   // 0.6.7: 保留开关(仅影响调试入口), 主流程固定读客户端 fight_endlevel
  var CAND_RE = /QUICK|FAST|SKIP|SIMULATE|AUTOFIGHT|AUTO_BATTLE|INSTANT|FINISH|SETTLE|COMPLETE|ENDBATTLE|END_BATTLE|SETRESULT|SET_RESULT/i;
  var CAND_REJECT_RE = /PAUSE|RESUME|CONTINUE|SPEED|TIME_SCALE|TIMESCALE|CREATE|GET_|TUTORIAL|GUIDE|LOADING|ANIM|ACHIEVE/i;
  var CMD_FAST_RE = /quick|fast|skip|settle|instant|finish|complete/i;
  var ENGINE = {
    running: false,   // ACT.start 用; 真实对局由 RUN 的推关循环管理, 这里恒为 false
    cancel: false,
    _cands: [],
    _battle: null,
    _battleBd: null,
    _lastCall: null,
    _managerInst: null,
    _attempts: [],
    _hitLabel: '',
    _enumLogged: false,
    _enumNames: null,
    _emptyLogged: false,
    _cmdLogged: false,
    _scanFixed: false,   // 首次扫到战斗实例后固定候选, 后续开战不再重复创建实例扫描
    _usedSig: '',        // 0.6.6: 已消费过的 battleResultStr 签名, 防止上一局结果残留导致反复重置
    // 0.6.7: 结果只来自客户端自己的 fight_endlevel 参数(isFailed=true 才是失败)
    result: function () {
      var p = BATTLE.lastEnd && BATTLE.lastEnd.params;
      if (!p) return null;
      var failed = (p.isFailed === true || p.isFailed === 1 || p.isFailed === 'true');
      return {
        win: !failed,
        rounds: Number(p.battleTime) || 0,   // 这里沿用字段名, 值单位为 ms
        level: Number(p.levelId) || (BATTLE.lastLevel || 0),
        raw: p
      };
    },
    available: function () { return !!ENGINE.result(); },
    // 游戏自身的战斗管理器(真实模块名, 见 nightmare-skip.js: getBattleManager)
    manager: function () {
      try {
        var r = (typeof W.__require === 'function') ? W.__require('manager-factory') : null;
        return r || null;
      } catch (e) { return null; }
    },
    // 从战斗对象读结算: battleResultStr(JSON 字符串) 或 getBattleResult()
    read: function (b) {
      if (!b) return null;
      var rs = null;
      try { rs = b.battleResultStr; } catch (e) {}
      if (typeof rs === 'string' && rs) { try { rs = JSON.parse(rs); } catch (e) { rs = null; } }
      var win = (rs && typeof rs === 'object') ? pickField(rs, ['isWin', 'win', 'success']) : undefined;
      var fr = (rs && typeof rs === 'object') ? Number(pickField(rs, ['totalFrame', 'frame'])) : 0;
      if (win !== undefined) return { win: Boolean(win), frame: fr || 0, rounds: 0 };
      try {
        if (typeof b.getBattleResult === 'function') {
          var g = b.getBattleResult();
          var w2 = g ? pickField(g, ['isWin', 'win', 'success']) : undefined;
          if (w2 !== undefined) return { win: Boolean(w2), frame: Number(pickField(g, ['totalFrame', 'frame'])) || 0, rounds: 0 };
        }
      } catch (e) {}
      return null;
    },
    // battleResultStr 原始文本, 用于打印调用前后的变化(空字符串也保留长度)
    rawResult: function (b) {
      if (!b) return '';
      try {
        var rs = b.battleResultStr;
        if (typeof rs === 'string') return rs;
        if (rs && typeof rs === 'object') return JSON.stringify(rs);
      } catch (e) {}
      return '';
    },
    // 枚举可访问的模块: __require 的注册表/缓存属性 + 常见全局模块表 + 已知真实模块名
    moduleSources: function () {
      var out = [], seen = [];
      function add(name, obj, expand) {
        if (!obj || (typeof obj !== 'object' && typeof obj !== 'function')) return;
        if (seen.indexOf(obj) >= 0) return;
        seen.push(obj);
        out.push({ name: name, obj: obj });
        if (!expand) return;
        // 注册表可能是 Map: forEach 内的 value 才是模块对象
        if (typeof obj.forEach === 'function' && typeof obj.get === 'function') {
          var cnt = 0;
          obj.forEach(function (v, k) {
            if (cnt++ >= 300) return;
            if (v && (typeof v === 'object' || typeof v === 'function') && seen.indexOf(v) < 0) {
              seen.push(v);
              out.push({ name: name + ':' + String(k), obj: v });
              try {
                var mex = v.exports;
                if (mex && (typeof mex === 'object' || typeof mex === 'function') && seen.indexOf(mex) < 0) {
                  seen.push(mex);
                  out.push({ name: name + ':' + String(k) + '.exports', obj: mex });
                }
              } catch (e) {}
            }
          });
          return;
        }
        var keys = [];
        try { keys = Object.keys(obj); } catch (e) { keys = []; }
        for (var i = 0; i < keys.length && i < 300; i++) {
          var v = null;
          try { v = obj[keys[i]]; } catch (e) { v = null; }
          if (v && (typeof v === 'object' || typeof v === 'function') && seen.indexOf(v) < 0) {
            seen.push(v);
            out.push({ name: name + ':' + keys[i], obj: v });
            // 模块记录常见形态 {exports:{...}}: 再下探一层, 否则只扫到记录壳
            try {
              var ex = v.exports;
              if (ex && (typeof ex === 'object' || typeof ex === 'function') && seen.indexOf(ex) < 0) {
                seen.push(ex);
                out.push({ name: name + ':' + keys[i] + '.exports', obj: ex });
              }
            } catch (e) {}
          }
        }
      }
      var req = W.__require;
      if (typeof req === 'function') {
        var rk = ['registry', 'cache', 'caches', '_cache', 'modules', '_modules', 'moduleCache', '_moduleCache', 'm', '_m'];
        for (var i = 0; i < rk.length; i++) {
          var v = null;
          try { v = req[rk[i]]; } catch (e) { v = null; }
          if (v && (typeof v === 'object' || typeof v === 'function')) add('__require.' + rk[i], v, true);
        }
        try {
          var ok = Object.getOwnPropertyNames(req);
          for (var j = 0; j < ok.length; j++) {
            var key = ok[j];
            if (key === 'prototype' || key === 'length' || key === 'name' || key === 'arguments' || key === 'caller') continue;
            var vv = null;
            try { vv = req[key]; } catch (e) { vv = null; }
            if (vv && typeof vv === 'object') add('__require.' + key, vv, true);
          }
        } catch (e) {}
      }
      var gk = ['__modules', '__moduleCache', '__requireCache', '__cocosModules'];
      for (var g = 0; g < gk.length; g++) {
        try { if (W[gk[g]]) add(gk[g], W[gk[g]], true); } catch (e) {}
      }
      // 0.5.9 日志 / 十殿补丁里出现过的真实模块名(非盲猜), 用于注册表拿不到时补齐
      var known = ['manager-factory', 'NightmareBattlePanel', 'BattleManager'];
      if (typeof req === 'function') {
        for (var m = 0; m < known.length; m++) {
          try { var mod = req(known[m]); if (mod) add(known[m], mod, true); } catch (e) {}
        }
      }
      return out;
    },
    // 对一个对象及其原型链做 getOwnPropertyNames 过滤; protoOnly 时 depth0 也标为「原型」
    scanObject: function (name, obj, out, limit, protoOnly, thisArg) {
      if (!obj || (typeof obj !== 'object' && typeof obj !== 'function')) return;
      var self = thisArg || obj;
      var cur = obj, depth = 0;
      while (cur && depth < 3 && out.length < limit) {
        var names = [];
        try { names = Object.getOwnPropertyNames(cur); } catch (e) { names = []; }
        for (var i = 0; i < names.length && out.length < limit; i++) {
          var n = names[i];
          if (!CAND_RE.test(n) || CAND_REJECT_RE.test(n)) continue;
          var fn = null;
          try { fn = cur[n]; } catch (e) { fn = null; }
          if (typeof fn !== 'function') continue;
          // 类构造器(prototype 上还有方法)不是"立即结算"调用, 跳过; 实例/已知类原型另行扫描
          if (fn.prototype) {
            var pn = 0;
            try { pn = Object.getOwnPropertyNames(fn.prototype).length; } catch (e) { pn = 0; }
            if (pn > 1) continue;
          }
          var dup = false;
          for (var d = 0; d < out.length; d++) {
            if (out[d].module === name && out[d].method === n) { dup = true; break; }
          }
          if (dup) continue;
          out.push({
            module: name, method: n,
            source: (depth === 0 && !protoOnly) ? '导出' : '原型',
            owner: self, fn: fn
          });
        }
        cur = Object.getPrototypeOf(cur);
        depth++;
      }
      // 导出的类: 还要扫它的 prototype(实机方法通常都在这里)
      if (typeof obj === 'function' && obj.prototype && out.length < limit) {
        ENGINE.scanObject(name, obj.prototype, out, limit, true);
      }
    },
    // 战斗世界实例: GET_LEVEL_BATTLE -> GET_SEASON_LEVEL_BATTLE -> GET_BATTLE (按顺序取第一个)
    getBattleInstance: function (bd) {
      if (!bd) return null;
      if (bd !== ENGINE._battleBd) { ENGINE._battle = null; ENGINE._battleBd = bd; }
      if (ENGINE._battle) return ENGINE._battle;
      var bm = ENGINE.manager();
      if (!bm) return null;
      var names = ['GET_LEVEL_BATTLE', 'GET_SEASON_LEVEL_BATTLE', 'GET_BATTLE'];
      for (var i = 0; i < names.length && !ENGINE._battle; i++) {
        try {
          if (typeof bm[names[i]] === 'function') {
            var r = bm[names[i]]({ battleData: bd });
            if (r) ENGINE._battle = r;
          }
        } catch (e) {}
      }
      return ENGINE._battle;
    },
    scanCandidates: function (battleData) {
      if (ENGINE._scanFixed && ENGINE._cands.length) return ENGINE._cands;
      var out = [], limit = 30;
      var sources = ENGINE.moduleSources();
      for (var i = 0; i < sources.length && out.length < limit; i++) {
        ENGINE.scanObject(sources[i].name, sources[i].obj, out, limit, false, sources[i].obj);
      }
      var bm = ENGINE.manager();
      if (bm && out.length < limit) {
        ENGINE.scanObject('manager-factory', bm, out, limit, false, bm);
        try {
          if (bm.BattleManager) ENGINE.scanObject('manager-factory.BattleManager', bm.BattleManager, out, limit, false);
        } catch (e) {}
      }
      // 战斗世界实例: GET_LEVEL_BATTLE 返回对象, 实例方法按「原型」标注
      var bd = battleData || BATTLE.lastInput;
      var inst = ENGINE.getBattleInstance(bd);
      if (inst && out.length < limit) {
        ENGINE.scanObject('battleInstance', inst, out, limit, true, inst);
      }
      ENGINE._cands = out;
      if (out.length && ENGINE._battle) ENGINE._scanFixed = true;
      return out;
    },
    // 协议命令名: 只列名字, 不发送(列出会改变服务端状态的请求是禁止的)
    scanCmds: function () {
      var out = [], seen = {};
      function hit(n) {
        if (typeof n !== 'string' || !n || !CMD_FAST_RE.test(n) || seen[n]) return;
        seen[n] = 1;
        if (out.length < 30) out.push(n);
      }
      try { for (var c in WS.cmds) hit(c); } catch (e) {}
      try { if (WS.lastSent && WS.lastSent.cmd) hit(WS.lastSent.cmd); } catch (e) {}
      var gk = ['__cmdMap', '__cmdmap', 'CMD_MAP', 'cmdMap', 'CommandMap', 'commands',
                '__commands', 'NET_CMD', 'NET_CMD_MAP', 'PROTO', 'PROTOCOL'];
      for (var i = 0; i < gk.length; i++) {
        var o = null;
        try { o = W[gk[i]]; } catch (e) { o = null; }
        if (!o || (typeof o !== 'object' && typeof o !== 'function')) continue;
        var names = [];
        try { names = Object.getOwnPropertyNames(o); } catch (e) { names = []; }
        for (var j = 0; j < names.length && j < 400; j++) {
          hit(names[j]);
          var v = null;
          try { v = o[names[j]]; } catch (e) { v = null; }
          if (typeof v === 'string') hit(v);
        }
      }
      return out;
    },
    // 候选枚举结果同一进程只打印一次; 之后只打印新增项, 避免每场重复 18 条
    logCandidates: function (list, atStartup) {
      if (!list || !list.length) {
        if (!ENGINE._emptyLogged) {
          ENGINE._emptyLogged = true;
          log(atStartup ? '启动速战候选: 0 条（模块可能未加载，进入战斗后再扫）' : '本构建无速战接口');
        }
        return;
      }
      var names = ENGINE._enumNames || (ENGINE._enumNames = {});
      var fresh = [];
      for (var i = 0; i < list.length && i < 30; i++) {
        var key = list[i].module + '|' + list[i].method + '|' + list[i].source;
        if (!names[key]) { names[key] = 1; fresh.push(list[i]); }
      }
      if (!ENGINE._enumLogged) {
        ENGINE._enumLogged = true;
        log('速战候选: ' + list.length + ' 条' + (atStartup ? '(启动扫描)' : '') + '（本进程只打印这一次）');
      } else if (!fresh.length) {
        return;
      } else {
        log('速战候选(新增): ' + fresh.length + ' 条');
      }
      for (var j = 0; j < fresh.length; j++) {
        log('速战候选: ' + fresh[j].module + '|' + fresh[j].method + '|来源=' + fresh[j].source);
      }
      if (!ENGINE._cmdLogged) {
        ENGINE._cmdLogged = true;
        var cmds = ENGINE.scanCmds();
        if (cmds.length) log('速战候选(cmd): ' + cmds.slice(0, 10).join(', '));
      }
    },
    // 四项快照: getBattleResult() / battleResultStr / totalFrame / _shutdown
    battleSnap: function (b) {
      var g = null, gErr = null;
      try { if (b && typeof b.getBattleResult === 'function') g = b.getBattleResult(); } catch (e) { gErr = e; }
      var rs = '';
      try {
        if (b) {
          var r = b.battleResultStr;
          rs = typeof r === 'string' ? r : (r ? JSON.stringify(r) : '');
        }
      } catch (e) {}
      var tf = null; try { if (b) tf = b.totalFrame; } catch (e) {}
      var sd = null; try { if (b) sd = b._shutdown; } catch (e) {}
      return { get: g, getErr: gErr, rs: rs, tf: tf, sd: sd };
    },
    snapText: function (s) {
      var g = s.getErr ? '异常' : (s.get && typeof s.get === 'object' ? brief(s.get, 1) : String(s.get));
      var sd = (s.sd && typeof s.sd === 'object') ? brief(s.sd, 1) : String(s.sd);
      return 'getBattleResult=' + g + ', battleResultStr=' + s.rs.length + 'B, totalFrame=' + s.tf + ', _shutdown=' + sd;
    },
    // 从快照/实例提取胜负: getBattleResult -> battleResultStr -> BattleResult -> _shutdown
    winOf: function (b, snap) {
      var srcs = [];
      if (snap) {
        if (snap.get && typeof snap.get === 'object') srcs.push(snap.get);
        if (snap.sd && typeof snap.sd === 'object') srcs.push(snap.sd);
        if (snap.rs) { try { srcs.push(JSON.parse(snap.rs)); } catch (e) {} }
      }
      try { if (b && b.BattleResult && typeof b.BattleResult === 'object') srcs.push(b.BattleResult); } catch (e) {}
      for (var i = 0; i < srcs.length; i++) {
        var w = pickField(srcs[i], ['isWin', 'win', 'success']);
        if (w !== undefined) {
          return {
            win: Boolean(w),
            rounds: Number(pickField(srcs[i], ['round', 'rounds', 'totalRound'])) || 0,
            frame: Number(pickField(srcs[i], ['totalFrame', 'frame'])) || Number(snap && snap.tf) || 0
          };
        }
      }
      return null;
    },
    // ============ 0.6.6: 以战斗世界 battleResultStr 为主判定路径 ============
    // 证据(AI之王 4.7.2 抓取): 每 ~5s 调 manager-factory.GET_LEVEL_BATTLE(无参) 读 battleResultStr,
    // 稳定 3225B, 全程不调用 QUICK_BATTLE / quickBattle / endBattle。
    // 解析顺序: JSON 顶层 win/isWin/success -> result/battleResult/data/battle 子对象 ->
    //           数组/帧日志末条 -> leftHp/rightHp 数值比较; 都解析不出就打印原文前 600 字与键名。
    winFromObject: function (o, depth) {
      var d = depth || 0;
      if (!o || typeof o !== 'object' || d > 3) return null;
      var names = ['isWin', 'win', 'success'];
      for (var i = 0; i < names.length; i++) {
        var v = null;
        try { v = o[names[i]]; } catch (e) { v = null; }
        var wv = null;
        if (typeof v === 'boolean') wv = v;
        else if (v === 0 || v === 1) wv = Boolean(v);          // 服务端常用 0/1
        else if (v === 'true' || v === 'false') wv = (v === 'true');
        else if (v === '0' || v === '1') wv = (v === '1');
        if (wv !== null) {
          return {
            win: wv,
            rounds: Number(pickField(o, ['round', 'rounds', 'totalRound'])) || 0,
            frame: Number(pickField(o, ['totalFrame', 'frame', 'lastFrame'])) || 0,
            src: names[i]
          };
        }
      }
      var subs = ['result', 'battleResult', 'data', 'battle'];
      for (var j = 0; j < subs.length; j++) {
        var sub = null;
        try { sub = o[subs[j]]; } catch (e) { sub = null; }
        var h = ENGINE.winFromObject(sub, d + 1);
        if (h) { h.src = subs[j] + '.' + h.src; return h; }
      }
      // 数组 / 帧日志: 只看最后一条(结算帧)
      var arrs = [];
      if (Array.isArray(o)) arrs.push(o);
      var akeys = ['frames', 'logs', 'records', 'rounds', 'steps', 'events', 'list'];
      for (var k = 0; k < akeys.length; k++) {
        var a = null;
        try { a = o[akeys[k]]; } catch (e) { a = null; }
        if (Array.isArray(a) && a.length) arrs.push(a);
      }
      for (var m = 0; m < arrs.length; m++) {
        var h2 = ENGINE.winFromObject(arrs[m][arrs[m].length - 1], d + 1);
        if (h2) { h2.src = '末帧.' + h2.src; return h2; }
      }
      // 兜底: 双方血量都是数字时按大小判
      var lh = null, rh = null;
      try { lh = deepFind(o, 'leftHp', 2); } catch (e) { lh = null; }
      try { rh = deepFind(o, 'rightHp', 2); } catch (e) { rh = null; }
      if (typeof lh === 'number' && typeof rh === 'number' && (lh > 0 || rh > 0)) {
        return { win: lh > rh, rounds: 0, frame: 0, src: 'Hp比较 left=' + lh + '/right=' + rh };
      }
      return null;
    },
    // battleResultStr -> {win,rounds,frame,src}; 空串/解析不出返回 null(由调用方打印证据)
    resultOfString: function (rs, snap) {
      var obj = null;
      if (rs && typeof rs === 'string') {
        try { obj = JSON.parse(rs); } catch (e) { obj = null; }
      }
      if (obj && typeof obj === 'object') {
        var h = ENGINE.winFromObject(obj, 0);
        if (h) return h;
      }
      // 字符串不是 JSON 时, 退回实例上的 getBattleResult()/BattleResult
      if (snap) {
        var srcs = [];
        if (snap.get && typeof snap.get === 'object') srcs.push(snap.get);
        if (snap.sd && typeof snap.sd === 'object') srcs.push(snap.sd);
        for (var i = 0; i < srcs.length; i++) {
          var h2 = ENGINE.winFromObject(srcs[i], 0);
          if (h2) { h2.src = 'getBattleResult.' + h2.src; return h2; }
        }
      }
      return null;
    },
    // 取战斗世界: 缓存实例 -> GET_LEVEL_BATTLE() -> GET_SEASON_LEVEL_BATTLE() -> GET_BATTLE()
    // -> getBattleInstance(battleData)(旧的多参形态, 仅作最后兜底)
    // passive=true 时只读已缓存实例, 不调用任何 GET_*(抓取模式下避免污染证据)
    worldInfo: function (passive) {
      var inst = null, which = '';
      if (!passive) {
        // 先按游戏自己的调用形态取最新战斗世界(无参 GET_*), 每次 plan/轮询都刷新,
        // 避免上一局的缓存实例把旧的 battleResultStr 当成本局结果
        var bm = ENGINE.manager();
        var names = ['GET_LEVEL_BATTLE', 'GET_SEASON_LEVEL_BATTLE', 'GET_BATTLE'];
        for (var i = 0; i < names.length && !inst; i++) {
          try {
            if (bm && typeof bm[names[i]] === 'function') {
              var r = bm[names[i]]();
              if (r && typeof r === 'object') { inst = r; which = names[i] + '()'; }
            }
          } catch (e) {}
        }
        if (!inst) {
          try { inst = ENGINE.getBattleInstance(BATTLE.lastInput); if (inst) which = 'GET_LEVEL_BATTLE({battleData})'; } catch (e) {}
        }
      }
      if (!inst) { inst = ENGINE._battle; which = which || (inst ? '缓存实例' : ''); }
      if (inst && !passive) ENGINE._battle = inst;
      var rs = '';
      try {
        if (inst) {
          var x = inst.battleResultStr;
          rs = typeof x === 'string' ? x : (x ? String(x) : '');
        }
      } catch (e) {}
      var parsed = null;
      if (rs) { try { parsed = ENGINE.resultOfString(rs, null); } catch (e) { parsed = null; } }
      return { exists: !!inst, which: which, len: rs.length, raw: rs, parsed: parsed };
    },
    // 解析不出时打印原文前 600 字 + 顶层键名(绝不静默)
    logUnparsed: function (rs) {
      var keys = [];
      try {
        var o = JSON.parse(rs);
        keys = Array.isArray(o) ? ['(Array ' + o.length + ')'] : Object.keys(o);
      } catch (e) { keys = ['(非JSON)']; }
      logWarn('battleResultStr 无法判定胜负: len=' + rs.length + ' keys=[' + keys.slice(0, 16).join(',') +
              '] head=' + rs.slice(0, 600).replace(/\r?\n/g, '\\n'));
    },
    // 每 1s 重读一次 battleResultStr, 最多 tries 次(0B 说明本局还没结算)
    waitResult: function (tries) {
      var n = 0, printed = false;
      return new Promise(function (resolve) {
        function check() {
          var w = null;
          try { w = ENGINE.worldInfo(); } catch (e) { w = null; }
          if (w && w.len) {
            if (w.parsed) return resolve({ hit: w.parsed, len: w.len, raw: w.raw, tries: n + 1, which: w.which });
            if (!printed) { printed = true; try { ENGINE.logUnparsed(w.raw); } catch (e) {} }
          }
          n++;
          if (!w || !w.exists || n >= (tries || 6)) return resolve(null);
          setTimeout(check, 1000);
        }
        check();
      });
    },
    // 0.6.8: 战斗是否「真的在跑」——世界存在 / 帧数前进 / 已有结果, 任一成立即视为开战
    battlePulse: function () {
      var w = null;
      try { w = ENGINE.worldInfo(false); } catch (e) { w = null; }
      var inst = ENGINE._battle;
      var frame = null;
      if (inst) {
        var keys = ['totalFrame', 'frame', 'curFrame', '_totalFrame', 'battleFrame'];
        for (var i = 0; i < keys.length; i++) {
          var v = null;
          try { v = inst[keys[i]]; } catch (e) { v = null; }
          if (typeof v === 'number' && isFinite(v)) { frame = v; break; }
        }
      }
      return { exists: !!(w && w.exists), which: w ? w.which : '', inst: inst, frame: frame, len: w ? w.len : 0 };
    },
    // 0.6.8: 只发协议不进场景时, 客户端可能不会自己跑战斗。这里尝试「开始类」入口把战斗推进到场景:
    //   战斗实例: start/startBattle/enter/enterBattle/begin/play/run/startFight
    //   战斗实例上的 Start/Enter 信号: dispatch/emit
    //   manager-factory: START_BATTLE/ENTER_BATTLE/START_LEVEL_BATTLE/BEGIN_BATTLE/PLAY_BATTLE
    // 只按白名单调用, 命中 END|SETTLE|QUICK|SKIP|FINISH|CLOSE|EXIT|STOP|PAUSE|RESUME|DESTROY 一律跳过;
    // 失败不阻断, 只返回试过哪些入口, 由调用方打印明确日志。
    enterBattle: function () {
      var tried = [], ok = null;
      var inst = ENGINE._battle;
      var bm = ENGINE.manager();
      function blocked(n) {
        return /END|SETTLE|QUICK|FAST|SKIP|FINISH|CLOSE|EXIT|STOP|PAUSE|RESUME|DESTROY|CLEAR/i.test(n);
      }
      function callFn(owner, name, label) {
        if (!owner || ok || blocked(name)) return;
        var fn = null;
        try { fn = owner[name]; } catch (e) { fn = null; }
        if (typeof fn !== 'function') return;
        if (fn.length > 1) { tried.push(label + ' 需多参(跳过)'); return; }
        try {
          var r = fn.call(owner);
          tried.push(label + ' 已调用(' + (r === undefined ? 'undefined' : typeof r) + ')');
          ok = label;
        } catch (e) {
          tried.push(label + ' 异常:' + ((e && e.message) || e));
        }
      }
      // 1) 战斗实例的开始类方法
      var instNames = ['startBattle', 'startFight', 'startLevelBattle', 'enterBattle', 'enter', 'begin', 'play', 'run', 'start'];
      for (var i = 0; i < instNames.length && !ok; i++) callFn(inst, instNames[i], '实例.' + instNames[i]);
      // 2) 实例上的 Start/Enter 信号(0.5.x 探测到过 BattleStartSignal/BattleEnterSignal/BattleEndSignal)
      if (inst && !ok) {
        var sigs = [];
        try {
          var props = Object.getOwnPropertyNames(inst);
          for (var j = 0; j < props.length; j++) {
            var n = props[j];
            if (!/signal/i.test(n) || !/(start|enter|begin|play)/i.test(n) || blocked(n)) continue;
            var s = null;
            try { s = inst[n]; } catch (e2) { s = null; }
            if (s && (typeof s === 'object' || typeof s === 'function')) sigs.push({ name: n, obj: s });
          }
        } catch (e3) {}
        for (var k = 0; k < sigs.length && !ok; k++) {
          var sg = sigs[k].obj, sn = sigs[k].name;
          var fns = ['dispatch', 'emit', 'fire', 'notify'];
          for (var m = 0; m < fns.length && !ok; m++) {
            if (typeof sg[fns[m]] !== 'function') continue;
            try { sg[fns[m]](); tried.push('信号.' + sn + '.' + fns[m] + ' 已触发'); ok = '信号.' + sn; }
            catch (e4) { tried.push('信号.' + sn + '.' + fns[m] + ' 异常:' + ((e4 && e4.message) || e4)); }
          }
          if (typeof sg === 'function' && !ok) {
            try { sg(); tried.push('信号.' + sn + '() 已触发'); ok = '信号.' + sn; }
            catch (e5) { tried.push('信号.' + sn + '() 异常:' + ((e5 && e5.message) || e5)); }
          }
        }
      }
      // 3) manager-factory 的导出开始入口
      var mgrNames = ['START_BATTLE', 'ENTER_BATTLE', 'START_LEVEL_BATTLE', 'BEGIN_BATTLE', 'PLAY_BATTLE', 'START_FIGHT'];
      for (var q = 0; q < mgrNames.length && !ok; q++) callFn(bm, mgrNames[q], 'manager.' + mgrNames[q]);
      return { ok: !!ok, via: ok || '', tried: tried };
    },
    atInfo: function (e, fallback) {
      try {
        var s = e && e.stack ? String(e.stack) : '';
        var lines = s.split('\n');
        for (var i = 1; i < lines.length && i < 4; i++) {
          var t = lines[i].replace(/[ \t]+/g, ' ').trim();
          if (t) return t;
        }
      } catch (_) {}
      return fallback || '(unknown)';
    },
    // BattleManager 真实实例(用于绑 this): .instance -> bm.battleManager -> bm.instance -> getInstance -> new
    managerInstance: function (bm) {
      if (ENGINE._managerInst) return ENGINE._managerInst;
      if (!bm) return null;
      var trySet = function (v) {
        if (v && v !== bm && (typeof v === 'object' || typeof v === 'function')) {
          ENGINE._managerInst = v;
          return true;
        }
        return false;
      };
      try { if (trySet(bm.BattleManager && bm.BattleManager.instance)) return ENGINE._managerInst; } catch (e) {}
      try { if (trySet(bm.battleManager)) return ENGINE._managerInst; } catch (e) {}
      try { if (trySet(bm.instance)) return ENGINE._managerInst; } catch (e) {}
      try { if (typeof bm.getInstance === 'function' && trySet(bm.getInstance())) return ENGINE._managerInst; } catch (e) {}
      try {
        if (typeof bm.BattleManager === 'function') {
          var inst = new bm.BattleManager();
          if (trySet(inst)) {
            log('速判: BattleManager 无现成实例, 已 new 一个用于绑定 this');
            return inst;
          }
        }
      } catch (e) {
        logWarn('速判: new BattleManager() 失败(' + ((e && e.message) || e) + '), 跳过 stage2');
      }
      try { if (trySet(bm.BattleManager)) return ENGINE._managerInst; } catch (e) {}
      return null;
    },
    // 调用一次: 等待 Promise, 打印 方法名(参数形态) → 返回类型/异常 @ 堆栈函数, 以及四项前后差异
    callOne: function (owner, method, args, label, b) {
      var before = ENGINE.battleSnap(b);
      var fn = null, ret = null, err = null, at = method;
      try { fn = owner && owner[method]; } catch (e) { fn = null; }
      if (typeof fn !== 'function') {
        ENGINE._attempts.push(label + '=方法不存在');
        return Promise.resolve({ hit: null, effect: false });
      }
      try { ret = fn.apply(owner, args); } catch (e) { err = e; }
      var wait = (ret && typeof ret.then === 'function')
        ? Promise.resolve(ret).then(function (v) { return v; }, function (e) { err = e; return undefined; })
        : Promise.resolve(ret);
      return wait.then(function (v) {
        var after = ENGINE.battleSnap(b);
        var changed = before.rs !== after.rs ||
                      String(before.tf) !== String(after.tf) ||
                      ENGINE.snapText(before).replace(/battleResultStr=\d+B, /, '') !==
                      ENGINE.snapText(after).replace(/battleResultStr=\d+B, /, '');
        var retType = err ? '异常' : (v === null ? 'null' : typeof v);
        if (err) at = ENGINE.atInfo(err, method);
        else at = fn.name || method;
        var effect = changed || (v !== undefined && v !== null && v !== false);
        ENGINE._lastCall = {
          module: 'battle', method: method, source: '实例/管理器', args: label,
          error: err ? String((err && err.message) || err) : null,
          ret: retType, changed: changed,
          beforeLen: before.rs.length, afterLen: after.rs.length,
          before: ENGINE.snapText(before), after: ENGINE.snapText(after)
        };
        log('速判调用: ' + label + ' → ' +
            (err ? '异常 ' + ((err && err.message) || err) + ' @ ' + at
                 : '返回 ' + retType + ' ' + brief(v, 1) + ' @ ' + at));
        log('速判前后: ' + ENGINE.snapText(before) + ' → ' + ENGINE.snapText(after));
        ENGINE._attempts.push(label + '=' + (err ? '异常:' + ((err && err.message) || err) : retType) +
                               (changed ? '(有变化)' : '(无变化)'));
        return { hit: ENGINE.winOf(b, after), effect: effect, label: label };
      });
    },
    // 命中后 3 秒内重读(最多 3 次) getBattleResult / battleResultStr
    pollResult: function (b, tries) {
      var n = 0;
      return new Promise(function (resolve) {
        function check() {
          var hit = ENGINE.winOf(b, ENGINE.battleSnap(b));
          if (hit) return resolve(hit);
          n++;
          if (n >= tries) return resolve(null);
          setTimeout(check, 1000);
        }
        check();
      });
    },
    // 按顺序尝试; 命中即停, 触发但无结果则 3s 轮询; 结尾统一打印「速判结论:」
    runSequence: function (steps, b) {
      var i = 0, effect = false;
      function next() {
        if (i >= steps.length) return Promise.resolve(null);
        var s = steps[i++];
        return ENGINE.callOne(s.owner, s.method, s.args, s.label, b).then(function (r) {
          if (r.hit) {
            ENGINE._hitLabel = r.label;
            return r.hit;
          }
          if (r.effect) {
            effect = true;
            return ENGINE.pollResult(b, 3).then(function (p) {
              if (p) { ENGINE._hitLabel = r.label + ' + 轮询'; return p; }
              logWarn('速判回写超时: ' + r.label + ' 已触发但 3s 内 getBattleResult/battleResultStr 仍无结果');
              return next();
            });
          }
          return next();
        });
      }
      return next().then(function (hit) {
        if (hit) {
          log('速判结论: 命中 ' + (ENGINE._hitLabel || '速战接口') +
              ' win=' + hit.win + (hit.rounds ? ' rounds=' + hit.rounds : '') + (hit.frame ? ' frame=' + hit.frame : ''));
          return { win: hit.win, frame: hit.frame || 0, rounds: hit.rounds || 0 };
        }
        log('速判结论: 全部未命中(' + (ENGINE._attempts.slice(0, 12).join('; ') || '无可调用方法') + ')' +
            (effect ? ' [有调用生效但未回写结算]' : ''));
        return null;
      });
    },
    // 0.6.6: 多形态猜参链已停用。
    // 抓取证据: 正式版 4.7.2 只调 GET_LEVEL_BATTLE(无参) 读 battleResultStr, 完全不调
    // QUICK_BATTLE / quickBattle / endBattle。继续猜参会误触状态, 所以这里不再做任何调用,
    // 推关判定统一走 plan() -> ENGINE.waitResult() -> resultOfString()。
    quickBattle: function (battleData) {
      log('速判: 0.6.7 已停用多形态猜参(判定来源是客户端 fight_endlevel), 本次未调用任何接口');
      return null;
    },
    setFast: function (on) { FAST_ON = Boolean(on); return FAST_ON; },
    runOne: function () {
      var r = ENGINE.result();
      if (r) return r;
      return Promise.reject(new Error('无真实对局结果: 只认客户端自己发出的 fight_endlevel(isFailed)'));
    },
    simulate: function () {
      var r = ENGINE.result();
      if (!r) return Promise.reject(new Error('还没有真实对局结果: 先点「开始推关」, 等客户端发出 fight_endlevel'));
      return Promise.resolve({ cancelled: false, total: 1, wins: r.win ? 1 : 0, losses: r.win ? 0 : 1, winRate: r.win ? 1 : 0, avgRounds: r.rounds });
    },
    probe: function () {
      var cands = [], cmds = [];
      try { cands = ENGINE.scanCandidates(BATTLE.lastInput); } catch (e) {}
      try { cmds = ENGINE.scanCmds(); } catch (e) {}
      return {
        ok: true,
        mode: 'real-fight',
        level: BATTLE.lastLevel || 0,
        battleTime: BATTLE.battleTime || 0,
        // 0.6.7: 客户端结算包(请求参数 + 回包摘要), 判定唯一依据
        lastEndlevel: BATTLE.lastEnd ? {
          at: BATTLE.lastEnd.at, levelId: BATTLE.lastEnd.levelId,
          isFailed: BATTLE.lastEnd.params ? BATTLE.lastEnd.params.isFailed : undefined,
          battleTime: BATTLE.lastEnd.params ? BATTLE.lastEnd.params.battleTime : undefined,
          outputCode: BATTLE.lastEnd.params ? String(BATTLE.lastEnd.params.outputCode || '').slice(0, 8) : '',
          tapTimes: BATTLE.lastEnd.params && Array.isArray(BATTLE.lastEnd.params.tapTimes) ? BATTLE.lastEnd.params.tapTimes.length : 0,
          autoTapTimes: BATTLE.lastEnd.params && Array.isArray(BATTLE.lastEnd.params.autoTapTimes) ? BATTLE.lastEnd.params.autoTapTimes.length : 0
        } : null,
        lastEndResp: BATTLE.lastEndResp ? { code: BATTLE.lastEndResp.code, nextLevel: BATTLE.lastEndResp.nextLevel, rewarded: BATTLE.lastEndResp.rewarded } : null,
        // 0.6.8: 战斗是否在跑(世界存在/帧数/结果串长度), 用于双阈值判断
        pulse: (function () { try { var p = ENGINE.battlePulse(); return { exists: p.exists, which: p.which, frame: p.frame, len: p.len }; } catch (e) { return null; } })(),
        quickCandidates: cands.slice(0, 30).map(function (c) {
          return c.module + '|' + c.method + '|来源=' + c.source;
        }),
        quickCmds: cmds.slice(0, 30),
        lastQuickCall: ENGINE._lastCall,
        // 0.6.6: 判定来源状态 —— 战斗世界是否存在 / battleResultStr 长度与解析结果
        world: (function () {
          try {
            var w = ENGINE.worldInfo(false);
            return {
              exists: w.exists,
              which: w.which,
              resultLen: w.len,
              parsed: w.parsed ? { win: w.parsed.win, rounds: w.parsed.rounds, frame: w.parsed.frame, src: w.parsed.src } : null,
              head: w.len ? w.raw.slice(0, 120) : ''
            };
          } catch (e) { return { error: String((e && e.message) || e) }; }
        })(),
        captureEnabled: CAPTURE.active(),
        captureLines: (function () {
          try {
            var ext = W.SimCapture;
            if (ext && typeof ext.status === 'function') {
              return Number(ext.status().lines) || 0;
            }
          } catch (e) {}
          return CAPTURE.lines.length;
        })(),
        note: '0.6.8: 只读客户端 fight_endlevel(isFailed 取反) + 双阈值(有迹象 45s/无迹象 12s 且先尝试进入战斗); 不构造 outputCode'
      };
    }
  };

  // ======================= 3.8) 抓取模式 (0.6.3) =======================
  // 用途: 让用户跑一次"正式版 4.7.2 的模拟对战", 由游戏自己调用速战接口, 这里只包装并记录
  // 真实接口名/参数/返回。开启后绝不主动调用任何方法; 关闭后恢复 0.6.3 的速判尝试。
  // 日志格式: [抓取] 序号 时间 模块.方法(参数摘要) → 返回摘要 耗时ms 异常
  var CAPTURE = {
    enabled: false,
    seq: 0,
    lines: [],
    maxLines: 400,
    instances: [],
    timer: null,
    _wrapped: 0,
    _probeBd: null,   // 每个 battleData 只做一次「只读取实例」补挂, 避免反复进游戏内部
    delegated: false, // 0.6.4: 已复用独立脚本 window.SimCapture, 本脚本不再重复包装

    // 参数摘要: 对象只展开两层, battleUIData/battleData 单独标注关键字段
    argValue: function (v, depth) {
      if (v === null) return 'null';
      if (v === undefined) return 'undefined';
      var t = typeof v;
      if (t === 'number' || t === 'boolean') return t + '=' + v;
      if (t === 'string') return 'str(' + v.length + ')';
      if (t === 'function') return 'function';
      if (t !== 'object') return t;
      if (Array.isArray(v)) return 'Array(' + v.length + ')';
      var keys = [];
      try { keys = Object.keys(v); } catch (e) { keys = []; }
      var hasBd = false;
      try { hasBd = Object.prototype.hasOwnProperty.call(v, 'battleData'); } catch (e) {}
      if (hasBd) {
        return 'battleUIData{keys=' + keys.slice(0, 8).join('/') + '; battleData=' +
               CAPTURE.argValue(v.battleData, depth + 1) + '}';
      }
      if ((v.id !== undefined || v.mode !== undefined || v.options !== undefined) && depth < 2) {
        var p = [];
        try { if (v.id !== undefined) p.push('id=' + v.id); } catch (e) {}
        try { if (v.mode !== undefined) p.push('mode=' + v.mode); } catch (e) {}
        try { if (v.options && v.options.levelId !== undefined) p.push('options.levelId=' + v.options.levelId); } catch (e) {}
        try { if (v.leftTeam) p.push('leftTeam.won=' + v.leftTeam.won); } catch (e) {}
        p.push('keys=' + keys.slice(0, 10).join('/'));
        return 'battleData{' + p.join(',') + '}';
      }
      if (depth >= 2 || keys.length > 12) return 'object{keys=' + keys.slice(0, 10).join('/') + '}';
      var parts = [];
      for (var i = 0; i < keys.length && i < 8; i++) {
        var val = null;
        try { val = v[keys[i]]; } catch (e) { val = null; }
        parts.push(keys[i] + '=' + CAPTURE.argValue(val, depth + 1));
      }
      return 'object{' + parts.join(',') + '}';
    },
    argsText: function (args) {
      if (!args || !args.length) return '无参';
      var out = [];
      for (var i = 0; i < args.length && i < 3; i++) out.push(CAPTURE.argValue(args[i], 0));
      return out.join(', ');
    },
    // 返回摘要: undefined/Promise/object{keys} totalFrame/isWin
    retText: function (v) {
      if (v === undefined) return 'undefined';
      if (v === null) return 'null';
      var t = typeof v;
      if (t !== 'object') return t === 'string' ? 'str(' + v.length + ')' : t + '=' + v;
      if (typeof v.then === 'function') return 'Promise';
      var keys = [];
      try { keys = Object.keys(v); } catch (e) { keys = []; }
      var extra = '';
      try { if (v.totalFrame !== undefined) extra += ' totalFrame=' + v.totalFrame; } catch (e) {}
      try { if (v.isWin !== undefined) extra += ' isWin=' + v.isWin; } catch (e) {}
      try { if (v.win !== undefined) extra += ' win=' + v.win; } catch (e) {}
      return 'object{keys=' + keys.slice(0, 8).join('/') + '}' + extra;
    },
    record: function (seq, label, args, ret, ms, err) {
      var line = '[抓取] ' + seq + ' ' + nowHms() + ' ' + label +
                 '(' + CAPTURE.argsText(args) + ') → ' + ret + ' ' + ms + 'ms' +
                 (err ? ' 异常=' + ((err && err.message) || err) : '');
      CAPTURE.lines.push(line);
      if (CAPTURE.lines.length > CAPTURE.maxLines) {
        CAPTURE.lines.splice(0, CAPTURE.lines.length - CAPTURE.maxLines);
      }
      log(line);
    },
    // 包装单个函数: 原样透传 this/arguments/返回值, 只旁路记录; 绝不主动调用
    wrapFn: function (owner, name, label) {
      if (!owner) return false;
      var orig = null;
      try { orig = owner[name]; } catch (e) { return false; }
      if (typeof orig !== 'function' || orig.__sbCaptured__) return false;
      var wrapped = function () {
        var t0 = Date.now();
        var seq = ++CAPTURE.seq;
        var ret = null, err = null;
        try { ret = orig.apply(this, arguments); } catch (e) { err = e; }
        CAPTURE.record(seq, label + '.' + name, arguments,
          ret && typeof ret.then === 'function' ? 'Promise' : CAPTURE.retText(ret),
          Date.now() - t0, err);
        if (ret && typeof ret.then === 'function') {
          try {
            Promise.resolve(ret).then(function (v) {
              CAPTURE.record(seq, label + '.' + name + '(完成)', null, CAPTURE.retText(v), Date.now() - t0, null);
            }, function (e) {
              CAPTURE.record(seq, label + '.' + name + '(完成)', null, '异常', Date.now() - t0, e);
            });
          } catch (e) {}
        }
        // 新战斗实例出现时自动补挂原型方法(仍只是包装)
        try {
          if (ret && typeof ret.then === 'function') {
            Promise.resolve(ret).then(function (v) { CAPTURE.hookInstance(v, 'battleInstance'); }, function () {});
          } else if (ret && typeof ret === 'object') {
            CAPTURE.hookInstance(ret, 'battleInstance');
          }
        } catch (e) {}
        return ret;
      };
      wrapped.__sbCaptured__ = true;
      wrapped.__sbOrig__ = orig;
      try {
        Object.defineProperty(owner, name, { configurable: true, writable: true, value: wrapped });
      } catch (e) {
        try { owner[name] = wrapped; } catch (e2) { return false; }
      }
      CAPTURE._wrapped++;
      return true;
    },
    wrapObject: function (obj, label) {
      if (!obj || (typeof obj !== 'object' && typeof obj !== 'function')) return 0;
      var n = 0, names = [];
      try { names = Object.getOwnPropertyNames(obj); } catch (e) { names = []; }
      for (var i = 0; i < names.length && i < 120; i++) {
        var k = names[i];
        if (k === 'constructor' || k === 'prototype' || k === 'length' || k === 'name' ||
            k === 'arguments' || k === 'caller') continue;
        var v = null;
        try { v = obj[k]; } catch (e) { v = null; }
        if (typeof v === 'function' && CAPTURE.wrapFn(obj, k, label)) n++;
      }
      return n;
    },
    hookInstance: function (inst, label) {
      if (!inst || (typeof inst !== 'object' && typeof inst !== 'function')) return;
      try { if (inst.__sbCaptureHooked__) return; inst.__sbCaptureHooked__ = true; } catch (e) { return; }
      CAPTURE.instances.push(inst);
      if (CAPTURE.instances.length > 50) CAPTURE.instances.shift();
      var proto = null;
      try { proto = Object.getPrototypeOf(inst); } catch (e) {}
      if (proto && proto !== Object.prototype) CAPTURE.wrapObject(proto, label + '.prototype');
      CAPTURE.wrapObject(inst, label);
    },
    hookExistingManager: function (bm) {
      if (!bm) return;
      var cands = [];
      try { if (bm.BattleManager && bm.BattleManager.instance) cands.push(bm.BattleManager.instance); } catch (e) {}
      try { if (bm.battleManager) cands.push(bm.battleManager); } catch (e) {}
      try { if (bm.instance) cands.push(bm.instance); } catch (e) {}
      try { if (bm.BattleManager && typeof bm.BattleManager === 'object') cands.push(bm.BattleManager); } catch (e) {}
      for (var i = 0; i < cands.length; i++) {
        if (cands[i] && cands[i] !== bm) CAPTURE.hookInstance(cands[i], 'BattleManager');
      }
    },
    scan: function () {
      if (!CAPTURE.enabled) return;
      if (CAPTURE.delegated) return;   // 已交给独立 SimCapture, 本脚本零包装
      try {
        var bm = ENGINE.manager();
        if (bm) {
          CAPTURE.wrapObject(bm, 'manager-factory');
          try {
            if (bm.BattleManager && bm.BattleManager.prototype) {
              CAPTURE.wrapObject(bm.BattleManager.prototype, 'BattleManager.prototype');
            }
          } catch (e) {}
          CAPTURE.hookExistingManager(bm);
        }
        if (ENGINE._battle) CAPTURE.hookInstance(ENGINE._battle, 'battleInstance');
        // 捕获开启前就已创建的实例: 每个 battleData 只取一次(只读 getter), 命中即补挂原型方法
        var bd = BATTLE.lastInput;
        if (!ENGINE._battle && bd && bd !== CAPTURE._probeBd) {
          CAPTURE._probeBd = bd;
          var inst = ENGINE.getBattleInstance(bd);
          if (inst) {
            CAPTURE.hookInstance(inst, 'battleInstance');
            log('抓取: 已补挂当前战斗实例方法(只读探测)');
          }
        }
      } catch (e) {}
    },
    // 实际抓取是否生效: 独立脚本 SimCapture 正在抓取, 或本脚本内置抓取已开
    active: function () {
      try {
        var ext = W.SimCapture;
        if (ext && typeof ext.status === 'function' && ext.status().enabled) return true;
      } catch (e) {}
      return CAPTURE.enabled;
    },
    enable: function () {
      // 0.6.5: 页面已注入独立抓取脚本 sim-capture.js -> 直接复用, 绝不重复包装
      try {
        var ext = W.SimCapture;
        if (ext && typeof ext.enable === 'function') {
          CAPTURE.delegated = true;
          ext.enable();   // 只由外部脚本记账; CAPTURE.enabled 保持 false, active() 以外部状态为准
          log('抓取: 已复用独立脚本 SimCapture(本脚本不重复包装)');
          return true;
        }
      } catch (e) {
        logWarn('抓取: 调用 SimCapture 失败, 为免双包已放弃启用: ' + errText(e));
        return false;
      }
      if (CAPTURE.enabled) { log('抓取模式已开启(无需重复)'); return true; }
      CAPTURE.enabled = true;
      log('抓取模式已开启: 只包装记录, 不主动调用');
      CAPTURE.scan();
      if (!CAPTURE.timer) CAPTURE.timer = setInterval(CAPTURE.scan, 1500);
      log('抓取: 现在请在游戏里跑一次正式版模拟对战, 完成后点「复制日志」');
      return true;
    },
    disable: function () {
      // 无论是否由本脚本启用, 只要独立 SimCapture 在跑就一起停掉
      try { var ext0 = W.SimCapture; if (ext0 && typeof ext0.disable === 'function') ext0.disable(); } catch (e) {}
      CAPTURE.delegated = false;
      CAPTURE.enabled = false;
      if (CAPTURE.timer) { clearInterval(CAPTURE.timer); CAPTURE.timer = null; }
      log('抓取模式已关闭');
      return false;
    },
    dump: function () {
      try {
        var ext = W.SimCapture;
        if (ext && typeof ext.dump === 'function') return ext.dump();
      } catch (e) {}
      return CAPTURE.lines.length ? CAPTURE.lines.join('\n') : '(抓取记录为空)';
    },
    clear: function () {
      try {
        var ext = W.SimCapture;
        if (ext && typeof ext.clear === 'function') { ext.clear(); return true; }
      } catch (e) {}
      CAPTURE.lines.length = 0;
      CAPTURE.seq = 0;
      log('抓取记录已清空');
      return true;
    }
  };

  // ======================= 3.9) 胜率统计 (实测 + 模拟, CONF 持久化) =======================
  var STATS = {
    real: {},   // level -> {w, l}
    sim: {},    // level -> {w, t, rs}(t=总场数, rs=回合总数)
    loaded: false,

    load: function () {
      if (STATS.loaded) return;
      try { STATS.real = JSON.parse(CONF.get('statsReal', '{}') || '{}') || {}; } catch (e) { STATS.real = {}; }
      try { STATS.sim = JSON.parse(CONF.get('statsSim', '{}') || '{}') || {}; } catch (e) { STATS.sim = {}; }
      STATS.loaded = true;
    },
    save: function () {
      try {
        CONF.set('statsReal', JSON.stringify(STATS.real));
        CONF.set('statsSim', JSON.stringify(STATS.sim));
      } catch (e) {}
    },
    bucket: function (table, level) {
      var lv = String(level || 0);
      if (!table[lv]) table[lv] = { w: 0, l: 0, rs: 0, t: 0 };
      return table[lv];
    },
    recordReal: function (level, win) {
      STATS.load();
      var b = STATS.bucket(STATS.real, level);
      if (win) b.w++; else b.l++;
      STATS.save();
      try { PANEL.refreshRun(); } catch (e) {}
      log('实测结算: 关卡 ' + level + ' -> ' + (win ? '胜' : '负'));
    },
    recordSim: function (level, summary) {
      STATS.load();
      var b = STATS.bucket(STATS.sim, level);
      b.w += summary.wins;
      b.t += summary.total;
      b.rs += Math.round((summary.avgRounds || 0) * summary.total);
      STATS.save();
      try { PANEL.refreshRun(); } catch (e) {}
    },
    rateText: function (b) {
      if (!b) return '0/0';
      var t = b.t || (b.w + b.l);
      if (!t) return '0/0';
      return b.w + '胜/' + (t - b.w) + '负 (' + Math.round(b.w / t * 100) + '%)';
    },
    reset: function () {
      STATS.real = {};
      STATS.sim = {};
      STATS.save();
      try { PANEL.refreshRun(); } catch (e) {}
    }
  };

  // ======================= 3.9) 战斗模拟: 主线波次怪物替换 (4.7.2 抽取 + 与本地能力合并) =======================
  // 来源偏移(4.7.2 单行文件, 0 基), 便于回溯:
  //   @587586   卡片 data-card-id="main-level-monster-replace"(功能开启 / 替换目标 / 回合数)
  //   @33716    配置键: mainLevelMonsterReplace / mainLevelMonsterReplaceTarget / mainLevelMonsterReplaceRoundLimit
  //   @446979   模板下拉: starChallenge1-8 / deepsea1-10 / hall1-9 / hall9_phase2
  //   @86000    模板读取: LevelConfExt('../../config/extensions/LevelConfExt').getLevelConf(target)
  //   @2276273  startMainLevelMonsterReplace / stopMainLevelMonsterReplace / restartMainLevelBattle
  //   @1649191  替换算法字段: sourceCfgIds / sourceFields / nextMonsters / nextConf / appliedFields
  //   @1649590  回合字段: maxRoundTimes / maxRound / roundLimit / roundTimeLimit(只应用 options 自有字段)
  //   @38026    FightService.startLevel -> fight_startlevel(原生战斗服务)
  //
  // 产品语义(与 4.7.2 一致):
  //   读取当前主线波次的怪物 -> 用所选模板的怪物替换 -> 写入回合上限 -> 重启主线战斗。
  //
  // 明确未完整还原(不编造数值, 运行时从游戏取):
  //   1) LevelConfExt 的模块路径 / "当前主线关卡" 的 key 传参形态 -> 已做多路径 + 多 key 兜底;
  //   2) 波次对象里怪物数组的确切字段名 -> 已按 monsters/monsterList/monster/enemies 扫描;
  //   3) FightService.startLevel 的入参 -> 优先原生实例, 兜底 fight_startlevel(@38026);
  //   4) 模板关卡的怪物数值 -> 全部来自 LevelConfExt, 本文件不硬编码任何怪物 id。
  var REPLACE = (function () {
    // 配置键沿用 4.7.2 @33716, CONF 会自动加 simBattle. 前缀
    var K = {
      enabled: 'mainLevelMonsterReplace',
      target: 'mainLevelMonsterReplaceTarget',
      round: 'mainLevelMonsterReplaceRoundLimit'
    };
    var ROUND_MIN = 1, ROUND_MAX = 15, ROUND_DEFAULT = 15;
    // 4.7.2 @446979 下拉选项(值与文案一致)。
    // 注: 解码文本里还出现过 deepsea16 / auto / hall9_phase1 等键(不在下拉里), 说明原脚本内部
    //     还有一层"目标 -> 关卡配置"的映射未完整还原; 本文件直接拿下拉值调用 getLevelConf,
    //     未复刻该映射(不确定项, 需补抓包确认)。

    var TARGETS = [
      ['starChallenge1', '星级挑战1'], ['starChallenge2', '星级挑战2'],
      ['starChallenge3', '星级挑战3'], ['starChallenge4', '星级挑战4'],
      ['starChallenge5', '星级挑战5'], ['starChallenge6', '星级挑战6'],
      ['starChallenge7', '星级挑战7'], ['starChallenge8', '星级挑战8'],
      ['deepsea1', '深海1'], ['deepsea2', '深海2'], ['deepsea3', '深海3'], ['deepsea4', '深海4'],
      ['deepsea5', '深海5'], ['deepsea6', '深海6'], ['deepsea7', '深海7'], ['deepsea8', '深海8'],
      ['deepsea9', '深海9'], ['deepsea10', '深海10'],
      ['hall1', '十殿1'], ['hall2', '十殿2'], ['hall3', '十殿3'], ['hall4', '十殿4'],
      ['hall5', '十殿5'], ['hall6', '十殿6'], ['hall7', '十殿7'], ['hall8', '十殿8'],
      ['hall9', '十殿9 一阶段'], ['hall9_phase2', '十殿9 二阶段']
    ];
    var TARGET_VALUES = [];
    for (var ti = 0; ti < TARGETS.length; ti++) TARGET_VALUES.push(TARGETS[ti][0]);

    var WAVE_FIELDS = ['monsters', 'monsterList', 'monster', 'enemies', 'waveMonsters'];
    // battleData 里的双方队伍/武将不是波次配置, 扫描时跳过, 避免把自家阵容当成怪物
    var SKIP_FIELDS = ['leftTeam', 'rightTeam', 'heroes', 'heroList', 'team', 'teams', 'items', 'role', 'roles'];
    // 替换时保留当前关卡的站位/波次归属字段
    var POS_FIELDS = ['pos', 'position', 'index', 'idx', 'slot', 'wave', 'waveIndex', 'line', 'row', 'col'];

    function logR(msg) { log('[替换] ' + msg); }

    function unique(arr) {
      var out = [];
      for (var i = 0; i < arr.length; i++) if (out.indexOf(arr[i]) < 0) out.push(arr[i]);
      return out;
    }

    function clampRound(v) {
      var n = Number(v);
      if (!isFinite(n) || n <= 0) n = ROUND_DEFAULT;
      n = Math.round(n);
      return Math.max(ROUND_MIN, Math.min(ROUND_MAX, n));
    }

    function looksMonster(m) {
      if (!m || typeof m !== 'object') return false;
      return ('monsterId' in m) || ('cfgId' in m) || ('monsterCfgId' in m) || ('mid' in m);
    }

    // 在任意层级里找"怪物数组": 返回 {arr, field, object, path}
    function scanWave(node, depth, path, seen) {
      if (!node || typeof node !== 'object' || depth > 5) return null;
      if (seen.indexOf(node) >= 0) return null;
      seen.push(node);

      if (looksMonster(node)) return { arr: [node], field: 'array', object: node, path: path || 'self' };
      if (Array.isArray(node)) {
        if (node.length && looksMonster(node[0])) return { arr: node, field: 'array', object: node, path: path || 'array' };
        for (var i = 0; i < node.length && i < 20; i++) {
          var r0 = scanWave(node[i], depth + 1, (path || '') + '[' + i + ']', seen);
          if (r0) return r0;
        }
        return null;
      }

      // 4.7.2 @1647092 的字段名优先
      for (var f = 0; f < WAVE_FIELDS.length; f++) {
        var v = node[WAVE_FIELDS[f]];
        if (Array.isArray(v) && v.length && looksMonster(v[0])) {
          return { arr: v, field: WAVE_FIELDS[f], object: node, path: (path ? path + '.' : '') + WAVE_FIELDS[f] };
        }
      }

      var keys = Object.keys(node);
      for (var k = 0; k < keys.length && k < 30; k++) {
        if (SKIP_FIELDS.indexOf(keys[k]) >= 0) continue;
        var val = node[keys[k]];
        if (!val || typeof val !== 'object') continue;
        var r1 = scanWave(val, depth + 1, (path ? path + '.' : '') + keys[k], seen);
        if (r1) return r1;
      }
      return null;
    }

    // 怪物配置 id: 4.7.2 只出现 monsterId / cfgId 两个取值字段
    function monsterCfgId(m) {
      if (!m || typeof m !== 'object') return null;
      var names = ['monsterId', 'cfgId'];
      for (var i = 0; i < names.length; i++) {
        if (!(names[i] in m)) continue;
        var n = Number(m[names[i]]);
        if (isFinite(n)) return n;
      }
      return null;
    }

    function waveIdsOf(conf) {
      var w = scanWave(conf, 0, '', []);
      if (!w || !w.arr || !w.arr.length) return [];
      var ids = [];
      for (var i = 0; i < w.arr.length; i++) {
        var id = monsterCfgId(w.arr[i]);
        if (id !== null) ids.push(id);
      }
      return ids;
    }

    var R = {
      running: false,
      target: '',
      roundLimit: ROUND_DEFAULT,
      wave: null,
      nextConf: null,
      appliedFields: [],
      sourceCfgIds: [],
      sourceFields: [],
      originals: null,       // 就地改写时保存的原始 monsters
      rootOriginals: null,   // 关卡根对象上被写入的回合字段快照(用于 stop 还原)
      confHook: null,        // {ext, orig, hooked}
      fightService: null,
      levelConfExt: null,
      ui: null,
      timers: [],
      pendingTimer: null,
      handler: null,
      appliedAt: 0,
      failCount: 0,
      patched: false,        // 最近一次就地改写是否成功(hook 返回根对象时依赖此标记)
      warnedNested: false,   // 嵌套结构不可改写只提示一次, 避免 hook 每次调用刷屏
      // 校准入口(抓包后可覆盖, 无需改动文件)
      readers: { wave: null, level: null, restart: null, match: null },

      // ---------- 基础读取/持久化 ----------
      readEnabled: function () {
        var v = CONF.get(K.enabled, '0');
        return v === true || v === 1 || v === '1' || v === 'true';
      },
      writeEnabled: function (on) {
        CONF.set(K.enabled, on ? '1' : '0');
        if (R.ui && R.ui.chk) R.ui.chk.checked = !!on;
      },
      readTarget: function () {
        var v = String(CONF.get(K.target, 'starChallenge1') || 'starChallenge1');
        if (TARGET_VALUES.indexOf(v) < 0) v = 'starChallenge1';
        return v;
      },
      readRoundLimit: function () { return clampRound(CONF.get(K.round, ROUND_DEFAULT)); },

      // 4.7.2 @86000: LevelConfExt.default.getLevelConf(target)
      requireLevelConf: function () {
        if (R.levelConfExt) return R.levelConfExt;
        var paths = ['../../config/extensions/LevelConfExt', 'config/extensions/LevelConfExt', 'LevelConfExt'];
        for (var i = 0; i < paths.length; i++) {
          var m = null;
          try { m = (typeof W.__require === 'function') ? W.__require(paths[i]) : null; } catch (e) { m = null; }
          if (m) {
            var ext = m.default || m;
            if (ext && typeof ext.getLevelConf === 'function') {
              R.levelConfExt = ext;
              logR('LevelConfExt 已找到: __require("' + paths[i] + '")');
              return ext;
            }
          }
        }
        try {
          var g = W.LevelConfExt;
          var ge = g && (g.default || g);
          if (ge && typeof ge.getLevelConf === 'function') {
            R.levelConfExt = ge;
            logR('LevelConfExt 已找到: window.LevelConfExt');
            return ge;
          }
        } catch (e) {}
        if (!R.confWarned) {
          R.confWarned = true;
          logR('LevelConfExt 未找到(候选路径 + window.LevelConfExt 都不可用), 模板替换将不可用');
        }
        return null;
      },
      // 始终调原始 getLevelConf, 防止读模板时被自己的挂钩改脏
      getConf: function (target) {
        var ext = R.requireLevelConf();
        if (!ext) throw new Error('LevelConfExt 未找到(需游戏进入关卡后调用, 4.7.2 @86000)');
        var fn = (R.confHook && R.confHook.orig) ? R.confHook.orig : ext.getLevelConf;
        var conf = fn.call(ext, target);
        if (!conf || typeof conf !== 'object') throw new Error('getLevelConf("' + target + '") 未返回配置');
        return conf;
      },

      // ---------- 当前关卡 / 波次读取 ----------
      readLevelId: function () {
        // 推关循环正在跑时以它为准(它来自 role_getroleinfo / calcleveltime 的真实字段)
        if (typeof RUN !== 'undefined' && RUN && RUN.level) return RUN.level;
        try {
          if (typeof R.readers.level === 'function') {
            var l = R.readers.level();
            if (l !== null && l !== undefined) return l;
          }
        } catch (e) { logR('自定义关卡读取失败: ' + ((e && e.message) || e)); }
        if (BATTLE.lastLevel) return BATTLE.lastLevel;
        var roots = [];
        try { if (W.ROLE) roots.push(W.ROLE); } catch (e) {}
        try { if (W.roleInfo) roots.push(W.roleInfo); } catch (e) {}
        for (var i = 0; i < roots.length; i++) {
          var v = pickField(roots[i], ['level', 'currLevel', 'levelId', 'stage', 'mainLevel', 'mainStage']);
          if (v !== undefined && v !== null && v !== '') return v;
        }
        return null;
      },
      readWave: function () {
        if (typeof R.readers.wave === 'function') {
          try {
            var rw = R.readers.wave();
            if (rw && rw.arr) return rw;
          } catch (e) { logR('自定义波次读取失败: ' + ((e && e.message) || e)); }
        }
        // 1) 本地关卡配置(主线波次的权威来源): 先当前关卡 id, 再 'auto'
        //    (auto 是 4.7.2 @86152 映射表里存在的自动键, 疑似指"当前关卡")
        var lv = R.readLevelId();
        var keys = [];
        if (lv !== null && lv !== undefined) keys.push(lv);
        keys.push('auto');
        for (var i = 0; i < keys.length; i++) {
          try {
            var conf = R.getConf(keys[i]);
            var w2 = scanWave(conf, 0, '', []);
            if (w2) { w2.levelKey = keys[i]; w2.root = conf; return w2; }
          } catch (e) { /* 该 key 不适用, 继续 */ }
        }
        // 2) 兜底: 最近一次 fight_startlevel 的 battleData(仅用于读怪物, 不保证能影响配置)
        var w = scanWave(BATTLE.lastInput, 0, '', []);
        if (w) { w.root = null; return w; }
        return null;
      },

      // ---------- 回退方案: 直接改写 battleData.rightTeam ----------
      // 本仓库游戏包内没有 LevelConfExt(全仓无该符号), 取不到目标关卡配置时用缓存模板换怪:
      // 用户先在目标关卡手动打一场, 执行 SimBattle.replace.captureTeam() 记住 rightTeam,
      // 之后每次 fight_startlevel 拿到新的 battleData 都会按该模板改写怪物
      TEAM_KEY: 'mainLevelMonsterReplaceTeam',

      // team 既可能是数组, 也可能是「以 id 为键的对象」, 统一转成数组(不修改原对象)
      teamArray: function (team) {
        if (!team) return [];
        if (Array.isArray(team)) return team;
        if (typeof team === 'object') {
          return Object.keys(team).map(function (k) {
            var v = team[k];
            if (v && typeof v === 'object') return v;
            return { id: k, cfgId: v };
          });
        }
        return [];
      },

      captureTeam: function () {
        var bd = (typeof BATTLE !== 'undefined' && BATTLE) ? BATTLE.lastInput : null;
        if (!bd) {
          logWarn('同步阵容失败: 还没有战斗数据。请先进入目标玩法(主线/挑战)手动打一场, 或先点「开始模拟」跑完初始化, 再点「⇩ 同步阵容」');
          return null;
        }
        var rt = bd.rightTeam;
        if (!rt || typeof rt !== 'object') {
          logWarn('同步阵容失败: 当前 battleData 里没有 rightTeam(需在战斗关卡内获取数据)');
          return null;
        }
        var team = R.teamArray(rt.team || rt.heroes || rt.list);
        if (!team.length) {
          logWarn('同步阵容失败: rightTeam.team 为空, 请进入有怪物的关卡再试');
          return null;
        }
        var tpl = {};
        try { tpl = JSON.parse(JSON.stringify(rt)); } catch (e) { tpl = { team: team }; }
        tpl.team = team;   // 统一按数组保存, 应用时两种形态都能覆盖
        try { CONF.set(R.TEAM_KEY, JSON.stringify(tpl)); }
        catch (e) { logWarn('保存模板失败: ' + ((e && e.message) || e)); return null; }
        log('怪物模板已缓存: ' + team.length + ' 只（来自 options.levelId=' +
            ((bd.options && bd.options.levelId) || '--') + '）');
        return tpl;
      },

      applyBattleTeam: function (bd) {
        var raw = '';
        try { raw = CONF.get(R.TEAM_KEY, ''); } catch (e) { raw = ''; }
        if (!raw || !bd || !bd.rightTeam) return false;
        var tpl;
        try { tpl = JSON.parse(raw); } catch (e) { return false; }
        var team = R.teamArray(tpl.team || tpl.heroes || tpl.list);
        if (!team.length) return false;
        var copy = [];
        for (var i = 0; i < team.length; i++) {
          try { copy.push(JSON.parse(JSON.stringify(team[i]))); } catch (e) { copy.push(team[i]); }
        }
        try {
          var cur = bd.rightTeam.team;
          if (Array.isArray(cur)) {
            cur.length = copy.length;
            for (var j = 0; j < copy.length; j++) cur[j] = copy[j];
          } else if (cur && typeof cur === 'object') {
            var keys = Object.keys(cur);
            var obj = {};
            for (var k = 0; k < copy.length; k++) obj[keys[k] !== undefined ? keys[k] : String(k + 1)] = copy[k];
            bd.rightTeam.team = obj;
          } else {
            bd.rightTeam.team = copy;
          }
        } catch (e) { return false; }
        logR('(回退) 已按缓存模板改写 rightTeam: ' + team.length + ' 只');
        return true;
      },

      // ---------- 替换配置生成(4.7.2 @1649191 / @1649590) ----------
      buildNextConf: function (templateConf, wave, roundLimit) {
        var tpl = scanWave(templateConf, 0, '', []);
        var tplList = tpl ? tpl.arr : [];
        var ids = [];
        var fields = [];
        for (var i = 0; i < tplList.length; i++) {
          var id = monsterCfgId(tplList[i]);
          if (id === null) continue;
          ids.push(id);
          fields.push(('monsterId' in tplList[i]) ? 'monsterId' : 'cfgId');
        }
        if (!ids.length) throw new Error('模板 ' + R.target + ' 未解析到怪物 id(monsterId/cfgId)');
        R.sourceCfgIds = ids.slice();
        R.sourceFields = unique(fields);

        var curList = wave.arr;
        var nextMonsters = [];
        for (var n = 0; n < curList.length; n++) {
          var cur = curList[n];
          var tplMonster = tplList.length ? tplList[n % tplList.length] : null;
          if (!tplMonster || typeof tplMonster !== 'object') {
            tplMonster = {};
            tplMonster.cfgId = ids[n % ids.length];
          }
          // 先复制当前怪物, 再清掉旧的配置 id, 最后叠加模板怪物: 保留位置/归属, 数值来自模板
          var merged = Object.assign({}, cur);
          try { delete merged.monsterId; delete merged.cfgId; delete merged.monsterCfgId; } catch (e) {}
          Object.assign(merged, tplMonster);
          for (var p = 0; p < POS_FIELDS.length; p++) {
            var pf = POS_FIELDS[p];
            if (cur && cur[pf] !== undefined) merged[pf] = cur[pf];
          }
          if (monsterCfgId(merged) === null) merged.cfgId = ids[n % ids.length];
          nextMonsters.push(merged);
        }

        // 以当前波次容器为底, 只替换怪物数组; 不整体覆盖模板关卡, 避免关卡 id/奖励被改
        var nextConf;
        if (wave.field === 'array') {
          // 波次本身就是数组: 直接返回替换后的数组
          nextConf = nextMonsters.slice();
        } else {
          nextConf = Object.assign({}, wave.object);
          nextConf[wave.field] = nextMonsters;
        }

        // 4.7.2 @1649590: 只应用 options 自有字段, 并记录 appliedFields。
        // 注: maxRoundTimes 的具体语义无法从常量表确认(疑似与回合上限同义), 先与 maxRound/roundLimit 同值;
        //     若实机不生效, 用 replace.setRestarter(fn) 注入自己的重启逻辑, 或补抓包后调整。
        var options = { maxRound: roundLimit, roundLimit: roundLimit, maxRoundTimes: roundLimit };
        if (Object.prototype.hasOwnProperty.call(templateConf, 'roundTimeLimit')) {
          options.roundTimeLimit = templateConf.roundTimeLimit;
        }
        var applied = [];
        var roundFields = ['maxRoundTimes', 'maxRound', 'roundLimit', 'roundTimeLimit'];
        for (var f = 0; f < roundFields.length; f++) {
          var key = roundFields[f];
          if (Object.prototype.hasOwnProperty.call(options, key) &&
              options[key] !== undefined && applied.indexOf(key) < 0) {
            nextConf[key] = options[key];
            applied.push(key);
          }
        }
        R.appliedFields = applied;
        return nextConf;
      },

      // 回合字段写到关卡根对象(兼容"根对象缓存且不再调用 getLevelConf"的情况), 并保存快照
      applyRootRoundFields: function () {
        var w = R.wave;
        if (!w || !w.root) return;
        try {
          // 每轮根对象可能不同, 只保留最后一次的快照, 保证 stop 还原的是最后改的那个对象
          if (!R.rootOriginals || R.rootOriginals.root !== w.root) {
            R.rootOriginals = { root: w.root, fields: {} };
          }
          var rec = R.rootOriginals;
          for (var i = 0; i < R.appliedFields.length; i++) {
            var k = R.appliedFields[i];
            if (!Object.prototype.hasOwnProperty.call(rec.fields, k)) {
              rec.fields[k] = {
                has: Object.prototype.hasOwnProperty.call(w.root, k),
                value: w.root[k]
              };
            }
            w.root[k] = R.nextConf[k];
          }
        } catch (e) { logR('写入根对象回合字段失败: ' + ((e && e.message) || e)); }
      },
      restoreRootRoundFields: function () {
        var rec = R.rootOriginals;
        if (!rec || !rec.root) { R.rootOriginals = null; return; }
        try {
          for (var k in rec.fields) {
            if (!Object.prototype.hasOwnProperty.call(rec.fields, k)) continue;
            if (rec.fields[k].has) rec.root[k] = rec.fields[k].value;
            else delete rec.root[k];
          }
        } catch (e) {}
        R.rootOriginals = null;
      },

      nextMonsterCount: function () {
        if (!R.nextConf) return 0;
        if (R.wave && R.wave.field === 'array') return R.nextConf.length;
        var arr = R.wave ? R.nextConf[R.wave.field] : null;
        return arr && arr.length ? arr.length : 0;
      },

      // ---------- 挂钩 / 就地改写 ----------
      installHook: function () {
        if (R.confHook) return true;
        var ext = R.requireLevelConf();
        if (!ext || typeof ext.getLevelConf !== 'function') return false;
        var orig = ext.getLevelConf;
        var hooked = function (target) {
          var res = orig.apply(this, arguments);
          try {
            // 注意: 推关循环(RUN)模式下 REPLACE 只做 prepare, R.running 一直为 false,
            // 因此这里用 running||prepared 判定, 否则 hook 永远不生效(0.4.0 的坑)。
            if (!((R.running || R.prepared) && R.nextConf && R.matchCurrent(target, res))) return res;
            var wave = R.wave;
            // 怪物数组不在配置根对象上: 返回根对象(已就地改写), 否则结构会错
            if (wave && wave.root && wave.root !== wave.object) {
              if (R.patched) {
                logR('拦截 getLevelConf(' + target + ') -> 返回已就地改写的关卡配置');
                return wave.root;
              }
              if (!R.warnedNested) {
                R.warnedNested = true;
                logR('关卡配置嵌套且不可就地改写, 无法在 hook 中安全返回替换结果');
              }
              return res;
            }
            if (wave && wave.root === wave.object) {
              logR('拦截 getLevelConf(' + target + ') -> 返回替换后的波次 ' +
                   R.nextMonsterCount() + ' 只怪');
              return R.nextConf;
            }
            // 来源不是关卡配置(如 battleData): hook 不参与替换, 交由就地改写生效
            return res;
          } catch (e) {}
          return res;
        };
        hooked.__sbReplaceHooked__ = true;
        try {
          ext.getLevelConf = hooked;
        } catch (e) { logR('挂钩 LevelConfExt 失败: ' + ((e && e.message) || e)); return false; }
        if (ext.getLevelConf !== hooked) { logR('挂钩 LevelConfExt 未生效(只读属性)'); return false; }
        R.confHook = { ext: ext, orig: orig, hooked: hooked };
        return true;
      },
      uninstallHook: function () {
        var h = R.confHook;
        if (!h) return;
        try { if (h.ext.getLevelConf === h.hooked) h.ext.getLevelConf = h.orig; } catch (e) {}
        R.confHook = null;
      },
      // 无法挂钩时的兜底: 直接改写内存中的波次容器(记录原数组, stop 时还原)
      applyInPlace: function () {
        var w = R.wave;
        if (!w || w.field === 'array' || !w.object) return false;
        try {
          // 记录最近一次被改写的对象(每轮配置可能是新的对象, 只留最后一份, 避免还原错对象)
          if (!R.originals || R.originals.object !== w.object) {
            R.originals = { object: w.object, field: w.field, arr: w.arr };
          }
          w.object[w.field] = R.nextConf[w.field];
          w.arr = R.nextConf[w.field];
          R.patched = true;
          return true;
        } catch (e) {
          logR('就地改写失败(配置可能被冻结): ' + ((e && e.message) || e));
          return false;
        }
      },
      restoreInPlace: function () {
        var o = R.originals;
        if (!o) return;
        try { o.object[o.field] = o.arr; } catch (e) {}
        R.originals = null;
      },
      // 判断某次 getLevelConf 调用是否就是"当前主线关卡"
      matchCurrent: function (target, res) {
        try {
          if (typeof R.readers.match === 'function') return !!R.readers.match(target, res);
        } catch (e) {}
        if (!R.wave) return false;
        if (res === R.wave.object) return true;
        var cur = R.readLevelId();
        if (cur !== null && cur !== undefined) {
          if (target !== undefined && target !== null && String(target) === String(cur)) return true;
          var rid = pickField(res, ['level', 'levelId', 'id', 'currLevel']);
          if (rid !== undefined && rid !== null && String(rid) === String(cur)) return true;
        }
        // 兜底: 返回配置的怪物 id 与当前波次一致 -> 认定为同一关(4.7.2 用 join(',') 比对)
        var a = waveIdsOf(res);
        var b = [];
        for (var i = 0; i < R.wave.arr.length; i++) {
          var id = monsterCfgId(R.wave.arr[i]);
          if (id !== null) b.push(id);
        }
        return a.length > 0 && b.length > 0 && a.join(',') === b.join(',');
      },

      // ---------- 重启主线(4.7.2 @2276273 / @38026) ----------
      getFightService: function () {
        if (R.fightService) return R.fightService;
        var cands = [];
        try { if (W.FightService) cands.push(W.FightService); } catch (e) {}
        var paths = ['FightService', '../../services/FightService', 'services/FightService'];
        for (var i = 0; i < paths.length; i++) {
          var m = null;
          try { m = (typeof W.__require === 'function') ? W.__require(paths[i]) : null; } catch (e) { m = null; }
          if (m) {
            var c = m.default || m;
            if (c) cands.push(c);
          }
        }
        for (var j = 0; j < cands.length; j++) {
          var cand = cands[j];
          if (!cand) continue;
          if (typeof cand.startLevel === 'function') { R.fightService = cand; break; }
          if (typeof cand === 'function' && cand.prototype && typeof cand.prototype.startLevel === 'function') {
            try { R.fightService = new cand(); break; } catch (e) {}
          }
        }
        if (R.fightService) logR('已找到原生 FightService.startLevel (4.7.2 @38026)');
        return R.fightService;
      },
      restartMainLevelBattle: function () {
        if (typeof R.readers.restart === 'function') {
          return Promise.resolve(R.readers.restart(R.nextConf, R));
        }
        var lv = R.readLevelId();
        // 修正: fight_startlevel 的真实入参是空对象(由服务端按当前主线关卡推进)。
        // 依据: 本项目 src/views/PushingLevels.vue initializeBattleData() 里同样发 {} 并读 battleData.version;
        // 带 { level } 反而可能被服务端忽略/拒绝, 之前"点了没反应"多半败在这里。
        var params = {};
        var fs = R.getFightService();
        if (fs) {
          try {
            fs.startLevel(params);
            return Promise.resolve({ via: 'FightService.startLevel', level: lv });
          } catch (e) {
            logR('原生 startLevel 调用失败, 改走 fight_startlevel: ' + ((e && e.message) || e));
          }
        }
        if (!BRIDGE.isReady()) return Promise.reject(new Error('游戏连接未就绪, 无法重启主线'));
        return REQ.call('fight_startlevel', params, 15000).then(function (resp) {
          return { via: 'fight_startlevel', level: lv, code: resp && resp.code };
        });
      },

      // ---------- 执行/循环 ----------
      applyOnce: function (reason) {
        if (!R.running) return Promise.resolve(null);
        R.target = R.readTarget();
        R.roundLimit = R.readRoundLimit();
        var wave = R.readWave();
        if (!wave || !wave.arr || !wave.arr.length) {
          return Promise.reject(new Error('未读取到当前主线波次怪物(先进入一次主线关卡, 或 replace.setWaveReader 注入)'));
        }
        R.wave = wave;
        var tplConf = R.getConf(R.target);          // 模板配置(4.7.2 @86000)
        R.nextConf = R.buildNextConf(tplConf, wave, R.roundLimit);
        R.applyRootRoundFields();   // 回合上限也写一份到根对象(可还原)
        // 双保险: 同时挂钩 getLevelConf(应对每次重新取配置) 和就地改写容器(应对配置被缓存/复用)。
        // 语义说明:
        //   - 怪物数组在配置根对象上 -> hook 返回 nextConf, 或就地改写, 任一成功即可;
        //   - 怪物数组嵌在子对象(如 waves[i]) -> 必须就地改写成功, 否则 hook 不能安全返回子对象。
        R.patched = false;
        var hooked = R.installHook();
        var inplace = R.applyInPlace();
        var nested = !!(wave.root && wave.root !== wave.object);
        if (nested ? !inplace : (!hooked && !inplace)) {
          return Promise.reject(new Error(nested
            ? '关卡配置为嵌套结构且不可就地改写, 替换无法安全生效'
            : '替换未生效: LevelConfExt 挂钩失败且波次容器不可就地改写'));
        }
        R.appliedAt = Date.now();
        logR('应用(' + reason + '): 模板 ' + R.target + ' × ' + wave.arr.length + ' 只怪, 回合 ' + R.roundLimit +
             ', 字段 ' + (R.appliedFields.join(',') || '-') + ', 方式 ' +
             (hooked ? 'hook' : '') + (hooked && inplace ? '+' : '') + (inplace ? 'inplace' : ''));
        return R.restartMainLevelBattle().then(function (r) {
          logR('主线已重启: ' + (r && r.via ? r.via : '-') +
               (r && r.level !== undefined ? ' level=' + r.level : ''));
          R.failCount = 0;
          try { PANEL.refreshRun(); } catch (e) {}
          return r;
        });
      },
      // applyOnce 可能同步抛错(如 LevelConfExt 未找到), 统一包成 rejected Promise 交给 fail 处理
      runApply: function (reason) {
        var p;
        try { p = R.applyOnce(reason); } catch (e) { p = Promise.reject(e); }
        if (!p || typeof p.catch !== 'function') p = Promise.resolve(p);
        p.catch(function (e) { R.fail('应用失败', e); });
      },
      fail: function (where, e) {
        R.failCount++;
        logR(where + ': ' + ((e && e.message) || e) + ' (第 ' + R.failCount + ' 次, 继续重试)');
        if (!R.running) return;
        if (R.failCount >= 12) {
          R.stop('连续失败 ' + R.failCount + ' 次');
          return;
        }
        R.scheduleApply(3000);
      },
      // 单次执行失败不影响后续: 统一走这里排队, 定时器全部可被 stop 清理
      scheduleApply: function (delay) {
        if (!R.running || R.pendingTimer) return;
        var ms = delay === undefined ? 2000 : delay;
        R.pendingTimer = R.later(function () {
          R.pendingTimer = null;
          if (!R.running) return;
          if (Date.now() - R.appliedAt < 1200) { R.scheduleApply(1200); return; }
          R.runApply('loop');
        }, ms);
      },
      later: function (fn, ms) {
        var id = setTimeout(function () {
          var i = R.timers.indexOf(id);
          if (i >= 0) R.timers.splice(i, 1);
          try { fn(); } catch (e) { logR('定时任务异常: ' + ((e && e.message) || e)); }
        }, ms);
        R.timers.push(id);
        return id;
      },
      clearTimers: function () {
        for (var i = 0; i < R.timers.length; i++) clearTimeout(R.timers[i]);
        R.timers.length = 0;
        R.pendingTimer = null;
      },
      onBattleFinished: function () {
        if (!R.running) return;
        var delay = Number(CONF.get('mainLevelMonsterReplaceRestartDelay', 2000));
        if (!isFinite(delay) || delay < 500) delay = 2000;
        R.scheduleApply(delay);
      },

      // ---------- 开关 ----------
      start: function () {
        if (R.running) return logR('已在运行: 模板 ' + R.target + ', 回合 ' + R.roundLimit);
        R.target = R.readTarget();
        R.roundLimit = R.readRoundLimit();
        R.running = true;
        R.failCount = 0;
        R.warnedNested = false;
        R.writeEnabled(true);
        R.clearTimers();
        if (!R.handler) {
          // 0.6.7: 主线战斗结束以客户端 fight_endlevel / fight_endlevelresp 为准
          R.handler = WS.on('fight_endlevel', function () { R.onBattleFinished(); });
        }
        logR('启动: 模板 ' + R.target + ', 回合上限 ' + R.roundLimit + ' (4.7.2 @2276273)');
        R.runApply('start');
      },
      stop: function (why) {
        if (!R.running) { logR('没有在运行'); return; }
        R.running = false;
        if (R.handler) { WS.off('fight_endlevel', R.handler.fn); R.handler = null; }
        R.clearTimers();
        R.uninstallHook();
        R.restoreInPlace();
        R.restoreRootRoundFields();
        R.nextConf = null;
        R.prepared = false;
        R.patched = false;
        R.warnedNested = false;
        R.writeEnabled(false);
        logR('已停止' + (why ? '(' + why + ')' : '') + ': 定时器/监听器已清理, 原始关卡配置已恢复');
      },
      autoStart: function () {
        // 配置里开了开关时自动启动; 读不到波次会进入 fail() 的 3s 重试, 连续失败 12 次自动停止
        if (R.running || !R.readEnabled()) return;
        logR('检测到 mainLevelMonsterReplace=1, 自动启动');
        R.start();
      },

      // ---------- 面板绑定 ----------
      bindUI: function (chk, sel, rnd) {
        R.ui = { chk: chk, sel: sel, rnd: rnd };
        chk.checked = R.readEnabled();
        sel.value = R.readTarget();
        rnd.value = R.readRoundLimit();
        chk.addEventListener('change', function () {
          R.writeEnabled(chk.checked);
          if (chk.checked) R.start(); else R.stop('开关关闭');
        });
        sel.addEventListener('change', function () {
          CONF.set(K.target, sel.value);
          R.target = sel.value;
          logR('替换目标改为 ' + sel.value + (R.running ? ', 将立即重载' : ''));
          if (R.running) R.scheduleApply(0);
        });
        rnd.addEventListener('change', function () {
          var v = clampRound(rnd.value);
          rnd.value = v;
          CONF.set(K.round, v);
          R.roundLimit = v;
          if (R.running) R.scheduleApply(0);
        });
      },
      statusText: function () {
        if (!R.running) return '未运行 (模板 ' + R.readTarget() + ', 回合 ' + R.readRoundLimit() + ')';
        var how = R.patched ? (R.confHook ? 'hook+inplace' : 'inplace') : (R.confHook ? 'hook' : '待应用');
        return '运行中: ' + R.target + ' × ' + (R.wave ? R.wave.arr.length : '?') + ' 只怪, 回合 ' + R.roundLimit +
               ', 方式 ' + how;
      },

      // ---------- 与推关循环配合: 只准备替换, 不自己重启 ----------
      // RUN(推关模拟)走 fight_startlevel -> 客户端本地战斗 -> 客户端自己发 fight_endlevel 的链路,
      // 这里只负责「读波次 -> 生成替换配置 -> 挂钩/就地改写」, 避免两套重启逻辑互相打架。
      prepare: function () {
        R.target = R.readTarget();
        R.roundLimit = R.readRoundLimit();
        log('替换准备: 关卡=' + (R.readLevelId() || '--') + ' 目标=' + R.target + ' 回合=' + R.roundLimit);
        var ext = R.requireLevelConf();
        if (!ext) {
          logWarn('LevelConfExt 未找到: __require 的 LevelConfExt / config/extensions/LevelConfExt 均不可用');
        } else {
          log('LevelConfExt 已就绪, getLevelConf=' + (typeof ext.getLevelConf));
        }
        var wave = R.readWave();
        if (!wave || !wave.arr || !wave.arr.length) throw new Error('未读取到当前主线波次怪物');
        R.wave = wave;
        log('波次读取: ' + wave.arr.length + ' 只怪, 字段=' + wave.field + ', 来源=' +
            (wave.root ? ('关卡配置(' + (wave.levelKey || '?') + ')') : 'battleData 兜底'));
        var tplConf = R.getConf(R.target);
        R.nextConf = R.buildNextConf(tplConf, wave, R.roundLimit);
        R.prepared = true;
        R.applyRootRoundFields();
        log('替换配置已生成: 模板=' + R.target + ' 怪物id=' + (R.sourceCfgIds || []).join(',') +
            ' 回合字段=' + (R.appliedFields.join(',') || '-'));
        R.patched = false;
        var hooked = R.installHook();
        var inplace = R.applyInPlace();
        log('替换应用: getLevelConf ' + (hooked ? '已拦截' : '未拦截') +
            ', 就地改写 ' + (inplace ? '成功' : '失败'));
        var nested = !!(wave.root && wave.root !== wave.object);
        if (nested ? !inplace : (!hooked && !inplace)) {
          throw new Error(nested ? '关卡配置为嵌套结构且不可就地改写' : 'LevelConfExt 挂钩失败且容器不可就地改写');
        }
        return {
          target: R.target, count: wave.arr.length, round: R.roundLimit,
          field: (R.appliedFields.join(',') || '-'),
          via: (hooked ? 'hook' : '') + (hooked && inplace ? '+' : '') + (inplace ? 'inplace' : '')
        };
      },
      unprepare: function () {
        R.prepared = false;
        R.running = false;
        R.uninstallHook();
        R.restoreInPlace();
        R.restoreRootRoundFields();
        R.nextConf = null;
        R.patched = false;
      },

      // ---------- 外部校准入口 ----------
      setWaveReader: function (fn) { R.readers.wave = fn; return '已设置波次读取函数'; },
      setLevelReader: function (fn) { R.readers.level = fn; return '已设置关卡读取函数'; },
      setRestarter: function (fn) { R.readers.restart = fn; return '已设置重启函数'; },
      setMatcher: function (fn) { R.readers.match = fn; return '已设置关卡匹配函数'; },
      describe: function () {
        return {
          running: R.running, target: R.target, roundLimit: R.roundLimit,
          levelId: R.readLevelId(), wavePath: R.wave && R.wave.path,
          monsters: R.wave ? R.wave.arr.length : 0,
          sourceCfgIds: R.sourceCfgIds.slice(), sourceFields: R.sourceFields.slice(),
          appliedFields: R.appliedFields.slice(),
          hooked: !!R.confHook, inplace: !!R.originals,
          fightService: !!R.getFightService()
        };
      }
    };

    // 模板下拉数据给面板用
    R.TARGETS = TARGETS;
    return R;
  })();

  // ======================= 3.10) 推关模拟循环 (对照 4.7.2 截图日志) =======================
  // 0.6.7 链路(以 1.90.2 的 ws 抓取为准):
  //   role_getroleinfo   {} -> 当前 levelId(需放在最前, 让面板先显示正确关卡)
  //   fight_startlevel   {} -> battleData(服务端按当前主线关卡推进; 不要传 {level})
  //   (客户端本地跑战斗, 结束后自己发 fight_endlevel{levelId,battleTime,tapTimes,
  //    autoTapTimes,outputCode,log,isFailed}) -> fight_endlevelresp{code, role.levelId, levelReward}
  //   胜负 = isFailed 取反; 响应 role.levelId 前进 / levelReward[levelId] 存在为二次确认。
  // 本构建不存在 fight_calcleveltime / fight_level, 两条旧路径已删除。绝不自己构造结算包。
  // 「当前轮次」= 同一关的失败尝试序号; 「重置计数」= 累计重开次数;
  // 「[第 N 次] 失败，准备重置」= 与正式截图一致, 每次失败都重置。
  var RUN = (function () {
    var S = {
      running: false,
      level: 0,
      boss: '',
      round: 0,
      resetCount: 0,
      attempt: 0,
      total: 0,
      wins: 0,
      losses: 0,
      maxRuns: 50,
      battleTime: 0,
      startedAt: 0,
      retried: false,
      timeouts: 0,     // 0.6.7: 连续未等到客户端 fight_endlevel 的次数
      lastError: ''
    };
    var END_TIMEOUT_MS = 45000;   // 有战斗迹象时等结算包的上限(战斗足够长)
    var STALL_MS = 12000;         // 0.6.8: 完全无战斗迹象的判定窗口(正式版失败重置约 10s, 取 12s 留余量)
    var END_POLL_MS = 500;        // 轮询缓存参数的间隔(不是协议轮询)
    var timers = [];

    function errText(e) { return (e && (e.message || e)) || '未知错误'; }
    function num(data, keys) {
      var v = pickField(data, keys);
      if (v === undefined || v === null || v === '') return null;
      var n = Number(v);
      return isFinite(n) ? n : null;
    }
    // Boss: 0.5.2 只查顶层 bossName, 真实响应里没有; 现在深层找 bossName / boss.name
    function bossOf(data) {
      var v = pickField(data, ['bossName']);
      if (typeof v === 'string' && v) return v;
      v = deepFind(data, 'bossName');
      if (typeof v === 'string' && v) return v;
      var b = deepFind(data, 'boss');
      if (typeof b === 'string' && b) return b;
      if (b && typeof b === 'object') {
        var n = b.name || b.bossName;
        if (typeof n === 'string' && n) return n;
      }
      return '';
    }
    function applyMeta(data) {
      var lv = num(data, ['currLevel', 'levelId', 'level', 'nextLevel']);
      if (lv !== null) S.level = lv;
      var b = bossOf(data);
      if (b) S.boss = b;
    }
    function call(cmd, params, timeoutMs) {
      return REQ.call(cmd, params || {}, timeoutMs || 15000).then(function (resp) {
        return (resp && resp.data !== undefined) ? resp.data : resp;
      });
    }
    function later(fn, ms) {
      var id = setTimeout(function () {
        var i = timers.indexOf(id);
        if (i >= 0) timers.splice(i, 1);
        try { fn(); } catch (e) { logWarn('定时任务异常: ' + errText(e)); }
      }, ms);
      timers.push(id);
      return id;
    }
    function clearTimers() {
      for (var i = 0; i < timers.length; i++) clearTimeout(timers[i]);
      timers.length = 0;
    }
    function refresh() { try { PANEL.refreshRun(); } catch (e) {} }
    // 默认关: 0.5.0 之前默认 '1' 导致「界面显示已开、实际没在跑」, 这里统一以实际运行为准
    // 0.5.3: 增加内存态覆盖, 修「开关日志 pushMode=1、RUN.start 却读到关」的存储读写不一致
    var pushOverride = null;
    function pushEnabled() {
      return pushOverride === null ? (CONF.get('pushMode', '0') === '1') : pushOverride;
    }
    function setPush(on) { pushOverride = !!on; }

    // ---------- 单场流程(0.6.7: 只读客户端自己发出的 fight_endlevel) ----------
    // 1.90.2 的真实结算链路(ws 抓取实证):
    //   本地战斗结束 -> 客户端自己发 fight_endlevel{levelId,battleTime,tapTimes,autoTapTimes,
    //   outputCode,log,isFailed} -> fight_endlevelresp{code, role.levelId, role.levelReward}
    // 本构建不存在 fight_calcleveltime / fight_level, 两条旧路径已删除。
    // 我们只缓存这份客户端参数并据此判定, 绝不构造 outputCode —— 32 位 hex 是完整性校验串,
    // 伪造必被判「战斗不一致」(此前抓取日志里反复出现的就是这种)。
    // 双阈值(0.6.8): 有战斗迹象(世界存在/帧数前进/已有结果) -> 等 END_TIMEOUT_MS;
    // 一直没有任何战斗迹象 -> STALL_MS 内先尝试一次「进入战斗」入口, 仍无迹象就判定未开打并重置/停止。
    function plan() {
      if (!S.running) return;
      var prevAt = BATTLE.lastEnd ? BATTLE.lastEnd.at : 0;
      var t0 = Date.now();
      var lastFrame = null, running = false, triedEnter = false;
      log('等待客户端结算包 fight_endlevel: 关卡 ' + (S.level || '--') + ' [第 ' + (S.attempt + 1) +
          ' 次]; 有战斗迹象最长 ' + (END_TIMEOUT_MS / 1000) + 's, 无迹象 ' + (STALL_MS / 1000) + 's 判定未开打');
      refresh();
      (function poll() {
        if (!S.running) return;
        var e = BATTLE.lastEnd;
        if (e && e.at > prevAt) return onEndlevel(e);
        var p = null;
        try { p = ENGINE.battlePulse(); } catch (e2) { p = null; }
        if (p) {
          if (p.exists) running = true;                 // 有战斗世界
          if (p.len > 0) running = true;                // 已有结果串
          if (typeof p.frame === 'number') {
            if (lastFrame !== null && p.frame > lastFrame) running = true;   // 帧数在前进
            lastFrame = p.frame;
          }
        }
        var el = Date.now() - t0;
        if (!running && el >= 2500 && !triedEnter) {
          triedEnter = true;
          var r = null;
          try { r = ENGINE.enterBattle(); } catch (e3) { r = { ok: false, tried: [String((e3 && e3.message) || e3)] }; }
          if (r && r.ok) log('未检测到战斗在跑 → 已触发战斗入口(' + r.via + '), 继续观察');
          else logWarn('未检测到战斗在跑 → 触发战斗入口失败(' +
                       ((r && r.tried && r.tried.slice(0, 4).join('; ')) || '无可调用入口') + ')');
        }
        if (!running && el >= STALL_MS) {
          logError('未开打: ' + (STALL_MS / 1000) + 's 内没有任何战斗迹象(战斗世界不存在 / 帧数不前进 / 无结果串), ' +
                   '这一场没有真正进入战斗场景');
          return noBattle();
        }
        if (el >= END_TIMEOUT_MS) return endTimeout();
        later(poll, END_POLL_MS);
      })();
    }

    // 无战斗迹象: 明确结论, 首场重置重跑, 连续 2 场停止
    function noBattle() {
      if (!S.running) return;
      S.timeouts++;
      if (S.timeouts >= 2) return stop('连续 ' + S.timeouts + ' 场未进入战斗');
      lose('未进入战斗(无战斗迹象)', false);
    }

    // 客户端结算包 -> 判定; 回包最多再等 3s 做二次确认
    function onEndlevel(e) {
      if (!S.running) return;
      var p = e.params || {};
      var failed = (p.isFailed === true || p.isFailed === 1 || p.isFailed === 'true');
      var lv = Number(p.levelId) || S.level;
      log('结算判定依据: 关卡 ' + lv + ' isFailed=' + p.isFailed +
          ' battleTime=' + (p.battleTime || '--') + 'ms' +
          ' tapTimes=' + (Array.isArray(p.tapTimes) ? p.tapTimes.length : '--') +
          ' autoTapTimes=' + (Array.isArray(p.autoTapTimes) ? p.autoTapTimes.length : '--') +
          ' outputCode=' + (p.outputCode ? String(p.outputCode).slice(0, 8) + '…' : '--'));
      var t0 = Date.now();
      (function confirm() {
        if (!S.running) return;
        var r = BATTLE.lastEndResp;
        if (r && r.at >= e.at) return judge(r, failed, lv);
        if (Date.now() - t0 >= 3000) {
          logWarn('未等到 fight_endlevelresp(3s), 按 isFailed 本地判定: ' + (failed ? '失败' : '胜利'));
          return judge(null, failed, lv);
        }
        later(confirm, 300);
      })();
    }

    function judge(r, failed, lv) {
      if (!S.running) return;
      var code = r ? r.code : '--';
      var next = r ? (r.nextLevel || 0) : 0;
      if (failed) {
        S.timeouts = 0;
        logWarn('结算结论: 关卡 ' + lv + ' 失败(isFailed=true, 服务端code=' + code + ') → 重置重跑');
        return lose('客户端判定失败', false);
      }
      if (r && code !== 0) {
        S.timeouts = 0;
        logWarn('结算结论: isFailed=false 但服务端 code=' + code + ' → 按未通过处理, 重置重跑');
        return lose('服务端未通过(code=' + code + ')', false);
      }
      S.timeouts = 0;
      if (r && next > lv) {
        logOk('服务端确认通过: levelId ' + lv + ' → ' + next + (r.rewarded ? ', 关卡奖励✓' : ''));
      } else if (r) {
        log('服务端 code=0, levelId→' + (next || '--') + (r.rewarded ? ', 关卡奖励✓' : ', 关卡奖励✗(按通过处理)'));
      }
      S.total++;
      S.attempt++;
      S.battleTime = 0;
      winOnce({ currLevel: (next > lv ? next : lv + 1) });
    }

    // 超时: 给明确结论, 不静默等待; 首场重置重试, 连续 2 场未开打则停止
    function endTimeout() {
      if (!S.running) return;
      S.timeouts++;
      logError('超时: ' + (END_TIMEOUT_MS / 1000) + 's 内未收到客户端 fight_endlevel(连续第 ' +
               S.timeouts + ' 场) —— 这一场没有真正开打(战斗场景未进入/被打断)');
      if (S.timeouts >= 2) return stop('连续 ' + S.timeouts + ' 场未开打');
      lose('等待结算包超时', false);
    }

    function winOnce(data) {
      var shown = S.attempt;
      var nextLv = num(data, ['currLevel', 'nextLevel', 'levelId']);
      var b = bossOf(data);
      S.wins++;
      logOk('关卡 ' + S.level + ' [第 ' + shown + ' 次] 胜利' + (b ? '，当前Boss ' + b : ''));
      S.attempt = 0;
      S.round = 0;
      S.level = (nextLv !== null ? nextLv : S.level + 1);
      if (b) S.boss = b;
      refresh();
      if (S.total >= S.maxRuns) return stop('已完成 ' + S.maxRuns + ' 次');
      later(afterWin, 1200);
    }

    // 失败统一入口: 与正式截图同格式 "[第 N 次] 失败，准备重置"
    function lose(why, counted) {
      if (!S.running) return;
      if (!counted) { S.total++; S.attempt++; }
      S.losses++;
      S.round = S.attempt;
      S.lastError = why || '';
      logWarn('关卡 ' + S.level + ' [第 ' + S.attempt + ' 次] 失败，准备重置' +
              (why && why !== '服务端判定失败' ? '（' + why + '）' : ''));
      refresh();
      if (S.total >= S.maxRuns) return stop('已完成 ' + S.maxRuns + ' 次');
      resetBattle();
    }

    // 胜利后: 客户端结算回包后 29ms 就会自己发下一条 fight_startlevel(实测),
    // 所以这里不重复 startlevel, 直接等下一场客户端结算包; 若客户端没续关则 45s 超时兜底。
    function afterWin() {
      if (!S.running) return;
      log('当前关卡 ' + S.level + (S.boss ? '，当前Boss ' + S.boss : '') + '，等待下一场客户端结算');
      refresh();
      plan();
    }

    // 重置 = 重走 startlevel; 之后只等客户端自己的 fight_endlevel(不再有 calcleveltime)
    function resetBattle() {
      if (!S.running) return;
      S.resetCount++;
      S.round = 0;
      logWarn('重置战斗（重置计数 ' + S.resetCount + '）');
      refresh();
      later(function () {
        if (!S.running) return;
        call('fight_startlevel', {}, 15000).then(function (d) {
          BATTLE.observe('fight_startlevel', d);
          if (pushEnabled() && BATTLE.lastInput && !REPLACE.applyBattleTeam(BATTLE.lastInput)) {
            if (!CONF.get(REPLACE.TEAM_KEY, '')) {
              logWarn('未缓存怪物模板, 本次用服务端原始 rightTeam（点面板「⇩ 同步阵容」可缓存模板）');
            }
          }
        }).then(function () {
          if (!S.running) return;
          applyMeta(BATTLE.lastStart);
          refresh();
          plan();
        }).catch(function (e) {
          if (!S.running) return;
          logWarn('重置失败: ' + errText(e) + '，3 秒后重新重置');
          later(function () { resetBattle(); }, 3000);
        });
      }, 800);
    }

    function start() {
      if (S.running) { log('开始模拟被忽略: 推关循环已在运行'); return; }
      var times = 50;
      try { times = PANEL.timesValue(); } catch (e) {}
      S.maxRuns = Math.max(1, Math.min(500, times));
      // 目标模板: 读面板当前值(修 0.5.2「目标=--」: 配置里没写过就一直为空)
      var target = '';
      try { target = PANEL.targetValue(); } catch (e) {}
      if (!target) target = CONF.get('mainLevelMonsterReplaceTarget', '') || REPLACE.TARGETS[0][0];
      if (!target) { logWarn('请先在「目标」下拉里选择一个模板再开始'); return; }
      CONF.set('mainLevelMonsterReplaceTarget', target);
      var pushOn = pushEnabled();
      S.running = true;
      S.startedAt = Date.now();
      S.total = 0; S.wins = 0; S.losses = 0; S.attempt = 0; S.round = 0; S.resetCount = 0;
      S.lastError = '';
      S.predNote = false;
      S.retried = false;
      clearTimers();
      log('RUN.start 入口: 次数=' + S.maxRuns + ', 推关模拟=' + (pushOn ? '开' : '关') +
          '(pushMode=' + CONF.get('pushMode', '读不到') + '), 连接=' +
          (BRIDGE.isReady() ? '就绪' : '未就绪') + ', 目标=' + target + ', 已知关卡=' + (S.level || '--'));
      log('开始模拟推关，模拟次数 ' + S.maxRuns + '，目标 ' + target + '，推关模拟 ' + (pushOn ? '开' : '关'));
      refresh();

      // 游戏连接可能比面板晚就绪(刚进游戏/刚切场景), 这里最多等 15s 再放弃
      var t0 = Date.now();
      var waitingLogged = false;
      (function waitReady() {
        if (!S.running) return;
        if (BRIDGE.isReady()) return begin();
        if (Date.now() - t0 > 15000) {
          logWarn('等待游戏连接超时，请先进入游戏大厅/主线界面再点「开始模拟」');
          return stop('连接未就绪');
        }
        if (!waitingLogged) {
          waitingLogged = true;
          log('游戏通道未就绪，等待登录/大厅加载完成（最多 15s）…');
        }
        later(waitReady, 400);
      })();

      function begin() {
        log('开始初始化战斗数据: role_getroleinfo → 替换准备 → fight_startlevel → 等客户端 fight_endlevel');
        // 0.6.7: fight_calcleveltime / fight_level 在本构建不存在, 已删除; 结算只认客户端自己发的包
        call('role_getroleinfo', {}, 10000).then(function (data) {
          applyMeta(data);
          var rb = bossOf(data);
          if (rb) S.boss = rb;
          log('role_getroleinfo 返回: 关卡=' + (S.level || '--') + ' Boss=' + (S.boss || '--') +
              ' 结构=' + brief(data, 1));
          refresh();
          // 替换准备必须放在拿到真实关卡之后(0.5.3 放在 role 之前, 读到的是上一场残留的 options.levelId=6000)
          if (pushEnabled()) {
            try {
              var prep = REPLACE.prepare();
              log('模板替换已应用: ' + prep.target + ' × ' + prep.count + ' 只怪，回合 ' + prep.round + '，方式 ' + prep.via);
            } catch (e) {
              try { REPLACE.unprepare(); } catch (_) {}
              logWarn('配置替换不可用（' + errText(e) + '），改用 battleData.rightTeam 回退；若还没缓存模板请点面板「⇩ 同步阵容」');
            }
          }
          return call('fight_startlevel', {}, 15000);
        }).then(function (d) {
          BATTLE.observe('fight_startlevel', d);
          var ib = BATTLE.bossFromInput();
          if (ib) S.boss = ib;
          if (pushEnabled() && BATTLE.lastInput) REPLACE.applyBattleTeam(BATTLE.lastInput);
          log('fight_startlevel 成功' + (BATTLE.version !== null && BATTLE.version !== undefined
              ? '，version=' + BATTLE.version : '') +
              (BATTLE.lastInput ? '，battleData✓' : '，battleData✗') +
              '，Boss=' + (S.boss || '--'));
          if (!S.running) return null;
          return true;
        }).then(function () {
          if (!S.running) return;
          applyMeta(BATTLE.lastStart);
          log('当前关卡 ' + S.level + (S.boss ? '，当前Boss ' + S.boss : '') + '，等待客户端战斗结算');
          refresh();
          plan();
        }).catch(function (e) {
          logWarn('初始化战斗数据失败: ' + errText(e));
          stop('初始化失败');
        });
      }
      refresh();
    }

    function stop(why) {
      if (!S.running) { log('当前没有在模拟推关'); return; }
      S.running = false;
      clearTimers();
      try { REPLACE.unprepare(); } catch (e) {}
      logWarn('已停止模拟推关' + (why ? '（' + why + '）' : '') +
              '，共 ' + S.total + ' 场 ' + S.wins + '胜 ' + S.losses + '败');
      refresh();
    }

    return {
      get level() { return S.level; },
      get running() { return S.running; },
      state: S,
      start: start,
      stop: stop,
      pushEnabled: pushEnabled,
      setPush: setPush,
      snapshot: function () {
        return {
          running: S.running, level: S.level, boss: S.boss, round: S.round,
          resetCount: S.resetCount, total: S.total, wins: S.wins, losses: S.losses,
          battleTime: S.battleTime, maxRuns: S.maxRuns, lastError: S.lastError
        };
      }
    };
  })();

  // 面板「玩法 / 目标」两个下拉: 玩法按模板前缀分类, 与截图(十殿试炼 / 十殿试炼第…)对应
  var MODES = (function () {
    function labelOf(key) {
      if (key.indexOf('starChallenge') === 0) return '星级挑战' + key.replace('starChallenge', '');
      if (key.indexOf('deepsea') === 0) return '深海' + key.replace('deepsea', '');
      if (key === 'hall9_phase2') return '十殿试炼9 二阶段';
      if (key === 'hall9') return '十殿试炼9 一阶段';
      if (key.indexOf('hall') === 0) return '十殿试炼' + key.replace('hall', '');
      return key;
    }
    var groups = [
      { key: 'hall', name: '十殿试炼', items: [] },
      { key: 'deepsea', name: '深海探险', items: [] },
      { key: 'star', name: '星级挑战', items: [] }
    ];
    for (var i = 0; i < REPLACE.TARGETS.length; i++) {
      var k = REPLACE.TARGETS[i][0];
      var g = k.indexOf('hall') === 0 ? groups[0] : k.indexOf('deepsea') === 0 ? groups[1] : groups[2];
      g.items.push({ key: k, label: labelOf(k) });
    }
    return { groups: groups, labelOf: labelOf };
  })();

  // 阵容: 从最近一次战斗数据(leftTeam/team/heroes)提取, 供「阵容」页展示与回放
  var LINEUP = (function () {
    function normalize(bd) {
      if (!bd || typeof bd !== 'object') return [];
      var list = bd.leftTeam || bd.team || bd.heroes || bd.heroList || bd.lineup || null;
      if (!Array.isArray(list)) return [];
      var out = [];
      for (var i = 0; i < list.length; i++) {
        var h = list[i];
        if (!h || typeof h !== 'object') continue;
        out.push({
          id: h.id || h.heroId || h.cfgId || h.heroCfgId || '',
          name: h.name || h.heroName || h.cfgName || '',
          level: Number(h.level || h.lv || 0) || 0,
          star: Number(h.star || 0) || 0,
          pos: h.pos !== undefined ? h.pos : i
        });
      }
      return out;
    }
    function save(list) {
      CONF.set('lineup', JSON.stringify(list));
      try { PANEL.refreshTeam(); } catch (e) {}
    }
    return {
      load: function () {
        try { return JSON.parse(CONF.get('lineup', '[]')) || []; } catch (e) { return []; }
      },
      sync: function () {
        // 0.6.7: 阵容只从 fight_startlevel 的 battleData 读(本构建没有 fight_calcleveltime)
        var list = normalize(BATTLE.lastInput || BATTLE.lastStart);
        if (list.length) { save(list); log('阵容已同步: ' + list.length + ' 个武将'); return; }
        logWarn('没有可同步的战斗数据: 先开始模拟(或手动打一场), 拿到 battleData 后再同步');
      },
      clear: function () { save([]); log('阵容已清空'); },
      replay: function () {
        if (!BATTLE.lastInput) { logWarn('没有可回放的战斗数据，请先打一场或点「同步阵容」'); return; }
        try { ACT.start(); } catch (e) { logWarn('回放失败: ' + ((e && e.message) || e)); }
      }
    };
  })();

  // ======================= 4) 面板 (原: openPanel + panelX/panelY/panelPrefs/panelDragState) =======================
  var PANEL_ID = 'sim-battle-panel';
  var panelPrefs = JSON.parse(CONF.get('panelPrefs', '{}') || '{}');
  var panelDragState = null;

  function ensureStyle() {
    if (document.getElementById('sim-battle-style')) return;
    // 浅色面板, 布局/配色对齐 4.7.2 截图(白底 + 蓝色下划线 tab + 浅灰卡片)
    var css = [
      '#' + PANEL_ID + '{position:fixed;z-index:2147483000;width:300px;background:#fff;color:#31353d;',
      'border-radius:12px;font:13px/1.6 system-ui,"Microsoft YaHei";box-shadow:0 10px 30px rgba(0,0,0,.35);overflow:hidden}',
      '#' + PANEL_ID + ' .sb-hd{display:flex;align-items:center;gap:8px;padding:11px 14px;background:#f4f5f8;',
      'border-bottom:1px solid #e8eaf0;cursor:move}',
      '#' + PANEL_ID + ' .sb-ico{width:26px;height:26px;border-radius:7px;background:linear-gradient(135deg,#6f8cff,#7b5cff);',
      'color:#fff;display:flex;align-items:center;justify-content:center;font-size:14px}',
      '#' + PANEL_ID + ' .sb-title{font-weight:700;color:#31353d}',
      '#' + PANEL_ID + ' .sb-ops{margin-left:auto;display:flex;align-items:center;gap:6px}',
      '#' + PANEL_ID + ' .sb-min,#' + PANEL_ID + ' .sb-close{cursor:pointer;padding:0 4px;color:#8a919c;font-weight:700}',
      '#' + PANEL_ID + ' .sb-tabs{display:flex;border-bottom:1px solid #eceef3;background:#fff}',
      '#' + PANEL_ID + ' .sb-tab{flex:1;text-align:center;padding:9px 0;color:#8a919c;cursor:pointer;position:relative;font-size:13px}',
      '#' + PANEL_ID + ' .sb-tab.on{color:#3b6ef6;font-weight:600}',
      '#' + PANEL_ID + ' .sb-tab.on:after{content:"";position:absolute;left:24%;right:24%;bottom:0;height:2px;background:#3b6ef6;border-radius:2px}',
      '#' + PANEL_ID + ' .sb-bd{max-height:70vh;overflow:auto}',
      '#' + PANEL_ID + ' .sb-pane{display:none;padding:12px}',
      '#' + PANEL_ID + ' .sb-pane.on{display:block}',
      '#' + PANEL_ID + ' .sb-card2{background:#f6f7fa;border-radius:9px;padding:10px 12px;margin-bottom:10px}',
      '#' + PANEL_ID + ' .sb-sec{text-align:center;color:#6b7280;font-size:12px;margin-bottom:6px}',
      '#' + PANEL_ID + ' .sb-row2{display:flex;align-items:center;gap:8px;margin:4px 0}',
      '#' + PANEL_ID + ' .sb-row2 select{flex:1;min-width:0;background:#fff;border:1px solid #dcdfe6;border-radius:6px;',
      'color:#31353d;font:12px system-ui;padding:5px 6px}',
      '#' + PANEL_ID + ' .sb-row2 .sb-label2{color:#6b7280;font-size:12px;min-width:56px}',
      '#' + PANEL_ID + ' .sb-row2 input[type=number]{flex:1;min-width:0;width:100%;background:#fff;border:1px solid #dcdfe6;',
      'border-radius:6px;color:#31353d;font:12px system-ui;padding:5px 8px;text-align:center}',
      '#' + PANEL_ID + ' .sb-kv{display:flex;align-items:center;gap:8px;margin:3px 0;font-size:12px}',
      '#' + PANEL_ID + ' .sb-kv>span{color:#8a919c;min-width:44px}',
      '#' + PANEL_ID + ' .sb-kv>b{color:#3b6ef6;font-weight:600;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '#' + PANEL_ID + ' .sb-kvline{display:flex;justify-content:center;gap:10px;margin:2px 0;font-size:12px;color:#31353d}',
      '#' + PANEL_ID + ' .sb-kvline>span{color:#8a919c}',
      '#' + PANEL_ID + ' .sb-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:8px}',
      '#' + PANEL_ID + ' .sb-btn2{display:block;text-align:center;padding:6px 2px;border-radius:6px;font-size:12px;cursor:pointer;',
      'background:#fff;border:1px solid #dfe2e9;color:#4b5563;user-select:none}',
      '#' + PANEL_ID + ' .sb-btn2:hover{filter:brightness(.97)}',
      '#' + PANEL_ID + ' .sb-btn2.on{border-color:#7ec3a2;color:#2f9e6b;background:#effaf4}',
      '#' + PANEL_ID + ' .sb-btn2.warn{border-color:#f5c48a;color:#d9821b}',
      '#' + PANEL_ID + ' .sb-btn2.ok{border-color:#8ed3a9;color:#2f9e6b}',
      '#' + PANEL_ID + ' .sb-btn2.blue{border-color:#a9c2fb;color:#3b6ef6}',
      '#' + PANEL_ID + ' .sb-btn2.del{border-color:#f0a9a9;color:#d93636}',
      '#' + PANEL_ID + ' .sb-logbox{margin-top:6px;max-height:210px;overflow:auto;background:#fff;border:1px solid #eceef3;',
      'border-radius:6px;padding:6px 8px;font-size:12px;line-height:1.7;white-space:pre-wrap;word-break:break-all}',
      '#' + PANEL_ID + ' .sb-logbox>div.warn{color:#d9821b}',
      '#' + PANEL_ID + ' .sb-logbox>div.error{color:#d93636}',
      '#' + PANEL_ID + ' .sb-logbox>div.success{color:#2f9e6b}',
      '#' + PANEL_ID + ' .sb-last{margin-top:8px;color:#6b7280;font-size:12px;white-space:pre-wrap;word-break:break-all}',
      '#' + PANEL_ID + ' .sb-team{font-size:12px;color:#31353d;line-height:1.8}',
      '#' + PANEL_ID + ' .sb-team .empty{color:#9aa4b2}',
      '#' + PANEL_ID + '.sb-collapsed .sb-bd,#' + PANEL_ID + '.sb-collapsed .sb-tabs{display:none}',
      '#' + PANEL_ID + '.sb-collapsed{width:auto;min-width:110px}',
      '#sim-battle-button{position:fixed;z-index:2147483000;right:10px;top:96px;padding:6px 12px;background:#f5b04c;',
      'color:#5a3a00;border:1px solid #e29a34;border-radius:8px;font:13px/1 system-ui;cursor:pointer;',
      'user-select:none;box-shadow:0 2px 8px rgba(0,0,0,.3)}'
    ].join('');
    if (typeof GM_addStyle === 'function') GM_addStyle(css);
    else { var s = document.createElement('style'); s.id = 'sim-battle-style'; s.textContent = css; document.head.appendChild(s); }
  }

  // 拖拽: 与 xh.js 的 DragManager 保持一致的 1:1 跟随 + 位置持久化
  function bindDrag(el, handle, key) {
    handle.addEventListener('mousedown', function (e) {
      panelDragState = { dx: e.clientX - el.offsetLeft, dy: e.clientY - el.offsetTop, moved: 0 };
      e.preventDefault();
      function onMove(ev) {
        if (!panelDragState) return;
        var nx = ev.clientX - panelDragState.dx;
        var ny = ev.clientY - panelDragState.dy;
        panelDragState.moved += Math.abs(nx - el.offsetLeft) + Math.abs(ny - el.offsetTop);
        el.style.left = nx + 'px'; el.style.top = ny + 'px';
        panelDragState.x = nx; panelDragState.y = ny;
      }
      function onUp() {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        if (panelDragState && panelDragState.x !== undefined) {
          // 持久化: panelX / panelY (与原脚本同名) + panelPrefs 汇总
          CONF.set(key + 'X', panelDragState.x);
          CONF.set(key + 'Y', panelDragState.y);
          panelPrefs[key] = { x: panelDragState.x, y: panelDragState.y };
          CONF.set('panelPrefs', JSON.stringify(panelPrefs));
        }
        panelDragState = null;
      }
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    });
  }

  var PANEL = {
    el: null,
    openPanel: function () {
      if (PANEL.el) return PANEL.el;
      ensureStyle();
      var el = document.createElement('div');
      el.id = PANEL_ID;
      el.style.left = (CONF.get('panelX', 80)) + 'px';
      el.style.top = (CONF.get('panelY', 120)) + 'px';
      el.innerHTML =
        '<div class="sb-hd"><span class="sb-ico">⚔</span><span class="sb-title">' + SCRIPT_NAME + '</span>' +
        '<span class="sb-ops"><span class="sb-min" title="收起/展开">−</span>' +
        '<span class="sb-close" title="关闭">×</span></span></div>' +
        '<div class="sb-tabs">' +
        '<span class="sb-tab on" data-tab="console">控制台</span>' +
        '<span class="sb-tab" data-tab="team">阵容</span>' +
        '<span class="sb-tab" data-tab="log">日志</span></div>' +
        '<div class="sb-bd"></div>';
      document.body.appendChild(el);
      var bd = el.querySelector('.sb-bd');

      // ---------- 控制台页(对齐截图: 副本/目标 两个下拉 + 模拟次数 + 玩法信息 + 六个按钮) ----------
      var paneC = document.createElement('div');
      paneC.className = 'sb-pane on';
      paneC.setAttribute('data-pane', 'console');
      var modeOpts = '';
      for (var mi = 0; mi < MODES.groups.length; mi++) {
        modeOpts += '<option value="' + MODES.groups[mi].key + '">' + MODES.groups[mi].name + '</option>';
      }
      paneC.innerHTML =
        '<div class="sb-card2">' +
        '  <div class="sb-row2"><select data-mode>' + modeOpts + '</select><select data-target></select></div>' +
        '  <div class="sb-row2"><span class="sb-label2">模拟次数</span>' +
        '    <input data-times type="number" min="1" max="500" value="50"></div>' +
        '</div>' +
        '<div class="sb-card2">' +
        '  <div class="sb-kv"><span>玩法</span><b data-kv-mode>十殿试炼</b><span>目标</span><b data-kv-target>--</b></div>' +
        '  <div class="sb-kv"><span>等级</span><b data-kv-state>空闲</b><span>任务</span><b data-kv-task>空闲</b></div>' +
        '</div>' +
        '<div class="sb-grid">' +
        '  <span class="sb-btn2 on" data-act="pushToggle">☑ 推关模拟</span>' +
        '  <span class="sb-btn2 blue" data-act="captureToggle">☐ 抓取模拟对战调用</span>' +
        '  <span class="sb-btn2 warn" data-act="runStart">▶ 开始模拟</span>' +
        '  <span class="sb-btn2 ok" data-act="syncTeam">⇩ 同步阵容</span>' +
        '  <span class="sb-btn2 blue" data-act="replay">↻ 回放对战</span>' +
        '  <span class="sb-btn2 warn" data-act="runStop">■ 停止模拟</span>' +
        '  <span class="sb-btn2 del" data-act="clearTeam">⌫ 清空阵容</span>' +
        '</div>';
      bd.appendChild(paneC);

      // ---------- 阵容页 ----------
      var paneT = document.createElement('div');
      paneT.className = 'sb-pane';
      paneT.setAttribute('data-pane', 'team');
      paneT.innerHTML =
        '<div class="sb-card2"><div class="sb-sec">当前阵容</div><div class="sb-team" data-team></div></div>' +
        '<div class="sb-grid">' +
        '  <span class="sb-btn2 ok" data-act="syncTeam">⇩ 同步阵容</span>' +
        '  <span class="sb-btn2 blue" data-act="replay">↻ 回放对战</span>' +
        '  <span class="sb-btn2 del" data-act="clearTeam">⌫ 清空阵容</span>' +
        '</div>';
      bd.appendChild(paneT);

      // ---------- 日志页(对齐截图: 最近表现 + 推关日志 + 复制/清空) ----------
      var paneL = document.createElement('div');
      paneL.className = 'sb-pane';
      paneL.setAttribute('data-pane', 'log');
      paneL.innerHTML =
        '<div class="sb-card2">' +
        '  <div class="sb-sec">最近表现</div>' +
        '  <div class="sb-kvline"><span>主线模拟推关</span></div>' +
        '  <div class="sb-kvline"><span>状态</span><b data-kv-run>已停止</b></div>' +
        '  <div class="sb-kvline"><span>当前关卡</span><b data-kv-level>--</b></div>' +
        '  <div class="sb-kvline"><span>当前Boss</span><b data-kv-boss>--</b></div>' +
        '  <div class="sb-kvline"><span>当前轮次</span><b data-kv-round>0</b></div>' +
        '  <div class="sb-kvline"><span>重置计数</span><b data-kv-reset>0</b></div>' +
        '  <div class="sb-last" data-kv-last>[--:--:--] 暂无日志</div>' +
        '</div>' +
        '<div class="sb-card2"><div class="sb-sec">推关日志</div><div class="sb-logbox" data-logbox></div></div>' +
        '<div class="sb-grid">' +
        '  <span class="sb-btn2 blue" data-act="copyLog">复制日志</span>' +
        '  <span class="sb-btn2 del" data-act="clearLog">清空日志</span>' +
        '</div>';
      bd.appendChild(paneL);

      PANEL.modeEl = paneC.querySelector('[data-mode]');
      PANEL.targetEl = paneC.querySelector('[data-target]');
      PANEL.timesEl = paneC.querySelector('[data-times]');
      PANEL.kvMode = paneC.querySelector('[data-kv-mode]');
      PANEL.kvTarget = paneC.querySelector('[data-kv-target]');
      PANEL.kvState = paneC.querySelector('[data-kv-state]');
      PANEL.kvTask = paneC.querySelector('[data-kv-task]');
      PANEL.kvRun = paneL.querySelector('[data-kv-run]');
      PANEL.kvLevel = paneL.querySelector('[data-kv-level]');
      PANEL.kvBoss = paneL.querySelector('[data-kv-boss]');
      PANEL.kvRound = paneL.querySelector('[data-kv-round]');
      PANEL.kvReset = paneL.querySelector('[data-kv-reset]');
      PANEL.kvLast = paneL.querySelector('[data-kv-last]');
      PANEL.logBox = paneL.querySelector('[data-logbox]');
      PANEL.teamBox = paneT.querySelector('[data-team]');
      PANEL.pushBtn = paneC.querySelector('[data-act="pushToggle"]');
      PANEL.captureBtn = paneC.querySelector('[data-act="captureToggle"]');

      // 面板打开前产生的日志(如脚本加载/连接就绪)也要补显到日志页
      for (var lz = 0; lz < LOG_LINES.length; lz++) PANEL.appendLog(LOG_LINES[lz]);

      // tab 切换
      var tabs = el.querySelectorAll('.sb-tab');
      for (var ti2 = 0; ti2 < tabs.length; ti2++) {
        (function (tab) {
          tab.addEventListener('click', function () {
            var name = tab.getAttribute('data-tab');
            for (var k = 0; k < tabs.length; k++) tabs[k].classList.toggle('on', tabs[k] === tab);
            var panes = bd.querySelectorAll('.sb-pane');
            for (var p = 0; p < panes.length; p++) {
              panes[p].classList.toggle('on', panes[p].getAttribute('data-pane') === name);
            }
            if (name === 'team') PANEL.refreshTeam();
            if (name === 'log') PANEL.refreshRun();
          });
        })(tabs[ti2]);
      }

      // 按钮统一委托(输入框/下拉不触发)
      bd.addEventListener('click', function (e) {
        var t = e.target;
        var actEl = t && t.getAttribute && t.getAttribute('data-act')
          ? t : (t && t.closest ? t.closest('[data-act]') : null);
        if (!actEl) return;
        var act = actEl.getAttribute('data-act');
        // 动作异常必须可见: 以前这里静默吞掉会让用户觉得「点了没反应」
        if (act && ACT[act]) {
          try { ACT[act](); } catch (err) {
            logError('按钮 ' + act + ' 执行异常: ' + ((err && err.stack) || err));
          }
        }
      });

      // 玩法 -> 目标联动, 目标写入替换配置(推关模拟开启时使用)
      PANEL.modeEl.addEventListener('change', function () { PANEL.fillTargets(PANEL.modeEl.value); });
      PANEL.targetEl.addEventListener('change', function () {
        CONF.set('mainLevelMonsterReplaceTarget', PANEL.targetEl.value);
        PANEL.refreshRun();
      });
      PANEL.timesEl.value = CONF.get('simTimes', '50');
      PANEL.timesEl.addEventListener('change', function () {
        var n = Math.max(1, Math.min(500, Number(PANEL.timesEl.value) || 50));
        PANEL.timesEl.value = n;
        CONF.set('simTimes', n);
      });
      PANEL.restoreMode();
      PANEL.fillTargets(PANEL.modeEl.value);

      el.querySelector('.sb-close').addEventListener('click', function () { PANEL.close(); });
      el.querySelector('.sb-min').addEventListener('click', function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        PANEL.setMinimized(!el.classList.contains('sb-collapsed'));
      });
      // 收起后点标题也能展开(拖动判定在 bindDrag 里, 这里只在已收起时响应)
      el.querySelector('.sb-title').addEventListener('click', function () {
        if (el.classList.contains('sb-collapsed')) PANEL.setMinimized(false);
      });
      var ops = el.querySelector('.sb-ops');
      if (ops) ops.addEventListener('mousedown', function (e) {
        // 防止点「收起/关闭」时被标题栏拖拽逻辑吃掉(拖动会 preventDefault)
        if (e && e.stopPropagation) e.stopPropagation();
      });
      bindDrag(el, el.querySelector('.sb-hd'), 'panel');

      PANEL.el = el;
      // 原脚本: mainPanelHookInstalled 防重复挂载
      CONF.set('mainPanelHookInstalled', '1');
      PANEL.setMinimized(CONF.get('panelMinimized', '0') === '1');
      return el;
    },
    close: function () { if (PANEL.el) { PANEL.el.remove(); PANEL.el = null; } },
    toggle: function () { PANEL.el ? PANEL.close() : PANEL.openPanel(); },
    setMinimized: function (min) {
      var el = PANEL.el;
      if (!el) return;
      if (min) el.classList.add('sb-collapsed');
      else el.classList.remove('sb-collapsed');
      var btn = el.querySelector('.sb-min');
      if (btn) btn.textContent = min ? '+' : '−';
      CONF.set('panelMinimized', min ? '1' : '0');
    },
    timesValue: function () {
      return Math.max(1, Math.min(500, Number(PANEL.timesEl && PANEL.timesEl.value) || 50));
    },
    // 面板当前选中的目标模板(修 0.5.2「目标=--」: RUN 只读了配置, 没读下拉)
    targetValue: function () {
      var v = PANEL.targetEl && PANEL.targetEl.value ? String(PANEL.targetEl.value) : '';
      return v || CONF.get('mainLevelMonsterReplaceTarget', '') || '';
    },
    // 玩法下拉 -> 目标下拉; 目标值同时是怪物替换模板键
    fillTargets: function (modeKey) {
      if (!PANEL.targetEl) return;
      var group = null;
      for (var i = 0; i < MODES.groups.length; i++) {
        if (MODES.groups[i].key === modeKey) group = MODES.groups[i];
      }
      if (!group) group = MODES.groups[0];
      var cur = CONF.get('mainLevelMonsterReplaceTarget', REPLACE.TARGETS[0][0]);
      var html = '', found = false;
      for (var j = 0; j < group.items.length; j++) {
        var it = group.items[j];
        if (it.key === cur) found = true;
        html += '<option value="' + it.key + '">' + it.label + '</option>';
      }
      PANEL.targetEl.innerHTML = html;
      if (!found && group.items.length) cur = group.items[0].key;
      PANEL.targetEl.value = cur;
      // 0.5.2 只在「配置值不属于当前玩法」时才写回, 导致默认值一直没落库 -> RUN 读到空
      if (cur) CONF.set('mainLevelMonsterReplaceTarget', cur);
      if (PANEL.kvMode) PANEL.kvMode.textContent = group.name;
      if (PANEL.kvTarget) PANEL.kvTarget.textContent = MODES.labelOf(cur) + ' · ' + cur;
      PANEL.refreshRun();
    },
    restoreMode: function () {
      if (!PANEL.modeEl) return;
      var cur = CONF.get('mainLevelMonsterReplaceTarget', REPLACE.TARGETS[0][0]);
      PANEL.modeEl.value = cur.indexOf('hall') === 0 ? 'hall'
        : cur.indexOf('deepsea') === 0 ? 'deepsea' : 'star';
    },
    // 日志区追加一行(最多 300 行), 同时更新「最近表现」最后一行
    appendLog: function (line, kind) {
      var box = PANEL.logBox;
      if (box) {
        var d = document.createElement('div');
        if (kind === 'warn' || kind === 'error' || kind === 'success') d.className = kind;
        d.textContent = line;
        box.appendChild(d);
        while (box.childNodes.length > 300) box.removeChild(box.firstChild);
        box.scrollTop = box.scrollHeight;
      }
      if (PANEL.kvLast) PANEL.kvLast.textContent = line;
    },
    clearLog: function () {
      LOG_LINES.length = 0;
      if (PANEL.logBox) PANEL.logBox.innerHTML = '';
      if (PANEL.kvLast) PANEL.kvLast.textContent = '[--:--:--] 日志已清空';
    },
    exportLog: function () {
      return LOG_LINES.length ? LOG_LINES.join('\n') : '[模拟对战] 暂无日志';
    },
    // 剪贴板: 优先 navigator.clipboard, 非 https/受限时回退 hidden textarea + execCommand
    copyText: function (text) {
      return new Promise(function (resolve, reject) {
        function legacy() {
          try {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', 'readonly');
            ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
            document.body.appendChild(ta);
            var ok = false;
            try { ta.select(); ta.setSelectionRange(0, ta.value.length); } catch (e) {}
            try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
            document.body.removeChild(ta);
            ok ? resolve('legacy') : reject(new Error('execCommand 复制失败'));
          } catch (e) { reject(e); }
        }
        if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext !== false) {
          navigator.clipboard.writeText(text).then(function () { resolve('clipboard'); }, legacy);
        } else legacy();
      });
    },
    copyLog: function () {
      var text = PANEL.exportLog();
      PANEL.copyText(text).then(function (how) {
        log('已复制日志 ' + LOG_LINES.length + ' 行' + (how === 'legacy' ? '（execCommand）' : '') + '，可直接粘贴');
      }).catch(function (e) {
        logWarn('复制失败: ' + ((e && e.message) || e) + '，已弹出可手动复制的文本框');
        PANEL.showLogModal(text);
      });
    },
    // 兜底: 弹层里放可全选的 textarea, 用户手动 Ctrl+C
    showLogModal: function (text) {
      if (document.getElementById('sb-log-modal')) return;
      var mask = document.createElement('div');
      mask.id = 'sb-log-modal';
      mask.style.cssText = 'position:fixed;inset:0;z-index:2147483600;background:rgba(0,0,0,.5);' +
        'display:flex;align-items:center;justify-content:center';
      var box = document.createElement('div');
      box.style.cssText = 'width:min(560px,90vw);background:#fff;border-radius:10px;padding:12px;' +
        'box-shadow:0 12px 32px rgba(0,0,0,.4)';
      var title = document.createElement('div');
      title.textContent = '日志（已全选，按 Ctrl+C 复制）';
      title.style.cssText = 'font:600 13px system-ui;color:#31353d;margin-bottom:8px';
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'width:100%;height:300px;font:12px/1.5 monospace;border:1px solid #d7dbe4;' +
        'border-radius:6px;padding:8px;resize:vertical;box-sizing:border-box';
      var btns = document.createElement('div');
      btns.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;margin-top:8px';
      var closeBtn = document.createElement('span');
      closeBtn.textContent = '关闭';
      closeBtn.style.cssText = 'padding:5px 14px;border:1px solid #dfe2e9;border-radius:6px;cursor:pointer;color:#4b5563';
      closeBtn.addEventListener('click', function () { mask.remove(); });
      btns.appendChild(closeBtn);
      box.appendChild(title); box.appendChild(ta); box.appendChild(btns);
      mask.appendChild(box);
      document.body.appendChild(mask);
      setTimeout(function () { try { ta.focus(); ta.select(); } catch (e) {} }, 0);
    },
    // 刷新「最近表现」与推关状态(每秒/每次状态变化调用)
    refreshRun: function () {
      var s = RUN.snapshot();
      if (PANEL.kvRun) PANEL.kvRun.textContent = s.running ? '运行中' : '已停止';
      if (PANEL.kvLevel) PANEL.kvLevel.textContent = s.level ? String(s.level) : '--';
      if (PANEL.kvBoss) PANEL.kvBoss.textContent = s.boss || '--';
      if (PANEL.kvRound) PANEL.kvRound.textContent = s.round ? String(s.round) : (s.running ? '1' : '0');
      if (PANEL.kvReset) PANEL.kvReset.textContent = String(s.resetCount);
      if (PANEL.kvState) {
        PANEL.kvState.textContent = s.running
          ? (s.battleTime ? '战斗中 ' + s.battleTime + 's' : '推关中') : '空闲';
      }
      if (PANEL.kvTask) {
        PANEL.kvTask.textContent = s.running ? ('模拟推关 ' + s.total + '/' + s.maxRuns) : '空闲';
      }
      // 按钮状态跟随「实际是否在跑」, 不再跟随持久化配置(否则重启后 ☑ 但没循环)
      var on = s.running;
      if (PANEL.pushBtn) {
        PANEL.pushBtn.classList.toggle('on', on);
        PANEL.pushBtn.textContent = (on ? '☑' : '☐') + ' 推关模拟';
      }
      if (PANEL.captureBtn) {
        var capOn = CAPTURE.active();
        PANEL.captureBtn.classList.toggle('on', capOn);
        PANEL.captureBtn.textContent = (capOn ? '☑' : '☐') + ' 抓取模拟对战调用';
      }
      if (PANEL.kvTarget && PANEL.targetEl && PANEL.targetEl.value) {
        PANEL.kvTarget.textContent = MODES.labelOf(PANEL.targetEl.value) + ' · ' + PANEL.targetEl.value;
      }
    },
    refreshTeam: function () {
      var box = PANEL.teamBox;
      if (!box) return;
      var list = LINEUP.load();
      box.innerHTML = '';
      if (!list.length) {
        var e = document.createElement('div');
        e.className = 'empty';
        e.textContent = '暂无阵容数据，点「同步阵容」从当前战斗读取';
        box.appendChild(e);
        return;
      }
      for (var i = 0; i < list.length; i++) {
        var h = list[i];
        var d = document.createElement('div');
        d.textContent = (i + 1) + '. ' + (h.name || ('武将#' + (h.id || '?'))) +
          (h.star ? '  ' + h.star + '星' : '') + (h.level ? '  Lv' + h.level : '');
        box.appendChild(d);
      }
    }
  };

  // ======================= 5) 动作 =======================
  var ACT = {
    // ---- 控制台按钮(对齐截图) ----
    runStart: function () {
      var times = '--', target = '--';
      try { times = PANEL.timesValue(); } catch (e) {}
      try { target = PANEL.targetValue() || '--'; } catch (e) {}
      log('按钮点击: 开始模拟（次数=' + times + ', 目标=' + target + ', 推关模拟=' +
          (RUN.pushEnabled() ? '开' : '关') + ', 连接=' +
          (BRIDGE.isReady() ? '就绪' : '未就绪') + '）');
      // 读会话失败不能挡住推关: 否则表现为「点了没反应」
      try { SESSION.refresh(); } catch (e) { logWarn('读取会话失败(不影响推关): ' + ((e && e.message) || e)); }
      RUN.start();
    },
    runStop: function () {
      log('按钮点击: 停止模拟');
      RUN.stop('手动停止');
    },
    pushToggle: function () {
      // 幂等: 以「推关循环实际是否在跑」为准, 开 -> 立即启动循环(与正式版「开启即运行」一致), 关 -> 停止
      var running = RUN.running;
      var next = !running;
      CONF.set('pushMode', next ? '1' : '0');
      // 与原脚本配置键保持同步: mainLevelMonsterReplace=1 等同于「推关模拟」开
      CONF.set('mainLevelMonsterReplace', next ? '1' : '0');
      RUN.setPush(next);   // 内存态同源: 保证 RUN.start 立刻看到同一个状态
      log('推关模拟=' + (next ? '开' : '关') + '（运行中=' + (running ? '是' : '否') +
          ', pushMode=' + CONF.get('pushMode', '读不到') + ', 目标=' + PANEL.targetValue() + '）');
      PANEL.refreshRun();
      if (next) ACT.runStart();            // 开启即启动, 不再只写配置
      else RUN.stop('推关模拟已关闭');      // 已停时 stop() 内部会打印「当前没有在模拟推关」
    },
    captureToggle: function () {
      if (CAPTURE.active()) CAPTURE.disable();
      else CAPTURE.enable();
      PANEL.refreshRun();
    },
    syncTeam: function () {
      SESSION.refresh();
      LINEUP.sync();
      // 一键缓存怪物模板(LevelConfExt 不可用时的回退数据源), 避免用户漏做 captureTeam
      var tpl = REPLACE.captureTeam();
      if (tpl) log('模板已缓存, 推关时将按缓存 rightTeam 替换怪物');
    },
    clearTeam: function () { LINEUP.clear(); },
    replay: function () { SESSION.refresh(); LINEUP.replay(); },
    copyLog: function () { PANEL.copyLog(); },
    clearLog: function () { PANEL.clearLog(); },

    // ---- 真实结果(0.6.7), 只展示最近一次客户端 fight_endlevel 结算 ----
    start: function () {
      SESSION.refresh();
      if (!BRIDGE.isReady()) return logWarn('游戏连接未就绪，先进入游戏');
      log('读取最近一次真实对局结果(fight_endlevel)…');
      ENGINE.simulate().then(function (r) {
        log('真实结果: ' + (r.wins ? '胜利' : '失败') + ', 回合 ' + Math.round(r.avgRounds));
      }).catch(function (e) {
        logWarn(((e && e.message) || e));
        log('提示: 先点「开始推关」, 一局真实对局结束(客户端发 fight_endlevel)后这里才有结果');
      });
    },
    // 保留原入口: 只做替换准备(不重启), 方便控制台单独验证模板替换
    replaceStart: function () {
      SESSION.refresh();
      try {
        var p = REPLACE.prepare();
        log('模板替换已应用: ' + p.target + ' × ' + p.count + ' 只怪，回合 ' + p.round + '，方式 ' + p.via);
      } catch (e) {
        try { REPLACE.unprepare(); } catch (_) {}
        logWarn('模板替换失败: ' + ((e && e.message) || e));
      }
    },
    replaceStop: function () { REPLACE.stop('手动停止'); },
    stop: function () {
      if (!ENGINE.running) return log('没有进行中的模拟');
      ENGINE.cancel = true;
      log('停止中...');
    },
    clear: function () { STATS.reset(); log('统计已清空'); },
    probe: function () {
      var r = ENGINE.probe();
      log('战斗结果桥: 模式=' + r.mode + ', 关卡=' + r.level + ', 服务端时长=' + r.battleTime + 's');
      log('最近一次 fight_endlevel 请求: ' + JSON.stringify(r.lastEndlevel || '暂无'));
      log('最近一次 fight_endlevelresp: ' + JSON.stringify(r.lastEndResp || '暂无'));
      if (r.quickCandidates && r.quickCandidates.length) {
        for (var i = 0; i < r.quickCandidates.length && i < 30; i++) log('速战候选: ' + r.quickCandidates[i]);
      } else {
        log('速战候选: 0 条（本构建无速战接口）');
      }
      if (r.quickCmds && r.quickCmds.length) log('速战候选(cmd): ' + r.quickCmds.join(', '));
      if (r.lastQuickCall) {
        log('最近速战调用: ' + r.lastQuickCall.module + '.' + r.lastQuickCall.method +
            ' [' + r.lastQuickCall.args + '] → ' +
            (r.lastQuickCall.error ? '异常 ' + r.lastQuickCall.error : '返回 ' + r.lastQuickCall.ret) +
            '; battleResultStr ' + r.lastQuickCall.beforeLen + 'B→' + r.lastQuickCall.afterLen + 'B' +
            (r.lastQuickCall.changed ? '(已变化)' : '(未变化)'));
      }
      log('说明: ' + r.note);
      log('抓取模式: ' + (r.captureEnabled ? '开启' : '关闭') + ', 已记录 ' + r.captureLines + ' 条');
    },
    fetch: function () {
      SESSION.refresh();
      if (!BRIDGE.isReady()) return logWarn('游戏连接未就绪，先进入游戏');
      // 0.6.7: battleData 只随 fight_startlevelresp 下发, 没有可主动拉取的独立命令
      if (BATTLE.lastInput) {
        log('battleData 已就绪(关卡 ' + (BATTLE.lastLevel || '--') + ')');
        return;
      }
      logWarn('还没有 battleData: 先点「开始模拟」或手动打一关(fight_startlevel 响应里才带)');
    }
  };

  // ======================= 6) 游戏内按钮 (原: gameButton) =======================
  function mountGameButton() {
    if (document.getElementById('sim-battle-button')) return;
    ensureStyle();
    var b = document.createElement('div');
    b.id = 'sim-battle-button';
    // 截图里游戏右上角的入口就是「模拟」两个字
    b.textContent = '模拟';
    b.title = '打开' + SCRIPT_NAME + '面板';
    b.addEventListener('click', function () { PANEL.toggle(); });
    document.body.appendChild(b);
  }

  // ======================= 7) 启动 =======================
  // token页「⚙脚本控制」全局开关(所有账号生效): sim_battle_enabled=0 时不启动,
  // 连 __require 包装和 WS 挂钩都不做, 避免无谓开销。缺省=开启。
  function readGlobalFlag(key) {
    try {
      var v = localStorage.getItem(key);
      if (v === null && window.top !== window) {
        try { v = window.top.localStorage.getItem(key); } catch (e) {}
      }
      return v;
    } catch (e) { return null; }
  }

  function boot() {
    if (readGlobalFlag('sim_battle_enabled') === '0') {
      log('已在脚本控制中关闭(sim_battle_enabled=0), 跳过启动');
      return;
    }
    BRIDGE.install();
    BRIDGE.startScan();

    // 0.6.2: 启动后扫一次速战候选(模块此时基本加载完), 结果同时进 engine.probe()
    setTimeout(function () {
      try {
        var cs = ENGINE.scanCandidates(BATTLE.lastInput);
        ENGINE.logCandidates(cs, true);
      } catch (e) { logWarn('速战候选扫描失败: ' + ((e && e.message) || e)); }
    }, 3000);

    if (CONF.get('mainPanelHookInstalled', '') === '1' && document.getElementById(PANEL_ID)) return;
    mountGameButton();
    SESSION.refresh();

    // 原脚本: playbackPanelSuppressed —— 回放/战斗中被抑制时不弹面板
    if (CONF.get('playbackPanelSuppressed', '0') !== '1') PANEL.openPanel();

    // 战斗响应统一在 WS.feed -> BATTLE.observe 捕获(calcleveltime/level), 无需额外注册;
    // gameResults 属于原 Electron 宿主的通道, 浏览器环境不存在。
    STATS.load();
    PANEL.refreshRun();
    PANEL.refreshTeam();
    // 原 4.7.2 的 mainLevelMonsterReplace 开关语义保留为「推关模拟」默认状态,
    // 但不自动开始跑(截图静止状态就是「已停止」), 由用户点「开始模拟」触发。
  }

  // 面板打开时周期刷新状态行(关卡/Boss/战斗倒计时会变, 否则一直显示初始值)
  setInterval(function () {
    try { if (PANEL.el) PANEL.refreshRun(); } catch (e) {}
  }, 1000);

  // ======================= 8) 对外调试入口 =======================
  // 注意: 必须早于 boot() 执行 —— boot 内部任何一步抛错都会让后面的赋值到不了,
  // 现象就是面板已出现但 console 里 window.SimBattle 未定义。
  W.SimBattle = {
    panel: PANEL, conf: CONF, session: SESSION, ws: WS, act: ACT, adapter: ADAPTER, bridge: BRIDGE,
    req: REQ, engine: ENGINE, stats: STATS, replace: REPLACE, run: RUN, lineup: LINEUP, capture: CAPTURE,
    // 日志: logs() 取全文, copyLog() 一键复制(含 fallback)
    logs: function () { return PANEL.exportLog(); },
    copyLog: function () { PANEL.copyLog(); },
    // 调试: lastRaw() 看最近一个战斗响应包的结构; describeRaw() 直接返回可读字符串
    debug: {
      brief: brief,
      lastRaw: function () { return WS.lastRaw || null; },
      lastSent: function () { return WS.lastSent || null; },
      describeRaw: function () {
        var m = WS.lastRaw;
        if (!m) return '还没有捕获到战斗类响应';
        return m.cmd + ' code=' + m.code + ' raw=' + (m.raw || '-') + ' data=' + brief(m.data, 2);
      },
      describeSent: function () {
        var s = WS.lastSent;
        return s ? s.cmd + ' params=' + s.params : '还没有捕获到游戏自己发出的战斗请求';
      }
    },
    version: '0.6.8'
  };
  // 游戏运行在助手页的 iframe 内, DevTools 默认在 top 上下文执行:
  // 单人模式(同源、非批量)把调试入口同步一份到 top, 这样在 top console 也能直接 SimBattle.*;
  // 批量模式不暴露, 避免多个 iframe 互相覆盖。
  try {
    if (window.top !== window && !window.__MULTI_GAME_BRIDGE_READY__ &&
        window.top.location.origin === window.location.origin) {
      window.top.SimBattle = W.SimBattle;
    }
  } catch (e) {}
  log('已加载 v0.6.8(模拟对战 + 战斗迹象/进入战斗尝试 + 客户端 fight_endlevel(isFailed) 判定/双阈值 + 独立抓取 sim-capture 复用 + 战斗模拟替换), 调试入口: window.SimBattle (run/replace/logs/capture, engine.probe(), engine.enterBattle())');

  function safeBoot() {
    try { boot(); } catch (e) { log('启动异常: ' + ((e && (e.stack || e.message)) || e)); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', safeBoot);
  else safeBoot();
})();
