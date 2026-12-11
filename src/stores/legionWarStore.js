import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { useMessage } from "naive-ui";
import { useTokenStore } from "@/stores/tokenStore";
import { XyzwLegionWarWebSocketClient } from "@/utils/xyzwLegionWarWebSocket";
import { extractValidData } from "@/utils/legionWar";
import { getCurrentTimeByFormat } from "@/utils/DateTimeUtils";

export const useLegionWarStore = defineStore("legionWar", () => {
  const tokenStore = useTokenStore();

  // 状态
  const isConnected = ref(false);
  const connecting = ref(false);
  const battlefieldId = ref(null);
  const validData = ref(null);
  const legionDetails = ref({});
  const lastUpdateTime = ref("");
  const isJoined = ref(false); // 是否已进入战场
  const connectedTokenId = ref(null); // 当前战场连接归属的账号
  const connectionError = ref(""); // 最近一次连接异常，供页面提示

  // 引用计数，用于管理连接生命周期
  const subscriberCount = ref(0);
  let disconnectTimer = null;

  // WebSocket 实例
  let legionWarWebSocket = null;
  // 主动断开时不把 onDisconnect/onError 当成异常提示
  let manualDisconnect = false;

  // 与主连接一致: 存储的 token 可能是 base64/JSON 包装, 需解析出 actualToken 再拼 URL
  const extractActualToken = (base64String) => {
    try {
      const clean = String(base64String || "")
        .replace(/^data:.*base64,/, "")
        .trim();
      if (!clean) return "";
      let decoded;
      try {
        decoded = atob(clean);
      } catch {
        decoded = clean;
      }
      try {
        const data = JSON.parse(decoded);
        return String(data.token || data.gameToken || decoded);
      } catch {
        return decoded;
      }
    } catch {
      return "";
    }
  };
  // 消息提示实例（需要在组件中使用，这里先用 console 或者简单的 error throwing，或者在 action 中传入 message）
  // 由于 pinia 中不能直接使用 useMessage，我们可以在 action 中接收 message 对象，或者只抛出错误让组件处理
  // 但为了统一管理，简单的 toast 可以在这里处理，或者通过 global properties，或者不处理 UI 反馈只处理逻辑。
  // 最佳实践：Store 处理逻辑和状态，UI 反馈由组件根据 Store 状态变化或 Action 返回结果来处理。
  // 但为了方便，我们可以返回 Promise，组件 catch 错误显示。

  // 等待主 WebSocket 就绪(页面刚打开时主连接可能还在握手)
  const waitForMainSocket = async (tokenId, timeoutMs = 5000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (tokenStore.getWebSocketStatus(tokenId) === "connected") return true;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return tokenStore.getWebSocketStatus(tokenId) === "connected";
  };

  // 连接 WebSocket
  const connect = async () => {
    subscriberCount.value++;

    // 如果有待执行的断开操作，取消它
    if (disconnectTimer) {
      clearTimeout(disconnectTimer);
      disconnectTimer = null;
    }

    if (!tokenStore.selectedToken) {
      // 如果没有token，减少计数并抛出错误
      subscriberCount.value--;
      throw new Error("请先选择一个Token");
    }

    const tokenId = tokenStore.selectedToken.id;

    // 多账号: 现有连接属于别的账号时先断开, 否则会用旧账号的会话进战场/布阵,
    // 服务器校验角色与连接不匹配直接报「客户端异常」
    if (isConnected.value && connectedTokenId.value !== tokenId) {
      performDisconnect();
    }

    if (isConnected.value) {
      // 已经连接，如果还没进入战场（可能是之前的连接还在但状态不对），尝试重新进入
      if (!isJoined.value && !connecting.value) {
        tryJoinBattlefield();
      }
      return;
    }

    if (connecting.value) {
      return; // 正在连接中
    }

    connecting.value = true;
    try {
      // 0. 主连接未就绪时先等待, 否则 legion_getbattlefield 会直接失败
      if (!(await waitForMainSocket(tokenId))) {
        throw new Error("主连接未就绪，请稍后重试");
      }

      // 1. 获取战场信息
      // 如果已经有 battlefieldId 且 token 没变，是否需要重新获取？
      // 为了安全起见，每次连接前重新获取 sid 和 battlefieldId
      const getbattlefield = await tokenStore.sendMessageWithPromise(
        tokenId,
        "legion_getbattlefield",
        {},
        10000,
      );

      if (!getbattlefield || !getbattlefield.info) {
        throw new Error("无法获取战场信息");
      }

      battlefieldId.value = getbattlefield.info.battlefieldId;

      // 2. 构建 WS URL(解析出 actualToken, 去掉重复的 sid2 参数; 动态使用服务端下发的 domainName，若未提供则降级为默认)
      const actualToken = extractActualToken(tokenStore.selectedToken.token);
      const warDomain =
        getbattlefield.info.domainName ||
        "wss://xxz-xyzw-new.hortorgames.com/agent";
      const normalizedDomain =
        warDomain.startsWith("ws://") || warDomain.startsWith("wss://")
          ? warDomain
          : `wss://${warDomain}`;

      const queryDelimiter = normalizedDomain.includes("?") ? "&" : "?";
      const baseWsUrl = `${normalizedDomain}${queryDelimiter}p=${encodeURIComponent(actualToken)}&e=x&sid2=${getbattlefield.info.sid}&lang=chinese`;

      // 3. 建立连接
      manualDisconnect = false;
      legionWarWebSocket = new XyzwLegionWarWebSocketClient({
        url: baseWsUrl,
        utils: null,
        hint: battlefieldId.value,
        heartbeatMs: 5000,
      });

      legionWarWebSocket.onConnect = () => {
        console.log("战场WebSocket连接成功");
        isConnected.value = true;
        connecting.value = false;
        connectedTokenId.value = tokenId;

        // 延迟发送进入战场指令
        setTimeout(() => {
          tryJoinBattlefield();
        }, 1000);
      };

      legionWarWebSocket.setMessageListener((msg) => {
        const cmd = msg?.cmd || "unknown";
        // 1. war_getbattlefieldinfo: 完整的战场快照
        if (cmd.includes("war_getbattlefieldinfo")) {
          // 更新数据
          let extracted = false;
          try {
            extracted = extractValidData(msg.rawData);
          } catch (err) {
            // 解析异常原先会被 WS 客户端外层 try 吞掉, 只停留在控制台, UI 表现为"已连接但一直无地图数据"
            console.error("战场快照解析失败:", err, msg.rawData);
          }
          if (extracted) {
            validData.value = extracted;
            lastUpdateTime.value = getCurrentTimeByFormat("HH:mm:ss");

            // 获取俱乐部详情以获取公告
            Object.values(extracted.legionInfo).forEach((legion) => {
              // 如果还没有该俱乐部的详情，则发送请求
              if (!legionDetails.value[legion.id]) {
                fetchLegionDetail(legion.id);
              }
            });
          }
        }
      });

      legionWarWebSocket.onDisconnect = (event) => {
        console.log("战场WebSocket断开", event);
        isConnected.value = false;
        isJoined.value = false;
        connecting.value = false;
        if (!manualDisconnect) {
          connectionError.value =
            event?.code === 1006
              ? "盐场连接异常断开，请重新进入战场"
              : "盐场连接已断开，请重新进入战场";
        }
        // 不清除 validData，以便在断开后仍能看到最后的数据？或者清除？
        // 原组件中没有清除 validData (Map)，但 Statistics 组件也没有清除。
        // 为了体验，断开后保留最后数据比较好。
      };

      legionWarWebSocket.onError = (error) => {
        console.error("战场WebSocket错误", error);
        isConnected.value = false;
        isJoined.value = false;
        connecting.value = false;
        if (!manualDisconnect) {
          connectionError.value = "盐场连接出错，请重新进入战场";
        }
      };

      legionWarWebSocket.init();
    } catch (error) {
      console.error("连接失败:", error);
      connecting.value = false;
      subscriberCount.value--; // 连接失败，回滚计数
      throw error;
    }
  };

  const tryJoinBattlefield = () => {
    if (legionWarWebSocket && isConnected.value) {
      legionWarWebSocket.send("war_enterbattlefield", {
        battlefieldId: battlefieldId.value,
        useGzip: true,
      });
      // 参考实现(huahuichin/xyzw_web_helper aaf9b12)的进场有两条路径: 连接时 gzip 进场 + 每轮非 gzip 进场。
      // 本工具无法解压 gzip 响应体, 若服务端不接受 gzip 变体就会整场进不去(表现为"已连接但一直无地图数据"),
      // 而盐场每周六才开一次, 因此两条路径都发, 保证能进场
      legionWarWebSocket.send("war_enterbattlefield", {
        battlefieldId: battlefieldId.value,
      });
      isJoined.value = true;

      // 主动请求一次数据
      refreshData();
      // 进场与快照请求存在时序差, 服务端可能对过早的快照请求不回包, 补一次
      setTimeout(() => refreshData(), 2500);
    }
  };

  const disconnect = (force = false) => {
    if (subscriberCount.value > 0) {
      subscriberCount.value--;
    }

    if (force) {
      // 强制断开，重置计数
      subscriberCount.value = 0;
      performDisconnect();
    } else if (subscriberCount.value <= 0) {
      // 延迟断开，防止页面切换时频繁断连
      if (disconnectTimer) clearTimeout(disconnectTimer);

      disconnectTimer = setTimeout(() => {
        if (subscriberCount.value <= 0) {
          performDisconnect();
        }
      }, 3000); // 3秒缓冲期
    }
  };

  const performDisconnect = () => {
    // close() 触发的 onclose 是异步的, 标记要保持到下次 connect
    manualDisconnect = true;
    if (legionWarWebSocket) {
      legionWarWebSocket.disconnect();
      legionWarWebSocket = null;
    }
    isConnected.value = false;
    isJoined.value = false;
    connecting.value = false;
    connectedTokenId.value = null;
    connectionError.value = "";
    // validData.value = null; // 可选：是否清空数据
    battlefieldId.value = null;
    disconnectTimer = null;
  };

  const refreshData = () => {
    if (!isConnected.value || !legionWarWebSocket) {
      // 如果未连接，尝试连接
      // 但 refreshData 通常由用户手动触发，这里还是抛错比较合适，或者静默失败
      console.warn("请先连接到战场");
      return;
    }

    if (!battlefieldId.value) {
      console.warn("未获取到战场ID");
      return;
    }

    legionWarWebSocket.send("war_getbattlefieldinfo", {
      battlefieldId: battlefieldId.value,
    });
  };

  /**
   * 战场内命令请求：部分响应以推送形式到达（不回显请求 seq），
   * 用「发送 + 等待下一条同名推送」实现。盐场阵容私有功能使用。
   */
  const warRequest = async (cmd, params = {}, timeoutMs = 8000) => {
    if (!legionWarWebSocket || !isConnected.value) {
      throw new Error('战场未连接');
    }
    const push = legionWarWebSocket.waitForPush(
      cmd.endsWith('resp') ? cmd : `${cmd}resp`,
      timeoutMs,
    );
    legionWarWebSocket.send(cmd, params);
    return push;
  };

  const fetchLegionDetail = async (legionId) => {
    if (!tokenStore.selectedToken) return;
    try {
      const response = await tokenStore.sendMessageWithPromise(
        tokenStore.selectedToken.id,
        "legion_getinfobyid",
        { legionId: legionId },
      );

      if (response && (response.legionData || response.info)) {
        legionDetails.value[legionId] = response.legionData || response.info;
      }
    } catch (error) {
      console.error(`获取俱乐部[${legionId}]详情失败`, error);
    }
  };

  /**
   * 发起战斗（攻打玩家/部队）
   * @param {number|string} targetCodeId 局内部队动态编号（非角色主服永久 roleId）
   */
  const startBattle = async (targetCodeId) => {
    if (!isConnected.value || !legionWarWebSocket) {
      throw new Error("战场未连接");
    }
    if (!battlefieldId.value) {
      throw new Error("未获取到战场ID");
    }
    const codeId = Number(targetCodeId);
    if (!codeId || Number.isNaN(codeId)) {
      throw new Error("目标部队编号无效");
    }
    return await legionWarWebSocket.send("war_startbattle", {
      battlefieldId: battlefieldId.value,
      targetCodeId: codeId,
    });
  };

  /**
   * 攻打据点（攻城）
   * @param {string} buildingId 据点编号（如 "1_1"）
   */
  const attackBuilding = async (buildingId) => {
    if (!isConnected.value || !legionWarWebSocket) {
      throw new Error("战场未连接");
    }
    if (!battlefieldId.value) {
      throw new Error("未获取到战场ID");
    }
    return await legionWarWebSocket.send("war_startattackbuilding", {
      battlefieldId: battlefieldId.value,
      buildingId: String(buildingId),
    });
  };

  /**
   * 行军移动
   * @param {string} target 目标据点或坐标
   */
  const startMarch = async (target) => {
    if (!isConnected.value || !legionWarWebSocket) {
      throw new Error("战场未连接");
    }
    if (!battlefieldId.value) {
      throw new Error("未获取到战场ID");
    }
    return await legionWarWebSocket.send("war_startmarch", {
      battlefieldId: battlefieldId.value,
      target: String(target),
    });
  };

  /**
   * 同步出战阵容（盐场出战前置同步）
   * @param {object} teamData 包含 battleTeam, lordWeaponId, petUId
   */
  const setBattleTeam = async (teamData = {}) => {
    if (!isConnected.value || !legionWarWebSocket) {
      throw new Error("战场未连接");
    }
    if (!battlefieldId.value) {
      throw new Error("未获取到战场ID");
    }
    return await legionWarWebSocket.send("war_setbattleteam", {
      battlefieldId: battlefieldId.value,
      battleTeam: teamData.battleTeam || [],
      lordWeaponId: teamData.lordWeaponId ?? 0,
      petUId: teamData.petUId || "",
    });
  };

  /**
   * 自尽撤退
   */
  const suicide = async () => {
    if (!isConnected.value || !legionWarWebSocket) {
      throw new Error("战场未连接");
    }
    if (!battlefieldId.value) {
      throw new Error("未获取到战场ID");
    }
    return await legionWarWebSocket.send("war_suicide", {
      battlefieldId: battlefieldId.value,
    });
  };

  /**
   * 行军加速
   * @param {number|string} marchId 行军编号
   */
  const speedUp = async (marchId) => {
    if (!isConnected.value || !legionWarWebSocket) {
      throw new Error("战场未连接");
    }
    if (!battlefieldId.value) {
      throw new Error("未获取到战场ID");
    }
    return await legionWarWebSocket.send("war_speedup", {
      battlefieldId: battlefieldId.value,
      marchId,
    });
  };

  /**
   * 获取队伍详情
   * @param {number|string} roleCodeId 局内部队编号
   */
  const getTeamInfo = async (roleCodeId) => {
    if (!isConnected.value || !legionWarWebSocket) {
      throw new Error("战场未连接");
    }
    if (!battlefieldId.value) {
      throw new Error("未获取到战场ID");
    }
    return await legionWarWebSocket.send("war_getteaminfo", {
      battlefieldId: battlefieldId.value,
      roleCodeId: Number(roleCodeId),
    });
  };

  return {
    // State
    isConnected,
    connecting,
    battlefieldId,
    validData,
    legionDetails,
    lastUpdateTime,
    isJoined,
    connectionError,

    // Actions
    connect,
    disconnect,
    refreshData,
    warRequest,
    fetchLegionDetail,
    startBattle,
    attackBuilding,
    startMarch,
    setBattleTeam,
    suicide,
    speedUp,
    getTeamInfo,
  };
});
