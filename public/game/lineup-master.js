/**
 * lineup-master.js — 游戏内「无限阵容 / 队伍管理」悬浮面板
 *
 * 在游戏 iframe 内(V1/V2/V3 三个壳共用)直接通过游戏 WebSocket 协议:
 *   - 读取当前阵容并保存为命名快照(localStorage, 按角色 ID 隔离, 无上限)
 *   - 一键「切换」把快照重新应用到当前队伍
 *
 * 协议流程原样移植自 v1 助手端 src/components/cards/Unlimitedlineup.vue:
 *   - 快照数据模型:  saveCurrentLineup (L1431-1534)  heroes[{position,heroId,level,
 *                    attachmentUid,artifactId,fishId,pearlId,skillId}] + teamId + weaponId
 *   - 当前阵容读取:  refreshTeamInfo (L1319-1429): presetteam_getinfo → role_getroleinfo
 *   - 切换流程:      applyLineup (L1711-2178):
 *                      阶段A attachmentUid 搬运 hero_gointobattle / hero_exchange (L1800-1847)
 *                      阶段B 多余英雄下阵 hero_gobackbattle (L1862-1875)
 *                      阶段C 上阵/换位 hero_gointobattle (L1882-1922)
 *                      阶段E 鱼灵 artifact_unload / artifact_load + 鱼珠技能 (L1965-2120)
 *                      阶段G 玩具 lordweapon_changedefaultweapon (L2138-2168)
 *                    命令间 COMMAND_DELAY = 500ms (L603) 为防风控节奏, 原样保留勿加速;
 *                    每个变更命令失败均静默吞掉(与 Vue 的空 catch 一致), 只有读取失败才中止。
 *                    (等级回滚 hero_rebirth 与军团科技同步属账号级配置, 面板快照来自同一
 *                     账号, 按需求范围未移植。)
 *   - 槽位守卫:      lineup.teamId !== 当前 useTeamId 时拒绝应用 (L1725-1730)
 *
 * 通道层复用 public/game/sim-battle.js 已验证的引擎挂钩方案(BRIDGE/REQ):
 *   1) 包装 window.__require 只做 O(1) 入队(启动期绝不扫描模块属性, 避免打乱懒加载时序);
 *   2) 等首个场景启动后分批扫描, 命中特征(原型同时具备 send/doReceive/sendHeartbeat)才挂钩;
 *   3) 队列排空后用常见模块名兜底探测(此时启动已完成, 调 __require 才安全);
 *   4) 原型补丁捕获实例(this), 请求包 {ack:0, cmd, params, seq} 走 c.send,
 *      响应在 doReceive 按 cmd 精确匹配 → 去 resp 后缀 匹配, 超时 10s。
 *   注: sh1.readable.js / patch.decrypted_readable.js 中无 sendAsync 实现,
 *       故与 sim-battle.js 相同采用手动关联, sendAsync 仅作为传输兜底。
 *
 * 武将名映射(可选增强): 参考 public/game/peach-auto.js 与 game3/daily-lineup-plus.js,
 *   运行期 __require('Configs') → HeroConf.getById(heroId).nickName, try/catch + 失败回退 heroId。
 */
(function () {
  'use strict';
  if (window.__lineupMaster) return;
  window.__lineupMaster = true;

  var W = window;
  var DOC = document;

  // 与 Unlimitedlineup.vue L603 一致的防风控命令间隔(ms), 不得调小
  // 写命令间隔(防风控节奏): 2026-12-20 按用户要求 500ms → 250ms 提速;
  // 若触发服务端风控提示, 把它改回 500 即可
  var COMMAND_DELAY = 250;
  // 读命令间隔(数据拉取类, 不改服务端状态, 风控风险低, 用更短间隔)
  var FETCH_DELAY = 120;
  var REQ_TIMEOUT = 10000;      // 单命令响应超时
  var BOOT_MAX_MS = 300000;     // 引擎就绪轮询上限 ~5min
  var STORAGE_PREFIX = 'xyzw_lineup_master_';
  // 悬浮球显隐(助手端「⚙脚本控制」全局开关, 对所有账号生效; 缺省显示)
  var ICON_KEY = 'lineup_icon_enabled';
  // 悬浮球拖拽位置记忆(跨刷新)
  var POS_KEY = 'lineup_master_launcher_pos';
  // 面板拖拽位置记忆(跨刷新)
  var PANEL_POS_KEY = 'lineup_master_panel_pos';

  // ======================= 0) 基础工具 =======================
  function delay(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function timeString() {
    var d = new Date();
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  // 32 位随机 id, 与 Unlimitedlineup.vue generateLineupId (L618-625) 一致
  function genId() {
    var chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    var result = '';
    for (var i = 0; i < 32; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
  }

  function toast(msg, ok) {
    try {
      if (!DOC.body) return;
      var t = DOC.createElement('div');
      t.textContent = msg;
      t.style.cssText =
        'position:fixed;left:50%;top:15%;transform:translateX(-50%);z-index:2147483002;' +
        'max-width:80%;padding:10px 16px;border-radius:8px;font-size:13px;line-height:1.5;' +
        'white-space:pre-line;' +
        'background:rgba(20,20,28,.92);color:' + (ok === false ? '#f87171' : '#4ade80') + ';' +
        'border:1px solid rgba(74,222,128,.4);box-shadow:0 4px 16px rgba(0,0,0,.5);' +
        'font-family:sans-serif;pointer-events:none;text-align:center;';
      DOC.body.appendChild(t);
      setTimeout(function () {
        t.style.transition = 'opacity .4s';
        t.style.opacity = '0';
        setTimeout(function () { t.remove(); }, 450);
      }, 2200);
    } catch (e) {}
  }

  // ======================= 1) 引擎通道桥 (复用 sim-battle.js 已验证方案) =======================
  var BRIDGE = (function () {
    var protoPatched = false;
    var client = null;
    var moduleQueue = [];
    var MAX_QUEUE = 20000;
    var scanStarted = false;

    function looksLikeProto(p) {
      try {
        return !!(p && typeof p.send === 'function' && typeof p.doReceive === 'function' &&
          typeof p.sendHeartbeat === 'function');
      } catch (e) { return false; }
    }

    function patchProto(proto) {
      if (protoPatched) return;
      protoPatched = true;
      try {
        if (proto.__lmPatched__) return;
        proto.__lmPatched__ = true;
        // 广播给同族脚本(如 ws-capture): 该原型即游戏 WebSocketClient, 对方可直接复用补丁,
        // 避免它自己扫描窗口/模块队列时序问题导致 hooked:false 漏抓
        try { W.__xyzwWsClientProto = proto; } catch (_) {}
        try { W.dispatchEvent(new CustomEvent('xyzw-ws-proto-found', { detail: proto })); } catch (_) {}

        var origSend = proto.send;
        proto.send = function (e) {
          try { client = this; } catch (_) {}
          return origSend.apply(this, arguments);
        };
        // 部分 bundle 版本的请求可能直接走 sendAsync, 挂上以捕获实例
        if (typeof proto.sendAsync === 'function') {
          var origAsync = proto.sendAsync;
          proto.sendAsync = function (e) {
            try { client = this; } catch (_) {}
            return origAsync.apply(this, arguments);
          };
        }
        var origHb = proto.sendHeartbeat;
        if (typeof origHb === 'function') {
          proto.sendHeartbeat = function () {
            try { client = this; } catch (_) {}
            return origHb.apply(this, arguments);
          };
        }

        var origRecv = proto.doReceive;
        proto.doReceive = function (e) {
          try { client = this; } catch (_) {}
          try {
            // 心跳/ack 走 doSend, cmd 以 _sys/ 开头, 不参与业务关联
            if (e && e.cmd && !(typeof e.cmd === 'string' && e.cmd.indexOf('_sys/') === 0)) {
              if (REQ.hasPending()) {
                var data = null;
                try { data = e.rawData; } catch (_) {} // getter: 已解码的响应体
                REQ.feed(e.cmd, data, e.code);
              }
            }
          } catch (_) {}
          return origRecv.apply(this, arguments);
        };
      } catch (e) {}
    }

    function scanModule(mod) {
      if (protoPatched || !mod || typeof mod !== 'object') return;
      var keys;
      try { keys = Object.keys(mod); } catch (e) { return; }
      for (var i = 0; i < keys.length; i++) {
        var v;
        try { v = mod[keys[i]]; } catch (e) { continue; }
        if (typeof v === 'function' && v.prototype && looksLikeProto(v.prototype)) {
          patchProto(v.prototype);
          return;
        }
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
      if (!fn || fn.__lmReqWrapped__) return fn;
      var wrapped = function () {
        var mod = fn.apply(this, arguments);
        try { enqueue(mod); } catch (e) {}
        return mod;
      };
      wrapped.__lmReqWrapped__ = true;
      try { W.__require = wrapped; } catch (e) {}
      return wrapped;
    }

    function install() {
      if (typeof W.__require === 'function') { wrapRequire(W.__require); return; }
      // 游戏 bundle 在后续脚本里才赋值 __require: 用 defineProperty 陷阱接住赋值
      try {
        var stored;
        Object.defineProperty(W, '__require', {
          configurable: true,
          get: function () { return stored; },
          set: function (fn) {
            stored = fn;
            if (typeof fn === 'function') wrapRequire(fn);
          }
        });
      } catch (e) {}
    }

    function sceneUp() {
      try {
        return !!(W.cc && W.cc.director && W.cc.director.getScene && W.cc.director.getScene());
      } catch (e) { return false; }
    }

    function probeKnownNames() {
      if (protoPatched) return;
      var names = ['net', 'rpc', 'socket', 'WebSocketClient', 'network', 'ws', 'index-net'];
      var req = W.__require;
      if (typeof req !== 'function') return;
      for (var i = 0; i < names.length && !protoPatched; i++) {
        try { scanModule(req(names[i])); } catch (e) {}
      }
    }

    function startScan() {
      if (scanStarted) return;
      scanStarted = true;
      var ticks = 0;
      var iv = setInterval(function () {
        ticks++;
        if (drainQueue(200)) { clearInterval(iv); moduleQueue.length = 0; return; }
        // 队列已排空: 每 ~3s 用常见模块名兜底探测一次(启动已完成才安全)
        if (!moduleQueue.length && ticks % 20 === 0 && sceneUp()) {
          probeKnownNames();
          if (protoPatched) clearInterval(iv);
        }
        if (ticks > 2000) clearInterval(iv); // 5 分钟上限, 避免长驻定时器
      }, 150);
      // 场景就绪即提前开始扫描, 不必死等定时器
      var s = setInterval(function () {
        if (!sceneUp()) return;
        clearInterval(s);
        drainQueue(0);
        if (protoPatched) clearInterval(iv);
      }, 300);
      setTimeout(function () { clearInterval(s); }, 120000);
    }

    return {
      install: install,
      startScan: startScan,
      get client() { return client; },
      isReady: function () { return !!client; }
    };
  })();

  // ======================= 2) 命令层: 手动请求-响应关联 =======================
  var REQ = {
    pending: Object.create(null),
    seq: 0,
    hasPending: function () {
      for (var k in REQ.pending) {
        if (Object.prototype.hasOwnProperty.call(REQ.pending, k)) return true;
      }
      return false;
    },
    _remove: function (cmd, item) {
      var list = REQ.pending[cmd];
      if (!list) return;
      var i = list.indexOf(item);
      if (i >= 0) list.splice(i, 1);
      if (!list.length) delete REQ.pending[cmd];
    },
    // doReceive 回灌时调用: 先按响应 cmd 精确唤醒, 再尝试去掉 resp 后缀的 base
    feed: function (cmd, data, code) {
      if (!cmd) return;
      var hit = function (key) {
        var list = REQ.pending[key];
        if (!list || !list.length) return false;
        var item = list.shift();
        if (!list.length) delete REQ.pending[key];
        clearTimeout(item.timer);
        item.resolve({ cmd: key, code: code, data: data });
        return true;
      };
      if (hit(cmd)) return;
      var base = String(cmd).replace(/resp$/i, '');
      if (base !== cmd) hit(base);
    },
    call: function (cmd, params) {
      return new Promise(function (resolve, reject) {
        var c = BRIDGE.client;
        if (!c || typeof c.send !== 'function') {
          reject(new Error('游戏连接未就绪'));
          return;
        }
        var item = { resolve: resolve, timer: null };
        (REQ.pending[cmd] || (REQ.pending[cmd] = [])).push(item);
        item.timer = setTimeout(function () {
          REQ._remove(cmd, item);
          reject(new Error('请求超时: ' + cmd));
        }, REQ_TIMEOUT);
        try {
          // 请求包结构复用 sim-battle.js REQ.call: 引擎 send 内部按 cmd 字符串路由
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

  // 发送一条命令并返回解码后的响应体(Promise)。
  // rawData 已由引擎解码为对象; 防御性兜底: 若为字符串再尝试 JSON.parse。
  function sendCommand(cmd, params) {
    return REQ.call(cmd, params).then(function (resp) {
      if (resp && typeof resp.code === 'number' && resp.code !== 0) {
        throw new Error(cmd + ' 失败(code=' + resp.code + ')');
      }
      var body = resp ? resp.data : null;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch (e) { body = null; }
      }
      return body;
    });
  }

  // 一个"变更"步骤: 失败静默吞掉 + 固定间隔(等价于 Vue 的 try{await cmd}catch{}; await delay)
  function step(cmd, params) {
    return sendCommand(cmd, params).catch(function () {}).then(function () {
      return delay(COMMAND_DELAY);
    });
  }

  // ---- 响应体解包助手 (与 Vue 的可选链访问语义一致) ----
  // role_getroleinfo 响应: { role: {...} }(老版本可能是平铺结构)
  function roleOf(body) { return (body && body.role) ? body.role : body; }
  // presetteam_getinfo 响应: { presetTeamInfo: { presetTeamInfo: {...}, useTeamId } }
  function presetOuter(body) {
    return (body && body.presetTeamInfo) ? body.presetTeamInfo : (body || {});
  }
  function presetTeams(outer) {
    return (outer && outer.presetTeamInfo) ? outer.presetTeamInfo : (outer || {});
  }

  // ======================= 3) 武将名映射 (可选增强, 失败回退 heroId) =======================
  var heroNameCache = {};
  var heroConf = null;
  var heroConfLastTry = 0;

  // 静态兜底映射(来源: game3/enhancements/salt-lineup.js 内置 0xID 表, 2026-12 整理):
  // 引擎 HeroConf 未就绪或字段缺失时使用; 新一代武将(如 212)仍以引擎配置为准
  var FALLBACK_HERO_NAMES = {
    101: '司马懿', 102: '郭嘉', 103: '关羽', 104: '诸葛亮', 105: '周瑜',
    106: '太史慈', 107: '吕布', 108: '华佗', 109: '甄姬', 110: '黄月英',
    111: '孙策', 112: '贾诩', 113: '曹仁', 114: '姜维', 115: '孙坚',
    116: '公孙瓒', 117: '典韦', 118: '赵云', 119: '大乔', 120: '张角',
    201: '徐晃', 202: '荀彧', 204: '张飞', 206: '庞统', 207: '鲁肃',
    208: '陆逊', 209: '甘宁', 210: '貂蝉', 211: '董卓', 213: '张辽',
    214: '夏侯惇', 215: '许褚', 216: '夏侯渊', 217: '魏延', 218: '黄忠',
    219: '马超', 220: '马岱', 221: '吕蒙', 222: '黄盖', 223: '蔡文姬',
    224: '小乔', 225: '袁绍', 226: '华雄', 227: '颜良', 228: '文丑',
    301: '周泰', 302: '许攸', 303: '于禁', 304: '张星彩', 305: '关银屏',
    306: '关平', 307: '程普', 308: '张昭', 309: '陆绩', 310: '吕玲绮',
    311: '潘凤', 312: '邢道荣', 314: '孟获'
  };

  function probeHeroConf() {
    if (heroConf) return heroConf;
    var nowMs = Date.now();
    if (nowMs - heroConfLastTry < 5000) return null;
    heroConfLastTry = nowMs;
    // 启动期调 __require 探测会打乱游戏懒加载时序(见 ws-capture.js 注释), 场景就绪后才探测
    if (!sceneReady()) return null;
    var req = W.__require;
    if (typeof req !== 'function') return null;
    var names = ['Configs', 'HeroDataView', 'HeroConf', 'data-index'];
    for (var i = 0; i < names.length; i++) {
      try {
        var mod = req(names[i]);
        if (!mod || typeof mod !== 'object') continue;
        var cand = mod.HeroConf || (mod.default && mod.default.HeroConf) || null;
        if (cand && typeof cand.getById === 'function') { heroConf = cand; break; }
      } catch (e) {}
    }
    return heroConf;
  }

  function sceneReady() {
    try {
      return !!(W.cc && W.cc.director && W.cc.director.getScene && W.cc.director.getScene());
    } catch (e) { return false; }
  }

  // 引擎配置部分武将的名称字段是占位符(浏览器实测 1.90.3: getById(107) 返回 "hero_107"),
  // 视为未命中, 交给静态表兜底
  var PLACEHOLDER_NAME_RE = /^hero[_-]?\d+$/i;

  function getHeroName(heroId) {
    var id = Number(heroId);
    if (!id) return null;
    if (heroNameCache[id] !== undefined) return heroNameCache[id];
    var name = null;
    try {
      var conf = probeHeroConf();
      if (conf && typeof conf.getById === 'function') {
        var entry = conf.getById(id);
        if (entry) {
          var v = (entry.nickName !== undefined && entry.nickName !== null) ? entry.nickName : entry.name;
          if (v !== undefined && v !== null && String(v) !== '') name = String(v);
        }
      }
    } catch (e) {}
    // 引擎返回占位符(hero_107)或未命中时, 用静态表兜底(稳定数据, 可缓存)
    if (name && PLACEHOLDER_NAME_RE.test(name)) name = null;
    if (!name) name = FALLBACK_HERO_NAMES[id] || null;
    // 仅缓存命中结果; 未命中(引擎/配置尚未就绪)下次渲染重试
    if (name) heroNameCache[id] = name;
    return name;
  }

  // ======================= 4) 数据层: 角色 ID + 阵容快照存储 =======================
  var roleId = null;

  function fallbackRoleId() {
    try { return localStorage.getItem('current_bin_id') || ''; } catch (e) { return ''; }
  }

  function storageKey() {
    if (roleId) return STORAGE_PREFIX + roleId;
    return STORAGE_PREFIX + (fallbackRoleId() || 'default');
  }

  function loadLineups() {
    try {
      var arr = JSON.parse(localStorage.getItem(storageKey()) || '[]');
      return Object.prototype.toString.call(arr) === '[object Array]' ? arr : [];
    } catch (e) { return []; }
  }

  function saveLineups(list) {
    try {
      localStorage.setItem(storageKey(), JSON.stringify(list));
    } catch (e) {
      toast('阵容列表写入失败: ' + (e && e.message || e), false);
    }
  }

  function ensureRoleId() {
    if (roleId) return Promise.resolve(roleId);
    if (!BRIDGE.isReady()) return Promise.reject(new Error('游戏连接未就绪'));
    return sendCommand('role_getroleinfo', {}).then(function (body) {
      var role = roleOf(body);
      var id = role ? (role.roleId || role.id) : null;
      if (!id) throw new Error('无法获取角色ID');
      roleId = String(id);
      return roleId;
    });
  }

  // 真实出战队伍 → 有序列表。
  // 关键(2026-12-20 修正): presetteam_getinfo 的 presetTeamInfo[x].teamInfo 是「预设阵容存档」
  // (保存过的命名预设, 不随布阵实时变化), 当前队伍必须以 role 数据为准:
  //   优先 role.battleTeam: { 槽位: {heroId} }, 其次 role.heroes[*].battleTeamSlot(>=0, -1=未上阵)
  // (WS 日志实证: 上阵 118 → sync 推送 battleTeam={2:{heroId:118}} 且 heroes[118].battleTeamSlot=2;
  //  下阵 → battleTeam={0:null} 且 battleTeamSlot=-1)
  function getLiveTeamHeroes(heroes, battleTeam) {
    var out = [];
    if (battleTeam && typeof battleTeam === 'object') {
      for (var slot in battleTeam) {
        if (!Object.prototype.hasOwnProperty.call(battleTeam, slot)) continue;
        var e = battleTeam[slot];
        if (e && e.heroId && Number(slot) >= 0) {
          out.push({ position: Number(slot), heroId: e.heroId });
        }
      }
    }
    if (!out.length && heroes) {
      for (var id in heroes) {
        if (!Object.prototype.hasOwnProperty.call(heroes, id)) continue;
        var h = heroes[id];
        if (!h || typeof h !== 'object') continue;
        var s = h.battleTeamSlot;
        if (s === undefined || s === null || Number(s) < 0) continue;
        out.push({ position: Number(s), heroId: h.heroId || Number(id) });
      }
    }
    out.sort(function (a, b) { return a.position - b.position; });
    return out;
  }

  // 功法(绝学)装配状态: 账号级单件 roleLegacy.usedUId(WS 实证 2026-12-20:
  // legacy_load 后 roleLegacy.usedUId 在 '' 与功法 uId 间切换; legacyStorage 为拥有列表)。
  // role_getroleinfo 是否携带 roleLegacy 未定, 取不到时由调用方兜底 legacy_getinfo。
  function legacyInfoOf(body) {
    try {
      var rl = body && body.roleLegacy;
      if (rl && rl.usedUId !== undefined && rl.usedUId !== null) {
        var uId = String(rl.usedUId);
        var item = (rl.legacyStorage && rl.legacyStorage[uId]) || null;
        return { uId: uId, legacyId: (item && item.legacyId) || null };
      }
    } catch (e) {}
    return null;
  }

  // 拉取最新数据 (改造自 Vue fetchLatestData L1749-1777):
  // role_getroleinfo → FETCH_DELAY → presetteam_getinfo → FETCH_DELAY (读命令, 间隔更短)
  // 当前队伍取 role 数据(liveHeroes), presetteam 仅用于 useTeamId(槽位)与预设对照
  function fetchLatestData(targetTeamId) {
    return sendCommand('role_getroleinfo', {})
      .then(function (roleBody) {
        return delay(FETCH_DELAY).then(function () { return roleBody; });
      })
      .then(function (roleBody) {
        return sendCommand('presetteam_getinfo', {}).then(function (presetBody) {
          return delay(FETCH_DELAY).then(function () {
            var role = roleOf(roleBody);
            var outer = presetOuter(presetBody);
            var teams = presetTeams(outer);
            var tid = targetTeamId || outer.useTeamId || 1;
            var team = teams[tid] || teams[String(tid)] || null;
            var heroes = (role && role.heroes) || {};
            var legacy = legacyInfoOf(roleBody);
            return {
              heroes: heroes,
              liveHeroes: getLiveTeamHeroes(heroes, role && role.battleTeam),
              pearlMap: (role && role.pearlMap) || {},
              artifactBooks: (role && role.artifactBooks) || {},
              petData: (role && role.petData) || null,
              lordWeaponId: (role && role.lordWeaponId !== undefined) ? role.lordWeaponId : null,
              // undefined = 未知(响应未携带), 调用方按需兜底 legacy_getinfo
              legacyUId: legacy ? legacy.uId : undefined,
              teams: teams,
              useTeamId: outer.useTeamId || 1
            };
          });
        });
      });
  }

  // 构建当前阵容快照 (数据模型与 Vue saveCurrentLineup L1452-1525 一致, 数据源已修正):
  // 队伍成员以 role.heroes[*].battleTeamSlot / role.battleTeam 为准;
  // 预设 teamInfo 仅作等级/皮肤等字段的兜底(角色数据缺该字段时)
  function buildSnapshot(name) {
    return sendCommand('presetteam_getinfo', {})
      .then(function (presetBody) {
        return delay(FETCH_DELAY).then(function () { return presetBody; });
      })
      .then(function (presetBody) {
        return sendCommand('role_getroleinfo', {}).then(function (roleBody) {
          return delay(FETCH_DELAY).then(function () {
            var outer = presetOuter(presetBody);
            var teams = presetTeams(outer);
            var useTeamId = outer.useTeamId || 1;
            var role = roleOf(roleBody);
            var heroes = (role && role.heroes) || {};
            var artifactBooks = (role && role.artifactBooks) || {};
            var pearlMap = (role && role.pearlMap) || {};
            var rid = role ? (role.roleId || role.id) : null;
            if (rid) roleId = String(rid);

            var teamData = teams[useTeamId] || teams[String(useTeamId)] || null;
            var teamInfo = (teamData && teamData.teamInfo) || {};
            // 预设 teamInfo 按 heroId 建索引, 仅作字段兜底
            var presetHeroMap = {};
            for (var pk in teamInfo) {
              if (!Object.prototype.hasOwnProperty.call(teamInfo, pk)) continue;
              var ph0 = teamInfo[pk];
              if (ph0 && (ph0.heroId || ph0.id)) presetHeroMap[ph0.heroId || ph0.id] = ph0;
            }
            // 玩具: 真实默认武器 = role.lordWeaponId(sync 实证), 预设 weapon 仅兜底
            var weaponId = (role && role.lordWeaponId !== undefined && role.lordWeaponId !== null)
              ? role.lordWeaponId
              : ((teamData && teamData.weapon && teamData.weapon.weaponId)
                ? teamData.weapon.weaponId : null);

            // artifactBooks: artifactId → fishId (Vue L1485-1490)
            var fishAssignments = {};
            for (var fishId in artifactBooks) {
              if (!Object.prototype.hasOwnProperty.call(artifactBooks, fishId)) continue;
              var book = artifactBooks[fishId];
              if (book && book.artifactId && book.artifactId !== -1) {
                fishAssignments[book.artifactId] = Number(fishId);
              }
            }

            // 宠物: role.petData.pets 键位语义(WS 实证 2026-12-20 e465 日志):
            //   "-1" = 出战中的宠物; 正数键("1","3","5"...) = 仓库栏位。
            //   实证: 宠物出战后键位变 "-1" 且 power 保持出战值;
            //   pet_load {slot:仓库位, uId} = 装配(c414 实证 power 上升), {slot, uId:""} = 卸下。
            // 快照只记录出战宠物(键位 < 0), 仓库宠物与阵容无关
            var petData = (role && role.petData && role.petData.pets) || {};
            var pets = [];
            for (var ps in petData) {
              if (!Object.prototype.hasOwnProperty.call(petData, ps)) continue;
              var pet = petData[ps];
              if (pet && pet.uId && Number(ps) < 0) {
                pets.push({ slot: Number(ps), uId: pet.uId, petId: pet.petId || null });
              }
            }

            var list = [];
            var live = getLiveTeamHeroes(heroes, role && role.battleTeam);
            for (var i = 0; i < live.length; i++) {
              var heroId = live[i].heroId;
              var position = live[i].position;
              var roleHero = heroes[String(heroId)] || {};
              var th = presetHeroMap[heroId] || {};
              var artifactId = roleHero.artifactId || th.artifactId || null;
              var pearlId = roleHero.pearlId || th.pearlId || null;
              var pearlData = pearlId ? pearlMap[pearlId] : null;
              list.push({
                position: position,
                heroId: heroId,
                level: roleHero.level || th.level || null,
                attachmentUid: roleHero.attachmentUid || th.attachmentUid || null,
                artifactId: artifactId || null,
                fishId: artifactId ? (fishAssignments[artifactId] || null) : null,
                pearlId: pearlId,
                skillId: (pearlData && pearlData.skillId) || null
              });
            }
            list.sort(function (a, b) { return a.position - b.position; });

            // 功法(账号级单件): role_getroleinfo 未携带 roleLegacy 时兜底 legacy_getinfo
            var legacy0 = legacyInfoOf(roleBody);
            var legacyP = legacy0
              ? Promise.resolve(legacy0)
              : sendCommand('legacy_getinfo', {}).then(function (lb) {
                  return legacyInfoOf(lb) || { uId: '', legacyId: null };
                });
            return legacyP.then(function (lg) {
              return {
                id: genId(),
                name: name || ('阵容' + useTeamId + ' - ' + timeString()),
                teamId: useTeamId,
                savedAt: Date.now(),
                weaponId: weaponId,
                // 功法: '' = 明确未装备(切换时要卸下), null = 老快照无此字段(跳过功法同步)
                legacyUId: (lg.uId === undefined || lg.uId === null) ? null : String(lg.uId),
                legacyId: lg.legacyId || null,
                pets: pets,
                heroes: list
              };
            });
          });
        });
      });
  }

  // ======================= 5) 切换流程 (移植 Vue applyLineup L1711-2178) =======================
  var busy = false;

  // 读取失败则中止; 变更步骤失败照常继续(与 Vue 的空 catch 语义一致)
  function applyLineup(lineup) {
    if (busy) { toast('正在执行中，请稍候', false); return; }
    if (!BRIDGE.isReady()) { toast('游戏连接未就绪', false); return; }

    busy = true;
    setBusy(true);

    var targetHeroes = (lineup && lineup.heroes ? lineup.heroes : []).slice();
    var attachmentToHero = {};
    var currentHeroes = [];
    var currentHeroIds = {};
    var targetHeroIds = {};
    for (var i0 = 0; i0 < targetHeroes.length; i0++) {
      targetHeroIds[targetHeroes[i0].heroId] = true;
    }

    function rebuildAttachment(heroes) {
      var map = {};
      for (var id in heroes) {
        if (!Object.prototype.hasOwnProperty.call(heroes, id)) continue;
        var h = heroes[id];
        if (h && h.attachmentUid && h.attachmentUid !== -1) map[h.attachmentUid] = Number(id);
      }
      return map;
    }

    function markIds(list) {
      var set = {};
      for (var i = 0; i < list.length; i++) set[list[i].heroId] = true;
      return set;
    }

    fetchLatestData(lineup.teamId)
      .then(function (d0) {
        // 槽位守卫 (Vue L1725-1730)
        if (lineup.teamId !== undefined && lineup.teamId !== null &&
            d0.useTeamId && Number(d0.useTeamId) !== Number(lineup.teamId)) {
          toast('此阵容仅适用于槽位 ' + lineup.teamId + '，当前槽位为 ' + d0.useTeamId, false);
          return false;
        }
        attachmentToHero = rebuildAttachment(d0.heroes);
        currentHeroes = d0.liveHeroes;
        currentHeroIds = markIds(currentHeroes);

        var chain = Promise.resolve();
        var phaseADidWork = false;

        // ---- 阶段A: attachmentUid(皮肤/坐骑) 搬运 (Vue L1800-1847) ----
        for (var a = 0; a < targetHeroes.length; a++) {
          (function (targetHero) {
            if (!targetHero.attachmentUid || targetHero.attachmentUid === -1) return;
            var currentHolderId = attachmentToHero[targetHero.attachmentUid];
            if (!currentHolderId || currentHolderId === targetHero.heroId) return;
            phaseADidWork = true;
            var holderInTeam = !!currentHeroIds[currentHolderId];
            var targetInTeam = !!currentHeroIds[targetHero.heroId];
            var emptySlot = currentHeroes.length < 5 ? currentHeroes.length : 0;
            chain = chain.then(function () {
              var p = Promise.resolve();
              if (!holderInTeam && !targetInTeam) {
                p = p
                  .then(function () {
                    return step('hero_gointobattle', { heroId: currentHolderId, slot: emptySlot });
                  })
                  .then(function () {
                    return step('hero_gointobattle', { heroId: targetHero.heroId, slot: emptySlot + 1 });
                  });
              }
              return p.then(function () {
                return step('hero_exchange', {
                  heroId: currentHolderId,
                  targetHeroId: targetHero.heroId
                });
              });
            });
          })(targetHeroes[a]);
        }

        // ---- 复读一次最新数据 (仅阶段A有实际操作时; 读命令用短间隔) ----
        chain = chain.then(function () {
          if (!phaseADidWork) return null;
          return delay(FETCH_DELAY)
            .then(function () { return fetchLatestData(lineup.teamId); })
            .then(function (d1) {
              attachmentToHero = rebuildAttachment(d1.heroes);
              currentHeroes = d1.liveHeroes;
              currentHeroIds = markIds(currentHeroes);
            })
            .then(function () { return delay(FETCH_DELAY); });
        });

        // ---- 阶段B: 下阵不在目标阵容里的英雄 (Vue L1862-1875) ----
        // 服务器约束(WS 实证 2026-12-20): 队伍不能被下到 0 人 —— 手动全下将的顺序是
        // goback 0-3 → gointobattle 新将 → goback 第4槽。若全换血时直接把当前英雄全部
        // 下阵, 最后一条 goback 会被服务端拒绝且被 step() 静默吞掉, 表现为
        // "最后一个将没下阵"。因此全换血时留一名垫底, 由阶段C2补下。
        var phaseBRemoved = 0;
        chain = chain.then(function () {
          var removeList = [];
          var keepInTeam = 0;
          for (var b = 0; b < currentHeroes.length; b++) {
            if (!targetHeroIds[currentHeroes[b].heroId]) removeList.push(currentHeroes[b]);
            else keepInTeam++;
          }
          if (!keepInTeam && removeList.length && targetHeroes.length) {
            removeList.pop(); // 全换血: 留最后一名垫底, 保证任意时刻队伍 ≥1 人
          }
          phaseBRemoved = removeList.length;
          var c = Promise.resolve();
          for (var r = 0; r < removeList.length; r++) {
            (function (hero) {
              c = c.then(function () {
                return step('hero_gobackbattle', { slot: hero.position });
              });
            })(removeList[r]);
          }
          return c;
        });

        // ---- 复读最新数据 (仅阶段B有下阵操作时) ----
        chain = chain.then(function () {
          if (!phaseBRemoved) return null;
          return delay(FETCH_DELAY)
            .then(function () { return fetchLatestData(lineup.teamId); })
            .then(function (d2) {
              currentHeroes = d2.liveHeroes;
            })
            .then(function () { return delay(FETCH_DELAY); });
        });

        // ---- 阶段C: 上阵 / 换位 (Vue L1882-1922, 修正占位场景) ----
        // gointobattle 可移动已在场英雄(WS 实证: 305 从 slot0 移到 slot2);
        // 目标槽位被占时直接 gointobattle 会被服务端拒绝, 需按游戏自身流程:
        // 先上阵到空位 → 下阵占位者 → 再移到目标槽位(全程队伍 ≥1 人)。
        chain = chain.then(function () {
          var c = Promise.resolve();
          // teamNow: 当前队伍本地镜像, 随步骤推进同步更新
          var teamNow = currentHeroes.slice();
          function occupiedBy(pos) {
            for (var i = 0; i < teamNow.length; i++) {
              if (teamNow[i].position === pos) return teamNow[i];
            }
            return null;
          }
          function emptySlot(prefer) {
            var used = {};
            for (var i = 0; i < teamNow.length; i++) used[teamNow[i].position] = true;
            if (prefer !== undefined && !used[prefer]) return prefer;
            for (var s = 0; s < 5; s++) if (!used[s]) return s;
            return -1;
          }
          function removeLocal(heroId) {
            for (var i = 0; i < teamNow.length; i++) {
              if (teamNow[i].heroId === heroId) { teamNow.splice(i, 1); return; }
            }
          }
          for (var k = 0; k < targetHeroes.length; k++) {
            (function (targetHero) {
              c = c.then(function () {
                var P = targetHero.position;
                var cur = null;
                for (var m = 0; m < teamNow.length; m++) {
                  if (teamNow[m].heroId === targetHero.heroId) { cur = teamNow[m]; break; }
                }
                if (!cur) {
                  var occ = occupiedBy(P);
                  if (occ) {
                    // 目标槽位被占(垫底英雄): 空位上阵 → 下占位者 → 移到目标槽位
                    var eSlot = emptySlot(P);
                    return step('hero_gointobattle', { heroId: targetHero.heroId, slot: eSlot })
                      .then(function () {
                        return step('hero_gobackbattle', { slot: occ.position });
                      })
                      .then(function () {
                        return step('hero_gointobattle', { heroId: targetHero.heroId, slot: P });
                      })
                      .then(function () {
                        removeLocal(occ.heroId);
                        teamNow.push({ position: P, heroId: targetHero.heroId });
                      });
                  }
                  return step('hero_gointobattle', { heroId: targetHero.heroId, slot: P })
                    .then(function () {
                      teamNow.push({ position: P, heroId: targetHero.heroId });
                    });
                }
                if (cur.position !== P) {
                  var occ2 = occupiedBy(P);
                  if (occ2) {
                    // 占位者先下(此时队伍 ≥2, 下 1 仍 ≥1); 若占位者也在目标中, 由其自身步骤重新放置
                    return step('hero_gobackbattle', { slot: occ2.position })
                      .then(function () {
                        return step('hero_gointobattle', { heroId: targetHero.heroId, slot: P });
                      })
                      .then(function () {
                        removeLocal(occ2.heroId);
                        removeLocal(targetHero.heroId);
                        teamNow.push({ position: P, heroId: targetHero.heroId });
                      });
                  }
                  return step('hero_gobackbattle', { slot: cur.position })
                    .then(function () {
                      return step('hero_gointobattle', { heroId: targetHero.heroId, slot: P });
                    })
                    .then(function () {
                      removeLocal(targetHero.heroId);
                      teamNow.push({ position: P, heroId: targetHero.heroId });
                    });
                }
                return null;
              });
            })(targetHeroes[k]);
          }
          return c;
        });

        // ---- 阶段C2: 复读并补下遗留英雄(阶段B 垫底的那名) ----
        // 此时目标英雄已上阵(队伍 ≥1), 补下不会再触发"不能清空队伍"限制;
        // 读取结果复用给阶段E(鱼灵), 省一次全量拉取
        var d3Data = null;
        chain = chain.then(function () {
          return delay(FETCH_DELAY)
            .then(function () { return fetchLatestData(lineup.teamId); })
            .then(function (d3) {
              d3Data = d3;
              var c = Promise.resolve();
              var live = d3.liveHeroes || [];
              for (var i = 0; i < live.length; i++) {
                (function (hero) {
                  if (!targetHeroIds[hero.heroId]) {
                    c = c.then(function () {
                      return step('hero_gobackbattle', { slot: hero.position });
                    });
                  }
                })(live[i]);
              }
              return c;
            });
        });

        // ---- 阶段E: 鱼灵 + 鱼珠技能 (Vue L1965-2120) ----
        var hasFishData = false;
        for (var f = 0; f < targetHeroes.length; f++) {
          if (targetHeroes[f].pearlId || targetHeroes[f].fishId) { hasFishData = true; break; }
        }
        if (hasFishData) {
          chain = chain.then(function () {
            // 复用阶段C2 的读取结果(其在阶段C 之后拉取, 数据足够新鲜)
            return (d3Data
              ? Promise.resolve(d3Data)
              : fetchLatestData(lineup.teamId)).then(function (d) {
              // artifactId → heroId
              var artifactToHero = {};
              for (var hid in d.heroes) {
                if (!Object.prototype.hasOwnProperty.call(d.heroes, hid)) continue;
                var h = d.heroes[hid];
                if (h && h.artifactId && h.artifactId !== -1) artifactToHero[h.artifactId] = Number(hid);
              }
              // fishId → artifactId
              var fishToArtifact = {};
              for (var fid in d.artifactBooks) {
                if (!Object.prototype.hasOwnProperty.call(d.artifactBooks, fid)) continue;
                var book = d.artifactBooks[fid];
                if (book && book.artifactId && book.artifactId !== -1) {
                  fishToArtifact[Number(fid)] = book.artifactId;
                }
              }

              var cE = Promise.resolve();
              for (var t = 0; t < targetHeroes.length; t++) {
                (function (targetHero) {
                  if (!targetHero.fishId && !targetHero.pearlId) return;
                  var artifactId = null;
                  var pearlId = targetHero.pearlId || 0;
                  if (targetHero.fishId) {
                    artifactId = fishToArtifact[targetHero.fishId] || null;
                  }
                  if (!artifactId && targetHero.pearlId) {
                    var pd = d.pearlMap[targetHero.pearlId];
                    if (pd && pd.artifactId && pd.artifactId !== -1) artifactId = pd.artifactId;
                  }
                  if (!artifactId) return;
                  var currentHolderId = artifactToHero[artifactId];
                  cE = cE.then(function () {
                    if (currentHolderId === targetHero.heroId) return null;
                    var p = Promise.resolve();
                    if (currentHolderId) {
                      p = p.then(function () {
                        return step('artifact_unload', { heroId: currentHolderId });
                      });
                    }
                    return p.then(function () {
                      return step('artifact_load', {
                        heroId: targetHero.heroId,
                        itemId: artifactId,
                        pearlId: pearlId
                      });
                    });
                  });
                })(targetHeroes[t]);
              }

              // 鱼珠技能: 仅当快照里有 pearlId 才处理
              var hasPearl = false;
              for (var q = 0; q < targetHeroes.length; q++) {
                if (targetHeroes[q].pearlId) { hasPearl = true; break; }
              }
              if (!hasPearl) return cE;

              return cE.then(function () {
                return fetchLatestData(lineup.teamId).then(function (d2) {
                  var latestPearlMap = d2.pearlMap || {};
                  var processed = {};
                  var cS = Promise.resolve();
                  for (var s = 0; s < targetHeroes.length; s++) {
                    (function (targetHero) {
                      var pearlId = targetHero.pearlId;
                      if (!pearlId || processed[pearlId]) return;
                      processed[pearlId] = true;
                      var currentSkillId = (latestPearlMap[pearlId] && latestPearlMap[pearlId].skillId) || null;
                      var targetSkillId = targetHero.skillId || null;
                      // 判定逻辑与 Vue 一样按顺序同步执行(latestPearlMap 在循环期间不变)
                      if (!targetSkillId) {
                        if (currentSkillId) {
                          cS = cS.then(function () {
                            return step('pearl_unloadskill', { pearlId: pearlId });
                          });
                        }
                        return;
                      }
                      if (currentSkillId === targetSkillId) return;
                      var holderPearlId = null;
                      for (var pid in latestPearlMap) {
                        if (!Object.prototype.hasOwnProperty.call(latestPearlMap, pid)) continue;
                        if (Number(pid) === pearlId) continue;
                        if (latestPearlMap[pid] && latestPearlMap[pid].skillId === targetSkillId) {
                          holderPearlId = pid;
                          break;
                        }
                      }
                      if (holderPearlId && !processed[Number(holderPearlId)]) {
                        processed[Number(holderPearlId)] = true;
                        cS = cS.then(function () {
                          return step('pearl_exchangeskill', {
                            pearlId1: pearlId,
                            pearlId2: Number(holderPearlId)
                          });
                        });
                      } else {
                        cS = cS.then(function () {
                          return step('pearl_replaceskill', {
                            pearlId: pearlId,
                            skillId: targetSkillId
                          });
                        });
                      }
                    })(targetHeroes[s]);
                  }
                  return cS;
                });
              });
            });
          });
        }

        // ---- 阶段G+H+I: 玩具 / 宠物 / 功法 (共用一次数据读取, 提速) ----
        // G: 真实默认武器 = role.lordWeaponId(WS 实证); 预设 teamData.weapon 是存档值不作比对基准
        // H: petData.pets = {槽位:{uId,petId}}, pet_load 空 uId 清槽 / 带 uId 上阵(WS 实证 code 0)
        // I: 功法为账号级单件 roleLegacy.usedUId, legacy_load {uId, load:true/false} 装配/卸下
        var needPostWork =
          (lineup.weaponId !== undefined && lineup.weaponId !== null) ||
          (lineup.pets && lineup.pets.length) ||
          (lineup.legacyUId !== undefined && lineup.legacyUId !== null);
        if (needPostWork) {
          chain = chain.then(function () {
            return fetchLatestData(lineup.teamId).then(function (d) {
              var cPost = Promise.resolve();

              // G: 玩具
              if (lineup.weaponId !== undefined && lineup.weaponId !== null &&
                  d.lordWeaponId !== null && d.lordWeaponId !== undefined &&
                  Number(d.lordWeaponId) !== Number(lineup.weaponId)) {
                cPost = cPost.then(function () {
                  return step('lordweapon_changedefaultweapon', { weaponId: lineup.weaponId });
                });
              }

              // H: 宠物(出战) — 只恢复"出战宠物", 快照/当前均以键位 < 0 为出战标记;
              // 装配 = pet_load {slot:该宠物的仓库位, uId}, 卸下 = pet_load {slot:空闲仓库位, uId:""}
              var targetPets = [];
              var srcPets = lineup.pets || [];
              for (var pi = 0; pi < srcPets.length; pi++) {
                var tp0 = srcPets[pi];
                // 过滤出出战宠物(兼容旧快照: 旧版把仓库宠物也存了, 这里只认键位 < 0)
                if (tp0 && tp0.uId && Number(tp0.slot) < 0) targetPets.push(tp0);
              }
              if (targetPets.length || true) { // 目标无宠物时也执行: 卸下当前出战宠物
                var pd = (d.petData && d.petData.pets) || {};
                var equipped = [];   // 当前出战: [{uId}]
                var bagSlots = {};   // 仓库: uId -> 仓库栏位号
                var usedSlots = {};
                for (var s in pd) {
                  if (!Object.prototype.hasOwnProperty.call(pd, s)) continue;
                  var cur = pd[s];
                  if (!cur || !cur.uId) continue;
                  usedSlots[s] = true;
                  if (Number(s) < 0) equipped.push({ uId: cur.uId });
                  else bagSlots[cur.uId] = Number(s);
                }
                var targetUIds = {};
                for (var ti = 0; ti < targetPets.length; ti++) targetUIds[targetPets[ti].uId] = true;
                // 1) 卸下: 当前出战但目标没有 → 放回空闲仓库栏位
                for (var e = 0; e < equipped.length; e++) {
                  (function (eqUId) {
                    if (!targetUIds[eqUId]) {
                      cPost = cPost.then(function () {
                        var free = 1;
                        while (usedSlots[String(free)]) free++;
                        usedSlots[String(free)] = true;
                        return step('pet_load', { slotUId: { slot: free, uId: '' } });
                      });
                    }
                  })(equipped[e].uId);
                }
                // 2) 装配: 目标出战但当前不在战中 → 从其仓库位装配
                for (var tj = 0; tj < targetPets.length; tj++) {
                  (function (tp) {
                    cPost = cPost.then(function () {
                      var already = false;
                      for (var e2 = 0; e2 < equipped.length; e2++) {
                        if (equipped[e2].uId === tp.uId) already = true;
                      }
                      if (already) return null;
                      var bagSlot = bagSlots[tp.uId];
                      return step('pet_load', {
                        slotUId: { slot: (bagSlot !== undefined ? bagSlot : 1), uId: tp.uId }
                      });
                    });
                  })(targetPets[tj]);
                }
              }

              // I: 功法(账号级单件; legacyUId undefined=响应未携带, 兜底 legacy_getinfo)
              if (lineup.legacyUId !== undefined && lineup.legacyUId !== null) {
                var curLegacyP = (d.legacyUId !== undefined && d.legacyUId !== null)
                  ? Promise.resolve(d.legacyUId)
                  : sendCommand('legacy_getinfo', {}).then(function (lb) {
                      var li = legacyInfoOf(lb);
                      return li ? li.uId : '';
                    });
                cPost = cPost.then(function () { return curLegacyP; }).then(function (curUId) {
                  if (curUId === lineup.legacyUId) return null;
                  var p = Promise.resolve();
                  if (curUId) {
                    // 先卸下当前装备的功法
                    p = p.then(function () {
                      return step('legacy_load', { uId: curUId, load: false });
                    });
                  }
                  // 目标为 ''(快照明确无功法)时只卸不装
                  if (lineup.legacyUId) {
                    p = p.then(function () {
                      return step('legacy_load', { uId: lineup.legacyUId, load: true });
                    });
                  }
                  return p;
                });
              }

              return cPost;
            });
          });
        }

        return chain;
      })
      .then(function (result) {
        if (result === false) return; // 槽位守卫中止
        toast('阵容 "' + (lineup && lineup.name) + '" 已应用', true);
      })
      .catch(function (err) {
        toast('应用阵容失败: ' + (err && err.message || err), false);
      })
      .then(function () {
        busy = false;
        setBusy(false);
        renderList();
      });
  }

  // ======================= 6) 保存 / 更新 / 删除 =======================
  function guardReady() {
    if (!BRIDGE.isReady()) { toast('游戏连接未就绪', false); return false; }
    if (busy) { toast('正在执行中，请稍候', false); return false; }
    return true;
  }

  function saveCurrentLineup(nameInput) {
    if (!guardReady()) return;
    busy = true;
    setBusy(true);
    ensureRoleId()
      .then(function () { return delay(COMMAND_DELAY); })
      .then(function () { return buildSnapshot(nameInput); })
      .then(function (snap) {
        var list = loadLineups();
        list.unshift(snap);
        saveLineups(list);
        renderList();
        toast('阵容已保存: ' + snap.name, true);
      })
      .catch(function (err) {
        toast('保存阵容失败: ' + (err && err.message || err), false);
      })
      .then(function () {
        busy = false;
        setBusy(false);
      });
  }

  function updateLineup(idx) {
    if (!guardReady()) return;
    var list = loadLineups();
    if (idx < 0 || idx >= list.length) return;
    var entry = list[idx];
    busy = true;
    setBusy(true);
    ensureRoleId()
      .then(function () { return delay(COMMAND_DELAY); })
      .then(function () { return buildSnapshot(''); })
      .then(function (snap) {
        entry.heroes = snap.heroes;
        entry.teamId = snap.teamId;
        entry.weaponId = snap.weaponId;
        entry.legacyUId = snap.legacyUId;
        entry.legacyId = snap.legacyId;
        entry.pets = snap.pets || [];
        entry.savedAt = Date.now();
        saveLineups(list);
        renderList();
        toast('已更新: ' + entry.name, true);
      })
      .catch(function (err) {
        toast('更新阵容失败: ' + (err && err.message || err), false);
      })
      .then(function () {
        busy = false;
        setBusy(false);
      });
  }

  // ======================= 7) UI: 悬浮球 + 面板 =======================
  var launcher = null;
  var panelWrap = null;
  var listEl = null;
  var statusEl = null;
  var nameInput = null;
  var saveBtn = null;
  var panelOpen = false;

  function injectStyle() {
    var css =
      '#lm-launcher{position:fixed;z-index:2147483001;width:34px;height:34px;border-radius:50%;' +
      'background:linear-gradient(135deg,#8b5cf6,#6366f1);color:#fff;font-size:13px;line-height:34px;' +
      'text-align:center;cursor:pointer;user-select:none;opacity:.85;touch-action:none;' +
      'box-shadow:0 2px 8px rgba(0,0,0,.4);font-family:sans-serif;}' +
      '#lm-panel-wrap{position:fixed;z-index:2147483000;width:300px;' +
      'max-width:calc(100vw - 16px);display:none;padding:2px;border-radius:14px;' +
      'background:linear-gradient(135deg,#a855f7,#6366f1);box-shadow:0 8px 28px rgba(0,0,0,.45);' +
      'font-family:sans-serif;}' +
      '#lm-panel{background:#fff;border-radius:12px;padding:12px;max-height:72vh;overflow-y:auto;' +
      'color:#1f2937;font-size:13px;}' +
      '.lm-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;' +
      'cursor:move;user-select:none;}' +
      '.lm-title{font-size:14px;font-weight:bold;color:#111827;border-left:3px solid #3b82f6;padding-left:8px;}' +
      '.lm-close{border:none;background:#f3f4f6;color:#6b7280;width:24px;height:24px;border-radius:50%;' +
      'font-size:14px;cursor:pointer;line-height:24px;padding:0;}' +
      '.lm-sec{font-size:14px;font-weight:bold;color:#111827;border-left:3px solid #3b82f6;' +
      'padding-left:8px;margin:10px 0 8px;}' +
      '.lm-sec-row{display:flex;align-items:center;justify-content:space-between;}' +
      '.lm-sec-row .lm-btn{padding:4px 12px;}' +
      '.lm-save-row{display:flex;}' +
      '#lm-name{flex:1;min-width:0;border:1px solid #d1d5db;border-radius:8px;padding:6px 8px;' +
      'font-size:13px;outline:none;margin-right:6px;}' +
      '#lm-name:focus{border-color:#8b5cf6;}' +
      '.lm-btn{border:none;border-radius:8px;padding:6px 10px;font-size:13px;cursor:pointer;' +
      'background:#eef2ff;color:#4f46e5;}' +
      '.lm-btn[disabled]{opacity:.45;cursor:default;}' +
      '.lm-save{background:linear-gradient(135deg,#8b5cf6,#6366f1);color:#fff;white-space:nowrap;}' +
      '.lm-card{background:#f9fafb;border:1px solid #f3f4f6;border-radius:10px;padding:8px;' +
      'margin-bottom:8px;}' +
      '.lm-lineup-name{font-size:14px;font-weight:600;color:#111827;margin-bottom:2px;word-break:break-all;}' +
      '.lm-summary{font-size:12px;color:#6b7280;line-height:1.5;margin-bottom:6px;' +
      'word-break:break-all;white-space:pre-line;}' +
      '.lm-actions{display:flex;}' +
      '.lm-actions .lm-btn{margin-right:6px;}' +
      '.lm-actions .lm-btn:last-child{margin-right:0;}' +
      '.lm-apply{background:#4f46e5;color:#fff;}' +
      '.lm-del{background:#fef2f2;color:#dc2626;}' +
      '.lm-empty{color:#9ca3af;text-align:center;padding:14px 0;font-size:13px;}' +
      '#lm-status{font-size:12px;color:#6b7280;margin-top:8px;}';
    var style = DOC.createElement('style');
    style.textContent = css;
    (DOC.head || DOC.getElementsByTagName('head')[0] || DOC.documentElement).appendChild(style);
  }

  function summaryOf(lineup) {
    var heroes = (lineup && lineup.heroes) || [];
    var names = [];
    for (var i = 0; i < heroes.length; i++) {
      var n = getHeroName(heroes[i].heroId);
      names.push(n || ('武将' + heroes[i].heroId));
    }
    var slot = (lineup && lineup.teamId !== undefined && lineup.teamId !== null) ? lineup.teamId : '?';
    // 附加项概览: 玩具/宠物/功法 (宠物只计出战, 键位 < 0)
    var extra = [];
    if (lineup.weaponId !== undefined && lineup.weaponId !== null) extra.push('玩具' + lineup.weaponId);
    var petCnt = 0;
    var srcPets = lineup.pets || [];
    for (var pi = 0; pi < srcPets.length; pi++) {
      if (srcPets[pi] && srcPets[pi].uId && Number(srcPets[pi].slot) < 0) petCnt++;
    }
    if (petCnt) extra.push('宠物x' + petCnt);
    if (lineup.legacyUId) extra.push('功法' + (lineup.legacyId || '✓'));
    if (!lineup.legacyUId && lineup.legacyUId === '') extra.push('功法无');
    return heroes.length + '人阵 · 槽位' + slot +
      (extra.length ? ' · ' + extra.join('/') : '') +
      '\n' + (names.join(' / ') || '空阵容');
  }

  function renderList() {
    if (!listEl) return;
    var list = loadLineups();
    if (!list.length) {
      listEl.innerHTML = '<div class="lm-empty">暂无保存的阵容</div>';
      updateStatus();
      return;
    }
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var l = list[i];
      var dis = busy ? ' disabled' : '';
      html +=
        '<div class="lm-card">' +
        '<div class="lm-lineup-name">' + esc(l.name) + '</div>' +
        '<div class="lm-summary">' + esc(summaryOf(l)) + '</div>' +
        '<div class="lm-actions">' +
        '<button class="lm-btn lm-apply" data-idx="' + i + '" data-act="apply"' + dis + '>切换</button>' +
        '<button class="lm-btn" data-idx="' + i + '" data-act="update"' + dis + '>更新</button>' +
        '<button class="lm-btn lm-del" data-idx="' + i + '" data-act="del"' + dis + '>删除</button>' +
        '</div></div>';
    }
    listEl.innerHTML = html;
    updateStatus();
  }

  function updateStatus() {
    if (!statusEl) return;
    if (busy) {
      statusEl.textContent = '执行中…请勿关闭游戏页面';
    } else if (BRIDGE.isReady()) {
      statusEl.textContent = '引擎已连接 · 已存 ' + loadLineups().length + ' 套阵容 · v12';
    } else {
      statusEl.textContent = '等待游戏引擎就绪…';
    }
  }

  function setBusy(b) {
    busy = b;
    if (saveBtn) saveBtn.disabled = b;
    if (listEl) {
      var btns = listEl.getElementsByTagName('button');
      for (var i = 0; i < btns.length; i++) btns[i].disabled = b;
    }
    updateStatus();
  }

  function handleListClick(e) {
    var node = e.target;
    while (node && node !== listEl) {
      if (node.getAttribute && node.getAttribute('data-act')) break;
      node = node.parentNode;
    }
    if (!node || node === listEl) return;
    var act = node.getAttribute('data-act');
    var idx = Number(node.getAttribute('data-idx'));
    var list = loadLineups();
    if (isNaN(idx) || idx < 0 || idx >= list.length) { renderList(); return; }
    if (act === 'apply') {
      applyLineup(list[idx]);
    } else if (act === 'update') {
      updateLineup(idx);
    } else if (act === 'del') {
      // 两击确认(避免 WebView 原生 confirm 被拦截)
      if (node.getAttribute('data-confirm') === '1') {
        list.splice(idx, 1);
        saveLineups(list);
        renderList();
      } else {
        node.setAttribute('data-confirm', '1');
        node.textContent = '确认?';
        setTimeout(function () {
          if (node.parentNode) {
            node.removeAttribute('data-confirm');
            node.textContent = '删除';
          }
        }, 3000);
      }
    }
  }

  function togglePanel() {
    panelOpen = !panelOpen;
    if (panelWrap) {
      panelWrap.style.display = panelOpen ? 'block' : 'none';
    }
    if (panelOpen) {
      renderList();
      updateStatus();
      // 按实际尺寸重新钳制(隐藏时 offsetHeight=0, 初次定位用的是估算值)
      placePanel(parseFloat(panelWrap.style.left) || 0, parseFloat(panelWrap.style.top) || 0, false);
      // 预取角色 ID(决定存储键): 取回后必须重渲染列表 — 首次 renderList 用的是
      // 兜底键(current_bin_id), 与 roleId 键不同, 只刷状态会出现"状态 1 套/列表为空"
      ensureRoleId().then(function () {
        updateStatus();
        renderList();
      }).catch(function () {});
    }
  }

  // ---- 游戏画布锚点: 多开分屏/页面缩放/窗口变化时画布不满窗, 悬浮球与面板跟随画布 ----
  function gameCanvasEl() {
    try {
      return DOC.getElementById('GameCanvas') || DOC.getElementsByTagName('canvas')[0] || null;
    } catch (e) { return null; }
  }
  function gameRect() {
    var c = gameCanvasEl();
    try {
      var r = c ? c.getBoundingClientRect() : null;
      if (r && r.width > 10 && r.height > 10) return r;
    } catch (e) {}
    // 画布不可用时退化为整个窗口
    return { left: 0, top: 0, right: W.innerWidth, bottom: W.innerHeight,
      width: W.innerWidth, height: W.innerHeight };
  }
  function clampPos(left, top, w, h, rect) {
    return {
      left: Math.max(rect.left, Math.min(left, rect.right - w)),
      top: Math.max(rect.top, Math.min(top, rect.bottom - h))
    };
  }
  // persist=false 用于跟随位移(不刷 localStorage, 保留用户拖拽存档)
  function placeLauncher(left, top, persist) {
    if (!launcher) return;
    var p = clampPos(left, top, launcher.offsetWidth || 34, launcher.offsetHeight || 34, gameRect());
    launcher.style.left = p.left + 'px';
    launcher.style.top = p.top + 'px';
    launcher.style.right = 'auto';
    launcher.style.bottom = 'auto';
    if (persist !== false) {
      try { W.localStorage.setItem(POS_KEY, Math.round(p.left) + ',' + Math.round(p.top)); } catch (e) {}
    }
  }
  function placePanel(left, top, persist) {
    if (!panelWrap) return;
    var p = clampPos(left, top, panelWrap.offsetWidth || 300, panelWrap.offsetHeight || 200, {
      left: 0, top: 0, right: W.innerWidth, bottom: W.innerHeight
    });
    panelWrap.style.left = p.left + 'px';
    panelWrap.style.top = p.top + 'px';
    panelWrap.style.right = 'auto';
    if (persist !== false) {
      try { W.localStorage.setItem(PANEL_POS_KEY, Math.round(p.left) + ',' + Math.round(p.top)); } catch (e) {}
    }
  }
  // 面板默认位置: 画布右侧留 8px 缝; 右侧放不下则贴窗口右缘(与旧版一致)
  function placePanelDefault() {
    var r = gameRect();
    var w = (panelWrap && panelWrap.offsetWidth) || 300;
    var left = r.right + 8;
    if (left + w > W.innerWidth - 4) left = Math.max(4, W.innerWidth - w - 8);
    placePanel(left, r.top + 44, true);
  }

  // 悬浮球拖拽 + 点击(位移 < 5px 判点击), 与 ws-capture 雷达一致
  function setupLauncherDrag(btn) {
    var drag = {
      active: false,
      isTouch: false,
      touchId: null,
      startX: 0,
      startY: 0,
      startLeft: 0,
      startTop: 0,
      lastMoveTime: 0
    };
    function place(left, top) {
      placeLauncher(left, top); // 画布内钳制 + 持久化
    }
    function startDrag(cx, cy) {
      drag.active = true;
      drag.startX = cx;
      drag.startY = cy;
      var rect = btn.getBoundingClientRect();
      drag.startLeft = rect.left;
      drag.startTop = rect.top;
      btn.style.opacity = '1';
    }
    function moveDrag(cx, cy) {
      var nowMs = Date.now();
      if (drag.isTouch && nowMs - drag.lastMoveTime < 16) return;
      drag.lastMoveTime = nowMs;
      place(drag.startLeft + (cx - drag.startX), drag.startTop + (cy - drag.startY));
    }
    function endDrag() {
      if (!drag.active) return -1;
      drag.active = false;
      btn.style.opacity = '0.85';
      var left = parseFloat(btn.style.left) || 0;
      var top = parseFloat(btn.style.top) || 0;
      return Math.sqrt(
        Math.pow(Math.abs(left - drag.startLeft), 2) +
        Math.pow(Math.abs(top - drag.startTop), 2)
      );
    }
    btn.addEventListener('mousedown', function (e) {
      if (e.button === 2) return;
      drag.isTouch = false;
      startDrag(e.clientX, e.clientY);
      e.preventDefault();
      e.stopPropagation();
    });
    DOC.addEventListener('mousemove', function (e) {
      if (!drag.active || drag.isTouch) return;
      moveDrag(e.clientX, e.clientY);
      e.preventDefault();
    });
    DOC.addEventListener('mouseup', function () {
      if (!drag.active || drag.isTouch) return;
      if (endDrag() < 5) togglePanel();
    });
    btn.addEventListener('touchstart', function (e) {
      if (e.touches.length > 1) return;
      drag.isTouch = true;
      drag.touchId = e.touches[0].identifier;
      startDrag(e.touches[0].clientX, e.touches[0].clientY);
      e.preventDefault();
      e.stopPropagation();
    }, { passive: false });
    DOC.addEventListener('touchmove', function (e) {
      if (!drag.active || !drag.isTouch) return;
      var touch = null;
      for (var i = 0; i < e.touches.length; i++) {
        if (e.touches[i].identifier === drag.touchId) { touch = e.touches[i]; break; }
      }
      if (!touch) return;
      moveDrag(touch.clientX, touch.clientY);
      e.preventDefault();
    }, { passive: false });
    DOC.addEventListener('touchend', function (e) {
      if (!drag.active || !drag.isTouch) return;
      // 与 ws-capture 一致: 本手指仍留在 e.touches 里说明还没抬起
      for (var i = 0; i < e.touches.length; i++) {
        if (e.touches[i].identifier === drag.touchId) return;
      }
      drag.touchId = null;
      if (endDrag() < 5) togglePanel();
    });
    DOC.addEventListener('touchcancel', function () {
      drag.touchId = null;
      endDrag();
    });
    btn.addEventListener('dragstart', function (e) { e.preventDefault(); });
  }

  // 面板拖拽: 按住标题栏拖动(× 按钮除外), 无点击语义
  function setupPanelDrag(head) {
    var drag = { active: false, isTouch: false, touchId: null, startX: 0, startY: 0, startLeft: 0, startTop: 0 };
    function inClose(t) {
      while (t && t !== head) {
        if (t.classList && t.classList.contains('lm-close')) return true;
        t = t.parentNode;
      }
      return false;
    }
    function startDrag(cx, cy) {
      drag.active = true;
      drag.startX = cx;
      drag.startY = cy;
      var rect = panelWrap.getBoundingClientRect();
      drag.startLeft = rect.left;
      drag.startTop = rect.top;
    }
    function endDrag() {
      drag.active = false;
      placePanel(parseFloat(panelWrap.style.left) || 0, parseFloat(panelWrap.style.top) || 0, true);
    }
    head.addEventListener('mousedown', function (e) {
      if (e.button === 2 || inClose(e.target)) return;
      drag.isTouch = false;
      startDrag(e.clientX, e.clientY);
      e.preventDefault();
    });
    DOC.addEventListener('mousemove', function (e) {
      if (!drag.active || drag.isTouch) return;
      placePanel(drag.startLeft + (e.clientX - drag.startX), drag.startTop + (e.clientY - drag.startY), false);
      e.preventDefault();
    });
    DOC.addEventListener('mouseup', function () {
      if (!drag.active || drag.isTouch) return;
      endDrag();
    });
    head.addEventListener('touchstart', function (e) {
      if (e.touches.length > 1 || inClose(e.target)) return;
      drag.isTouch = true;
      drag.touchId = e.touches[0].identifier;
      startDrag(e.touches[0].clientX, e.touches[0].clientY);
      e.preventDefault();
    }, { passive: false });
    DOC.addEventListener('touchmove', function (e) {
      if (!drag.active || !drag.isTouch) return;
      var touch = null;
      for (var i = 0; i < e.touches.length; i++) {
        if (e.touches[i].identifier === drag.touchId) { touch = e.touches[i]; break; }
      }
      if (!touch) return;
      placePanel(drag.startLeft + (touch.clientX - drag.startX), drag.startTop + (touch.clientY - drag.startY), false);
      e.preventDefault();
    }, { passive: false });
    DOC.addEventListener('touchend', function (e) {
      if (!drag.active || !drag.isTouch) return;
      // 与悬浮球一致: 本手指仍留在 e.touches 里说明还没抬起
      for (var i = 0; i < e.touches.length; i++) {
        if (e.touches[i].identifier === drag.touchId) return;
      }
      drag.touchId = null;
      endDrag();
    });
    DOC.addEventListener('touchcancel', function () {
      if (drag.active && drag.isTouch) {
        drag.touchId = null;
        endDrag();
      }
    });
  }

  function buildUI() {
    if (launcher) return;
    injectStyle();

    // 悬浮球(默认右侧居中偏上, 避开左上角"返回"按钮与 ws-capture 雷达)
    launcher = DOC.createElement('div');
    launcher.id = 'lm-launcher';
    launcher.textContent = '阵';
    launcher.title = '阵容';
    // 恢复上次拖拽位置(非法/越界时回退默认位置)
    var savedPos = null;
    try {
      var parts = String(W.localStorage.getItem(POS_KEY) || '').split(',');
      savedPos = (parts.length === 2 && isFinite(parseFloat(parts[0])) && isFinite(parseFloat(parts[1])))
        ? { left: parseFloat(parts[0]), top: parseFloat(parts[1]) } : null;
    } catch (e) {}
    if (savedPos) {
      launcher.style.left = savedPos.left + 'px';
      launcher.style.top = savedPos.top + 'px';
    } else {
      // 默认贴画布右缘、垂直 42% 处(画布不满窗时以画布为准)
      var r0 = gameRect();
      launcher.style.left = Math.max(r0.left + 4, r0.right - 46) + 'px';
      launcher.style.top = Math.max(r0.top + 48, Math.round(r0.top + r0.height * 0.42)) + 'px';
    }
    DOC.body.appendChild(launcher);
    setupLauncherDrag(launcher);

    // 面板
    panelWrap = DOC.createElement('div');
    panelWrap.id = 'lm-panel-wrap';
    panelWrap.innerHTML =
      '<div id="lm-panel">' +
      '<div class="lm-head">' +
      '<div class="lm-title">队伍管理</div>' +
      '<button class="lm-close" id="lm-close">×</button>' +
      '</div>' +
      '<div class="lm-sec">保存当前阵容</div>' +
      '<div class="lm-save-row">' +
      '<input id="lm-name" type="text" placeholder="输入名称(留空自动命名)" maxlength="30" />' +
      '<button class="lm-btn lm-save" id="lm-save">保存当前阵容</button>' +
      '</div>' +
      '<div class="lm-sec lm-sec-row"><span>已保存阵容</span>' +
      '<button class="lm-btn" id="lm-refresh">刷新</button></div>' +
      '<div id="lm-list"></div>' +
      '<div id="lm-status">等待游戏引擎就绪…</div>' +
      '</div>';
    DOC.body.appendChild(panelWrap);

    // 面板定位: 上次拖拽位置优先, 否则默认画布右侧
    var savedPanel = null;
    try {
      var pp = String(W.localStorage.getItem(PANEL_POS_KEY) || '').split(',');
      savedPanel = (pp.length === 2 && isFinite(parseFloat(pp[0])) && isFinite(parseFloat(pp[1])))
        ? { left: parseFloat(pp[0]), top: parseFloat(pp[1]) } : null;
    } catch (e) {}
    if (savedPanel) placePanel(savedPanel.left, savedPanel.top, false);
    else placePanelDefault();

    listEl = panelWrap.querySelector('#lm-list');
    statusEl = panelWrap.querySelector('#lm-status');
    nameInput = panelWrap.querySelector('#lm-name');
    saveBtn = panelWrap.querySelector('#lm-save');

    panelWrap.querySelector('#lm-close').addEventListener('click', function () {
      panelOpen = false;
      panelWrap.style.display = 'none';
    });
    panelWrap.querySelector('#lm-refresh').addEventListener('click', function () {
      // 重读本地快照并重渲染: 引擎/武将名配置就绪后, hero_xxx 会替换为武将名
      renderList();
      ensureRoleId().then(function () { updateStatus(); }).catch(function () {});
    });
    setupPanelDrag(panelWrap.querySelector('.lm-head'));
    saveBtn.addEventListener('click', function () {
      var name = '';
      try { name = (nameInput.value || '').trim(); } catch (e) {}
      saveCurrentLineup(name);
    });
    listEl.addEventListener('click', handleListClick);

    renderList();
  }

  function whenBody(cb) {
    if (DOC.body) { cb(); return; }
    setTimeout(function () { whenBody(cb); }, 200);
  }

  // ======================= 8) 启动 =======================
  // 「⚙脚本控制」全局开关: lineup_icon_enabled=0 时整体不启动(不挂钩、不出悬浮球)
  var iconEnabled = true;
  try { iconEnabled = W.localStorage.getItem(ICON_KEY) !== '0'; } catch (e) {}
  if (!iconEnabled) return;

  BRIDGE.install();
  BRIDGE.startScan();

  whenBody(buildUI);

  // 跟随游戏画布: 多开分屏拖动/缩放/窗口 resize 会改变画布矩形,
  // 把变化量同步位移到悬浮球与面板(仅面板打开时), 用户拖拽存档不受影响
  var lastRectKey = null;
  setInterval(function () {
    if (!launcher || !panelWrap) return;
    var r = gameRect();
    var key = Math.round(r.left) + ',' + Math.round(r.top) + ',' +
      Math.round(r.right) + ',' + Math.round(r.bottom);
    if (key === lastRectKey) return;
    var prev = lastRectKey;
    lastRectKey = key;
    if (prev === null) return; // 首次仅记录基线
    var ps = prev.split(',');
    var dx = r.left - parseFloat(ps[0]);
    var dy = r.top - parseFloat(ps[1]);
    if (!dx && !dy) return;
    placeLauncher(
      (parseFloat(launcher.style.left) || 0) + dx,
      (parseFloat(launcher.style.top) || 0) + dy,
      false
    );
    if (panelOpen) {
      placePanel(
        (parseFloat(panelWrap.style.left) || 0) + dx,
        (parseFloat(panelWrap.style.top) || 0) + dy,
        false
      );
    }
  }, 500);

  // 引擎就绪轮询: 500ms 一次, 上限 ~5min (任务要求)
  var bootStart = Date.now();
  var bootIv = setInterval(function () {
    updateStatus();
    if (BRIDGE.isReady()) {
      clearInterval(bootIv);
      updateStatus();
      return;
    }
    if (Date.now() - bootStart > BOOT_MAX_MS) {
      clearInterval(bootIv);
      updateStatus();
    }
  }, 500);
})();
