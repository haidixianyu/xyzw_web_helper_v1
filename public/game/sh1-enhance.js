// 上号器增强层：叠加在原版 sh1.js 面板之上，不改动其登录注入逻辑
//  - 全量账号清单：IndexedDB(xyzw 库) 全部 BIN + bin_file_list(打开过的) 合并去重
//  - 明细列表平铺；分组仅作为顶部下拉筛选（选中后只显示该分组的账号）
//  - 排序切换（名称/区服/默认，持久化）、体积 NaN 显示修复
//  - 切换账号 = 补齐 bin_data_<id>（IndexedDB, px→lx 与宿主 convertBinToLx 一致）
//    → 设置 current_bin_id → 重载页面，由原版 sh1.js 启动注入（已验证的链路）
(function () {
  "use strict";

  var SORT_KEY = "sh1_sort_mode_v1";
  // 分组筛选持久化: 切换账号(整页 reload)后保持原分组, 不需要重新选
  var GROUP_KEY = "sh1_group_filter_v1";
  // 本帧(页面加载)时间戳: URL 上的 bin_id 在帧内切换账号后不会更新,
  // 因此"帧加载后发生过新登录"时以登录记录(actual_login_bin_id)为准, 否则以 URL 为准
  var FRAME_BOOT_AT = Date.now();
  var SORT_MODES = [
    { key: "name", label: "名称" },
    { key: "server", label: "区服" },
    { key: "power", label: "战力" },
  ];
  var ROW_ATTR = "data-sh1enh";

  function $(id) {
    return document.getElementById(id);
  }

  function cmpZh(a, b) {
    return String(a == null ? "" : a).localeCompare(
      String(b == null ? "" : b),
      "zh-Hans-CN",
    );
  }

  function escapeHtml(str) {
    var div = document.createElement("div");
    div.textContent = str == null ? "" : str;
    return div.innerHTML;
  }

  function toast(msg, type, duration) {
    type = type || "info";
    duration = duration || 2000;
    var existing = document.getElementById("__sh1EnhToast");
    if (existing) existing.remove();
    var el = document.createElement("div");
    el.id = "__sh1EnhToast";
    el.textContent = msg;
    el.style.cssText =
      "position:fixed;top:12%;left:50%;transform:translateX(-50%);" +
      "background:rgba(0,0,0,0.75);color:#fff;padding:8px 20px;border-radius:8px;" +
      "font-size:14px;z-index:9999999;pointer-events:none;";
    if (type === "error") el.style.background = "rgba(211,47,47,0.9)";
    if (type === "success") el.style.background = "rgba(76,175,80,0.9)";
    document.body.appendChild(el);
    setTimeout(function () {
      el.remove();
    }, duration);
  }

  function formatPower(power) {
    if (typeof power !== "number" || !isFinite(power) || power <= 0) {
      return "";
    }
    if (power >= 1e8) return (power / 1e8).toFixed(2) + "亿";
    if (power >= 1e4) return (power / 1e4).toFixed(2) + "万";
    return String(power);
  }

  // 行次级信息: 战力数值（来自宿主 gameTokens 缓存, 无缓存显示 —）
  // 不带"战力"字样, 节省行内展示空间
  function displayInfo(item, tokenByKey) {
    var token =
      tokenByKey[item.id] || tokenByKey[shortIdOf(item.id)];
    var power = token && typeof token.power === "number" ? token.power : 0;
    return formatPower(power) || "—";
  }

  // ---------- 数据源 ----------
  function readJson(key, fallback) {
    try {
      var parsed = JSON.parse(localStorage.getItem(key) || "null");
      return parsed == null ? fallback : parsed;
    } catch (e) {
      return fallback;
    }
  }

  // 短ID = 名称末尾数字串（与宿主 extractShortId 一致, 用于跨改名匹配）
  function shortIdOf(name) {
    var match = String(name == null ? "" : name).match(/(\d+)$/);
    return match ? match[1] : String(name);
  }

  function tokenInfo() {
    var tokenByKey = {};
    var tokens = readJson("gameTokens", []);
    if (Array.isArray(tokens)) {
      tokens.forEach(function (token) {
        if (!token || !token.id) return;
        tokenByKey[token.id] = token;
        if (token.name) {
          tokenByKey[token.name] = token;
          // 末尾数字短ID也能映射（兼容改名前后的旧键, 如 "1-黑白·K-0-310732216"）
          var sid = shortIdOf(token.name);
          if (sid && !tokenByKey[sid]) tokenByKey[sid] = token;
        }
      });
    }
    var groups = readJson("tokenGroups", []);
    if (!Array.isArray(groups)) groups = [];
    return { tokenByKey: tokenByKey, groups: groups };
  }

  function groupOf(groups, tokenId) {
    for (var i = 0; i < groups.length; i++) {
      if (
        groups[i] &&
        groups[i].tokenIds &&
        groups[i].tokenIds.indexOf(tokenId) !== -1
      ) {
        return groups[i].name || "未命名分组";
      }
    }
    return "未分组";
  }

  function loadBinFileList() {
    var list = readJson("bin_file_list", []);
    return Array.isArray(list) ? list : [];
  }

  function saveBinFileList(list) {
    try {
      localStorage.setItem("bin_file_list", JSON.stringify(list));
    } catch (e) {}
  }

  function loadIdbBinKeys(cb) {
    try {
      if (!window.indexedDB) {
        cb([]);
        return;
      }
      var openReq = indexedDB.open("xyzw");
      openReq.onsuccess = function () {
        try {
          var req = openReq.result
            .transaction("tokens", "readonly")
            .objectStore("tokens")
            .getAllKeys();
          req.onsuccess = function () {
            cb(req.result || []);
          };
          req.onerror = function () {
            cb([]);
          };
        } catch (e) {
          cb([]);
        }
      };
      openReq.onerror = function () {
        cb([]);
      };
    } catch (e) {
      cb([]);
    }
  }

  function idbGetBin(key, cb) {
    try {
      if (!window.indexedDB) {
        cb(null);
        return;
      }
      var openReq = indexedDB.open("xyzw");
      openReq.onsuccess = function () {
        try {
          var req = openReq.result
            .transaction("tokens", "readonly")
            .objectStore("tokens")
            .get(key);
          req.onsuccess = function () {
            var record = req.result;
            cb(record && record.data ? new Uint8Array(record.data) : null);
          };
          req.onerror = function () {
            cb(null);
          };
        } catch (e) {
          cb(null);
        }
      };
      openReq.onerror = function () {
        cb(null);
      };
    } catch (e) {
      cb(null);
    }
  }

  // px → lx（与宿主 gameLauncher.convertBinToLx 一致；依赖游戏内 lz4 库）
  function convertToLx(bytes) {
    if (bytes.length > 4 && bytes[0] === 0x70 && bytes[1] === 0x6c) {
      return bytes;
    }
    if (bytes.length > 4 && bytes[0] === 0x70 && bytes[1] === 0x78) {
      try {
        // px 方案解明文: 提取 key → 全量 XOR → 去掉 4 字节随机头
        var input = new Uint8Array(bytes);
        var key =
          (((input[2] >> 6) & 1) << 7) |
          (((input[2] >> 4) & 1) << 6) |
          (((input[2] >> 2) & 1) << 5) |
          ((input[2] & 1) << 4) |
          (((input[3] >> 6) & 1) << 3) |
          (((input[3] >> 4) & 1) << 2) |
          (((input[3] >> 2) & 1) << 1) |
          (input[3] & 1);
        var plain = new Uint8Array(input);
        for (var i = plain.length; --i >= 4; ) plain[i] ^= key;
        plain = plain.subarray(4);
        if (window.lz4 && typeof window.lz4.compress === "function") {
          var out = new Uint8Array(window.lz4.compress(plain));
          var lxKey = 2 + Math.floor(Math.random() * 248);
          for (var j = Math.min(out.length, 100); --j >= 0; ) out[j] ^= lxKey;
          out[0] = 0x70;
          out[1] = 0x6c;
          out[2] =
            (out[2] & 0b10101010) |
            (((lxKey >> 7) & 1) << 6) |
            (((lxKey >> 6) & 1) << 4) |
            (((lxKey >> 5) & 1) << 2) |
            ((lxKey >> 4) & 1);
          out[3] =
            (out[3] & 0b10101010) |
            (((lxKey >> 3) & 1) << 6) |
            (((lxKey >> 2) & 1) << 4) |
            (((lxKey >> 1) & 1) << 2) |
            (lxKey & 1);
          return out;
        }
      } catch (e) {}
      return bytes;
    }
    return bytes;
  }

  function bytesToHex(bytes) {
    return Array.prototype.map
      .call(bytes, function (b) {
        return b.toString(16).padStart(2, "0");
      })
      .join("");
  }

  function hasBinData(id) {
    try {
      var hex = localStorage.getItem("bin_data_" + id);
      return Boolean(hex && hex.length >= 2);
    } catch (e) {
      return false;
    }
  }

  // bin_data_<id> 缺失时从 IndexedDB 补齐
  // 候选键: id 本身 → token 当前名 → IndexedDB 里映射到同一 token 的旧键（改名前的旧名字）
  function ensureBin(id, cb) {
    if (hasBinData(id)) {
      cb(true);
      return;
    }
    var info = tokenInfo();
    var token = info.tokenByKey[id] || info.tokenByKey[shortIdOf(id)];
    var candidates = [id];
    if (token) {
      if (token.name && candidates.indexOf(token.name) === -1) {
        candidates.push(token.name);
      }
      (state.keys || []).forEach(function (k) {
        if (
          (info.tokenByKey[k] || info.tokenByKey[shortIdOf(k)]) === token &&
          candidates.indexOf(k) === -1
        ) {
          candidates.push(k);
        }
      });
    }
    var index = 0;
    (function tryNext() {
      if (index >= candidates.length) {
        cb(false);
        return;
      }
      idbGetBin(candidates[index++], function (bytes) {
        if (!bytes || !bytes.length) {
          tryNext();
          return;
        }
        try {
          localStorage.setItem("bin_data_" + id, bytesToHex(convertToLx(bytes)));
          cb(true);
        } catch (e) {
          cb(false);
        }
      });
    })();
  }

  // ---------- 排序 ----------
  function loadSortMode() {
    try {
      var mode = localStorage.getItem(SORT_KEY);
      if (
        SORT_MODES.some(function (m) {
          return m.key === mode;
        })
      ) {
        return mode;
      }
    } catch (e) {}
    return "name";
  }

  function loadSavedGroup() {
    try {
      return localStorage.getItem(GROUP_KEY) || "";
    } catch (e) {
      return "";
    }
  }

  function saveGroup(name) {
    try {
      if (name) localStorage.setItem(GROUP_KEY, name);
      else localStorage.removeItem(GROUP_KEY);
    } catch (e) {}
  }

  function sortLabel(mode) {
    var found = SORT_MODES.find(function (m) {
      return m.key === mode;
    });
    return "排序: " + (found ? found.label : "名称");
  }

  function mergedList(idbKeys, sortMode) {
    var info = tokenInfo();
    var list = loadBinFileList();
    var seen = {};
    list.forEach(function (item) {
      if (item && item.id) seen[item.id] = true;
    });
    (idbKeys || []).forEach(function (key) {
      var token = info.tokenByKey[key] || info.tokenByKey[shortIdOf(key)];
      var id = token ? token.id : key;
      if (seen[id]) return;
      seen[id] = true;
      list.push({
        id: id,
        name: token ? token.name || key : key,
        server: token ? token.server || "" : "",
        group: groupOf(info.groups, id),
        size: "",
        byteLength: 0,
        order: list.length,
      });
    });
    list.forEach(function (item) {
      if (!item) return;
      var token =
        info.tokenByKey[item.id] || info.tokenByKey[shortIdOf(item.id)];
      if (token) {
        // 以 /tokens 当前的名称/区服为准（BIN 键可能是改名前的旧名字）
        item.name = token.name || item.name || item.id;
        if (token.server) item.server = token.server;
        item.group = groupOf(info.groups, token.id);
      } else {
        if (!item.name) item.name = item.id;
        item.group = groupOf(info.groups, item.id);
      }
    });

    // 统一 id 为 token.id 并去重: bin_file_list 里可能存的是改名前的旧键,
    // 与 IndexedDB 直读的 token.id 条目是同一账号却出现两行,
    // 且"当前登录"比对 token.id 时旧键那条永远匹配不上(不高亮)
    var seenIds = {};
    var normalized = [];
    list.forEach(function (item) {
      if (!item) return;
      var token =
        info.tokenByKey[item.id] || info.tokenByKey[shortIdOf(item.id)];
      if (token) item.id = token.id;
      if (seenIds[item.id]) return;
      seenIds[item.id] = true;
      normalized.push(item);
    });
    list = normalized;

    if (sortMode === "name") {
      list.sort(function (a, b) {
        return cmpZh(a.name, b.name) || cmpZh(a.server, b.server);
      });
    } else if (sortMode === "server") {
      list.sort(function (a, b) {
        return cmpZh(a.server, b.server) || cmpZh(a.name, b.name);
      });
    } else if (sortMode === "power") {
      // 战力降序; 无战力数据的排最后
      var powerOf = function (item) {
        var token =
          info.tokenByKey[item.id] || info.tokenByKey[shortIdOf(item.id)];
        return token && typeof token.power === "number" ? token.power : -1;
      };
      list.sort(function (a, b) {
        return powerOf(b) - powerOf(a);
      });
    } else {
      list.sort(function (a, b) {
        return (a.order || 0) - (b.order || 0);
      });
    }
    return list;
  }

  function currentBinId() {
    try {
      var params = new URLSearchParams(window.location.search);
      var urlBin = params.get("bin_id") || params.get("id") || "";
      var loginAt = Number(localStorage.getItem("actual_login_bin_at") || 0);
      if (
        loginAt > FRAME_BOOT_AT &&
        localStorage.getItem("actual_login_bin_id")
      ) {
        // 帧内切换过账号: 以实际登录记录为准(与 sh1.js 面板顶部"当前登录BIN"一致)
        return (
          localStorage.getItem("actual_login_bin_id") ||
          localStorage.getItem("current_bin_id") ||
          urlBin
        );
      }
      return urlBin || localStorage.getItem("current_bin_id") || "";
    } catch (e) {
      return "";
    }
  }

  // ---------- 渲染 ----------
  function renderList(listEl) {
    var list = mergedList(state.keys, loadSortMode());

    // 分组只用于顶部下拉筛选, 明细列表始终平铺、不插组标题
    var sel = $("sh1EnhGroupSel");
    if (sel) {
      var groups = [];
      list.forEach(function (item) {
        if (item.group && groups.indexOf(item.group) === -1) {
          groups.push(item.group);
        }
      });
      groups.sort(cmpZh);
      if (state.group && groups.indexOf(state.group) === -1) {
        state.group = "";
        saveGroup("");
      }
      sel.innerHTML = "";
      var optAll = document.createElement("option");
      optAll.value = "";
      optAll.textContent = "分组: 全部";
      sel.appendChild(optAll);
      groups.forEach(function (name) {
        var opt = document.createElement("option");
        opt.value = name;
        opt.textContent = name;
        sel.appendChild(opt);
      });
      sel.value = state.group || "";
    }
    if (state.group) {
      list = list.filter(function (item) {
        return item.group === state.group;
      });
    }

    var currentId = currentBinId();
    var tokenMap = tokenInfo().tokenByKey;
    // 兜底归一: currentId 可能是旧键/别名, 映射到 token.id 再比对(列表 id 已统一为 token.id)
    if (currentId) {
      var currentToken =
        tokenMap[currentId] || tokenMap[shortIdOf(currentId)];
      if (currentToken) currentId = currentToken.id;
    }

    listEl.__enhanceBusy = true;
    listEl.innerHTML = "";
    listEl.style.display = "block";

    list.forEach(function (item) {
      var row = document.createElement("div");
      row.className = "binItem" + (item.id === currentId ? " active" : "");
      row.setAttribute(ROW_ATTR, "1");
      var displayName = item.name || item.id;
      if (item.server) displayName += "（" + item.server + "）";
      row.innerHTML =
        '<div class="binItemName">' +
        escapeHtml(displayName) +
        "</div>" +
        '<div class="binItemInfo">' +
        escapeHtml(displayInfo(item, tokenMap)) +
        "</div>" +
        '<button class="binItemToggle" title="切换登录">⟳</button>' +
        '<button class="binItemEdit" title="重命名">✎</button>' +
        '<button class="binItemDelete" title="删除">×</button>';

      row.querySelector(".binItemToggle").onclick = function () {
        toast("正在准备 " + displayName + " 的登录数据…");
        ensureBin(item.id, function (ok) {
          if (!ok) {
            toast(
              "BIN 数据缺失且 IndexedDB 无备份: " + displayName,
              "error",
              3000,
            );
            return;
          }
          // 切换 = 写 current_bin_id 后重载, 由原版 sh1.js 启动注入
          try {
            localStorage.setItem("current_bin_id", item.id);
          } catch (e) {}
          location.reload();
        });
      };

      row.querySelector(".binItemEdit").onclick = function () {
        var newName = prompt("重命名 BIN", item.name);
        if (!newName || !newName.trim()) return;
        var binList = loadBinFileList();
        var entry = binList.find(function (i) {
          return i && i.id === item.id;
        });
        if (entry) {
          entry.name = newName.trim();
        } else {
          binList.push({
            id: item.id,
            name: newName.trim(),
            size: "",
            byteLength: 0,
            order: binList.length,
          });
        }
        saveBinFileList(binList);
        toast("✅ 已重命名：" + newName.trim(), "success");
        renderList(listEl);
      };

      row.querySelector(".binItemDelete").onclick = function () {
        if (
          !confirm(
            "确定删除「" +
              displayName +
              "」吗？(仅清除本地记录, IndexedDB 备份仍在, 刷新后会重新出现)",
          )
        ) {
          return;
        }
        try {
          localStorage.removeItem("bin_data_" + item.id);
        } catch (e) {}
        saveBinFileList(
          loadBinFileList().filter(function (i) {
            return i && i.id !== item.id;
          }),
        );
        toast("✅ 已清除", "success");
        renderList(listEl);
      };

      listEl.appendChild(row);
    });

    listEl.__enhanceBusy = false;
  }

  // 原面板自身重渲染时接管回去；我们自己的渲染（全部节点带标记）则跳过防死循环
  function isOurs(listEl) {
    var children = listEl.children;
    for (var i = 0; i < children.length; i++) {
      if (!children[i].hasAttribute(ROW_ATTR)) return false;
    }
    return true;
  }

  function injectStyle() {
    if ($("sh1EnhStyle")) return;
    var style = document.createElement("style");
    style.id = "sh1EnhStyle";
    style.type = "text/css";
    // 行内操作按钮缩小、间距收紧（覆盖原版 #binTool button 的大按钮样式），
    // 让名称占更多宽度
    style.textContent =
      "#binList .binItem{padding:6px 8px !important;gap:2px !important;}" +
      "#binList .binItemName{flex:1 !important;min-width:0 !important;" +
      "overflow:hidden !important;text-overflow:ellipsis !important;" +
      "white-space:nowrap !important;}" +
      "#binList .binItemInfo{margin-left:2px !important;flex-shrink:0 !important;}" +
      "#binList .binItem button{" +
      "width:20px !important;height:20px !important;min-width:20px !important;" +
      "padding:0 !important;margin:0 0 0 3px !important;" +
      "font-size:11px !important;line-height:20px !important;" +
      "border-radius:3px !important;flex-shrink:0 !important;}" +
      // 当前登录账号行: 高亮 + 名称加粗, 一眼可辨
      "#binList .binItem.active{background:#e8f1ff !important;" +
      "border-left:3px solid #1677ff !important;}" +
      "#binList .binItem.active .binItemName{" +
      "font-weight:700 !important;color:#1677ff !important;}" +
      "#binList .binItem.active .binItemInfo{color:#1677ff !important;opacity:0.75;}";
    document.head.appendChild(style);
  }

  // ---------- 启动 ----------
  // 分组筛选从 localStorage 恢复, 切换账号重载后保持原分组
  var state = { keys: [], group: loadSavedGroup() };

  function enhance() {
    var panel = $("binTool");
    var listEl = $("binList");
    if (!panel || !listEl || !document.body) return false;
    if (panel.getAttribute("data-sh1enh")) return true;
    panel.setAttribute("data-sh1enh", "1");

    injectStyle();

    // 隐藏原面板的 导入/清空 按钮（导入统一走宿主 Token 管理页, 清空易误触）
    ["loadBtn", "clearBtn"].forEach(function (id) {
      var button = $(id);
      if (button) button.style.display = "none";
    });

    var content = panel.querySelector(".content");
    var status = $("binStatus");
    if (content) {
      // 工具栏一行排版: 分组筛选(自适应宽) + 排序按钮
      var toolbar = document.createElement("div");
      toolbar.id = "sh1EnhToolbar";
      toolbar.style.cssText =
        "display:flex;gap:6px;margin-top:6px;align-items:stretch;";

      // 分组筛选下拉：选中后明细列表只显示该分组（明细本身平铺不插组标题）
      var groupSel = document.createElement("select");
      groupSel.id = "sh1EnhGroupSel";
      groupSel.style.cssText =
        "flex:1;min-width:0;box-sizing:border-box;padding:6px;" +
        "border:1px solid #e0e0e0;border-radius:6px;background:#f5f5f5;" +
        "color:#666;font-size:13px;";
      groupSel.onchange = function () {
        state.group = groupSel.value;
        saveGroup(state.group);
        renderList(listEl);
      };
      toolbar.appendChild(groupSel);

      // 排序按钮
      var btn = document.createElement("button");
      btn.id = "sh1EnhSortBtn";
      btn.textContent = sortLabel(loadSortMode());
      btn.style.cssText =
        "flex-shrink:0;white-space:nowrap;background:#f5f5f5;color:#666;" +
        "border:1px solid #e0e0e0;border-radius:6px;padding:6px 12px;";
      btn.onclick = function () {
        var idx = SORT_MODES.findIndex(function (m) {
          return m.key === loadSortMode();
        });
        var next = SORT_MODES[(idx + 1) % SORT_MODES.length];
        try {
          localStorage.setItem(SORT_KEY, next.key);
        } catch (e) {}
        btn.textContent = sortLabel(next.key);
        renderList(listEl);
      };
      toolbar.appendChild(btn);

      content.insertBefore(toolbar, status || null);
    }

    // 全量清单：IndexedDB 键到位后渲染
    loadIdbBinKeys(function (keys) {
      state.keys = keys || [];
      renderList(listEl);
    });

    // 原面板重渲染时接管（防自触发: 我们渲染的节点全部带标记）
    var observer = new MutationObserver(function () {
      setTimeout(function () {
        if (isOurs(listEl)) return;
        renderList(listEl);
      }, 80);
    });
    observer.observe(listEl, { childList: true });

    renderList(listEl);
    return true;
  }

  // 原版 sh1.js 面板创建后再叠加（最多等 30s）
  var bootTimer = setInterval(function () {
    if (enhance()) clearInterval(bootTimer);
  }, 200);
  setTimeout(function () {
    clearInterval(bootTimer);
  }, 30000);
})();
