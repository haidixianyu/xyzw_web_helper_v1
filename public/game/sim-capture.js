/**
 * sim-capture.js — 模拟对战调用抓取(独立可注入, 无外部依赖, 默认零介入)
 *
 * 设计原则:
 *   1) 加载后只创建右下角悬浮条, 不包装任何对象、不起定时器; 未点「开始抓取」时与未注入完全一致;
 *   2) 点「开始抓取」后才按白名单包装, 只记录不主动调用, 参数/返回值原样透传;
 *   3) 包装用 Object.defineProperty 替换单个方法并保存 orig, 「停止」时立即还原;
 *   4) BattleManager 构造函数绝不改写, 类方法一律跳过, 只包导出对象白名单与战斗实例 3 个方法;
 *   5) 任何内部异常都被吞掉并计数, 连续异常达到阈值自动停止, 绝不影响业务调用链。
 *
 * 注入(推荐第 1 种, 正式版跑在 AI之王 里):
 *   1) 放进 AI之王 的本地脚本目录(E:\XYZW\js), 在「脚本加载管理器」里勾选 sim-capture.js,
 *      启动游戏自动加载(按文件名排在 xyzw-ls-4.7.2.js 之前, 不会影响它);
 *   2) 控制台整段粘贴执行; v1 页面不再注入本脚本(避免悬浮条遮挡「模拟」按钮)。
 *
 * 0.6.6: 正式版(4.7.2)实测每 ~5s 调 manager-factory.GET_LEVEL_BATTLE(无参) 并读战斗世界的
 *   battleResultStr(稳定 3225B), 不调用任何速战接口。这里在返回值/参数中出现非空
 *   battleResultStr 时额外打印一条证据(内容变了才打印, 0B 不刷屏):
 *     [抓取] battleResultStr: len=3225 keys=[...] fields[isWin=...,...] head=前600字
 *   该内容同样进入 dump()/copy() 的文本, 可直接复制回传。
 *
 * 0.6.7: 手动正常战斗的 ws 抓取证实, 本构建的结算由客户端自己发 fight_endlevel
 *   {levelId,battleTime,tapTimes,autoTapTimes,outputCode,log,isFailed}。这里对这类请求参数
 *   单独记一行(0.6.6 的字段候选也补了 isFailed/levelId/battleTime/outputCode 与数组条数):
 *     [抓取] fight_endlevel: levelId=8462 isFailed=false battleTime=13763ms tapTimes#7 autoTapTimes#7 outputCode=7a359ad2…(32) logLen=0
 *
 * 控制台: SimCapture.enable() / disable() / dump() / copy() / clear() / status() / selftest()
 * 日志:   [抓取] 序号 时间 模块.方法(参数摘要) → 返回摘要 耗时ms
 */
(function () {
  'use strict';

  var WIN = (typeof unsafeWindow !== 'undefined' && unsafeWindow) ? unsafeWindow : window;

  // 重复注入保护: 已存在则直接退出, 不改变当前状态(避免把用户正在跑的抓取重置掉)
  if (WIN.SimCapture && WIN.SimCapture.__isSimCapture__) {
    try { console.log('[抓取] sim-capture 已存在, 跳过重复注入'); } catch (e) {}
    return;
  }

  var VERSION = '0.6.7';
  var MODULE = 'manager-factory';
  var MAX_LINES = 2000;    // 内存环形队列
  var SCAN_MS = 1500;      // 抓取中补挂新实例的间隔(未启动时不运行)
  var WAIT_MS = 60000;     // 等 __require('manager-factory') 的上限
  var MAX_DEPTH = 2;       // 参数摘要只展开两层
  var MAX_KEYS = 8;
  var MAX_ERRORS = 5;      // 内部异常达到此数自动停止
  var BAR_ID = 'sim-capture-bar';

  // 只包这些方法; 不做全量包装, 避免碰到构造器/热路径(update/tick)把游戏拖垮
  var EXPORT_METHODS = [
    'QUICK_BATTLE', 'QUICK_BATTLE_BY_ID', 'QUICK_BATTLES_BY_TYPE',
    'GET_LEVEL_BATTLE', 'GET_SEASON_LEVEL_BATTLE', 'CREATE_BATTLE', 'CONTINUE_BATTLE'
  ];
  var INSTANCE_METHODS = ['quickBattle', 'endBattle', 'endBattleAsync'];

  var state = {
    enabled: false,
    seq: 0,
    lines: [],
    wrapped: 0,
    skipped: 0,
    errors: 0,
    managerReady: false,
    startAt: 0,
    warnedWait: false,
    timedOut: false,
    stopReason: ''
  };
  var wraps = [];                    // {owner,name,orig,desc,mode,label}
  var throttle = Object.create(null);
  var lastResultSig = '';   // battleResultStr 内容签名: 变了才打印, 避免每 5s 重复
  var scanTimer = null;
  var barEl = null;

  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function hhmmss() {
    var d = new Date();
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }
  function hasOwn(obj, name) {
    try { return Object.prototype.hasOwnProperty.call(obj, name); } catch (e) { return false; }
  }

  // ---------- 日志: console + 环形队列 + 悬浮条计数 ----------
  function emit(line) {
    try { console.log(line); } catch (e) {}
    try {
      state.lines.push(line);
      if (state.lines.length > MAX_LINES) state.lines.splice(0, state.lines.length - MAX_LINES);
    } catch (e) {}
    updateBar();
  }

  // ---------- 参数摘要(深度 2, 重点字段单独标注) ----------
  function bdFields(v) {
    var p = [];
    try { if (v.id !== undefined) p.push('id=' + v.id); } catch (e) {}
    try { if (v.mode !== undefined) p.push('mode=' + v.mode); } catch (e) {}
    try { if (v.options && v.options.levelId !== undefined) p.push('options.levelId=' + v.options.levelId); } catch (e) {}
    try { if (v.leftTeam) p.push('leftTeam.won=' + v.leftTeam.won); } catch (e) {}
    try { p.push('keys=' + Object.keys(v).slice(0, 10).join('/')); } catch (e) {}
    return p.join(',');
  }

  function argText(v, depth) {
    try {
      if (v === null) return 'null';
      if (v === undefined) return 'undefined';
      var t = typeof v;
      if (t === 'number' || t === 'boolean') return String(v);
      if (t === 'string') return 'str(' + v.length + ')';
      if (t === 'function') return 'function';
      if (t !== 'object') return t;
      if (Array.isArray(v)) return 'Array(' + v.length + ')';
      var keys = [];
      try { keys = Object.keys(v); } catch (e) { keys = []; }
      var isUI = false;
      try { isUI = hasOwn(v, 'battleData'); } catch (e) {}
      if (isUI) {
        return 'battleUIData{keys=' + keys.slice(0, MAX_KEYS).join('/') + '; battleData=' +
               argText(v.battleData, depth + 1) + '}';
      }
      var looksBd = false;
      try { looksBd = (v.id !== undefined || v.mode !== undefined || v.options !== undefined); } catch (e) {}
      if (looksBd && depth < MAX_DEPTH) return 'battleData{' + bdFields(v) + '}';
      if (depth >= MAX_DEPTH || keys.length > 12) {
        return 'object{keys=' + keys.slice(0, MAX_KEYS).join('/') + '}';
      }
      var parts = [];
      for (var i = 0; i < keys.length && i < MAX_KEYS; i++) {
        var val;
        try { val = v[keys[i]]; } catch (e) { val = undefined; }
        parts.push(keys[i] + '=' + argText(val, depth + 1));
      }
      return 'object{' + parts.join(',') + '}';
    } catch (e) { return 'object(读取异常)'; }
  }

  function argsText(args) {
    try {
      if (!args || !args.length) return '无参';
      var out = [];
      for (var i = 0; i < args.length && i < 3; i++) out.push(argText(args[i], 0));
      return out.join(', ');
    } catch (e) { return '(参数读取异常)'; }
  }

  // ---------- 返回摘要 ----------
  function retText(v) {
    try {
      if (v === undefined) return 'undefined';
      if (v === null) return 'null';
      var t = typeof v;
      if (t !== 'object') return t === 'string' ? 'str(' + v.length + ')' : String(v);
      if (typeof v.then === 'function') return 'Promise';
      var keys = [];
      try { keys = Object.keys(v); } catch (e) { keys = []; }
      var extra = '';
      try { if (v.totalFrame !== undefined) extra += ' totalFrame=' + v.totalFrame; } catch (e) {}
      try { if (v.isWin !== undefined) extra += ' isWin=' + v.isWin; } catch (e) {}
      try { if (v.win !== undefined) extra += ' win=' + v.win; } catch (e) {}
      try {
        var rs = v.battleResultStr;
        if (typeof rs === 'string') extra += ' battleResultStr=' + rs.length + 'B';
      } catch (e) {}
      return 'object{keys=' + keys.slice(0, MAX_KEYS).join('/') + '}' + extra;
    } catch (e) { return 'object(读取异常)'; }
  }

  function record(label, args, ret, ms, err) {
    try {
      var now = Date.now();
      var th = throttle[label];
      var skipped = 0;
      if (th && now - th.t < 500) { th.n++; return; }   // 同名高频调用只留首条
      if (th && th.n) skipped = th.n;
      throttle[label] = { t: now, n: 0 };
      var seq = ++state.seq;
      emit('[抓取] ' + seq + ' ' + hhmmss() + ' ' + label +
           '(' + argsText(args) + ') → ' + ret + ' ' + ms + 'ms' +
           (err ? ' 异常=' + ((err && err.message) || err) : '') +
           (skipped ? ' (同标签省略' + skipped + '次)' : ''));
    } catch (e) {}
  }

  // 返回里出现非空 battleResultStr 时, 额外打印长度/顶层键/关键字段/前 600 字原文(0.6.6 起)
  function keyInfo(v) {
    try {
      if (v === null) return 'null';
      if (Array.isArray(v)) return 'Array(' + v.length + ')';
      var t = typeof v;
      if (t !== 'object') return t === 'string' ? 'str(' + v.length + ')' : String(v);
      var keys = [];
      try { keys = Object.keys(v); } catch (e) {}
      return 'object{keys=' + keys.slice(0, 8).join('/') + '}';
    } catch (e) { return '?'; }
  }

  function dumpBattleResult(v, label) {
    try {
      if (!v || typeof v !== 'object') return;
      var rs = null;
      try { if (typeof v.battleResultStr === 'string') rs = v.battleResultStr; } catch (e) {}
      if (!rs || !rs.length) return;                     // 0B 说明未结算, 不刷屏
      var sig = rs.length + '|' + rs.slice(0, 80);
      if (sig === lastResultSig) return;                 // 内容没变化不重复打印
      lastResultSig = sig;

      var head = rs.slice(0, 600).replace(/\r?\n/g, '\\n');
      var keys = [], fields = '';
      var parsed = null;
      try { parsed = JSON.parse(rs); } catch (e) { parsed = null; }
      if (parsed && typeof parsed === 'object') {
        try { keys = Object.keys(parsed); } catch (e) { keys = []; }
        var names = ['isWin', 'win', 'success', 'isFailed', 'levelId', 'battleTime',
                     'outputCode', 'result', 'rounds', 'roundCount', 'totalFrame', 'lastFrame'];
        var parts = [];
        for (var i = 0; i < names.length; i++) {
          var k = names[i];
          if (parsed[k] !== undefined) parts.push(k + '=' + keyInfo(parsed[k]));
        }
        // 0.6.7: 结算参数量级也记一下(autoTapTimes/tapTimes 的条数), 便于和 fight_endlevel 对齐
        try {
          if (Array.isArray(parsed.autoTapTimes)) parts.push('autoTapTimes#' + parsed.autoTapTimes.length);
          if (Array.isArray(parsed.tapTimes)) parts.push('tapTimes#' + parsed.tapTimes.length);
        } catch (e2) {}
        if (parts.length) fields = ' fields[' + parts.join(',') + ']';
      } else {
        fields = ' (非JSON)';
      }
      emit('[抓取] battleResultStr: len=' + rs.length + ' keys=[' + keys.slice(0, 16).join(',') + ']' + fields + ' head=' + head);
    } catch (e) { fail(e); }
  }

  // 0.6.7: 客户端自己发出的结算包 fight_endlevel —— 唯一可信的胜负载体(outputCode 校验串)
  // 抓取它的参数字段, 用来验证 battleResultStr 是否就是同一份结算数据
  function dumpEndlevel(args) {
    try {
      if (!args || !args.length) return;
      var p = args[0];
      if (!p || typeof p !== 'object') return;
      if (p.params && typeof p.params === 'object') p = p.params;
      if (p.outputCode === undefined && p.isFailed === undefined) return;   // 不是结算包
      var lv = p.levelId;
      var failed = p.isFailed;
      var bt = p.battleTime;
      var taps = Array.isArray(p.tapTimes) ? p.tapTimes.length : '-';
      var autos = Array.isArray(p.autoTapTimes) ? p.autoTapTimes.length : '-';
      var code = p.outputCode ? String(p.outputCode).slice(0, 8) + '…(' + String(p.outputCode).length + ')' : '--';
      var logLen = typeof p.log === 'string' ? p.log.length : '-';
      emit('[抓取] fight_endlevel: levelId=' + (lv === undefined ? '--' : lv) +
           ' isFailed=' + (failed === undefined ? '--' : failed) +
           ' battleTime=' + (bt === undefined ? '--' : bt) + 'ms' +
           ' tapTimes#' + taps + ' autoTapTimes#' + autos +
           ' outputCode=' + code + ' logLen=' + logLen);
    } catch (e) { fail(e); }
  }

  // 内部异常计数: 多次异常自动停止(延时执行, 避免在业务调用栈里重入)
  function fail(e) {
    try {
      state.errors++;
      if (state.errors >= MAX_ERRORS && state.enabled) {
        state.stopReason = '内部异常过多(' + state.errors + ')';
        setTimeout(function () { try { api.disable('内部异常过多'); } catch (e2) {} }, 0);
      }
    } catch (e2) {}
  }

  // ---------- 安全包装: defineProperty 替换单个方法, 保存 orig, 可还原 ----------
  function wrapMethod(owner, name, label) {
    try {
      if (!owner || (typeof owner !== 'object' && typeof owner !== 'function')) { state.skipped++; return false; }
      var orig = null;
      try { orig = owner[name]; } catch (e) { state.skipped++; return false; }
      if (typeof orig !== 'function' || orig.__simCaptured__) return false;
      // 类构造器绝不改写: 包装后 new 出来的实例会挂到 wrapper.prototype, 破坏原型链
      if (orig.prototype) {
        var pn = 0;
        try { pn = Object.getOwnPropertyNames(orig.prototype).length; } catch (e) { pn = 0; }
        if (pn > 1) { state.skipped++; return false; }
      }
      var desc = null;
      try { desc = Object.getOwnPropertyDescriptor(owner, name); } catch (e) { desc = null; }
      if (desc && desc.get && !desc.set) { state.skipped++; return false; }   // 懒加载 getter 不改写

      var wrapped = function () {
        var self = this, args = arguments;
        if (!state.enabled) return orig.apply(self, args);   // 停止后零记录、零开销
        var t0 = 0, ret = null, err = null;
        try {
          t0 = Date.now();
          ret = orig.apply(self, args);
        } catch (e) { err = e; }
        try {
          record(label + '.' + name, args, err ? '异常' : retText(ret), Date.now() - t0, err);
          dumpBattleResult(ret, label + '.' + name);   // 0.6.6: 非空 battleResultStr 额外记一条证据
          dumpEndlevel(args);                          // 0.6.7: 客户端结算包参数单记一行
          if (ret && typeof ret.then === 'function') {
            Promise.resolve(ret).then(function (v) {
              try { record(label + '.' + name + '(完成)', null, retText(v), Date.now() - t0, null); } catch (e) {}
              try { dumpBattleResult(v, label + '.' + name + '(完成)'); } catch (e) {}
              try { hookBattleInstance(v, label + '(返回实例)'); } catch (e) {}
            }, function (e) {
              try { record(label + '.' + name + '(完成)', null, '异常', Date.now() - t0, e); } catch (e2) {}
            });
          } else if (ret && typeof ret === 'object') {
            try { hookBattleInstance(ret, label + '(返回实例)'); } catch (e) {}
          }
        } catch (e) { fail(e); }
        if (err) throw err;   // 原函数异常按原样抛出
        return ret;           // 返回值原样返回
      };
      try { Object.defineProperty(wrapped, 'name', { configurable: true, value: orig.name || name }); } catch (e) {}
      try { Object.defineProperty(wrapped, 'length', { configurable: true, value: orig.length }); } catch (e) {}
      wrapped.__simCaptured__ = true;
      wrapped.__simOrig__ = orig;

      var mode = '';
      try {
        Object.defineProperty(owner, name, {
          configurable: true,
          enumerable: !!(desc && desc.enumerable),
          writable: true,
          value: wrapped
        });
        mode = 'define';
      } catch (e) {
        try {
          owner[name] = wrapped;
          if (owner[name] === wrapped) mode = 'assign';
        } catch (e2) { mode = ''; }
      }
      if (!mode) {
        state.skipped++;
        return false;
      }
      wraps.push({ owner: owner, name: name, orig: orig, desc: desc, mode: mode, label: label + '.' + name });
      state.wrapped++;
      return true;
    } catch (e) {
      state.skipped++;
      return false;
    }
  }

  // 还原全部包装: 有原 desc 就按 desc 写回, 之前没有自有属性就 delete 影子
  function restoreAll() {
    var n = 0;
    for (var i = wraps.length - 1; i >= 0; i--) {
      var w = wraps[i];
      try {
        if (w.mode === 'assign') {
          w.owner[w.name] = w.orig;
          n++;
        } else if (w.desc) {
          Object.defineProperty(w.owner, w.name, {
            configurable: true,
            enumerable: w.desc.enumerable,
            writable: true,
            value: w.orig
          });
          n++;
        } else {
          try { delete w.owner[w.name]; } catch (e) {}
          if (w.owner[w.name] !== w.orig) {
            try { Object.defineProperty(w.owner, w.name, { configurable: true, writable: true, value: w.orig }); } catch (e) {}
          }
          n++;
        }
        // 清掉标记, 停止后可再次「开始抓取」重新包装, 不会被幂等标记挡住
        try { delete w.orig.__simCaptured__; } catch (e) {}
        try { delete w.orig.__simOrig__; } catch (e) {}
      } catch (e) {}
    }
    wraps.length = 0;
    return n;
  }

  // ---------- 只给战斗实例挂 3 个方法(white-list), 构造函数/热路径一律不碰 ----------
  function hookBattleInstance(inst, label) {
    try {
      if (!inst || (typeof inst !== 'object' && typeof inst !== 'function')) return;
      var proto = null;
      try { proto = Object.getPrototypeOf(inst); } catch (e) {}
      for (var i = 0; i < INSTANCE_METHODS.length; i++) {
        var m = INSTANCE_METHODS[i];
        if (proto && proto !== Object.prototype && hasOwn(proto, m)) {
          wrapMethod(proto, m, label + '.prototype');
        } else if (hasOwn(inst, m)) {
          wrapMethod(inst, m, label);
        }
      }
    } catch (e) { fail(e); }
  }

  function findManager() {
    try {
      var req = WIN.__require;
      if (typeof req !== 'function') return null;
      var bm = req(MODULE);
      return (bm && (typeof bm === 'object' || typeof bm === 'function')) ? bm : null;
    } catch (e) { return null; }
  }

  // 只复用已存在的实例, 不 new、不主动调 GET_*
  function hookExistingInstances(bm) {
    try { if (bm.BattleManager && bm.BattleManager.instance) hookBattleInstance(bm.BattleManager.instance, 'BattleManager实例'); } catch (e) {}
    try { if (bm.battleManager) hookBattleInstance(bm.battleManager, 'BattleManager实例'); } catch (e) {}
    try { if (bm.instance) hookBattleInstance(bm.instance, 'BattleManager实例'); } catch (e) {}
    try { if (WIN.BattleManager && typeof WIN.BattleManager === 'object') hookBattleInstance(WIN.BattleManager, 'BattleManager实例'); } catch (e) {}
  }

  function scan() {
    if (!state.enabled) return;
    try {
      var bm = findManager();
      if (!bm) {
        if (!state.warnedWait) {
          state.warnedWait = true;
          emit('[抓取] 等待 __require(' + MODULE + ') 就绪…(最多 ' + (WAIT_MS / 1000) + 's)');
        }
        if (!state.timedOut && Date.now() - state.startAt > WAIT_MS) {
          state.timedOut = true;
          emit('[抓取] ' + (WAIT_MS / 1000) + 's 内未拿到 ' + MODULE + ', 先停止; 进游戏后可再点「开始抓取」');
          try { api.disable('等待超时'); } catch (e) {}
        }
        return;
      }
      var beforeW = state.wrapped, beforeS = state.skipped;
      if (!state.managerReady) {
        state.managerReady = true;
        emit('[抓取] 已连接 ' + MODULE + ', 开始白名单包装');
      }
      for (var i = 0; i < EXPORT_METHODS.length; i++) {
        wrapMethod(bm, EXPORT_METHODS[i], 'manager-factory');
      }
      hookExistingInstances(bm);
      if (state.wrapped !== beforeW) {
        emit('[抓取] 包装完成: 新增 ' + (state.wrapped - beforeW) + ' 个, 累计 ' + state.wrapped +
             ' 个, 跳过 ' + (state.skipped - beforeS) + ' 个(不存在/getter/构造器)');
      }
      updateBar();
    } catch (e) {
      state.errors++;
      if (state.errors === 1) {
        try { emit('[抓取] 扫描异常已忽略: ' + ((e && e.message) || e)); } catch (e2) {}
      }
      if (state.errors >= MAX_ERRORS && state.enabled) {
        state.stopReason = '内部异常过多(' + state.errors + ')';
        setTimeout(function () { try { api.disable('内部异常过多'); } catch (e2) {} }, 0);
      }
    }
  }

  // ---------- 悬浮条(右下角, 避开右上角游戏「模拟」按钮) ----------
  function ensureBar() {
    if (barEl) return;
    try {
      if (!document.body) return;
      var bar = document.createElement('div');
      bar.id = BAR_ID;
      bar.setAttribute('style', [
        'position:fixed', 'right:8px', 'bottom:8px', 'z-index:2147483000',
        'background:rgba(0,0,0,.66)', 'color:#fff', 'font:11px/1.7 Consolas,Menlo,monospace',
        'padding:3px 8px', 'border-radius:4px', 'user-select:none', 'cursor:default',
        'box-shadow:0 2px 8px rgba(0,0,0,.35)', 'max-width:70vw', 'white-space:nowrap'
      ].join(';'));

      // 悬浮条上的点击不传给游戏, 避免误触发底层按钮
      var swallow = function (ev) { try { ev.stopPropagation(); } catch (e) {} };
      bar.addEventListener('mousedown', swallow, true);
      bar.addEventListener('touchstart', swallow, true);
      bar.addEventListener('contextmenu', swallow, true);
      bar.addEventListener('click', function (ev) {
        try {
          var t = ev.target;
          var act = (t && t.getAttribute) ? t.getAttribute('data-sc-act') : null;
          if (!act) return;
          ev.preventDefault();
          ev.stopPropagation();
          if (act === 'start') api.enable();
          else if (act === 'stop') api.disable('手动停止');
          else if (act === 'copy') api.copy();
          else if (act === 'clear') api.clear();
        } catch (e) {}
      }, true);

      document.body.appendChild(bar);
      barEl = bar;
      renderBar();
    } catch (e) {}
  }

  function actSpan(act, text) {
    return '<span data-sc-act="' + act + '" style="cursor:pointer;text-decoration:underline">' + text + '</span>';
  }

  function renderBar() {
    try {
      if (!barEl) return;
      var html = state.enabled
        ? '<span data-sc="status">抓取中</span> <b data-sc="count">' + state.lines.length + '</b> 条' +
          ' ｜ ' + actSpan('stop', '停止') + ' ｜ ' + actSpan('copy', '复制') + ' ｜ ' + actSpan('clear', '清空')
        : '<span data-sc="status">抓取未启动</span>' +
          ' ｜ ' + actSpan('start', '开始抓取') + ' ｜ ' + actSpan('copy', '复制') + ' ｜ ' + actSpan('clear', '清空');
      if (barEl.__html !== html) {
        barEl.innerHTML = html;
        barEl.__html = html;
      } else {
        var c = barEl.querySelector('[data-sc="count"]');
        if (c) c.textContent = String(state.lines.length);
      }
    } catch (e) {}
  }

  function updateBar() {
    try {
      if (!barEl) return;
      if (barEl.__running !== state.enabled) { barEl.__running = state.enabled; barEl.__html = ''; }
      renderBar();
      if (state.enabled) {
        var c = barEl.querySelector('[data-sc="count"]');
        if (c) c.textContent = String(state.lines.length);
      }
    } catch (e) {}
  }

  function feedback(text) {
    try {
      if (!barEl) return;
      var el = barEl.querySelector('[data-sc-act="' + (state.enabled ? 'stop' : 'start') + '"]');
      if (!el) return;
      if (!el.__scrOrig) el.__scrOrig = el.textContent;
      el.textContent = text;
      setTimeout(function () { try { el.textContent = el.__scrOrig; } catch (e) {} }, 1200);
    } catch (e) {}
  }

  // 复制: clipboard 优先, 受限时回退 textarea + execCommand
  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      document.body.appendChild(ta);
      ta.select();
      try { ta.setSelectionRange(0, text.length); } catch (e) {}
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      feedback(ok ? '已复制' : '复制失败');
      return ok;
    } catch (e) {
      feedback('复制失败');
      return false;
    }
  }

  // ---------- 对外 API ----------
  var api = {
    __isSimCapture__: true,
    version: VERSION,

    enable: function () {
      if (state.enabled) { emit('[抓取] 已在抓取中(无需重复)'); return true; }
      state.enabled = true;
      state.errors = 0;
      state.startAt = Date.now();
      state.warnedWait = false;
      state.timedOut = false;
      state.stopReason = '';
      ensureBar();
      emit('[抓取] 启动抓取(白名单包装, 只记录不主动调用)');
      try { scan(); } catch (e) {}
      if (!scanTimer) scanTimer = setInterval(scan, SCAN_MS);
      updateBar();
      return true;
    },

    disable: function (reason) {
      var was = state.enabled;
      state.enabled = false;
      if (scanTimer) { clearInterval(scanTimer); scanTimer = null; }
      var restored = restoreAll();
      state.stopReason = reason || '手动停止';
      updateBar();
      if (was) {
        emit('[抓取] 已停止(' + state.stopReason + '): 还原 ' + restored + ' 个方法, 共记录 ' + state.lines.length + ' 条');
      }
      return false;
    },

    dump: function () {
      try { return state.lines.length ? state.lines.join('\n') : '(抓取记录为空)'; } catch (e) { return ''; }
    },

    copy: function () {
      var text = api.dump();
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          return navigator.clipboard.writeText(text).then(function () {
            feedback('已复制');
            return true;
          }, function () { return legacyCopy(text); });
        }
      } catch (e) {}
      return legacyCopy(text);
    },

    clear: function () {
      state.lines.length = 0;
      state.seq = 0;
      throttle = Object.create(null);
      lastResultSig = '';   // 清空后下一次非空 battleResultStr 必定重打
      renderBar();
      return true;
    },

    clearLog: function () { return api.clear(); },

    status: function () {
      return {
        version: VERSION,
        enabled: state.enabled,
        lines: state.lines.length,
        wrapped: state.wrapped,
        skipped: state.skipped,
        errors: state.errors,
        managerReady: state.managerReady,
        stopReason: state.stopReason,
        elapsedMs: state.startAt ? Date.now() - state.startAt : 0
      };
    },

    // 自检: 未启动时应为「未包装任何对象」; 启动后打印实际包装清单
    selftest: function () {
      var list = [];
      for (var i = 0; i < wraps.length && i < 12; i++) list.push(wraps[i].label);
      var line = state.wrapped
        ? '[抓取] selftest: 已包装 ' + state.wrapped + ' 个方法' +
          (list.length ? ' [' + list.join(', ') + (wraps.length > list.length ? ', …' : '') + ']' : '')
        : '[抓取] selftest: 未包装任何对象(零介入)';
      emit(line);
      return api.status();
    }
  };

  WIN.SimCapture = api;
  // 单人模式(同源)同步一份到 top, 方便在 top console 直接 SimCapture.*
  try {
    if (window.top !== window && window.top.location.origin === window.location.origin) {
      window.top.SimCapture = api;
    }
  } catch (e) {}

  // 默认零介入: 只建悬浮条, 不 wrap、不轮询; 用户点「开始抓取」才生效
  function boot() {
    try { ensureBar(); } catch (e) {}
    try {
      console.log('[抓取] sim-capture v' + VERSION + ' 已加载(零介入): 点右下角「开始抓取」后才会包装; 控制台 SimCapture.enable()/selftest()');
    } catch (e) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { try { boot(); } catch (e) {} });
  } else {
    try { boot(); } catch (e) {}
  }
})();
