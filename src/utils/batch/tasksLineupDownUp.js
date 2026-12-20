/**
 * 一键下将/一键上将 任务
 * 2026-12-20 新增: 参考阵容管理面板(lineup-master.js)的操作流程
 *
 * 协议语义(全部经 WS 抓包实证, 见 ws-capture 日志):
 * - 当前出战队伍: role.battleTeam[slot] (slot -> {heroId}), 兜底 role.heroes[id].battleTeamSlot
 * - 上阵/换位: hero_gointobattle {slot, heroId};  下阵: hero_gobackbattle {slot}
 * - 服务端限制: 队伍任意时刻不能为空(最后一名英雄需垫底, 先上新再补下)
 * - 功法: 账号级单件, roleLegacy.usedUId; legacy_load {uId, load:true/false}
 * - 宠物: petData.pets 键 "-1"=出战位, 正数键=仓库位;
 *         pet_load {slotUId:{slot:仓库位, uId}} 装配, {slotUId:{slot:仓库位, uId:""}} 卸下
 * - 玩具: role.lordWeaponId; lordweapon_changedefaultweapon {weaponId}
 *         (卸下玩具无实证命令, 下将时玩具保持不动, 仅记录、上将时原样恢复)
 *
 * 记录存储: localStorage 'xyzw_batch_lineup_record_<tokenId>' (按账号)
 */
import { workerSleep } from "../workerTimer.js";

// 关银屏 heroId (salt-lineup 0x131 = 305, 已在 WS 日志实证)
const GUAN_YIN_PING_ID = 305;
// 写命令间隔(ms), 与 lineup-master v12 提速节奏一致
const CMD_DELAY = 250;
const CMD_TIMEOUT = 8000;

function nowTime() {
  return new Date().toLocaleTimeString();
}

function sleep(ms) {
  return workerSleep(ms);
}

function recordKey(tokenId) {
  return `xyzw_batch_lineup_record_${tokenId}`;
}

function loadRecord(tokenId) {
  try {
    return JSON.parse(localStorage.getItem(recordKey(tokenId)) || "null");
  } catch (e) {
    return null;
  }
}

function saveRecord(tokenId, record) {
  try {
    localStorage.setItem(recordKey(tokenId), JSON.stringify(record));
  } catch (e) {
    /* 忽略存储失败 */
  }
}

/**
 * 解析响应中的 role 对象
 */
function roleOf(resp) {
  return (resp && resp.role) || resp || {};
}

/**
 * 当前出战队伍: [{position, heroId}], 与 lineup-master getLiveTeamHeroes 同源
 */
function getLiveTeam(role) {
  const out = [];
  const bt = role && role.battleTeam;
  if (bt && typeof bt === "object") {
    for (const slot in bt) {
      if (!Object.prototype.hasOwnProperty.call(bt, slot)) continue;
      const e = bt[slot];
      if (e && e.heroId && Number(slot) >= 0) {
        out.push({ position: Number(slot), heroId: e.heroId });
      }
    }
  }
  if (!out.length && role && role.heroes) {
    for (const id in role.heroes) {
      if (!Object.prototype.hasOwnProperty.call(role.heroes, id)) continue;
      const h = role.heroes[id];
      if (!h || typeof h !== "object") continue;
      const s = h.battleTeamSlot;
      if (s === undefined || s === null || Number(s) < 0) continue;
      out.push({ position: Number(s), heroId: h.heroId || Number(id) });
    }
  }
  out.sort((a, b) => a.position - b.position);
  return out;
}

function heroLevel(role, heroId) {
  const h = role && role.heroes && role.heroes[heroId];
  return h && h.level ? h.level : 0;
}

/** 出战队伍格式化: "0:107(Lv.4500), 1:116(Lv.900)" */
function fmtTeam(live, role) {
  if (!live.length) return "空队伍";
  return live
    .map((h) => `${h.position}:${h.heroId}(Lv.${heroLevel(role, h.heroId)})`)
    .join(", ");
}

/** 功法状态格式化 */
function fmtLegacy(role) {
  const used = role && role.roleLegacy && role.roleLegacy.usedUId;
  return used ? `已装备(${String(used)})` : "未装备";
}

/** 出战宠物格式化 */
function fmtPet(role) {
  const pets = (role && role.petData && role.petData.pets) || {};
  const p = pets["-1"];
  return p && p.uId ? `已出战(${String(p.uId)}/petId ${p.petId ?? "?"})` : "未出战";
}

/**
 * 选出"只上一个"的英雄: 优先关卡等级最低的关银屏(305), 没有关银屏则取等级最低的任意英雄
 */
function pickGuanHero(role) {
  const heroes = (role && role.heroes) || {};
  let best = null; // {heroId, level}
  let fallback = null;
  for (const id in heroes) {
    if (!Object.prototype.hasOwnProperty.call(heroes, id)) continue;
    const h = heroes[id];
    if (!h || typeof h !== "object") continue;
    const heroId = h.heroId || Number(id);
    const level = h.level || 0;
    if (!fallback || level < fallback.level) fallback = { heroId, level };
    if (heroId === GUAN_YIN_PING_ID && (!best || level < best.level)) {
      best = { heroId, level };
    }
  }
  if (best) return { heroId: best.heroId, level: best.level, isGuan: true };
  if (fallback) return { heroId: fallback.heroId, level: fallback.level, isGuan: false };
  return null;
}

export function createTasksLineupDownUp(deps) {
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
  } = deps;

  /**
   * 发送命令: 每条命令都写日志(>> 命令 参数), 失败时错误附带命令名与参数(定位 200020 通用错误)
   */
  async function cmd(tokenName, tokenId, name, params, delayMs = CMD_DELAY) {
    addLog({
      time: nowTime(),
      message: `${tokenName} >> ${name} ${JSON.stringify(params || {})}`,
      type: "info",
    });
    let resp;
    try {
      resp = await tokenStore.sendMessageWithPromise(
        tokenId,
        name,
        params || {},
        CMD_TIMEOUT,
      );
    } catch (err) {
      throw new Error(
        `[${name} ${JSON.stringify(params || {})}] ${err && err.message ? err.message : err}`,
      );
    }
    if (delayMs > 0) await sleep(delayMs);
    return resp;
  }

  /** 拉取账号最新数据并输出状态摘要 */
  async function fetchRole(tokenName, tokenId) {
    const resp = await cmd(tokenName, tokenId, "role_getroleinfo", {}, 0);
    const role = roleOf(resp);
    addLog({
      time: nowTime(),
      message: `${tokenName} 当前状态: 出战 [${fmtTeam(getLiveTeam(role), role)}] / 功法${fmtLegacy(role)} / 宠物${fmtPet(role)} / 玩具${role.lordWeaponId ?? "无"}`,
      type: "info",
    });
    return role;
  }

  /**
   * 一键下将(按账号): 记录当前阵容(将/玩具/功法/宠物), 只上一个关银屏, 卸下功法与宠物
   */
  const batchLineupDown = async () => {
    if (selectedTokens.value.length === 0) return;
    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    addLog({
      time: nowTime(),
      message: `######## 一键下将开始: 共 ${selectedTokens.value.length} 个账号 ########`,
      type: "info",
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;
      tokenStatus.value[tokenId] = "running";

      const token = tokens.value.find((t) => t.id === tokenId);
      const name = token ? token.name : tokenId;
      try {
        addLog({ time: nowTime(), message: `=== [${name}] 开始下将 ===`, type: "info" });
        await ensureConnection(tokenId);
        addLog({ time: nowTime(), message: `${name} 连接就绪`, type: "info" });

        // 0. 拉取当前状态
        const role = await fetchRole(name, tokenId);

        // 1. 记录原阵容(按账号): 将/玩具/功法/宠物
        const liveTeam = getLiveTeam(role);
        const legacy = role.roleLegacy || {};
        const pets = (role.petData && role.petData.pets) || {};
        const equippedPet = pets["-1"] || null;
        const record = {
          savedAt: Date.now(),
          heroes: liveTeam.map((h) => ({
            position: h.position,
            heroId: h.heroId,
            level: heroLevel(role, h.heroId),
          })),
          weaponId: role.lordWeaponId !== undefined ? role.lordWeaponId : null,
          legacyUId: legacy.usedUId ? String(legacy.usedUId) : "",
          pet: equippedPet && equippedPet.uId
            ? { uId: String(equippedPet.uId), petId: equippedPet.petId || null }
            : null,
        };
        saveRecord(tokenId, record);
        addLog({
          time: nowTime(),
          message: `${name} ① 已记录原阵容(将${record.heroes.length}名 [${record.heroes.map((h) => h.position + ":" + h.heroId).join(", ")}] / 玩具${record.weaponId ?? "无"} / 功法${record.legacyUId ? record.legacyUId : "无"} / 宠物${record.pet ? record.pet.uId : "无"})`,
          type: "info",
        });

        // 2. 只上一个关银屏(无 305 则取最低级英雄)
        const pick = pickGuanHero(role);
        if (!pick) {
          addLog({
            time: nowTime(),
            message: `${name} 账号无英雄可上阵, 跳过下将`,
            type: "warning",
          });
          tokenStatus.value[tokenId] = "done";
          return;
        }
        if (!pick.isGuan) {
          addLog({
            time: nowTime(),
            message: `${name} ⚠ 未拥有关银屏(${GUAN_YIN_PING_ID}), 改用最低级英雄 ${pick.heroId}(Lv.${pick.level})`,
            type: "warning",
          });
        } else {
          addLog({
            time: nowTime(),
            message: `${name} ② 目标: 只保留关银屏 ${pick.heroId}(Lv.${pick.level})`,
            type: "info",
          });
        }

        // 当前队伍 diff 下阵: 保留垫底者保证队伍非空
        const cur = {};
        liveTeam.forEach((h) => {
          cur[h.position] = h.heroId;
        });
        const guanSlot = Object.keys(cur).find((s) => cur[s] === pick.heroId);
        if (guanSlot !== undefined) {
          // 关银屏已在场上: 其余全部下阵
          const others = Object.keys(cur).filter((s) => s !== String(guanSlot));
          addLog({
            time: nowTime(),
            message: `${name} ③ 关银屏已在${guanSlot}号位, 下阵其余 ${others.length} 名: ${others.join(", ")}`,
            type: "info",
          });
          for (const s of others) {
            await cmd(name, tokenId, "hero_gobackbattle", { slot: Number(s) });
          }
        } else {
          // 关银屏不在场上: 先下到只剩 1 人 → 上关银屏到空位 → 下垫底者
          const slots = Object.keys(cur);
          const keepSlot = slots[0];
          const removeSlots = slots.slice(1);
          addLog({
            time: nowTime(),
            message: `${name} ③ 关银屏不在场上: 先下阵 ${removeSlots.length} 名(${removeSlots.join(", ")}), 保留 ${keepSlot}:${cur[keepSlot]} 垫底`,
            type: "info",
          });
          for (const s of removeSlots) {
            await cmd(name, tokenId, "hero_gobackbattle", { slot: Number(s) });
            delete cur[s]; // 同步本地队伍表, 否则空位计算会得出无效槽位(如 slot 5)
          }
          let free = 0;
          while (cur[free] !== undefined) free++;
          addLog({
            time: nowTime(),
            message: `${name} ④ 上阵关银屏到 ${free} 号空位`,
            type: "info",
          });
          await cmd(name, tokenId, "hero_gointobattle", {
            slot: free,
            heroId: pick.heroId,
          });
          addLog({
            time: nowTime(),
            message: `${name} ⑤ 下阵垫底者 ${keepSlot}:${cur[keepSlot]}`,
            type: "info",
          });
          await cmd(name, tokenId, "hero_gobackbattle", { slot: Number(keepSlot) });
        }

        // 3. 卸下功法(记录已存, 上将时恢复)
        if (record.legacyUId) {
          addLog({ time: nowTime(), message: `${name} ⑥ 卸下功法 ${record.legacyUId}`, type: "info" });
          await cmd(name, tokenId, "legacy_load", {
            uId: record.legacyUId,
            load: false,
          });
        } else {
          addLog({ time: nowTime(), message: `${name} ⑥ 功法未装备, 跳过卸下`, type: "info" });
        }

        // 4. 卸下出战宠物(放回空闲仓库位)
        if (record.pet) {
          let freeSlot = 1;
          while (pets[String(freeSlot)]) freeSlot++;
          addLog({
            time: nowTime(),
            message: `${name} ⑦ 卸下出战宠物 ${record.pet.uId} → 仓库位 ${freeSlot}`,
            type: "info",
          });
          await cmd(name, tokenId, "pet_load", {
            slotUId: { slot: freeSlot, uId: "" },
          });
        } else {
          addLog({ time: nowTime(), message: `${name} ⑦ 无出战宠物, 跳过卸下`, type: "info" });
        }

        // 5. 卸下玩具: weaponId 0 = 无玩具(WS 实证: 用户手动全下将时 changedefaultweapon {weaponId:0} 被接受)
        if (
          record.weaponId !== undefined &&
          record.weaponId !== null &&
          Number(record.weaponId) !== 0
        ) {
          addLog({
            time: nowTime(),
            message: `${name} ⑧ 卸下玩具: ${record.weaponId} → 0`,
            type: "info",
          });
          await cmd(name, tokenId, "lordweapon_changedefaultweapon", { weaponId: 0 });
        } else {
          addLog({ time: nowTime(), message: `${name} ⑧ 无玩具, 跳过卸下`, type: "info" });
        }

        // 6. 复核最终状态
        const vRole = await fetchRole(name, tokenId);
        addLog({
          time: nowTime(),
          message: `${name} ✅ 下将完成复核: 出战 [${fmtTeam(getLiveTeam(vRole), vRole)}] / 功法${fmtLegacy(vRole)} / 宠物${fmtPet(vRole)} / 玩具${vRole.lordWeaponId ?? "无"}`,
          type: "success",
        });
        tokenStatus.value[tokenId] = "done";
      } catch (err) {
        tokenStatus.value[tokenId] = "error";
        addLog({
          time: nowTime(),
          message: `${name} ❌ 下将失败: ${err && err.message ? err.message : err}`,
          type: "error",
        });
      } finally {
        // 关闭连接并释放槽位, 否则后续账号会永远排在连接队列上(并发上限默认 2)
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: nowTime(),
          message: `${name} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
          type: "info",
        });
      }
    });

    try {
      await Promise.all(taskPromises);
    } finally {
      // 无论成功/失败/异常都复位, 保证按钮恢复可点(曾因槽位未释放导致 isRunning 卡死)
      isRunning.value = false;
      shouldStop.value = false;
      addLog({
        time: nowTime(),
        message: `######## 一键下将结束 ########`,
        type: "info",
      });
    }
  };

  /**
   * 一键上将(按账号): 按记录恢复 将/功法/宠物/玩具
   */
  const batchLineupUp = async () => {
    if (selectedTokens.value.length === 0) return;
    isRunning.value = true;
    shouldStop.value = false;

    selectedTokens.value.forEach((id) => {
      tokenStatus.value[id] = "waiting";
    });

    addLog({
      time: nowTime(),
      message: `######## 一键上将开始: 共 ${selectedTokens.value.length} 个账号 ########`,
      type: "info",
    });

    const taskPromises = selectedTokens.value.map(async (tokenId) => {
      if (shouldStop.value) return;
      tokenStatus.value[tokenId] = "running";

      const token = tokens.value.find((t) => t.id === tokenId);
      const name = token ? token.name : tokenId;
      try {
        const record = loadRecord(tokenId);
        if (!record || !Array.isArray(record.heroes) || record.heroes.length === 0) {
          addLog({
            time: nowTime(),
            message: `${name} ⚠ 无下将记录, 跳过上将`,
            type: "warning",
          });
          tokenStatus.value[tokenId] = "done";
          return;
        }
        addLog({
          time: nowTime(),
          message: `=== [${name}] 开始上将 (记录于 ${new Date(record.savedAt).toLocaleString()}) ===`,
          type: "info",
        });
        addLog({
          time: nowTime(),
          message: `${name} ⓪ 记录内容: 将${record.heroes.length}名 [${record.heroes.map((h) => h.position + ":" + h.heroId + "(Lv." + h.level + ")").join(", ")}] / 玩具${record.weaponId ?? "无"} / 功法${record.legacyUId || "无"} / 宠物${record.pet ? record.pet.uId : "无"}`,
          type: "info",
        });
        await ensureConnection(tokenId);
        addLog({ time: nowTime(), message: `${name} 连接就绪`, type: "info" });

        const role = await fetchRole(name, tokenId);

        // 1. 恢复英雄: diff 上阵, 全程保证队伍非空
        //    cur: slot -> heroId
        const cur = {};
        getLiveTeam(role).forEach((h) => {
          cur[h.position] = h.heroId;
        });
        const target = record.heroes
          .map((h) => ({ slot: Number(h.position), heroId: h.heroId }))
          .sort((a, b) => a.slot - b.slot);
        const targetIds = new Set(target.map((t) => t.heroId));
        let liveCount = Object.keys(cur).length;

        // 1a. 下阵多余英雄: 队伍只剩 1 人且目标英雄尚未上场时保留垫底
        const placedAny = Object.values(cur).some((id2) => targetIds.has(id2));
        const extraSlots = Object.keys(cur).filter((s) => !targetIds.has(cur[s]));
        if (extraSlots.length) {
          addLog({
            time: nowTime(),
            message: `${name} ① 下阵多余英雄: ${extraSlots.map((s) => s + ":" + cur[s]).join(", ")}`,
            type: "info",
          });
        } else {
          addLog({ time: nowTime(), message: `${name} ① 无多余英雄需下阵`, type: "info" });
        }
        for (const s of Object.keys(cur)) {
          if (targetIds.has(cur[s])) continue;
          if (!placedAny && liveCount <= 1) {
            addLog({
              time: nowTime(),
              message: `${name} ⚠ 队伍仅剩垫底者 ${s}:${cur[s]}, 暂保留(先上新再补下)`,
              type: "info",
            });
            break;
          }
          await cmd(name, tokenId, "hero_gobackbattle", { slot: Number(s) });
          delete cur[s];
          liveCount--;
        }

        // 1b. 上阵目标英雄: 空位优先, 槽位被占则先卸占用者(垫底保护)
        const pending = target.filter((t) => cur[t.slot] !== t.heroId);
        // 空位槽优先处理, 减少移动
        pending.sort(
          (a, b) =>
            (cur[a.slot] === undefined ? -1 : 1) - (cur[b.slot] === undefined ? -1 : 1),
        );
        addLog({
          time: nowTime(),
          message: `${name} ② 上阵目标英雄: ${pending.length} 名待处理(共 ${target.length} 名)`,
          type: "info",
        });
        for (const t of pending) {
          // 该英雄已在场上但槽位不对: 直接移到目标槽(gointobattle 支持换位)
          const atSlot = Object.keys(cur).find((s) => cur[s] === t.heroId);
          if (atSlot !== undefined && atSlot !== String(t.slot)) {
            addLog({
              time: nowTime(),
              message: `${name} • 英雄 ${t.heroId} 从 ${atSlot} 移到 ${t.slot}`,
              type: "info",
            });
            // 目标槽被占时先卸占用者(若占用者是最后一人, 先把它挪到空位)
            if (cur[t.slot] !== undefined) {
              if (liveCount <= 1) {
                let free = 0;
                while (cur[free] !== undefined) free++;
                addLog({
                  time: nowTime(),
                  message: `${name} ⚠ 目标槽 ${t.slot} 被占且队伍仅剩 1 人, 先把新将上到空位 ${free}`,
                  type: "info",
                });
                await cmd(name, tokenId, "hero_gointobattle", {
                  slot: free,
                  heroId: t.heroId,
                });
                cur[free] = t.heroId;
                liveCount++;
                continue;
              }
              await cmd(name, tokenId, "hero_gobackbattle", { slot: t.slot });
              delete cur[t.slot];
              liveCount--;
            }
            await cmd(name, tokenId, "hero_gointobattle", {
              slot: t.slot,
              heroId: t.heroId,
            });
            delete cur[atSlot];
            cur[t.slot] = t.heroId;
            continue;
          }
          if (cur[t.slot] === t.heroId) continue;
          if (cur[t.slot] !== undefined) {
            // 槽位被"不在目标里"的英雄占用(垫底者)
            addLog({
              time: nowTime(),
              message: `${name} • ${t.slot} 号位被垫底者 ${cur[t.slot]} 占用: 先上新再补下`,
              type: "info",
            });
            if (liveCount <= 1) {
              let free = 0;
              while (cur[free] !== undefined) free++;
              await cmd(name, tokenId, "hero_gointobattle", {
                slot: free,
                heroId: t.heroId,
              });
              cur[free] = t.heroId;
              liveCount++;
            }
            await cmd(name, tokenId, "hero_gobackbattle", { slot: t.slot });
            delete cur[t.slot];
            liveCount--;
            await cmd(name, tokenId, "hero_gointobattle", {
              slot: t.slot,
              heroId: t.heroId,
            });
            cur[t.slot] = t.heroId;
            liveCount++;
          } else {
            addLog({
              time: nowTime(),
              message: `${name} • 上阵英雄 ${t.heroId}(Lv.${heroLevel(role, t.heroId)}) 到 ${t.slot} 号位`,
              type: "info",
            });
            await cmd(name, tokenId, "hero_gointobattle", {
              slot: t.slot,
              heroId: t.heroId,
            });
            cur[t.slot] = t.heroId;
            liveCount++;
          }
        }

        // 1c. 补下遗留(垫底者): 此时目标英雄已上场, 队伍非空
        for (const s of Object.keys(cur)) {
          if (!targetIds.has(cur[s])) {
            addLog({ time: nowTime(), message: `${name} ③ 补下遗留英雄 ${s}:${cur[s]}`, type: "info" });
            await cmd(name, tokenId, "hero_gobackbattle", { slot: Number(s) });
            delete cur[s];
          }
        }

        // 2. 恢复功法
        const legacy = role.roleLegacy || {};
        const curLegacy = legacy.usedUId ? String(legacy.usedUId) : "";
        if ((record.legacyUId || "") !== curLegacy) {
          if (curLegacy) {
            addLog({
              time: nowTime(),
              message: `${name} ④ 卸下当前功法 ${curLegacy}`,
              type: "info",
            });
            await cmd(name, tokenId, "legacy_load", { uId: curLegacy, load: false });
          }
          if (record.legacyUId) {
            addLog({
              time: nowTime(),
              message: `${name} ④ 装配记录功法 ${record.legacyUId}`,
              type: "info",
            });
            await cmd(name, tokenId, "legacy_load", {
              uId: record.legacyUId,
              load: true,
            });
          }
        } else {
          addLog({ time: nowTime(), message: `${name} ④ 功法已一致, 跳过`, type: "info" });
        }

        // 3. 恢复宠物
        const pets = (role.petData && role.petData.pets) || {};
        const equippedPet = pets["-1"] && pets["-1"].uId ? String(pets["-1"].uId) : "";
        const wantPet = record.pet && record.pet.uId ? String(record.pet.uId) : "";
        if (wantPet !== equippedPet) {
          if (equippedPet) {
            let freeSlot = 1;
            while (pets[String(freeSlot)]) freeSlot++;
            addLog({
              time: nowTime(),
              message: `${name} ⑤ 卸下当前出战宠物 ${equippedPet} → 仓库位 ${freeSlot}`,
              type: "info",
            });
            await cmd(name, tokenId, "pet_load", {
              slotUId: { slot: freeSlot, uId: "" },
            });
          }
          if (wantPet) {
            // 找该宠物当前所在仓库位
            let bagSlot = 1;
            for (const s of Object.keys(pets)) {
              if (Number(s) > 0 && pets[s] && pets[s].uId === wantPet) {
                bagSlot = Number(s);
                break;
              }
            }
            addLog({
              time: nowTime(),
              message: `${name} ⑤ 从仓库位 ${bagSlot} 装配宠物 ${wantPet}`,
              type: "info",
            });
            await cmd(name, tokenId, "pet_load", {
              slotUId: { slot: bagSlot, uId: wantPet },
            });
          }
        } else {
          addLog({ time: nowTime(), message: `${name} ⑤ 宠物已一致, 跳过`, type: "info" });
        }

        // 4. 恢复玩具(默认武器)
        if (
          record.weaponId !== undefined &&
          record.weaponId !== null &&
          role.lordWeaponId !== undefined &&
          Number(role.lordWeaponId) !== Number(record.weaponId)
        ) {
          addLog({
            time: nowTime(),
            message: `${name} ⑥ 恢复默认玩具: ${role.lordWeaponId} → ${record.weaponId}`,
            type: "info",
          });
          await cmd(name, tokenId, "lordweapon_changedefaultweapon", {
            weaponId: record.weaponId,
          });
        } else {
          addLog({ time: nowTime(), message: `${name} ⑥ 玩具已一致, 跳过`, type: "info" });
        }

        // 5. 复核最终状态
        const vRole = await fetchRole(name, tokenId);
        const vTeam = getLiveTeam(vRole).map((h) => h.position + ":" + h.heroId).join(", ");
        const expectTeam = target.map((t) => t.slot + ":" + t.heroId).join(", ");
        const match = vTeam === expectTeam;
        addLog({
          time: nowTime(),
          message: `${name} ✅ 上将完成复核: 出战 [${fmtTeam(getLiveTeam(vRole), vRole)}] / 功法${fmtLegacy(vRole)} / 宠物${fmtPet(vRole)} / 玩具${vRole.lordWeaponId ?? "无"}${match ? "" : ` ⚠ 与记录不一致(期望 [${expectTeam}])`}`,
          type: match ? "success" : "warning",
        });
        tokenStatus.value[tokenId] = "done";
      } catch (err) {
        tokenStatus.value[tokenId] = "error";
        addLog({
          time: nowTime(),
          message: `${name} ❌ 上将失败: ${err && err.message ? err.message : err}`,
          type: "error",
        });
      } finally {
        tokenStore.closeWebSocketConnection(tokenId);
        releaseConnectionSlot();
        addLog({
          time: nowTime(),
          message: `${name} 连接已关闭  (队列: ${connectionQueue.active}/${batchSettings.maxActive})`,
          type: "info",
        });
      }
    });

    try {
      await Promise.all(taskPromises);
    } finally {
      isRunning.value = false;
      shouldStop.value = false;
      addLog({
        time: nowTime(),
        message: `######## 一键上将结束 ########`,
        type: "info",
      });
    }
  };

  return { batchLineupDown, batchLineupUp };
}
