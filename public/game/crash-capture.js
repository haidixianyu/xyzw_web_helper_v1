/**
 * 崩溃/异常取证脚本 —— 必须作为游戏页第一个 <script> 加载
 *
 * 捕获内容:
 *  - 未捕获 JS 错误 / 未处理的 Promise 拒绝
 *  - 资源 (script/img/css) 加载失败
 *  - WebGL 上下文丢失/恢复 (GPU/内存不足的典型信号)
 *  - console.error 内容 (引擎内部报错也会被记录)
 *  - reload 调用点 (可 hook 的浏览器下能拿到调用栈)
 *  - beforeunload / pagehide (卸载时刻)
 *  - session-restart: 页面重新加载时回溯上一个会话的最后状态
 *    (结合 navType=reload 与上次会话有无错误, 可区分"代码主动刷新"与"崩溃后刷新")
 *
 * 数据保存在 localStorage['xyzw_crash_log_v1'] (环形最多 80 条), 刷新/崩溃后不丢。
 * 控制台查看: __crashLog() 列表 / __crashLog.detail(最后一条明细) / __crashLog.clear() 清空。
 * 同时通过 postMessage 转发给宿主页面 (GamePlayer), 宿主控制台也会实时打印。
 */
(function () {
  var KEY = "xyzw_crash_log_v1";
  var HB_KEY = "xyzw_crash_hb_v1";
  var MAX = 80;
  var SID = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  window.__crashSessionId = SID;

  function safeGet(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function safeSet(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {
      /* localStorage 满/被禁用时静默放弃 */
    }
  }

  function trunc(s, n) {
    s = String(s == null ? "" : s);
    return s.length > (n || 1500) ? s.slice(0, n || 1500) + "…[截断]" : s;
  }

  function heapInfo() {
    try {
      if (window.performance && performance.memory) {
        return (
          Math.round(performance.memory.usedJSHeapSize / 1048576) +
          "/" +
          Math.round(performance.memory.jsHeapSizeLimit / 1048576) +
          "MB"
        );
      }
    } catch (e) {}
    return null;
  }

  function push(type, msg, stack, extra) {
    var entry = { t: new Date().toISOString(), sid: SID, type: type };
    if (msg != null) entry.msg = trunc(msg, 600);
    if (stack) entry.stack = trunc(stack);
    if (extra) entry.extra = extra;
    var heap = heapInfo();
    if (heap) entry.heap = heap;

    var list = safeGet(KEY, []);
    if (!Array.isArray(list)) list = [];
    list.push(entry);
    if (list.length > MAX) list = list.slice(list.length - MAX);
    safeSet(KEY, list);

    // 转发宿主页, 方便在宿主控制台观察 (同源才发得出去, 失败无妨)
    try {
      window.parent &&
        window.parent.postMessage({ type: "xyzw-crash-log", entry: entry }, "*");
    } catch (e) {}
  }

  window.__crashLog = function () {
    var list = safeGet(KEY, []);
    console.table(
      list.map(function (e, i) {
        return {
          i: i,
          time: e.t,
          sid: String(e.sid).slice(-4),
          type: e.type,
          msg: e.msg || "",
          heap: e.heap || "",
        };
      })
    );
    console.log(
      "明细: __crashLog.detail(n)  清空: __crashLog.clear()  当前会话ID: " + SID
    );
    return list;
  };
  window.__crashLog.detail = function (n) {
    var list = safeGet(KEY, []);
    var idx = n == null ? list.length - 1 : Math.max(0, Math.min(n, list.length - 1));
    console.log(list[idx]);
    return list[idx];
  };
  window.__crashLog.push = push;
  window.__crashLog.clear = function () {
    safeSet(KEY, []);
    console.log("崩溃日志已清空");
  };

  // 同类事件 5 秒内只记一条, 防止游戏循环解析失败刷屏
  var lastPushAt = {};
  function pushThrottled(type, msg, stack, extra) {
    var k = type + "|" + msg;
    var now = Date.now();
    if (lastPushAt[k] && now - lastPushAt[k] < 5000) return;
    lastPushAt[k] = now;
    push(type, msg, stack, extra);
  }

  // ================= 1. 页面启动 / 上次会话回溯 / 心跳 =================
  (function boot() {
    var navType = null;
    try {
      navType =
        (performance.getEntriesByType("navigation")[0] || {}).type ||
        ({ 1: "navigate", 2: "reload", 3: "back_forward" }[
          performance.navigation && performance.navigation.type
        ]) ||
        "navigate";
    } catch (e) {}

    var hb = safeGet(HB_KEY, null);
    var gapMs = hb ? Date.now() - new Date(hb.t).getTime() : null;
    if (hb && hb.sid !== SID && gapMs != null && gapMs < 120000) {
      // 上一个会话 2 分钟内结束: 回溯它最后的日志, 判断是否异常退出
      var prev = safeGet(KEY, []).filter(function (e) {
        return e.sid === hb.sid;
      });
      var prevErr = prev.filter(function (e) {
        return /error|context-lost|rejection|crash/i.test(e.type);
      });
      push(
        "session-restart",
        "页面重新加载, 上次会话 " + Math.round(gapMs / 1000) + "s 前结束",
        null,
        {
          navType: navType,
          prevErrorCount: prevErr.length,
          prevLastEvents: prev.slice(-3).map(function (e) {
            return e.type + "@" + e.t.slice(11, 19);
          }),
        }
      );
    }

    push("boot", "页面启动 navType=" + navType, null, {
      binId: (location.search.match(/[?&]bin_id=([^&]+)/) || [])[1] || null,
    });

    // 心跳: 单独存一条, 用来推断"上次会话何时还活着"
    var writeHb = function () {
      var h = { t: new Date().toISOString(), sid: SID };
      try {
        if (window.performance && performance.memory) {
          h.heapMB = Math.round(performance.memory.usedJSHeapSize / 1048576);
        }
      } catch (e) {}
      safeSet(HB_KEY, h);
    };
    writeHb();
    setInterval(writeHb, 15000);
  })();

  // ================= 2. 全局错误捕获 =================
  // capture=true 同时兜住 JS 错误 (有 message/error) 与资源加载失败 (有 target)
  window.addEventListener(
    "error",
    function (e) {
      if (e.message || e.error) {
        push("js-error", e.message, e.error && e.error.stack, {
          file: e.filename,
          line: e.lineno + ":" + e.colno,
        });
      } else if (e.target && e.target !== window && e.target.tagName) {
        push(
          "res-error",
          e.target.tagName + " 加载失败: " + (e.target.src || e.target.href || "")
        );
      }
    },
    true
  );

  window.addEventListener("unhandledrejection", function (e) {
    var r = e.reason;
    push(
      "promise-rejection",
      (r && (r.message || String(r))) || "unknown",
      r && r.stack
    );
  });

  // 包装 console.error: 引擎 (cocos) 内部 catch 后打印的错误也能留痕
  (function () {
    var orig = console.error.bind(console);
    console.error = function () {
      try {
        var parts = Array.prototype.slice.call(arguments, 0, 3).map(function (a) {
          if (a instanceof Error) return a.message + "\n" + (a.stack || "");
          if (typeof a === "object" && a !== null) {
            try {
              return trunc(JSON.stringify(a), 400);
            } catch (e) {
              return String(a);
            }
          }
          return String(a);
        });
        push("console-error", parts.join(" | "));
      } catch (e) {}
      orig.apply(console, arguments);
    };
  })();

  // ================= 3. WebGL 上下文丢失 (GPU/内存崩溃的典型信号) =================
  (function () {
    function watch(el) {
      if (!el || el.__crashGlWatched) return;
      el.__crashGlWatched = true;
      el.addEventListener(
        "webglcontextlost",
        function (e) {
          push(
            "webgl-context-lost",
            "WebGL 上下文丢失 (GPU 驱动重置/显存不足的典型信号), statusMessage=" +
              (e.statusMessage || "")
          );
        },
        false
      );
      el.addEventListener(
        "webglcontextrestored",
        function () {
          push("webgl-context-restored", "WebGL 上下文已恢复");
        },
        false
      );
    }
    watch(document.getElementById("GameCanvas"));
    document.addEventListener(
      "DOMContentLoaded",
      function () {
        watch(document.getElementById("GameCanvas"));
      },
      false
    );
  })();

  // ================= 4. 刷新调用点 / 卸载时刻 =================
  // Chrome 的 Location 属性不可配置, hook 会失败; Firefox 等可拿到调用栈
  try {
    var origReload = location.reload.bind(location);
    Object.defineProperty(location, "reload", {
      value: function () {
        push("reload-call", "代码调用 location.reload()", new Error().stack);
        origReload();
      },
    });
  } catch (e) {
    /* 不可 hook: 依赖 session-restart + 上次会话错误做关联 */
  }

  window.addEventListener("beforeunload", function () {
    push("beforeunload", "页面即将卸载 (若上次会话无此记录且无 reload-call, 多为浏览器崩溃/OOM)");
  });
  window.addEventListener("pagehide", function (e) {
    push("pagehide", "页面隐藏/卸载 persisted=" + e.persisted);
  });

  // ================= 5. JSON.parse / localStorage 探针 =================
  // 定位 'Uncaught SyntaxError: "[object Object]" is not valid JSON':
  //  ① json-parse-error: 谁在解析坏 JSON(含输入内容前 200 字 + 调用栈)
  //  ② storage-bad-write: 谁把对象直接 setItem 进 localStorage(写入瞬间的键名 + 调用栈)
  //  ③ storage-scan: 启动时扫出已损坏的键
  (function () {
    var origParse = JSON.parse.bind(JSON);
    JSON.parse = function (text, reviver) {
      try {
        return origParse(text, reviver);
      } catch (e) {
        pushThrottled(
          "json-parse-error",
          (e && e.message) + " | input: " + trunc(text, 200),
          e && e.stack
        );
        throw e;
      }
    };

    try {
      var origSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        try {
          if (v === "[object Object]") {
            pushThrottled(
              "storage-bad-write",
              '键 "' + k + '" 被写入对象(存成了 "[object Object]")',
              new Error().stack
            );
          }
        } catch (e) {}
        return origSet.call(this, k, v);
      };
    } catch (e) {}

    try {
      var bad = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        var v = localStorage.getItem(k);
        if (v && v.indexOf("[object Object]") !== -1) bad.push(k);
      }
      if (bad.length) {
        push(
          "storage-scan",
          '启动扫描发现含 "[object Object]" 的键: ' + bad.join(", ")
        );
      }
    } catch (e) {}
  })();
})();
