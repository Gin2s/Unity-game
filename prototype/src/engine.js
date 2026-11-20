(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    const data = require('./data.js');
    module.exports = factory(data);
  } else {
    root.ArkEngine = factory(root.ArkData);
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (ArkData) {
  'use strict';

  const CONFIG = ArkData.CONFIG;
  const ITEMS = ArkData.ITEMS;

  /**
   * 乱数関数を正規化する（テスト時にシード付き・配列固定RNGを差し込めるようにするため）
   */
  function getRng(rng) {
    return typeof rng === 'function' ? rng : Math.random;
  }

  /**
   * 戦闘ログを1件追記する
   */
  function appendLog(state, kind, text) {
    state.logSeq += 1;
    const entry = {
      id: state.logSeq,
      wave: state.wave,
      turn: state.turn,
      phase: state.phase,
      kind: kind,
      text: text
    };
    state.logs.push(entry);
    return entry;
  }

  /**
   * 生存味方リストを返す
   */
  function getLivingAllies(state) {
    return state.allies.filter(function (ally) {
      return !ally.lost && ally.hp > 0;
    });
  }

  /**
   * 生存味方を先頭、破壊済み残骸を末尾に並べた表示用リストを返す（state.allies は破壊変更しない）
   */
  function getDisplayOrderedAllies(state) {
    if (!state || !Array.isArray(state.allies)) {
      return [];
    }
    const living = [];
    const lost = [];
    state.allies.forEach(function (ally) {
      if (!ally.lost && ally.hp > 0) {
        living.push(ally);
      } else {
        lost.push(ally);
      }
    });
    return living.concat(lost);
  }

  /**
   * 生存敵リストを返す
   */
  function getLivingEnemies(state) {
    return state.enemies.filter(function (enemy) {
      return !enemy.defeated && enemy.hp > 0;
    });
  }

  /**
   * 生存味方の中から「HP＋シールド」合計がもっとも低い機体を返す
   * 同点時は回復技なら不足HPが多い機体、それ以外はHP割合・現在HPが低い機体を優先する
   */
  function pickLowestEffectiveHpAlly(livingAllies, skill) {
    if (!Array.isArray(livingAllies) || livingAllies.length === 0) {
      return null;
    }
    const preferMissingHp = Boolean(skill && skill.heal > 0);
    let best = livingAllies[0];
    let bestTotal = best.hp + (best.shield || 0);

    for (let i = 1; i < livingAllies.length; i += 1) {
      const candidate = livingAllies[i];
      const total = candidate.hp + (candidate.shield || 0);
      if (total < bestTotal) {
        best = candidate;
        bestTotal = total;
        continue;
      }
      if (total > bestTotal) {
        continue;
      }

      const candRatio = candidate.maxHp > 0 ? candidate.hp / candidate.maxHp : 0;
      const bestRatio = best.maxHp > 0 ? best.hp / best.maxHp : 0;
      if (preferMissingHp) {
        const candMissing = Math.max(0, candidate.maxHp - candidate.hp);
        const bestMissing = Math.max(0, best.maxHp - best.hp);
        if (candMissing > bestMissing || (candMissing === bestMissing && candRatio < bestRatio)) {
          best = candidate;
          bestTotal = total;
        }
      } else if (candRatio < bestRatio || (candRatio === bestRatio && candidate.hp < best.hp)) {
        best = candidate;
        bestTotal = total;
      }
    }
    return best;
  }

  /**
   * 技のtargetTypeに応じた初期ターゲットIDを決める
   */
  function resolveDefaultTarget(state, ally, skill) {
    if (!skill) {
      return null;
    }
    if (skill.targetType === 'single_enemy') {
      const livingEnemies = getLivingEnemies(state);
      return livingEnemies.length > 0 ? livingEnemies[0].id : null;
    }
    if (skill.targetType === 'single_ally') {
      const best = pickLowestEffectiveHpAlly(getLivingAllies(state), skill);
      return best ? best.id : null;
    }
    if (skill.targetType === 'self') {
      return ally.id;
    }
    return null;
  }

  /**
   * 手動指定されていない単体味方支援の自動照準を最新のHP+シールド合計で更新する
   */
  function refreshAutoAllyTargets(state) {
    if (!state || state.phase !== 'PLAYER') {
      return;
    }
    getLivingAllies(state).forEach(function (ally) {
      const action = ally.turnAction;
      if (action && action.skill && action.skill.targetType === 'single_ally' && !action.manualTarget) {
        action.targetId = resolveDefaultTarget(state, ally, action.skill);
      }
    });
  }

  /**
   * 技が単体ターゲットの選択を受け付けるか判定する
   */
  function isTargetValidForSkill(state, skill, targetId) {
    if (!skill) {
      return false;
    }
    if (skill.targetType === 'single_enemy') {
      return getLivingEnemies(state).some(function (e) {
        return e.id === targetId;
      });
    }
    if (skill.targetType === 'single_ally') {
      return getLivingAllies(state).some(function (a) {
        return a.id === targetId;
      });
    }
    return false;
  }

  /**
   * 乱数関数で配列を非破壊シャッフルする
   */
  function shuffleList(items, randomFn) {
    const arr = items.slice();
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(randomFn() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  /**
   * ゲーム開始時ドラフト用の6つの自我候補をランダム生成する
   * 初期詰み防止のため attack 2・hack 1・support 1 を最低保証する
   */
  function generateDraftPool(rng) {
    const randomFn = getRng(rng);
    const excluded = new Set(ArkData.DRAFT_EXCLUDED_EGO_IDS || []);
    const allIds = Object.keys(ArkData.EGOS).filter(function (id) {
      return !excluded.has(id);
    });
    const picked = new Set();

    function pickByRole(role, count) {
      const candidates = shuffleList(
        allIds.filter(function (id) {
          return !picked.has(id) && ArkData.EGOS[id].role === role;
        }),
        randomFn
      );
      for (let i = 0; i < count && i < candidates.length; i += 1) {
        picked.add(candidates[i]);
      }
    }

    pickByRole('attack', 2);
    pickByRole('hack', 1);
    pickByRole('support', 1);

    const remaining = shuffleList(
      allIds.filter(function (id) {
        return !picked.has(id);
      }),
      randomFn
    );
    for (let i = 0; i < remaining.length && picked.size < CONFIG.DRAFT_OFFER_COUNT; i += 1) {
      picked.add(remaining[i]);
    }

    return shuffleList(Array.from(picked), randomFn).map(function (id) {
      return ArkData.cloneEgo(id);
    });
  }

  /**
   * 新しいゲーム状態を生成し、初期手札ドラフト (DRAFT) 状態で返す
   */
  function createGameState(rng) {
    const randomFn = getRng(rng);
    const waveInfo = ArkData.createWaveEnemies(1, randomFn, { encounter: 1, isBossEncounter: false });

    const allies = ArkData.INITIAL_ALLIES.map(function (tpl) {
      return {
        id: tpl.id,
        code: tpl.code,
        name: tpl.name,
        roleLabel: tpl.roleLabel,
        maxHp: tpl.maxHp,
        hp: tpl.maxHp,
        shield: 0,
        iconPath: tpl.iconPath || '',
        flipIcon: Boolean(tpl.flipIcon),
        lost: false,
        recruited: false,
        egoSlots: CONFIG.BASE_EGO_SLOTS,
        parts: [],
        egos: (tpl.egoIds || []).map(function (egoId) {
          return ArkData.cloneEgo(egoId);
        }),
        turnAction: null
      };
    });

    const items = {};
    Object.keys(ITEMS).forEach(function (itemKey) {
      items[itemKey] = ITEMS[itemKey].initialCount;
    });

    const state = {
      wave: 1,
      encounter: 1,
      isBossEncounter: false,
      waveTitle: waveInfo.title,
      waveTheme: waveInfo.theme,
      waveBgPath: waveInfo.bgPath,
      turn: 1,
      phase: 'DRAFT',
      campaignCleared: false,
      endlessMode: false,
      allies: allies,
      enemies: waveInfo.enemies,
      items: items,
      draftPool: generateDraftPool(randomFn),
      recruitSeq: 0,
      partSeq: 0,
      partInventory: [],
      salvagePool: [],
      restSession: null,
      lostRecords: [],
      logs: [],
      logSeq: 0
    };

    appendLog(
      state,
      'system',
      '=== 初期自我データ・ドラフト：' + CONFIG.DRAFT_OFFER_COUNT + '候補から' + CONFIG.DRAFT_PICK_COUNT + 'つを選択してください ==='
    );
    return state;
  }

  /**
   * 初期手札ドラフト候補を再抽選する
   */
  function rerollStarterDraft(state, rng) {
    if (state.phase !== 'DRAFT') {
      return { ok: false, error: '候補の再抽選は初期手札選択中のみ可能です。' };
    }
    const randomFn = getRng(rng);
    state.draftPool = generateDraftPool(randomFn);
    appendLog(state, 'system', '初期自我データ候補を再抽選しました。');
    return { ok: true, draftPool: state.draftPool };
  }

  /**
   * 初期手札ドラフトを確定し、初期機体に搭載して1ターン目を開始する
   */
  function confirmStarterDraft(state, selectedIndices, rng) {
    if (state.phase !== 'DRAFT') {
      return { ok: false, error: '現在は初期手札選択フェーズではありません。' };
    }
    if (!Array.isArray(selectedIndices) || selectedIndices.length !== CONFIG.DRAFT_PICK_COUNT) {
      return {
        ok: false,
        error: '自我データをちょうど ' + CONFIG.DRAFT_PICK_COUNT + ' つ選択してください。'
      };
    }

    const unique = new Set();
    for (let i = 0; i < selectedIndices.length; i += 1) {
      const idx = selectedIndices[i];
      if (!Number.isInteger(idx) || idx < 0 || idx >= state.draftPool.length) {
        return { ok: false, error: '選択された候補インデックスが無効です。' };
      }
      if (unique.has(idx)) {
        return { ok: false, error: '同じ自我データを重複して選択することはできません。' };
      }
      unique.add(idx);
    }

    const starterAlly = state.allies[0];
    if (!starterAlly) {
      return { ok: false, error: '初期味方機体が存在しません。' };
    }

    starterAlly.egos = selectedIndices.map(function (idx) {
      return state.draftPool[idx];
    });
    state.draftPool = [];
    state.phase = 'PLAYER';

    const egoNames = starterAlly.egos.map(function (e) { return e.name; }).join(' / ');
    appendLog(state, 'system', starterAlly.code + ' に初期自我 (' + egoNames + ') をインストール完了！');
    appendLog(state, 'system', '=== ' + state.waveTitle + ' に進入 ===');
    applyTurnStartPartEffects(state);
    drawTurnSkills(state, getRng(rng));

    return { ok: true, phase: state.phase, egos: starterAlly.egos };
  }

  /**
   * 味方機体に装着されている改造パーツの補正値を合算する
   */
  function getAllyPartBonuses(ally) {
    const res = {
      slotBonus: 0,
      maxHpBonus: 0,
      drawCountBonus: 0,
      ultimateChanceBonus: 0,
      powerBonus: 0,
      emergencyCostDiscount: 0,
      recruitChanceBonus: 0,
      hackBugBonus: 0,
      turnStartShield: 0
    };
    if (!ally || !Array.isArray(ally.parts)) {
      return res;
    }
    ally.parts.forEach(function (part) {
      const ef = part && part.effects ? part.effects : {};
      res.slotBonus += ef.slotBonus || 0;
      res.maxHpBonus += ef.maxHpBonus || 0;
      res.drawCountBonus += ef.drawCountBonus || 0;
      res.ultimateChanceBonus += ef.ultimateChanceBonus || 0;
      res.powerBonus += ef.powerBonus || 0;
      res.emergencyCostDiscount += ef.emergencyCostDiscount || 0;
      res.recruitChanceBonus += ef.recruitChanceBonus || 0;
      res.hackBugBonus += ef.hackBugBonus || 0;
      res.turnStartShield += ef.turnStartShield || 0;
    });
    return res;
  }

  /**
   * 生存味方全体が持つ乗っ取り加入率パーツ補正を合算する
   */
  function getSquadRecruitPartBonus(state) {
    return getLivingAllies(state).reduce(function (sum, ally) {
      return sum + getAllyPartBonuses(ally).recruitChanceBonus;
    }, 0);
  }

  /**
   * ターン開始時のパーツ効果（自動シールド展開）を適用する
   */
  function applyTurnStartPartEffects(state) {
    getLivingAllies(state).forEach(function (ally) {
      const bonuses = getAllyPartBonuses(ally);
      if (bonuses.turnStartShield > 0) {
        const before = ally.shield;
        ally.shield = Math.min(CONFIG.MAX_SHIELD, ally.shield + bonuses.turnStartShield);
        const gained = ally.shield - before;
        if (gained > 0) {
          appendLog(state, 'part', '[パーツ効果] ' + ally.code + ' に自動バリア展開：シールド+' + gained);
        }
      }
    });
  }

  /**
   * 味方機体の現在スロット分母（egoSlots）から1枠分のドロー候補を生成する
   */
  function rollSlotDrawOption(state, ally, usedSlotIndices, randomFn) {
    const slotCount = Math.max(1, ally.egoSlots || CONFIG.BASE_EGO_SLOTS);
    const availableSlots = [];
    for (let i = 0; i < slotCount; i += 1) {
      if (!usedSlotIndices || !usedSlotIndices.has(i)) {
        availableSlots.push(i);
      }
    }
    const pool = availableSlots.length > 0
      ? availableSlots
      : Array.from({ length: slotCount }, function (_, idx) { return idx; });

    const slotIndex = pool[Math.floor(randomFn() * pool.length)];
    if (usedSlotIndices) {
      usedSlotIndices.add(slotIndex);
    }

    if (slotIndex >= ally.egos.length) {
      return {
        slotIndex: slotIndex,
        egoIndex: -1,
        egoId: 'empty_slot',
        egoName: '未搭載スロット',
        skill: Object.assign({}, ArkData.EMPTY_SLOT_SKILL),
        isUltimate: false,
        isEmptySlot: true
      };
    }

    const ego = ally.egos[slotIndex];
    const bonuses = getAllyPartBonuses(ally);
    const ultChance = CONFIG.NATURAL_ULTIMATE_CHANCE + bonuses.ultimateChanceBonus;
    const isUltimate = randomFn() < ultChance;
    const skill = isUltimate ? ego.ultimateSkill : ego.normalSkill;

    return {
      slotIndex: slotIndex,
      egoIndex: slotIndex,
      egoId: ego.id,
      egoName: ego.name,
      skill: Object.assign({}, skill),
      isUltimate: isUltimate,
      isEmptySlot: false
    };
  }

  /**
   * 選択されたドロー候補で ally.turnAction の実行内容とターゲットを同期する
   */
  function applyDrawnOptionToAction(state, ally, optionIndex) {
    const action = ally.turnAction;
    if (!action || !Array.isArray(action.drawnOptions)) {
      return;
    }
    const chosen = action.drawnOptions[optionIndex];
    if (!chosen) {
      return;
    }
    const prevTargetId = action.targetId;
    const nextSkill = Object.assign({}, chosen.skill);
    let nextTargetId;
    if (nextSkill.targetType === 'single_ally' && !action.manualTarget) {
      nextTargetId = resolveDefaultTarget(state, ally, nextSkill);
    } else if (isTargetValidForSkill(state, nextSkill, prevTargetId)) {
      nextTargetId = prevTargetId;
    } else {
      nextTargetId = resolveDefaultTarget(state, ally, nextSkill);
      action.manualTarget = false;
    }

    action.selectedOptionIndex = optionIndex;
    action.egoIndex = chosen.egoIndex;
    action.egoId = chosen.egoId;
    action.egoName = chosen.egoName;
    action.skill = nextSkill;
    action.isUltimate = chosen.isUltimate;
    action.isEmptySlot = chosen.isEmptySlot;
    action.targetId = nextTargetId;
  }

  /**
   * 生存中の全味方機体について、分母（egoSlots、初期3）からランダムドローする
   * 2回ドローパーツ装着時は複数候補を引いてデフォルト選択する
   */
  function drawTurnSkills(state, rng) {
    const randomFn = getRng(rng);

    state.allies.forEach(function (ally) {
      if (ally.lost || ally.hp <= 0 || ally.egos.length === 0) {
        ally.turnAction = null;
        return;
      }

      const bonuses = getAllyPartBonuses(ally);
      const drawCount = Math.min(3, 1 + bonuses.drawCountBonus);
      const usedSlotIndices = new Set();
      const drawnOptions = [];

      for (let d = 0; d < drawCount; d += 1) {
        drawnOptions.push(rollSlotDrawOption(state, ally, usedSlotIndices, randomFn));
      }

      // 複数枚引いた場合は空き枠以外の技があればそちらを初期選択にする
      let defaultOptIdx = drawnOptions.findIndex(function (opt) {
        return !opt.isEmptySlot;
      });
      if (defaultOptIdx === -1) {
        defaultOptIdx = 0;
      }

      const chosen = drawnOptions[defaultOptIdx];
      const skill = Object.assign({}, chosen.skill);
      const targetId = resolveDefaultTarget(state, ally, skill);

      ally.turnAction = {
        egoIndex: chosen.egoIndex,
        egoId: chosen.egoId,
        egoName: chosen.egoName,
        skill: skill,
        isUltimate: chosen.isUltimate,
        isEmptySlot: chosen.isEmptySlot,
        drawnOptions: drawnOptions,
        selectedOptionIndex: defaultOptIdx,
        overclocked: false,
        emergencyOverclocked: false,
        ampCount: 0,
        powerMultiplier: 1,
        targetId: targetId,
        manualTarget: false
      };

      if (drawnOptions.length > 1) {
        const optSummary = drawnOptions
          .map(function (opt) {
            return opt.skill.name;
          })
          .join(' / ');
        appendLog(
          state,
          'draw',
          ally.code + ' ' + ally.name + ' が ' + drawnOptions.length + '回ドロー [' + optSummary + '] → 「' + skill.name + '」待機'
        );
      } else if (chosen.isEmptySlot) {
        appendLog(
          state,
          'draw',
          ally.code + ' ' + ally.name + ' が [空き枠] から「' + skill.name + '」をドロー 【未搭載スロット】'
        );
      } else {
        const suffix = chosen.isUltimate ? '【偶発★大技！】' : (skill.isNoise ? '【手札事故】' : '');
        appendLog(
          state,
          'draw',
          ally.code + ' ' + ally.name + ' が [' + chosen.egoName + '] から「' + skill.name + '」をドロー ' + suffix
        );
      }
    });
  }

  /**
   * 複数ドロー時にこのターン使う技候補を切り替える
   */
  function selectAllyDrawnOption(state, allyId, optionIndex) {
    if (state.phase !== 'PLAYER') {
      return { ok: false, error: '技候補の切替はプレイヤー・フェーズ中のみ可能です。' };
    }
    const ally = state.allies.find(function (a) {
      return a.id === allyId;
    });
    if (!ally || ally.lost || ally.hp <= 0 || !ally.turnAction) {
      return { ok: false, error: '行動可能な味方機体が見つかりません。' };
    }
    if (ally.turnAction.overclocked) {
      return { ok: false, error: 'リミッター解除後はドロー候補を切り替えられません。' };
    }
    const opts = ally.turnAction.drawnOptions || [];
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= opts.length) {
      return { ok: false, error: '指定されたドロー候補が無効です。' };
    }

    applyDrawnOptionToAction(state, ally, optionIndex);
    return {
      ok: true,
      allyId: allyId,
      selectedOptionIndex: optionIndex,
      skillName: ally.turnAction.skill.name
    };
  }

  /**
   * 味方の単体技ターゲットを変更する
   */
  function setAllyTarget(state, allyId, targetId) {
    if (state.phase !== 'PLAYER') {
      return { ok: false, error: 'ターゲット変更はプレイヤー・フェーズ中のみ可能です。' };
    }

    const ally = state.allies.find(function (a) {
      return a.id === allyId;
    });
    if (!ally || ally.lost || ally.hp <= 0 || !ally.turnAction) {
      return { ok: false, error: '行動可能な味方機体が見つかりません。' };
    }

    const skill = ally.turnAction.skill;
    if (skill.targetType !== 'single_enemy' && skill.targetType !== 'single_ally') {
      return { ok: false, error: 'この技は全体または自身対象のため個別ターゲットを変更できません。' };
    }

    if (!isTargetValidForSkill(state, skill, targetId)) {
      return { ok: false, error: '指定されたターゲットは無効またはすでに戦闘不能です。' };
    }

    ally.turnAction.targetId = targetId;
    ally.turnAction.manualTarget = true;
    return { ok: true, allyId: allyId, targetId: targetId };
  }

  /**
   * オーバークロック対象自我が未指定のとき、もっとも総合出力が高い自我を選ぶ
   */
  function pickBestUltimateEgoIndex(ally) {
    let bestIdx = 0;
    let bestScore = -1;
    ally.egos.forEach(function (ego, idx) {
      const u = ego.ultimateSkill;
      const score = (u.power || 0) + (u.heal || 0) + (u.shield || 0) + (u.bugDelta || 0) * 0.7;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = idx;
      }
    });
    return bestIdx;
  }

  /**
   * アイテムを使用する（オーバークロック・再ドロー・ブースター・緊急修復）
   */
  function useItem(state, itemId, allyId, options, rng) {
    if (state.phase !== 'PLAYER') {
      return { ok: false, error: 'アイテムはプレイヤー・フェーズ中のみ使用できます。' };
    }
    if (!ITEMS[itemId]) {
      return { ok: false, error: '不明なアイテムです: ' + itemId };
    }
    if ((state.items[itemId] || 0) <= 0) {
      return { ok: false, error: ITEMS[itemId].name + ' の残数がありません。' };
    }

    const ally = state.allies.find(function (a) {
      return a.id === allyId;
    });
    if (!ally || ally.lost || ally.hp <= 0) {
      return { ok: false, error: '対象機体は永久ロスト済みのためアイテムを使用できません。' };
    }

    const randomFn = getRng(rng);
    const opts = options || {};

    if (itemId === 'heal') {
      const beforeHp = ally.hp;
      ally.hp = Math.min(ally.maxHp, ally.hp + CONFIG.HEAL_ITEM_AMOUNT);
      const healed = ally.hp - beforeHp;
      state.items[itemId] -= 1;
      refreshAutoAllyTargets(state);
      const msg = ITEMS.heal.name + ' を ' + ally.code + ' に使用：HP +' + healed + ' (' + ally.hp + '/' + ally.maxHp + ')';
      appendLog(state, 'item', msg);
      return { ok: true, itemId: itemId, message: msg, healed: healed };
    }

    if (!ally.turnAction) {
      return { ok: false, error: '対象機体の今ターン行動が存在しません。' };
    }

    if (itemId === 'overclock') {
      if (ally.turnAction.overclocked) {
        return { ok: false, error: ally.code + ' はこのターンすでにリミッター解除済みです。' };
      }
      if (ally.egos.length === 0) {
        return { ok: false, error: '搭載されている自我がありません。' };
      }

      let chosenIndex;
      if (typeof opts.egoIndex === 'number') {
        if (opts.egoIndex < 0 || opts.egoIndex >= ally.egos.length) {
          return { ok: false, error: '指定された自我スロットが無効です。' };
        }
        chosenIndex = opts.egoIndex;
      } else {
        chosenIndex = pickBestUltimateEgoIndex(ally);
      }

      const ego = ally.egos[chosenIndex];
      const ultSkill = Object.assign({}, ego.ultimateSkill);
      const prevTargetId = ally.turnAction.targetId;
      let nextTargetId;
      if (ultSkill.targetType === 'single_ally' && !ally.turnAction.manualTarget) {
        nextTargetId = resolveDefaultTarget(state, ally, ultSkill);
      } else if (isTargetValidForSkill(state, ultSkill, prevTargetId)) {
        nextTargetId = prevTargetId;
      } else {
        nextTargetId = resolveDefaultTarget(state, ally, ultSkill);
        ally.turnAction.manualTarget = false;
      }

      ally.turnAction.egoIndex = chosenIndex;
      ally.turnAction.egoId = ego.id;
      ally.turnAction.egoName = ego.name;
      ally.turnAction.skill = ultSkill;
      ally.turnAction.isUltimate = true;
      ally.turnAction.isEmptySlot = false;
      ally.turnAction.overclocked = true;
      ally.turnAction.emergencyOverclocked = false;
      ally.turnAction.powerMultiplier = Number(
        (ally.turnAction.powerMultiplier * CONFIG.OVERCLOCK_POWER_MULTIPLIER).toFixed(4)
      );
      ally.turnAction.targetId = nextTargetId;

      state.items[itemId] -= 1;
      const msg =
        '【オーバークロック】' +
        ally.code +
        ' のリミッター解除！ [' +
        ego.name +
        '] の本来の実力「' +
        ultSkill.name +
        '」を確定装填（出力 ' +
        ally.turnAction.powerMultiplier.toFixed(2) +
        'x）';
      appendLog(state, 'item', msg);
      return { ok: true, itemId: itemId, message: msg, egoIndex: chosenIndex };
    }

    if (itemId === 'reroll') {
      if (ally.egos.length === 0) {
        return { ok: false, error: '搭載されている自我がありません。' };
      }
      const prevIndex = ally.turnAction.egoIndex;
      let candidateIndices = [];
      for (let i = 0; i < ally.egos.length; i += 1) {
        if (i !== prevIndex) {
          candidateIndices.push(i);
        }
      }
      if (candidateIndices.length === 0) {
        candidateIndices = [0];
      }

      const nextIndex = candidateIndices[Math.floor(randomFn() * candidateIndices.length)];
      const nextEgo = ally.egos[nextIndex];
      const bonuses = getAllyPartBonuses(ally);
      const isUltimate = randomFn() < (CONFIG.NATURAL_ULTIMATE_CHANCE + bonuses.ultimateChanceBonus);
      const nextSkill = Object.assign({}, isUltimate ? nextEgo.ultimateSkill : nextEgo.normalSkill);
      const prevTargetId = ally.turnAction.targetId;
      let nextTargetId;
      if (nextSkill.targetType === 'single_ally') {
        nextTargetId = resolveDefaultTarget(state, ally, nextSkill);
        ally.turnAction.manualTarget = false;
      } else if (isTargetValidForSkill(state, nextSkill, prevTargetId)) {
        nextTargetId = prevTargetId;
      } else {
        nextTargetId = resolveDefaultTarget(state, ally, nextSkill);
        ally.turnAction.manualTarget = false;
      }

      if (Array.isArray(ally.turnAction.drawnOptions)) {
        const optIdx = ally.turnAction.selectedOptionIndex || 0;
        ally.turnAction.drawnOptions[optIdx] = {
          slotIndex: nextIndex,
          egoIndex: nextIndex,
          egoId: nextEgo.id,
          egoName: nextEgo.name,
          skill: Object.assign({}, nextSkill),
          isUltimate: isUltimate,
          isEmptySlot: false
        };
      }

      ally.turnAction.egoIndex = nextIndex;
      ally.turnAction.egoId = nextEgo.id;
      ally.turnAction.egoName = nextEgo.name;
      ally.turnAction.skill = nextSkill;
      ally.turnAction.isUltimate = isUltimate;
      ally.turnAction.isEmptySlot = false;
      ally.turnAction.overclocked = false;
      ally.turnAction.emergencyOverclocked = false;
      ally.turnAction.targetId = nextTargetId;

      state.items[itemId] -= 1;
      const msg =
        ITEMS.reroll.name +
        ' を ' +
        ally.code +
        ' に使用 → [' +
        nextEgo.name +
        ']「' +
        nextSkill.name +
        '」に再ドロー';
      appendLog(state, 'item', msg);
      return { ok: true, itemId: itemId, message: msg, egoIndex: nextIndex };
    }

    if (itemId === 'amp') {
      ally.turnAction.ampCount += 1;
      ally.turnAction.powerMultiplier = Number(
        (ally.turnAction.powerMultiplier * CONFIG.AMP_POWER_MULTIPLIER).toFixed(4)
      );
      state.items[itemId] -= 1;
      const msg =
        ITEMS.amp.name +
        ' を ' +
        ally.code +
        ' に使用：今ターンの効果倍率 ' +
        ally.turnAction.powerMultiplier.toFixed(2) +
        'x';
      appendLog(state, 'item', msg);
      return { ok: true, itemId: itemId, message: msg };
    }

    return { ok: false, error: '未対応のアイテムです。' };
  }

  /**
   * 非常オーバークロックに必要なHPコストを返す（最大HPの25%・パーツ軽減対応）
   */
  function getEmergencyOverclockCost(ally) {
    if (!ally) {
      return 0;
    }
    const bonuses = getAllyPartBonuses(ally);
    const ratio = Math.max(0.1, CONFIG.EMERGENCY_OC_HP_COST_RATIO - bonuses.emergencyCostDiscount);
    return Math.ceil(ally.maxHp * ratio);
  }

  /**
   * 非常オーバークロック：アイテムを消費せず、現在HPを代償に★大技（1.45倍）を強制装填する
   */
  function useEmergencyOverclock(state, allyId, options) {
    if (state.phase !== 'PLAYER') {
      return { ok: false, error: '非常オーバークロックはプレイヤー・フェーズ中のみ実行できます。' };
    }

    const ally = state.allies.find(function (a) {
      return a.id === allyId;
    });
    if (!ally || ally.lost || ally.hp <= 0) {
      return { ok: false, error: '対象機体は永久ロスト済みのため使用できません。' };
    }
    if (!ally.turnAction) {
      return { ok: false, error: '対象機体の今ターン行動が存在しません。' };
    }
    if (ally.turnAction.overclocked) {
      return { ok: false, error: ally.code + ' はこのターンすでにリミッター解除済みです。' };
    }
    if (ally.egos.length === 0) {
      return { ok: false, error: '搭載されている自我がありません。' };
    }

    const cost = getEmergencyOverclockCost(ally);
    if (ally.hp <= cost) {
      return {
        ok: false,
        error: '非常解除にはHPが ' + (cost + 1) + ' 以上必要です（現在HP ' + ally.hp + ' / 消費 ' + cost + '）。'
      };
    }

    const opts = options || {};
    let chosenIndex;
    if (typeof opts.egoIndex === 'number') {
      if (opts.egoIndex < 0 || opts.egoIndex >= ally.egos.length) {
        return { ok: false, error: '指定された自我スロットが無効です。' };
      }
      chosenIndex = opts.egoIndex;
    } else {
      chosenIndex = pickBestUltimateEgoIndex(ally);
    }

    const ego = ally.egos[chosenIndex];
    const ultSkill = Object.assign({}, ego.ultimateSkill);

    // 過負荷ダメージとしてシールドを介さず直接HPを消費する（直後の自動照準更新に反映）
    ally.hp -= cost;

    const prevTargetId = ally.turnAction.targetId;
    let nextTargetId;
    if (ultSkill.targetType === 'single_ally' && !ally.turnAction.manualTarget) {
      nextTargetId = resolveDefaultTarget(state, ally, ultSkill);
    } else if (isTargetValidForSkill(state, ultSkill, prevTargetId)) {
      nextTargetId = prevTargetId;
    } else {
      nextTargetId = resolveDefaultTarget(state, ally, ultSkill);
      ally.turnAction.manualTarget = false;
    }

    ally.turnAction.egoIndex = chosenIndex;
    ally.turnAction.egoId = ego.id;
    ally.turnAction.egoName = ego.name;
    ally.turnAction.skill = ultSkill;
    ally.turnAction.isUltimate = true;
    ally.turnAction.isEmptySlot = false;
    ally.turnAction.overclocked = true;
    ally.turnAction.emergencyOverclocked = true;
    ally.turnAction.powerMultiplier = Number(
      (ally.turnAction.powerMultiplier * CONFIG.EMERGENCY_OC_POWER_MULTIPLIER).toFixed(4)
    );
    ally.turnAction.targetId = nextTargetId;
    refreshAutoAllyTargets(state);

    const msg =
      '【非常オーバークロック】' +
      ally.code +
      ' がHP ' +
      cost +
      ' を代償にリミッター強制突破！ [' +
      ego.name +
      '] の「' +
      ultSkill.name +
      '」装填（出力 ' +
      ally.turnAction.powerMultiplier.toFixed(2) +
      'x / 残HP ' +
      ally.hp +
      '）';
    appendLog(state, 'item', msg);
    return {
      ok: true,
      hpCost: cost,
      remainingHp: ally.hp,
      egoIndex: chosenIndex,
      message: msg
    };
  }

  /**
   * 敵へダメージを適用する（シールド吸収と脆弱1.35倍を共通処理）
   */
  function applyDamageToEnemy(enemy, rawDamage, ignoreShield) {
    if (enemy.defeated || enemy.hp <= 0 || rawDamage <= 0) {
      return { hpDamage: 0, shieldDamage: 0, totalDamage: 0, defeatedNow: false };
    }

    const scaled = enemy.vulnerableTurns > 0
      ? Math.round(rawDamage * CONFIG.VULNERABLE_MULTIPLIER)
      : Math.round(rawDamage);

    let remaining = Math.max(1, scaled);
    let shieldDamage = 0;

    if (!ignoreShield && enemy.shield > 0) {
      shieldDamage = Math.min(enemy.shield, remaining);
      enemy.shield -= shieldDamage;
      remaining -= shieldDamage;
    }

    const hpDamage = Math.min(enemy.hp, remaining);
    enemy.hp -= hpDamage;

    let defeatedNow = false;
    if (enemy.hp <= 0) {
      enemy.hp = 0;
      enemy.shield = 0;
      enemy.defeated = true;
      defeatedNow = true;
    }

    return {
      hpDamage: hpDamage,
      shieldDamage: shieldDamage,
      totalDamage: hpDamage + shieldDamage,
      defeatedNow: defeatedNow
    };
  }

  /**
   * 味方へダメージを適用する（シールド吸収あり）
   */
  function applyDamageToAlly(ally, rawDamage, ignoreShield) {
    if (ally.lost || ally.hp <= 0 || rawDamage <= 0) {
      return { hpDamage: 0, shieldDamage: 0, totalDamage: 0, lostNow: false };
    }

    let remaining = Math.max(1, Math.round(rawDamage));
    let shieldDamage = 0;

    if (!ignoreShield && ally.shield > 0) {
      shieldDamage = Math.min(ally.shield, remaining);
      ally.shield -= shieldDamage;
      remaining -= shieldDamage;
    }

    const hpDamage = Math.min(ally.hp, remaining);
    ally.hp -= hpDamage;

    return {
      hpDamage: hpDamage,
      shieldDamage: shieldDamage,
      totalDamage: hpDamage + shieldDamage,
      lostNow: ally.hp <= 0
    };
  }

  /**
   * 味方HPが0になったときの永久ロスト処理（機体とインストール済み自我の完全喪失）
   */
  function permanentlyLoseAlly(state, ally, killerName) {
    const lostEgos = ally.egos.map(function (ego) {
      return { id: ego.id, name: ego.name };
    });
    const lostParts = (ally.parts || []).map(function (part) {
      return { id: part.id, name: part.name };
    });

    ally.lost = true;
    ally.lostWave = state.wave;
    ally.lostEncounter = state.encounter || 1;
    ally.hp = 0;
    ally.shield = 0;
    ally.turnAction = null;
    ally.egos = [];
    ally.parts = [];

    const record = {
      wave: state.wave,
      turn: state.turn,
      allyId: ally.id,
      allyCode: ally.code,
      allyName: ally.name,
      lostEgos: lostEgos,
      lostParts: lostParts,
      killerName: killerName
    };
    state.lostRecords.push(record);

    const egoNames = lostEgos.length > 0
      ? lostEgos.map(function (e) { return e.name; }).join(' / ')
      : 'なし';
    const partNames = lostParts.length > 0
      ? ' / 装着パーツ (' + lostParts.map(function (p) { return p.name; }).join(' / ') + ')'
      : '';
    const msg =
      '【永久ロスト】' +
      ally.code +
      ' ' +
      ally.name +
      ' が撃破され、搭載自我 (' +
      egoNames +
      ')' +
      partNames +
      ' ごと完全に喪失しました！';
    appendLog(state, 'lost', msg);
    return record;
  }

  /**
   * ハッキング連動・乗っ取り同期（Sync Hijack）：
   * 敵のバグ度上昇と論理爆弾、部隊のアンテナパーツから味方加入率を算出する
   */
  function getEnemyRecruitChance(enemy, options) {
    if (!enemy) {
      return 0;
    }
    const opts = options || {};
    const hasLogicBomb = Boolean(enemy.logicBomb || opts.hadLogicBomb);
    const partBonus = opts.state
      ? getSquadRecruitPartBonus(opts.state)
      : (opts.partBonus || 0);
    const raw =
      CONFIG.ENEMY_RECRUIT_BASE_CHANCE +
      (enemy.bugRate || 0) * CONFIG.ENEMY_RECRUIT_BUG_FACTOR +
      (hasLogicBomb ? CONFIG.ENEMY_RECRUIT_LOGIC_BOMB_BONUS : 0) +
      partBonus;
    return Math.min(CONFIG.ENEMY_RECRUIT_MAX_CHANCE, Number(raw.toFixed(4)));
  }

  /**
   * 敵撃破時の乗っ取り加入抽選（バグ度と論理爆弾・パーツに応じて確率上昇）
   * 上限（MAX_ALLIES）未満のときのみ抽選し、加入した味方は次ターンから行動可能
   */
  function tryRecruitDefeatedEnemy(state, enemy, randomFn, options) {
    if (!enemy || !enemy.defeated) {
      return null;
    }
    if (getLivingAllies(state).length >= CONFIG.MAX_ALLIES) {
      return null;
    }
    const recruitOpts = Object.assign({ state: state }, options || {});
    const chance = getEnemyRecruitChance(enemy, recruitOpts);
    if (randomFn() >= chance) {
      return null;
    }

    state.recruitSeq += 1;
    const maxHp = Math.min(130, Math.max(60, Math.round(enemy.maxHp * 0.95)));
    const hp = Math.max(1, Math.round(maxHp * CONFIG.RECRUIT_HP_RATIO));
    const newAlly = {
      id: 'ally_rec_' + state.recruitSeq,
      code: 'SUB-' + String(state.recruitSeq).padStart(2, '0'),
      name: enemy.name,
      roleLabel: '鹵獲機 / 元敵ユニット',
      maxHp: maxHp,
      hp: hp,
      shield: CONFIG.RECRUIT_INITIAL_SHIELD,
      iconPath: enemy.iconPath || '',
      flipIcon: true,
      lost: false,
      recruited: true,
      egoSlots: CONFIG.BASE_EGO_SLOTS,
      parts: [],
      egos: [ArkData.cloneEgo(enemy.salvageEgoId)],
      turnAction: null
    };

    state.allies.push(newAlly);
    const chancePct = Math.round(chance * 100);
    const text =
      '【味方加入！】撃破した [' +
      enemy.slot +
      ']' +
      enemy.name +
      ' を同期乗っ取り（加入率 ' +
      chancePct +
      '%）！ （' +
      newAlly.code +
      ' / HP ' +
      newAlly.hp +
      '/' +
      newAlly.maxHp +
      ' / シールド+' +
      newAlly.shield +
      '）';
    appendLog(state, 'recruit', text);

    return {
      enemyId: enemy.id,
      allyId: newAlly.id,
      allyCode: newAlly.code,
      allyName: newAlly.name,
      chance: chance,
      text: text
    };
  }

  /**
   * 敵撃破時の改造パーツドロップ抽選（通常40%、ボス100%）
   */
  function tryDropEnemyPart(state, enemy, randomFn) {
    if (!enemy || !enemy.defeated || !enemy.dropPartId) {
      return null;
    }
    const dropChance = enemy.isBoss ? CONFIG.BOSS_PART_DROP_CHANCE : CONFIG.PART_DROP_CHANCE;
    if (randomFn() >= dropChance) {
      return null;
    }

    state.partSeq += 1;
    const part = ArkData.clonePart(enemy.dropPartId);
    part.instanceId = 'part_' + state.partSeq;
    part.fromEnemyName = enemy.name;
    state.partInventory.push(part);

    const text =
      '【パーツ拾得！】[' +
      enemy.slot +
      ']' +
      enemy.name +
      ' から改造パーツ「' +
      part.name +
      '」(' +
      part.shortName +
      ') を回収！';
    appendLog(state, 'part', text);

    return {
      instanceId: part.instanceId,
      partId: part.id,
      partName: part.name,
      shortName: part.shortName,
      fromEnemyName: enemy.name,
      text: text
    };
  }

  /**
   * 次の戦闘でセクターボスに遭遇する確率（0.0〜1.0）を返す
   */
  function getNextBossEncounterChance(state) {
    if (!state || state.isBossEncounter) {
      return 0;
    }
    const chances = CONFIG.BOSS_ENCOUNTER_CHANCES || [0, 0.35, 0.7, 1.0];
    const idx = Math.min(chances.length - 1, Math.max(0, state.encounter || 1));
    return chances[idx];
  }

  /**
   * 敵全滅時のリザルト（サルベージ・自我回収）フェーズへ遷移する
   */
  function enterSalvagePhase(state) {
    state.phase = 'SALVAGE';

    // 撃破した敵すべてのバックアップ自我を回収プールへ格納する
    state.salvagePool = state.enemies.map(function (enemy) {
      return {
        salvageId: 'salvage_' + state.wave + '_' + (state.encounter || 1) + '_' + enemy.slot,
        fromEnemyName: enemy.name,
        fromSlot: enemy.slot,
        ego: ArkData.cloneEgo(enemy.salvageEgoId)
      };
    });

    // 生存している味方のみ戦間修復を受ける（ロスト機体は復活しない）
    const healReports = [];
    getLivingAllies(state).forEach(function (ally) {
      const healAmount = Math.ceil(ally.maxHp * CONFIG.BETWEEN_WAVE_HEAL_RATIO);
      const before = ally.hp;
      ally.hp = Math.min(ally.maxHp, ally.hp + healAmount);
      ally.shield = 0;
      ally.turnAction = null;
      healReports.push(ally.code + ' +' + (ally.hp - before));
    });

    // 通常戦後は再ドローチップのみ補給、ボス戦後は全補給アイテムを配布する
    const rewardParts = [];
    if (state.isBossEncounter) {
      Object.keys(ITEMS).forEach(function (key) {
        const reward = ITEMS[key].waveReward || 0;
        if (reward > 0) {
          state.items[key] = (state.items[key] || 0) + reward;
          rewardParts.push(ITEMS[key].shortName + '+' + reward);
        }
      });
    } else {
      state.items.reroll = (state.items.reroll || 0) + 1;
      rewardParts.push(ITEMS.reroll.shortName + '+1');
    }

    if (state.isBossEncounter && state.wave >= CONFIG.BOSS_WAVE && !state.campaignCleared) {
      state.campaignCleared = true;
      appendLog(
        state,
        'victory',
        '★ セクター' + state.wave + ' 中枢防衛線を突破！作戦目標を達成しました（自我回収・整備・エンドレス続行可能）。'
      );
    }

    const battleLabel = state.isBossEncounter ? 'セクターボス撃破！' : '通常戦クリア！';
    appendLog(
      state,
      'victory',
      battleLabel + ' バックアップ自我を ' +
        state.salvagePool.length +
        ' 件回収（応急修復: ' +
        healReports.join(', ') +
        ' / 補給: ' +
        rewardParts.join(', ') +
        '）'
    );
  }

  /**
   * ボス戦後の整備ドック（休憩フェーズ）へ遷移し、HP30%自動修復を行う
   */
  function enterRestPhase(state) {
    state.salvagePool = [];
    state.phase = 'REST';

    const healReports = [];
    getLivingAllies(state).forEach(function (ally) {
      const healAmt = Math.ceil(ally.maxHp * CONFIG.REST_AUTO_HEAL_RATIO);
      const before = ally.hp;
      ally.hp = Math.min(ally.maxHp, ally.hp + healAmt);
      ally.shield = 0;
      ally.turnAction = null;
      healReports.push(ally.code + ' +' + (ally.hp - before));
    });

    state.restSession = {
      actionsRemaining: CONFIG.REST_ACTION_LIMIT,
      usedActionIds: [],
      autoHealReports: healReports
    };

    appendLog(
      state,
      'salvage',
      '=== 整備ドック進入（HP30%自動修復: ' + (healReports.join(', ') || 'なし') + '）パーツ換装・整備メニュー2つを選択可能 ==='
    );
  }

  /**
   * プレイヤー・フェーズの全生存味方の行動を順に実行する
   * 途中で敵が全滅した場合は敵フェーズをスキップしてSALVAGEへ遷移する
   */
  function executePlayerPhase(state, rng) {
    if (state.phase !== 'PLAYER') {
      return { ok: false, error: '現在はプレイヤー・フェーズではありません。', events: [] };
    }

    const randomFn = getRng(rng);
    const events = [];
    const livingAllies = getLivingAllies(state);

    for (let i = 0; i < livingAllies.length; i += 1) {
      const ally = livingAllies[i];
      const action = ally.turnAction;
      if (!action || !action.skill) {
        continue;
      }

      const skill = action.skill;
      const bonuses = getAllyPartBonuses(ally);
      const mult = (action.powerMultiplier || 1) * (1 + bonuses.powerBonus);
      const isEnemySkill = skill.targetType === 'single_enemy' || skill.targetType === 'all_enemies';

      if (isEnemySkill) {
        let targets = [];
        let retargeted = false;

        if (skill.targetType === 'all_enemies') {
          targets = getLivingEnemies(state);
        } else {
          const livingEnemies = getLivingEnemies(state);
          if (livingEnemies.length === 0) {
            break;
          }
          let target = livingEnemies.find(function (e) {
            return e.id === action.targetId;
          });
          if (!target) {
            // 直前の味方が照準先を倒していた場合は生存している先頭の敵へ自動再照準する
            target = livingEnemies[0];
            action.targetId = target.id;
            retargeted = true;
          }
          targets = [target];
        }

        const hitDetails = [];
        const newlyDefeated = [];
        targets.forEach(function (enemy) {
          const notes = [];
          let hitDamage = 0;
          let hitBugAdd = 0;
          let hitLogicBomb = false;

          if (skill.power > 0) {
            const dmgResult = applyDamageToEnemy(enemy, skill.power * mult, skill.ignoreShield);
            hitDamage = dmgResult.totalDamage;
            notes.push(dmgResult.totalDamage + 'ダメ');
            if (dmgResult.defeatedNow) {
              newlyDefeated.push(enemy);
            }
          }
          if (skill.bugDelta > 0 && !enemy.defeated) {
            const bugAdd = Math.round((skill.bugDelta + bonuses.hackBugBonus) * mult);
            const beforeBug = enemy.bugRate;
            enemy.bugRate = Math.min(CONFIG.MAX_BUG_RATE, enemy.bugRate + bugAdd);
            hitBugAdd = enemy.bugRate - beforeBug;
            notes.push('バグ度 ' + beforeBug + '%→' + enemy.bugRate + '%');
          }
          if (skill.vulnerableTurns > 0 && !enemy.defeated) {
            enemy.vulnerableTurns = Math.max(enemy.vulnerableTurns, skill.vulnerableTurns);
            notes.push('脆弱(' + enemy.vulnerableTurns + 'T)');
          }
          if (skill.applyLogicBomb && !enemy.defeated) {
            enemy.logicBomb = true;
            hitLogicBomb = true;
            notes.push('論理爆弾付与');
          }
          if (enemy.defeated) {
            notes.push('撃破！');
          }

          hitDetails.push({
            enemyId: enemy.id,
            slot: enemy.slot,
            name: enemy.name,
            damage: hitDamage,
            bugAdd: hitBugAdd,
            appliedLogicBomb: hitLogicBomb,
            defeated: enemy.defeated,
            notes: notes
          });
        });

        const summary = hitDetails
          .map(function (d) {
            return '[' + d.slot + ']' + d.name + ' (' + d.notes.join(', ') + ')';
          })
          .join(' / ');
        const prefix = retargeted ? '[自動再照準] ' : '';
        const text = ally.code + ' の「' + skill.name + '」→ ' + prefix + summary;

        appendLog(state, skill.type === 'hack' ? 'hack' : 'player', text);
        events.push({
          type: 'ally_action',
          allyId: ally.id,
          skillName: skill.name,
          skillType: skill.type,
          isUltimate: Boolean(action.isUltimate),
          targetIds: targets.map(function (t) { return t.id; }),
          defeatedEnemyIds: hitDetails.filter(function (d) { return d.defeated; }).map(function (d) { return d.enemyId; }),
          hits: hitDetails.map(function (d) {
            return {
              enemyId: d.enemyId,
              slot: d.slot,
              damage: d.damage,
              bugAdd: d.bugAdd,
              appliedLogicBomb: d.appliedLogicBomb,
              defeated: d.defeated
            };
          }),
          text: text
        });

        // 撃破した敵ごとに乗っ取り加入抽選と改造パーツ拾得抽選を行う
        newlyDefeated.forEach(function (defeatedEnemy) {
          const recruited = tryRecruitDefeatedEnemy(state, defeatedEnemy, randomFn, { state: state });
          if (recruited) {
            events.push({
              type: 'enemy_recruited',
              enemyId: recruited.enemyId,
              allyId: recruited.allyId,
              allyCode: recruited.allyCode,
              allyName: recruited.allyName,
              text: recruited.text
            });
          }
          const dropped = tryDropEnemyPart(state, defeatedEnemy, randomFn);
          if (dropped) {
            events.push({
              type: 'part_dropped',
              enemyId: defeatedEnemy.id,
              instanceId: dropped.instanceId,
              partName: dropped.partName,
              shortName: dropped.shortName,
              text: dropped.text
            });
          }
        });
      } else {
        // 支援・防御系スキルの共通処理
        let alliesToBuff = [];
        if (skill.targetType === 'all_allies') {
          alliesToBuff = getLivingAllies(state);
        } else if (skill.targetType === 'self') {
          alliesToBuff = [ally];
        } else {
          const living = getLivingAllies(state);
          let targetAlly = null;
          if (!action.manualTarget) {
            // 先行した味方の支援でHP+シールドが変動しても、実行時点で最小の味方へ自動照準を合わせる
            targetAlly = pickLowestEffectiveHpAlly(living, skill);
          } else {
            targetAlly = living.find(function (a) {
              return a.id === action.targetId;
            }) || pickLowestEffectiveHpAlly(living, skill);
          }
          if (targetAlly) {
            action.targetId = targetAlly.id;
            alliesToBuff = [targetAlly];
          }
        }

        const buffDetails = [];
        const buffItems = [];
        alliesToBuff.forEach(function (targetAlly) {
          const notes = [];
          let healDone = 0;
          let shieldDone = 0;
          if (skill.heal > 0) {
            const healAmt = Math.round(skill.heal * mult);
            const before = targetAlly.hp;
            targetAlly.hp = Math.min(targetAlly.maxHp, targetAlly.hp + healAmt);
            healDone = targetAlly.hp - before;
            notes.push('HP+' + healDone);
          }
          if (skill.shield > 0) {
            const shieldAmt = Math.round(skill.shield * mult);
            const beforeS = targetAlly.shield;
            targetAlly.shield = Math.min(CONFIG.MAX_SHIELD, targetAlly.shield + shieldAmt);
            shieldDone = targetAlly.shield - beforeS;
            notes.push('シールド+' + shieldDone);
          }
          buffDetails.push(targetAlly.code + ' (' + notes.join(', ') + ')');
          buffItems.push({ allyId: targetAlly.id, heal: healDone, shield: shieldDone });
        });

        const text = ally.code + ' の「' + skill.name + '」→ ' + buffDetails.join(' / ');
        appendLog(state, 'support', text);
        events.push({
          type: 'ally_support',
          allyId: ally.id,
          skillName: skill.name,
          isUltimate: Boolean(action.isUltimate),
          targetIds: alliesToBuff.map(function (a) { return a.id; }),
          buffs: buffItems,
          text: text
        });
      }

      // 敵が全滅した時点で敵フェーズをスキップし、即時リザルト（自我回収）へ進む
      if (getLivingEnemies(state).length === 0) {
        enterSalvagePhase(state);
        events.push({
          type: 'phase_change',
          phase: 'SALVAGE',
          text: '敵部隊を全滅させました！敵フェーズをスキップして回収フェーズへ移行します。'
        });
        return { ok: true, nextPhase: state.phase, events: events };
      }
    }

    state.phase = 'ENEMY';
    events.push({
      type: 'phase_change',
      phase: 'ENEMY',
      text: 'プレイヤー行動完了。エネミー・フェーズへ移行します。'
    });
    return { ok: true, nextPhase: state.phase, events: events };
  }

  /**
   * ターン終了時のデバフ・シールド減衰処理
   */
  function applyEndOfTurnDecay(state) {
    state.enemies.forEach(function (enemy) {
      if (enemy.defeated) {
        return;
      }
      if (enemy.vulnerableTurns > 0) {
        enemy.vulnerableTurns -= 1;
      }
      if (enemy.bugRate > enemy.baseBugRate) {
        enemy.bugRate = Math.max(enemy.baseBugRate, enemy.bugRate - 8);
      }
      enemy.shield = Math.floor(enemy.shield * 0.5);
    });

    getLivingAllies(state).forEach(function (ally) {
      ally.shield = Math.floor(ally.shield * 0.5);
    });
  }

  /**
   * エネミー・フェーズの実行（完全ランダム標的＆バグ誤作動・空振り自滅）
   */
  function executeEnemyPhase(state, rng) {
    if (state.phase !== 'ENEMY') {
      return { ok: false, error: '現在はエネミー・フェーズではありません。', events: [] };
    }

    const randomFn = getRng(rng);
    const events = [];

    for (let i = 0; i < state.enemies.length; i += 1) {
      const enemy = state.enemies[i];
      if (enemy.defeated || enemy.hp <= 0) {
        continue;
      }
      if (getLivingAllies(state).length === 0) {
        break;
      }

      // 1. 使用する技を完全ランダムで選出
      const skill = enemy.skills[Math.floor(randomFn() * enemy.skills.length)];
      // 2. バグ誤作動判定
      const isBugged = randomFn() * 100 < enemy.bugRate;

      if (isBugged) {
        const isVoidWhiff = randomFn() < CONFIG.GLITCH_VOID_RATIO;

        if (isVoidWhiff) {
          // バグ：何もない空間を殴る（味方被害ゼロ）
          let recoilDamage = 0;
          let bombDamage = 0;
          let voidDefeatedNow = false;
          let hadLogicBomb = false;
          const triggersRecoil = skill.unstable || randomFn() < CONFIG.VOID_RECOIL_CHANCE;

          if (triggersRecoil) {
            const rawRecoil = skill.recoilPower || Math.max(8, Math.round(skill.power * 0.6));
            const dmgRes = applyDamageToEnemy(enemy, rawRecoil, true);
            recoilDamage = dmgRes.totalDamage;
            if (dmgRes.defeatedNow) {
              voidDefeatedNow = true;
            }
          }

          if (enemy.logicBomb && !enemy.defeated) {
            hadLogicBomb = true;
            enemy.logicBomb = false;
            const bombRes = applyDamageToEnemy(enemy, CONFIG.LOGIC_BOMB_DAMAGE, true);
            bombDamage = bombRes.totalDamage;
            if (bombRes.defeatedNow) {
              voidDefeatedNow = true;
            }
          }

          const parts = ['[' + enemy.slot + ']' + enemy.name + ' の「' + skill.name + '」がバグ暴走 → 何もない空間を殴った！'];
          if (recoilDamage > 0) {
            parts.push('反動自滅 ' + recoilDamage + 'ダメ');
          }
          if (bombDamage > 0) {
            parts.push('論理爆弾起爆 ' + bombDamage + 'ダメ');
          }
          if (enemy.defeated) {
            parts.push('自滅撃破！');
          }
          const text = parts.join(' / ');
          appendLog(state, 'glitch', text);

          events.push({
            type: 'enemy_glitch_void',
            enemyId: enemy.id,
            skillName: skill.name,
            recoilDamage: recoilDamage,
            bombDamage: bombDamage,
            enemyDefeated: enemy.defeated,
            text: text
          });

          if (voidDefeatedNow) {
            // 論理爆弾消費直後でも乗っ取り率+10%ボーナスを引き継ぐ
            const recruited = tryRecruitDefeatedEnemy(state, enemy, randomFn, { state: state, hadLogicBomb: hadLogicBomb });
            if (recruited) {
              events.push({
                type: 'enemy_recruited',
                enemyId: recruited.enemyId,
                allyId: recruited.allyId,
                allyCode: recruited.allyCode,
                allyName: recruited.allyName,
                text: recruited.text
              });
            }
            const dropped = tryDropEnemyPart(state, enemy, randomFn);
            if (dropped) {
              events.push({
                type: 'part_dropped',
                enemyId: enemy.id,
                instanceId: dropped.instanceId,
                partName: dropped.partName,
                shortName: dropped.shortName,
                text: dropped.text
              });
            }
          }
        } else {
          // バグ：敵陣営内への誤射・自爆
          const livingEnemies = getLivingEnemies(state);
          const misfireTarget = livingEnemies[Math.floor(randomFn() * livingEnemies.length)];
          const rawMisfire = Math.max(10, Math.round(skill.power * 0.85));
          const misfireRes = applyDamageToEnemy(misfireTarget, rawMisfire, false);

          let bombDamage = 0;
          let selfBombDefeatedNow = false;
          let hadLogicBomb = false;
          if (enemy.logicBomb && !enemy.defeated) {
            hadLogicBomb = true;
            enemy.logicBomb = false;
            const bombRes = applyDamageToEnemy(enemy, CONFIG.LOGIC_BOMB_DAMAGE, true);
            bombDamage = bombRes.totalDamage;
            selfBombDefeatedNow = bombRes.defeatedNow;
          }

          const targetLabel = misfireTarget.id === enemy.id
            ? '自身を誤爆'
            : '[' + misfireTarget.slot + ']' + misfireTarget.name + ' に誤射';
          const parts = [
            '[' + enemy.slot + ']' + enemy.name + ' の「' + skill.name + '」が認識エラー → ' +
            targetLabel + ' (' + misfireRes.totalDamage + 'ダメ)'
          ];
          if (misfireTarget.defeated) {
            parts.push('[' + misfireTarget.slot + ']撃破！');
          }
          if (bombDamage > 0) {
            parts.push('論理爆弾起爆 ' + bombDamage + 'ダメ');
            if (enemy.defeated) {
              parts.push('[' + enemy.slot + ']自爆撃破！');
            }
          }

          const text = parts.join(' / ');
          appendLog(state, 'glitch', text);

          events.push({
            type: 'enemy_glitch_misfire',
            enemyId: enemy.id,
            targetEnemyId: misfireTarget.id,
            skillName: skill.name,
            damage: misfireRes.totalDamage,
            bombDamage: bombDamage,
            targetDefeated: misfireTarget.defeated,
            text: text
          });

          if (misfireRes.defeatedNow) {
            const misfireOpts = misfireTarget.id === enemy.id
              ? { state: state, hadLogicBomb: hadLogicBomb }
              : { state: state };
            const recMisfire = tryRecruitDefeatedEnemy(state, misfireTarget, randomFn, misfireOpts);
            if (recMisfire) {
              events.push({
                type: 'enemy_recruited',
                enemyId: recMisfire.enemyId,
                allyId: recMisfire.allyId,
                allyCode: recMisfire.allyCode,
                allyName: recMisfire.allyName,
                text: recMisfire.text
              });
            }
            const droppedMisfire = tryDropEnemyPart(state, misfireTarget, randomFn);
            if (droppedMisfire) {
              events.push({
                type: 'part_dropped',
                enemyId: misfireTarget.id,
                instanceId: droppedMisfire.instanceId,
                partName: droppedMisfire.partName,
                shortName: droppedMisfire.shortName,
                text: droppedMisfire.text
              });
            }
          }
          if (selfBombDefeatedNow && misfireTarget.id !== enemy.id) {
            const recSelf = tryRecruitDefeatedEnemy(state, enemy, randomFn, { state: state, hadLogicBomb: hadLogicBomb });
            if (recSelf) {
              events.push({
                type: 'enemy_recruited',
                enemyId: recSelf.enemyId,
                allyId: recSelf.allyId,
                allyCode: recSelf.allyCode,
                allyName: recSelf.allyName,
                text: recSelf.text
              });
            }
            const droppedSelf = tryDropEnemyPart(state, enemy, randomFn);
            if (droppedSelf) {
              events.push({
                type: 'part_dropped',
                enemyId: enemy.id,
                instanceId: droppedSelf.instanceId,
                partName: droppedSelf.partName,
                shortName: droppedSelf.shortName,
                text: droppedSelf.text
              });
            }
          }
        }
      } else {
        // 正常行動：生存味方から完全にランダムで1機を狙う（1点集中が起きうる）
        const livingAllies = getLivingAllies(state);
        if (livingAllies.length === 0) {
          break;
        }
        const targetAlly = livingAllies[Math.floor(randomFn() * livingAllies.length)];

        if (skill.shield > 0) {
          enemy.shield = Math.min(CONFIG.MAX_SHIELD, enemy.shield + skill.shield);
        }

        const dmgRes = applyDamageToAlly(targetAlly, skill.power, false);
        const text =
          '[' +
          enemy.slot +
          ']' +
          enemy.name +
          ' のランダム攻撃「' +
          skill.name +
          '」→ ' +
          targetAlly.code +
          ' に ' +
          dmgRes.totalDamage +
          'ダメージ' +
          (skill.shield > 0 ? ' (敵シールド+' + skill.shield + ')' : '');
        appendLog(state, 'enemy', text);

        let lostRecord = null;
        if (dmgRes.lostNow) {
          lostRecord = permanentlyLoseAlly(state, targetAlly, enemy.name);
        }

        events.push({
          type: 'enemy_attack',
          enemyId: enemy.id,
          targetAllyId: targetAlly.id,
          skillName: skill.name,
          damage: dmgRes.totalDamage,
          allyLost: Boolean(lostRecord),
          text: text
        });
      }

      // 味方が全滅したら即座に敗北
      if (getLivingAllies(state).length === 0) {
        state.phase = 'DEFEAT';
        const defeatText = '全味方機体が破壊され、すべての自我データが永久ロストしました…。';
        appendLog(state, 'lost', defeatText);
        events.push({ type: 'phase_change', phase: 'DEFEAT', text: defeatText });
        return { ok: true, nextPhase: state.phase, events: events };
      }

      // 敵の自滅・誤射で敵全滅になった場合もソフトロックせず勝利・回収フェーズへ遷移する
      if (getLivingEnemies(state).length === 0) {
        enterSalvagePhase(state);
        events.push({
          type: 'phase_change',
          phase: 'SALVAGE',
          text: '敵の自滅により敵部隊が全滅！回収フェーズへ移行します。'
        });
        return { ok: true, nextPhase: state.phase, events: events };
      }
    }

    // 両軍生存時はターン終了処理を行い次ターンのパーツ効果とスキルドローを実行する
    applyEndOfTurnDecay(state);
    state.turn += 1;
    state.phase = 'PLAYER';
    appendLog(state, 'system', '--- ターン ' + state.turn + ' 開始 ---');
    applyTurnStartPartEffects(state);
    drawTurnSkills(state, randomFn);

    events.push({
      type: 'phase_change',
      phase: 'PLAYER',
      turn: state.turn,
      text: 'ターン ' + state.turn + ' 開始：スキルドロー完了。'
    });

    return { ok: true, nextPhase: state.phase, events: events };
  }

  /**
   * 回収した敵バックアップ自我を生存味方のデッキ（機体）に組み込む
   */
  function installSalvagedEgo(state, salvageId, allyId, replaceEgoIndex) {
    if (state.phase !== 'SALVAGE') {
      return { ok: false, error: '自我の組み込みは勝利リザルト中のみ可能です。' };
    }

    const poolIndex = state.salvagePool.findIndex(function (item) {
      return item.salvageId === salvageId;
    });
    if (poolIndex === -1) {
      return { ok: false, error: '対象の回収データが見つかりません。' };
    }

    const ally = state.allies.find(function (a) {
      return a.id === allyId;
    });
    if (!ally || ally.lost || ally.hp <= 0) {
      return { ok: false, error: '永久ロストした機体には自我を組み込めません。' };
    }

    const salvageItem = state.salvagePool[poolIndex];
    const maxSlots = ally.egoSlots || CONFIG.BASE_EGO_SLOTS;
    let replacedEgoName = null;

    if (ally.egos.length >= maxSlots) {
      if (
        typeof replaceEgoIndex !== 'number' ||
        replaceEgoIndex < 0 ||
        replaceEgoIndex >= ally.egos.length
      ) {
        return {
          ok: false,
          needReplace: true,
          error: ally.code + ' の自我スロットが満杯 (' + maxSlots + ') です。入れ替える自我を選んでください。'
        };
      }
      replacedEgoName = ally.egos[replaceEgoIndex].name;
      ally.egos[replaceEgoIndex] = salvageItem.ego;
    } else {
      ally.egos.push(salvageItem.ego);
    }

    state.salvagePool.splice(poolIndex, 1);

    const msg = replacedEgoName
      ? ally.code + ' に [' + salvageItem.ego.name + '] を組み込みました（[' + replacedEgoName + '] を上書き）。'
      : ally.code + ' に [' + salvageItem.ego.name + '] を組み込みました。';
    appendLog(state, 'salvage', msg);
    return { ok: true, message: msg, replacedEgoName: replacedEgoName };
  }

  /**
   * 不要な回収自我を破棄する
   */
  function discardSalvagedEgo(state, salvageId) {
    if (state.phase !== 'SALVAGE') {
      return { ok: false, error: '回収データの破棄は勝利リザルト中のみ可能です。' };
    }

    const poolIndex = state.salvagePool.findIndex(function (item) {
      return item.salvageId === salvageId;
    });
    if (poolIndex === -1) {
      return { ok: false, error: '対象の回収データが見つかりません。' };
    }

    const removed = state.salvagePool.splice(poolIndex, 1)[0];
    const msg = '回収データ [' + removed.ego.name + '] を破棄しました。';
    appendLog(state, 'salvage', msg);
    return { ok: true, message: msg };
  }

  /**
   * 機体に搭載された既存自我を外す（ドロー確率の圧縮・ノイズ削除・枠パーツ換装用、最低1つは残す）
   */
  function uninstallEgo(state, allyId, egoIndex) {
    if (state.phase !== 'SALVAGE' && state.phase !== 'REST') {
      return { ok: false, error: '自我の整理は勝利リザルトまたは整備ドック中のみ可能です。' };
    }

    const ally = state.allies.find(function (a) {
      return a.id === allyId;
    });
    if (!ally || ally.lost || ally.hp <= 0) {
      return { ok: false, error: '永久ロストした機体は操作できません。' };
    }
    if (ally.egos.length <= 1) {
      return { ok: false, error: '機体には最低1つの自我を残す必要があります。' };
    }
    if (typeof egoIndex !== 'number' || egoIndex < 0 || egoIndex >= ally.egos.length) {
      return { ok: false, error: '指定された自我スロットが無効です。' };
    }

    const removed = ally.egos.splice(egoIndex, 1)[0];
    const msg = ally.code + ' から [' + removed.name + '] をアンインストールしました。';
    appendLog(state, 'salvage', msg);
    return { ok: true, message: msg };
  }

  /**
   * 拾得した改造パーツを生存中の味方機体へ装着し、効果を即時反映する
   */
  function equipPart(state, instanceId, allyId, rng) {
    if (state.phase !== 'PLAYER' && state.phase !== 'SALVAGE' && state.phase !== 'REST') {
      return { ok: false, error: 'パーツの装着は戦闘中・サルベージ中・整備ドック中のみ可能です。' };
    }

    const invIdx = state.partInventory.findIndex(function (p) {
      return p.instanceId === instanceId;
    });
    if (invIdx === -1) {
      return { ok: false, error: '対象の改造パーツが見つかりません。' };
    }

    const ally = state.allies.find(function (a) {
      return a.id === allyId;
    });
    if (!ally || ally.lost || ally.hp <= 0) {
      return { ok: false, error: '永久ロストした機体にはパーツを装着できません。' };
    }
    if (!Array.isArray(ally.parts)) {
      ally.parts = [];
    }
    if (ally.parts.length >= CONFIG.MAX_PARTS_PER_ALLY) {
      return {
        ok: false,
        error: ally.code + ' の改造パーツ枠は上限 (' + CONFIG.MAX_PARTS_PER_ALLY + ') に達しています。'
      };
    }

    const part = state.partInventory[invIdx];
    const ef = part.effects || {};
    const currentSlots = ally.egoSlots || CONFIG.BASE_EGO_SLOTS;
    if ((ef.slotBonus || 0) > 0 && currentSlots >= CONFIG.MAX_EGO_SLOTS) {
      return {
        ok: false,
        error: ally.code + ' の自我スロットはすでに最大 (' + CONFIG.MAX_EGO_SLOTS + ') です。'
      };
    }

    state.partInventory.splice(invIdx, 1);
    ally.parts.push(part);

    const effectNotes = [];
    if (ef.slotBonus > 0) {
      ally.egoSlots = Math.min(CONFIG.MAX_EGO_SLOTS, currentSlots + ef.slotBonus);
      effectNotes.push('自我枠 ' + ally.egoSlots);
    }
    if (ef.maxHpBonus > 0) {
      ally.maxHp += ef.maxHpBonus;
      ally.hp += ef.maxHpBonus;
      effectNotes.push('最大HP+' + ef.maxHpBonus);
    }
    if (ef.turnStartShield > 0 && state.phase === 'PLAYER') {
      const beforeS = ally.shield;
      ally.shield = Math.min(CONFIG.MAX_SHIELD, ally.shield + ef.turnStartShield);
      effectNotes.push('シールド+' + (ally.shield - beforeS));
    }
    if (ef.drawCountBonus > 0 && state.phase === 'PLAYER' && ally.turnAction && !ally.turnAction.overclocked) {
      const existingOpts = Array.isArray(ally.turnAction.drawnOptions) ? ally.turnAction.drawnOptions : [];
      if (existingOpts.length < 3) {
        const usedSlots = new Set(existingOpts.map(function (o) { return o.slotIndex; }));
        const extraOpt = rollSlotDrawOption(state, ally, usedSlots, getRng(rng));
        existingOpts.push(extraOpt);
        ally.turnAction.drawnOptions = existingOpts;
        if (ally.turnAction.isEmptySlot && !extraOpt.isEmptySlot) {
          applyDrawnOptionToAction(state, ally, existingOpts.length - 1);
        }
        effectNotes.push('追加ドロー「' + extraOpt.skill.name + '」');
      }
    }

    if (state.phase === 'PLAYER' && (ef.maxHpBonus > 0 || ef.turnStartShield > 0)) {
      refreshAutoAllyTargets(state);
    }

    const detail = effectNotes.length > 0 ? ' (' + effectNotes.join(', ') + ')' : '';
    const msg = ally.code + ' にパーツ「' + part.name + '」を装着しました' + detail + '。';
    appendLog(state, 'part', msg);
    return { ok: true, message: msg, allyId: allyId, partId: part.id };
  }

  /**
   * ボス撃破後の整備ドック限定：装着済みパーツを機体から取り外しインベントリへ戻す
   */
  function unequipPart(state, allyId, partIndex) {
    if (state.phase !== 'REST') {
      return {
        ok: false,
        error: 'パーツの取り外し・交換はボス撃破後の整備ドック（休憩フェーズ）でのみ行えます。'
      };
    }

    const ally = state.allies.find(function (a) {
      return a.id === allyId;
    });
    if (!ally || ally.lost || ally.hp <= 0) {
      return { ok: false, error: '永久ロストした機体のパーツは操作できません。' };
    }
    if (!Array.isArray(ally.parts) || partIndex < 0 || partIndex >= ally.parts.length) {
      return { ok: false, error: '指定されたパーツスロットが無効です。' };
    }

    const part = ally.parts[partIndex];
    const ef = part.effects || {};
    if ((ef.slotBonus || 0) > 0) {
      const nextSlots = Math.max(CONFIG.BASE_EGO_SLOTS, (ally.egoSlots || CONFIG.BASE_EGO_SLOTS) - ef.slotBonus);
      if (ally.egos.length > nextSlots) {
        return {
          ok: false,
          needUninstallEgo: true,
          error: ally.code + ' の搭載自我 (' + ally.egos.length + ') が取り外し後の枠 (' + nextSlots + ') を超えています。先に余剰な自我を外してください。'
        };
      }
      ally.egoSlots = nextSlots;
    }

    if ((ef.maxHpBonus || 0) > 0) {
      ally.maxHp = Math.max(20, ally.maxHp - ef.maxHpBonus);
      ally.hp = Math.max(1, Math.min(ally.hp, ally.maxHp));
    }

    ally.parts.splice(partIndex, 1);
    state.partInventory.push(part);

    const msg = ally.code + ' からパーツ「' + part.name + '」を取り外しました（所持品へ返却）。';
    appendLog(state, 'part', msg);
    return { ok: true, message: msg, allyId: allyId, partId: part.id };
  }

  /**
   * 整備ドックでの選択式メニューを実行する（1回の休憩で2種類まで選択可）
   */
  function performRestAction(state, actionId, options, rng) {
    if (state.phase !== 'REST' || !state.restSession) {
      return { ok: false, error: '整備アクションは整備ドック（休憩フェーズ）中のみ実行できます。' };
    }
    if (state.restSession.actionsRemaining <= 0) {
      return { ok: false, error: 'この整備ドックでの選択回数（2回）を使い切っています。' };
    }
    const actionDef = ArkData.REST_ACTIONS && ArkData.REST_ACTIONS[actionId];
    if (!actionDef) {
      return { ok: false, error: '未知の整備アクションです。' };
    }
    if (state.restSession.usedActionIds.indexOf(actionId) !== -1) {
      return { ok: false, error: '「' + actionDef.name + '」はすでにこのドックで実施済みです。' };
    }

    const randomFn = getRng(rng);
    const opts = options || {};
    let msg = '';

    if (actionId === 'full_repair') {
      const healed = [];
      getLivingAllies(state).forEach(function (ally) {
        const diff = Math.max(0, ally.maxHp - ally.hp);
        ally.hp = ally.maxHp;
        healed.push(ally.code + ' +' + diff);
      });
      msg = '【整備: ' + actionDef.name + '】生存全機をHP100%へ完全修復しました（' + healed.join(', ') + '）。';
    } else if (actionId === 'supply_drop') {
      Object.keys(ITEMS).forEach(function (itemKey) {
        state.items[itemKey] = (state.items[itemKey] || 0) + 1;
      });
      msg = '【整備: ' + actionDef.name + '】全4種アイテムを各+1補充しました。';
    } else if (actionId === 'forge_part') {
      const allPartKeys = Object.keys(ArkData.PARTS);
      const ownedIds = new Set(state.partInventory.map(function (p) { return p.id; }));
      const unowned = allPartKeys.filter(function (k) { return !ownedIds.has(k); });
      const pool = unowned.length > 0 ? unowned : allPartKeys;
      const pickedId = pool[Math.floor(randomFn() * pool.length)];
      state.partSeq += 1;
      const forged = ArkData.clonePart(pickedId);
      forged.instanceId = 'part_' + state.partSeq;
      forged.fromEnemyName = '整備ドック精製';
      state.partInventory.push(forged);
      msg = '【整備: ' + actionDef.name + '】改造パーツ「' + forged.name + '」(' + forged.shortName + ') を精製しました！';
    } else if (actionId === 'reinforce_frame') {
      const living = getLivingAllies(state);
      const target = opts.allyId
        ? living.find(function (a) { return a.id === opts.allyId; })
        : living[0];
      if (!target) {
        return { ok: false, error: '補強対象の味方機体が見つかりません。' };
      }
      const bonus = CONFIG.REST_REINFORCE_MAX_HP_BONUS;
      target.maxHp += bonus;
      target.hp += bonus;
      msg = '【整備: ' + actionDef.name + '】' + target.code + ' の最大HP/現在HP +' + bonus + '（' + target.hp + '/' + target.maxHp + '）！';
    }

    state.restSession.usedActionIds.push(actionId);
    state.restSession.actionsRemaining -= 1;
    appendLog(state, 'part', msg);
    return {
      ok: true,
      actionId: actionId,
      actionsRemaining: state.restSession.actionsRemaining,
      message: msg
    };
  }

  /**
   * 不要な改造パーツを破棄する
   */
  function discardPart(state, instanceId) {
    if (state.phase !== 'PLAYER' && state.phase !== 'SALVAGE' && state.phase !== 'REST') {
      return { ok: false, error: 'パーツの破棄は戦闘中・サルベージ中・整備ドック中のみ可能です。' };
    }
    const invIdx = state.partInventory.findIndex(function (p) {
      return p.instanceId === instanceId;
    });
    if (invIdx === -1) {
      return { ok: false, error: '対象の改造パーツが見つかりません。' };
    }
    const removed = state.partInventory.splice(invIdx, 1)[0];
    const msg = '改造パーツ「' + removed.name + '」を破棄しました。';
    appendLog(state, 'part', msg);
    return { ok: true, message: msg };
  }

  /**
   * セクター4制覇後にゲームクリア画面へ移行する
   */
  function completeVictory(state) {
    if (!state.campaignCleared) {
      return { ok: false, error: 'まだ全セクターを制覇していません。' };
    }
    state.salvagePool = [];
    state.restSession = null;
    state.phase = 'VICTORY';
    return { ok: true, phase: 'VICTORY' };
  }

  /**
   * 次の戦闘または次のセクターへ進む
   * - SALVAGE (通常戦後): 同セクター内の次戦闘へ（予兆確率に応じてボス戦発生）
   * - SALVAGE (ボス戦後): 整備ドック (REST) へ進入
   * - REST / VICTORY: 次セクターの1戦目へ進入
   */
  function proceedToNextWave(state, rng) {
    if (state.phase !== 'SALVAGE' && state.phase !== 'REST' && state.phase !== 'VICTORY') {
      return { ok: false, error: '現在は次のエリアへ進めません。' };
    }
    if (getLivingAllies(state).length === 0) {
      state.phase = 'DEFEAT';
      return { ok: false, error: '生存している味方機体がいません。' };
    }

    const randomFn = getRng(rng);

    if (state.phase === 'SALVAGE' && state.isBossEncounter) {
      enterRestPhase(state);
      return { ok: true, wave: state.wave, phase: state.phase, enteredRest: true };
    }

    if (state.phase === 'SALVAGE' && !state.isBossEncounter) {
      const bossChance = getNextBossEncounterChance(state);
      const isBoss = bossChance >= 1 ? true : randomFn() < bossChance;
      state.salvagePool = [];
      state.encounter = (state.encounter || 1) + 1;
      state.isBossEncounter = isBoss;
      state.turn = 1;

      const waveInfo = ArkData.createWaveEnemies(state.wave, randomFn, {
        encounter: state.encounter,
        isBossEncounter: isBoss
      });
      state.waveTitle = waveInfo.title;
      state.waveTheme = waveInfo.theme;
      state.waveBgPath = waveInfo.bgPath;
      state.enemies = waveInfo.enemies;
      state.phase = 'PLAYER';

      appendLog(
        state,
        'system',
        '=== ' + state.waveTitle + ' [' + state.wave + '-' + state.encounter + (isBoss ? ' ⚠BOSS戦' : ' 通常戦') + '] 進入 ==='
      );
      applyTurnStartPartEffects(state);
      drawTurnSkills(state, randomFn);
      return {
        ok: true,
        wave: state.wave,
        encounter: state.encounter,
        isBossEncounter: isBoss,
        phase: state.phase
      };
    }

    // REST または VICTORY からの次セクター1戦目進入
    state.salvagePool = [];
    state.restSession = null;
    state.wave += 1;
    state.encounter = 1;
    state.isBossEncounter = false;
    state.turn = 1;
    state.endlessMode = state.wave > CONFIG.BOSS_WAVE;

    const waveInfo = ArkData.createWaveEnemies(state.wave, randomFn, {
      encounter: 1,
      isBossEncounter: false
    });
    state.waveTitle = waveInfo.title;
    state.waveTheme = waveInfo.theme;
    state.waveBgPath = waveInfo.bgPath;
    state.enemies = waveInfo.enemies;
    state.phase = 'PLAYER';

    appendLog(state, 'system', '=== ' + state.waveTitle + ' [1戦目] に進入 ===');
    applyTurnStartPartEffects(state);
    drawTurnSkills(state, randomFn);
    return {
      ok: true,
      wave: state.wave,
      encounter: state.encounter,
      isBossEncounter: false,
      phase: state.phase
    };
  }

  /**
   * 整備ドック（休憩フェーズ）を完了して次セクターへ出撃する
   */
  function leaveRestPhase(state, rng) {
    if (state.phase !== 'REST') {
      return { ok: false, error: '現在は整備ドック（休憩フェーズ）ではありません。' };
    }
    return proceedToNextWave(state, rng);
  }

  return {
    createGameState: createGameState,
    rerollStarterDraft: rerollStarterDraft,
    confirmStarterDraft: confirmStarterDraft,
    drawTurnSkills: drawTurnSkills,
    selectAllyDrawnOption: selectAllyDrawnOption,
    setAllyTarget: setAllyTarget,
    useItem: useItem,
    getEmergencyOverclockCost: getEmergencyOverclockCost,
    useEmergencyOverclock: useEmergencyOverclock,
    executePlayerPhase: executePlayerPhase,
    executeEnemyPhase: executeEnemyPhase,
    installSalvagedEgo: installSalvagedEgo,
    discardSalvagedEgo: discardSalvagedEgo,
    uninstallEgo: uninstallEgo,
    equipPart: equipPart,
    unequipPart: unequipPart,
    discardPart: discardPart,
    performRestAction: performRestAction,
    leaveRestPhase: leaveRestPhase,
    getAllyPartBonuses: getAllyPartBonuses,
    pickLowestEffectiveHpAlly: pickLowestEffectiveHpAlly,
    refreshAutoAllyTargets: refreshAutoAllyTargets,
    getNextBossEncounterChance: getNextBossEncounterChance,
    completeVictory: completeVictory,
    proceedToNextWave: proceedToNextWave,
    getEnemyRecruitChance: getEnemyRecruitChance,
    getDisplayOrderedAllies: getDisplayOrderedAllies,
    getLivingAllies: getLivingAllies,
    getLivingEnemies: getLivingEnemies
  };
}));
