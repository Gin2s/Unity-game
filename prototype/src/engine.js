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
        baseEgoSlots: CONFIG.BASE_EGO_SLOTS,
        gen: 1,
        genLabel: '初期機',
        framePowerBonus: 0,
        frameTrait: null,
        isBossUnit: false,
        isStarter: true,
        jammedTurns: 0,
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
      bossRecruitSeq: 0,
      offerSeq: 0,
      recruitOffers: [],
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
    const drawRng = getRng(rng);
    applyTurnStartPartEffects(state);
    drawTurnSkills(state, drawRng);
    rollEnemyIntents(state, drawRng);

    return { ok: true, phase: state.phase, egos: starterAlly.egos };
  }

  /**
   * 味方機体に装着されている改造パーツ＋世代出力＋ボス固有特性の補正値を合算する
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
      turnStartShield: 0,
      noiseShieldBonus: 0,
      noisePowerBonus: 0,
      glitchSquadHeal: 0,
      vulnerableExtraBonus: 0,
      shieldedPowerBonus: 0
    };
    if (!ally) {
      return res;
    }

    // 後半世代・ボス素体そのものの基礎出力補正を反映する
    if (typeof ally.framePowerBonus === 'number' && Number.isFinite(ally.framePowerBonus)) {
      res.powerBonus += ally.framePowerBonus;
    }

    function applyEffects(ef, includeSlotAndHp) {
      if (!ef) {
        return;
      }
      if (includeSlotAndHp) {
        res.slotBonus += ef.slotBonus || 0;
        res.maxHpBonus += ef.maxHpBonus || 0;
      }
      res.drawCountBonus += ef.drawCountBonus || 0;
      res.ultimateChanceBonus += ef.ultimateChanceBonus || 0;
      res.powerBonus += ef.powerBonus || 0;
      res.emergencyCostDiscount += ef.emergencyCostDiscount || 0;
      res.recruitChanceBonus += ef.recruitChanceBonus || 0;
      res.hackBugBonus += ef.hackBugBonus || 0;
      res.turnStartShield += ef.turnStartShield || 0;
      res.noiseShieldBonus += ef.noiseShieldBonus || 0;
      res.noisePowerBonus += ef.noisePowerBonus || 0;
      res.glitchSquadHeal += ef.glitchSquadHeal || 0;
      res.vulnerableExtraBonus += ef.vulnerableExtraBonus || 0;
      res.shieldedPowerBonus += ef.shieldedPowerBonus || 0;
    }

    // ボス鹵獲機に備わる固有フレーム特性を合算する
    if (ally.frameTrait && ally.frameTrait.effects) {
      applyEffects(ally.frameTrait.effects, false);
    }

    if (Array.isArray(ally.parts)) {
      ally.parts.forEach(function (part) {
        applyEffects(part && part.effects, true);
      });
    }
    return res;
  }

  /**
   * 生存味方全体が持つバグ共鳴ハーベスタ等の敵誤作動時全体回復ボーナスを合算する
   */
  function getSquadGlitchHealBonus(state) {
    return getLivingAllies(state).reduce(function (sum, ally) {
      return sum + getAllyPartBonuses(ally).glitchSquadHeal;
    }, 0);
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
    action.isJammed = Boolean(chosen.isJammed);
    action.targetId = nextTargetId;
  }

  /**
   * 指定した1機体について、分母（egoSlots）から今ターンのスキルをドローする
   * ターン開始時と戦闘中即参戦（acceptRecruitOffer）の双方から使用する
   */
  function drawSingleAllySkill(state, ally, randomFn) {
    if (!ally || ally.lost || ally.hp <= 0 || ally.egos.length === 0) {
      if (ally) {
        ally.turnAction = null;
      }
      return;
    }

    const bonuses = getAllyPartBonuses(ally);
    const drawCount = Math.min(3, 1 + bonuses.drawCountBonus);
    const usedSlotIndices = new Set();
    const drawnOptions = [];

    for (let d = 0; d < drawCount; d += 1) {
      drawnOptions.push(rollSlotDrawOption(state, ally, usedSlotIndices, randomFn));
    }

    // 敵から通信ジャミングを受けた次のターンは先頭ドロー枠1つを汚染技へ差し替える
    let wasJammedThisTurn = false;
    if ((ally.jammedTurns || 0) > 0 && drawnOptions.length > 0 && ArkData.JAMMED_SLOT_SKILL) {
      drawnOptions[0] = {
        slotIndex: drawnOptions[0].slotIndex,
        egoIndex: -1,
        egoId: 'jammed_slot',
        egoName: '通信妨害',
        skill: Object.assign({}, ArkData.JAMMED_SLOT_SKILL),
        isUltimate: false,
        isEmptySlot: false,
        isJammed: true
      };
      ally.jammedTurns = Math.max(0, ally.jammedTurns - 1);
      wasJammedThisTurn = true;
    }

    // 複数枚引いた場合は空き枠やジャミング汚染以外の有効な技があればそちらを初期選択にする
    let defaultOptIdx = drawnOptions.findIndex(function (opt) {
      return !opt.isEmptySlot && !opt.isJammed;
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
      isJammed: Boolean(chosen.isJammed),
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
        ally.code + ' ' + ally.name + ' が ' + drawnOptions.length + '回ドロー [' + optSummary + '] → 「' + skill.name + '」待機' +
        (wasJammedThisTurn ? '（枠1がジャミング汚染）' : '')
      );
    } else if (chosen.isJammed) {
      appendLog(
        state,
        'draw',
        ally.code + ' ' + ally.name + ' のスロットが【ジャミング汚染】→ 「' + skill.name + '」を強制ドロー'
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
  }

  /**
   * 生存中の全味方機体について、分母（egoSlots、初期3）からランダムドローする
   * 2回ドローパーツ・ボス特性装着時は複数候補を引いてデフォルト選択する
   */
  function drawTurnSkills(state, rng) {
    const randomFn = getRng(rng);
    state.allies.forEach(function (ally) {
      drawSingleAllySkill(state, ally, randomFn);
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

    const randomFn = getRng(rng);
    const opts = options || {};

    if (itemId === 'sync_anchor') {
      const actorAlly = allyId ? state.allies.find(function (a) { return a.id === allyId; }) : null;
      const livingEnemies = getLivingEnemies(state);
      if (livingEnemies.length === 0) {
        return { ok: false, error: '同期アンカーを撃ち込める生存敵がいません。' };
      }

      let targetEnemy = null;
      if (opts.enemyId) {
        targetEnemy = livingEnemies.find(function (e) { return e.id === opts.enemyId; });
        if (!targetEnemy) {
          return { ok: false, error: '指定された敵が見つからないか撃破済みです。' };
        }
        if (targetEnemy.syncAnchored) {
          return { ok: false, error: '[' + targetEnemy.slot + ']' + targetEnemy.name + ' にはすでに同期アンカーが打ち込まれています。' };
        }
      } else {
        const aimedEnemyId = actorAlly && actorAlly.turnAction ? actorAlly.turnAction.targetId : null;
        const aimedEnemy = aimedEnemyId
          ? livingEnemies.find(function (e) { return e.id === aimedEnemyId && !e.syncAnchored; })
          : null;
        const unanchoredBoss = livingEnemies.find(function (e) { return e.isBoss && !e.syncAnchored; });
        const firstUnanchored = livingEnemies.find(function (e) { return !e.syncAnchored; });
        targetEnemy = aimedEnemy || unanchoredBoss || firstUnanchored || null;
        if (!targetEnemy) {
          return { ok: false, error: 'すべての生存敵にすでに同期アンカーが打ち込まれています。' };
        }
      }

      const beforePct = Math.round(getEnemyRecruitChance(targetEnemy, { state: state }) * 100);
      targetEnemy.syncAnchored = true;
      const afterPct = Math.round(getEnemyRecruitChance(targetEnemy, { state: state }) * 100);
      state.items[itemId] -= 1;

      const msg =
        '【' + ITEMS.sync_anchor.name + '】[' + targetEnemy.slot + ']' + targetEnemy.name +
        ' へ同期ピンを打ち込みました！（乗っ取り率 ' + beforePct + '% → ' + afterPct + '%）';
      appendLog(state, 'recruit', msg);
      return {
        ok: true,
        itemId: itemId,
        enemyId: targetEnemy.id,
        beforePct: beforePct,
        afterPct: afterPct,
        message: msg
      };
    }

    const ally = state.allies.find(function (a) {
      return a.id === allyId;
    });
    if (!ally || ally.lost || ally.hp <= 0) {
      return { ok: false, error: '対象機体は永久ロスト済みのためアイテムを使用できません。' };
    }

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
      ally.turnAction.isJammed = false;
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
          isEmptySlot: false,
          isJammed: false
        };
      }

      ally.turnAction.egoIndex = nextIndex;
      ally.turnAction.egoId = nextEgo.id;
      ally.turnAction.egoName = nextEgo.name;
      ally.turnAction.skill = nextSkill;
      ally.turnAction.isUltimate = isUltimate;
      ally.turnAction.isEmptySlot = false;
      ally.turnAction.isJammed = false;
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
    ally.turnAction.isJammed = false;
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
   * 敵へダメージを適用する（シールド吸収と脆弱倍率・弱点解析パーツ補正を共通処理）
   */
  function applyDamageToEnemy(enemy, rawDamage, ignoreShield, extraVulnBonus) {
    if (enemy.defeated || enemy.hp <= 0 || rawDamage <= 0) {
      return { hpDamage: 0, shieldDamage: 0, totalDamage: 0, defeatedNow: false };
    }

    const vulnMult = CONFIG.VULNERABLE_MULTIPLIER + (extraVulnBonus || 0);
    const scaled = enemy.vulnerableTurns > 0
      ? Math.round(rawDamage * vulnMult)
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
   * ラン開始直後の初回同期保証が有効な戦闘かどうかを判定する
   */
  function isFirstRecruitGuaranteeActive(state) {
    if (!state) {
      return false;
    }
    const limit = CONFIG.FIRST_RECRUIT_GUARANTEE_UNTIL_ENCOUNTER || 0;
    return limit > 0 &&
      state.wave === 1 &&
      (state.encounter || 1) <= limit &&
      !state.endlessMode &&
      (state.offerSeq || 0) === 0;
  }

  /**
   * ハッキング連動・乗っ取り同期（Sync Hijack）：
   * 敵のバグ度上昇・論理爆弾・アンテナパーツ・ボス倍率・同期アンカーから加入率を算出する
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
    const baseRaw =
      CONFIG.ENEMY_RECRUIT_BASE_CHANCE +
      (enemy.bugRate || 0) * CONFIG.ENEMY_RECRUIT_BUG_FACTOR +
      (hasLogicBomb ? CONFIG.ENEMY_RECRUIT_LOGIC_BOMB_BONUS : 0) +
      partBonus;
    const anchorBonus = enemy.syncAnchored ? (CONFIG.SYNC_ANCHOR_RECRUIT_BONUS || 0.15) : 0;

    if (
      opts.state &&
      !enemy.isBoss &&
      isFirstRecruitGuaranteeActive(opts.state) &&
      getLivingEnemies(opts.state).every(function (e) { return e.id === enemy.id; })
    ) {
      return 1;
    }

    if (enemy.isBoss) {
      const bossMult = typeof CONFIG.BOSS_RECRUIT_RATE_MULTIPLIER === 'number'
        ? CONFIG.BOSS_RECRUIT_RATE_MULTIPLIER
        : 0.35;
      const bossCap = typeof CONFIG.BOSS_RECRUIT_MAX_CHANCE === 'number'
        ? CONFIG.BOSS_RECRUIT_MAX_CHANCE
        : 0.30;
      const bossChance = baseRaw * bossMult + anchorBonus;
      return Math.min(bossCap, Number(bossChance.toFixed(4)));
    }

    const normalMax = enemy.syncAnchored
      ? Math.min(0.85, CONFIG.ENEMY_RECRUIT_MAX_CHANCE + anchorBonus)
      : CONFIG.ENEMY_RECRUIT_MAX_CHANCE;
    return Math.min(normalMax, Number((baseRaw + anchorBonus).toFixed(4)));
  }

  /**
   * 敵撃破時の乗っ取り同期抽選（満員でも確保候補に積み、即参戦／入替／解体を選べる）
   * ただし味方全滅時は加入させないため生成しない
   */
  function tryRecruitDefeatedEnemy(state, enemy, randomFn, options) {
    if (!enemy || !enemy.defeated) {
      return null;
    }
    if (getLivingAllies(state).length === 0) {
      return null;
    }
    if (!Array.isArray(state.recruitOffers)) {
      state.recruitOffers = [];
    }
    if (state.recruitOffers.some(function (o) { return o.enemyId === enemy.id; })) {
      return null;
    }

    const recruitOpts = Object.assign({ state: state }, options || {});
    const chance = getEnemyRecruitChance(enemy, recruitOpts);
    if (randomFn() >= chance) {
      return null;
    }

    const spec = ArkData.getRecruitSpecForEnemy(enemy, state.wave);
    state.offerSeq = (state.offerSeq || 0) + 1;
    const offer = {
      offerId: 'offer_' + state.offerSeq,
      enemyId: enemy.id,
      templateId: enemy.templateId || null,
      slot: enemy.slot,
      name: enemy.name,
      iconPath: enemy.iconPath || '',
      isBoss: Boolean(enemy.isBoss),
      gen: spec.gen,
      genLabel: spec.genLabel,
      maxHp: spec.maxHp,
      hp: spec.hp,
      initShield: spec.initShield,
      powerBonus: spec.powerBonus,
      egoSlots: spec.egoSlots,
      frameTrait: spec.frameTrait,
      salvageEgoId: enemy.salvageEgoId,
      chance: chance,
      capturedWave: state.wave
    };

    state.recruitOffers.push(offer);
    const chancePct = Math.round(chance * 100);
    const powerPct = Math.round(offer.powerBonus * 100);
    const header = offer.isBoss ? '【★BOSS同期確保！】' : '【同期確保！】';
    const specSummary =
      offer.genLabel +
      ' / HP ' + offer.hp + '/' + offer.maxHp +
      ' / 盾+' + offer.initShield +
      ' / 枠' + offer.egoSlots +
      (powerPct > 0 ? ' / 出力+' + powerPct + '%' : '') +
      (offer.frameTrait ? ' / 特性:' + offer.frameTrait.name : '');
    const text =
      header +
      '撃破した [' + enemy.slot + ']' + enemy.name +
      ' を同期確保（確率 ' + chancePct + '% / ' + specSummary + '）！参戦・入替・解体を選択できます。';
    appendLog(state, 'recruit', text);

    return {
      offerId: offer.offerId,
      enemyId: enemy.id,
      name: enemy.name,
      isBoss: offer.isBoss,
      genLabel: offer.genLabel,
      chance: chance,
      offer: offer,
      text: text
    };
  }

  /**
   * 同期確保した敵機体を味方として参戦させる（空き枠は即参戦、満員時は既存機体と入替＋装着パーツ自動回収）
   * プレイヤー・フェーズ中は即座にスキルドローも行い、同ターンから行動可能にする
   */
  function acceptRecruitOffer(state, offerId, options, rng) {
    if (state.phase !== 'PLAYER' && state.phase !== 'SALVAGE') {
      return { ok: false, error: '同期確保機体の参戦処理はプレイヤー・フェーズまたはリザルト中のみ行えます。' };
    }
    if (!Array.isArray(state.recruitOffers)) {
      state.recruitOffers = [];
    }

    const offerIdx = state.recruitOffers.findIndex(function (o) {
      return o.offerId === offerId;
    });
    if (offerIdx === -1) {
      return { ok: false, error: '対象の同期確保データが見つかりません。' };
    }

    const opts = options || {};
    const randomFn = getRng(rng);
    const offer = state.recruitOffers[offerIdx];
    const livingAllies = getLivingAllies(state);
    const isFull = livingAllies.length >= CONFIG.MAX_ALLIES;

    let replaceIndex = -1;
    let replacedSummary = null;
    let returnedParts = [];

    if (isFull) {
      const replaceAllyId = opts.replaceAllyId;
      replaceIndex = state.allies.findIndex(function (a) {
        return a.id === replaceAllyId && !a.lost && a.hp > 0;
      });
      if (replaceIndex === -1) {
        return {
          ok: false,
          needReplaceAlly: true,
          error: '味方部隊が満員 (' + CONFIG.MAX_ALLIES + '機) です。入れ替える生存機体を選択してください。'
        };
      }
    }

    let code;
    let newAllyId;
    if (offer.isBoss) {
      state.bossRecruitSeq = (state.bossRecruitSeq || 0) + 1;
      code = 'BOSS-' + String(state.bossRecruitSeq).padStart(2, '0');
      newAllyId = 'ally_boss_' + state.bossRecruitSeq;
    } else {
      state.recruitSeq += 1;
      code = 'SUB-' + String(state.recruitSeq).padStart(2, '0');
      newAllyId = 'ally_rec_' + state.recruitSeq;
    }

    const roleLabel = offer.isBoss
      ? '★鹵獲BOSS機 / ' + offer.genLabel
      : '鹵獲機 (' + offer.genLabel + ')';

    const newAlly = {
      id: newAllyId,
      code: code,
      name: offer.name,
      roleLabel: roleLabel,
      maxHp: offer.maxHp,
      hp: offer.hp,
      shield: offer.initShield,
      iconPath: offer.iconPath || '',
      flipIcon: true,
      lost: false,
      recruited: true,
      baseEgoSlots: offer.egoSlots,
      egoSlots: offer.egoSlots,
      gen: offer.gen,
      genLabel: offer.genLabel,
      framePowerBonus: offer.powerBonus || 0,
      frameTrait: offer.frameTrait ? Object.assign({}, offer.frameTrait, {
        effects: Object.assign({}, offer.frameTrait.effects)
      }) : null,
      isBossUnit: Boolean(offer.isBoss),
      isStarter: false,
      jammedTurns: 0,
      parts: [],
      egos: [ArkData.cloneEgo(offer.salvageEgoId)],
      turnAction: null
    };

    if (isFull) {
      const oldAlly = state.allies[replaceIndex];
      returnedParts = (oldAlly.parts || []).map(function (p) { return p; });
      returnedParts.forEach(function (part) {
        state.partInventory.push(part);
      });
      replacedSummary = {
        id: oldAlly.id,
        code: oldAlly.code,
        name: oldAlly.name,
        returnedPartsCount: returnedParts.length
      };
      state.allies[replaceIndex] = newAlly;

      // 他の生存味方の支援ターゲットが退役機体を指していた場合は新機体へ引き継ぐ
      state.allies.forEach(function (other) {
        if (other.id !== newAlly.id && other.turnAction && other.turnAction.targetId === oldAlly.id) {
          other.turnAction.targetId = newAlly.id;
        }
      });
    } else {
      state.allies.push(newAlly);
    }

    state.recruitOffers.splice(offerIdx, 1);

    let drewImmediately = false;
    if (state.phase === 'PLAYER') {
      drawSingleAllySkill(state, newAlly, randomFn);
      refreshAutoAllyTargets(state);
      drewImmediately = true;
    }

    const partsNote = returnedParts.length > 0
      ? '（装着パーツ ' + returnedParts.length + '個を自動回収）'
      : '';
    const msg = replacedSummary
      ? '【乗り換え参戦！】' + replacedSummary.code + ' ' + replacedSummary.name + ' と交代し、' +
        newAlly.code + ' ' + newAlly.name + ' (' + newAlly.genLabel + ') が戦線へ投入されました' + partsNote + '！'
      : '【即戦力加入！】' + newAlly.code + ' ' + newAlly.name + ' (' + newAlly.genLabel +
        ' / HP ' + newAlly.hp + '/' + newAlly.maxHp + ' / 枠' + newAlly.egoSlots + ') が味方として参戦！';
    appendLog(state, 'recruit', msg);

    return {
      ok: true,
      ally: newAlly,
      replacedAlly: replacedSummary,
      returnedParts: returnedParts,
      drewImmediately: drewImmediately,
      message: msg
    };
  }

  /**
   * 同期確保した敵機体を見送り解体し、生存全機修復＋アイテム補給に変換する（案A）
   */
  function dismantleRecruitOffer(state, offerId) {
    if (state.phase !== 'PLAYER' && state.phase !== 'SALVAGE') {
      return { ok: false, error: '機体の解体処理はプレイヤー・フェーズまたはリザルト中のみ行えます。' };
    }
    if (!Array.isArray(state.recruitOffers)) {
      state.recruitOffers = [];
    }

    const offerIdx = state.recruitOffers.findIndex(function (o) {
      return o.offerId === offerId;
    });
    if (offerIdx === -1) {
      return { ok: false, error: '対象の同期確保データが見つかりません。' };
    }

    const offer = state.recruitOffers.splice(offerIdx, 1)[0];
    const healRatio = offer.isBoss
      ? (CONFIG.DISMANTLE_BOSS_HEAL_RATIO || 0.25)
      : (CONFIG.DISMANTLE_HEAL_RATIO || 0.12);

    const healedReports = [];
    getLivingAllies(state).forEach(function (ally) {
      const healAmt = Math.ceil(ally.maxHp * healRatio);
      const before = ally.hp;
      ally.hp = Math.min(ally.maxHp, ally.hp + healAmt);
      healedReports.push(ally.code + ' +' + (ally.hp - before));
    });

    const highGenThreshold = CONFIG.DISMANTLE_HIGH_GEN_THRESHOLD || 3;
    const rewardItemId = (offer.isBoss || offer.gen >= highGenThreshold) ? 'overclock' : 'reroll';
    state.items[rewardItemId] = (state.items[rewardItemId] || 0) + 1;
    const rewardItemName = ITEMS[rewardItemId] ? ITEMS[rewardItemId].name : rewardItemId;

    if (state.phase === 'PLAYER') {
      refreshAutoAllyTargets(state);
    }

    const msg =
      '【機体解体】確保していた ' + offer.name + ' (' + offer.genLabel + ') を資源解体 → 全機修復 (' +
      healedReports.join(', ') + ') ＋ ' + rewardItemName + '+1！';
    appendLog(state, 'salvage', msg);

    return {
      ok: true,
      healedReports: healedReports,
      rewardItemId: rewardItemId,
      rewardItemName: rewardItemName,
      message: msg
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
    state.recruitOffers = [];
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
   * コマンド選択中の生存味方の行動順を上下に入れ替える（残骸の位置は動かさない）
   */
  function moveAllyActionOrder(state, allyId, delta) {
    if (!state || state.phase !== 'PLAYER') {
      return { ok: false, error: '行動順の変更はコマンド選択中のみ行えます。' };
    }
    const step = delta < 0 ? -1 : (delta > 0 ? 1 : 0);
    if (step === 0) {
      return { ok: false, error: '移動方向が無効です。' };
    }

    const livingAllies = getLivingAllies(state);
    const pos = livingAllies.findIndex(function (a) {
      return a.id === allyId;
    });
    if (pos === -1) {
      return { ok: false, error: '対象機体が見つからないか、永久ロスト済みです。' };
    }

    const targetPos = pos + step;
    if (targetPos < 0 || targetPos >= livingAllies.length) {
      return { ok: false, error: 'これ以上移動できません。' };
    }

    const allyA = livingAllies[pos];
    const allyB = livingAllies[targetPos];
    const idxA = state.allies.indexOf(allyA);
    const idxB = state.allies.indexOf(allyB);
    state.allies[idxA] = allyB;
    state.allies[idxB] = allyA;

    const order = getLivingAllies(state).map(function (a) {
      return a.code;
    });
    const orderLabel = order
      .map(function (code, i) {
        return '#' + (i + 1) + ' ' + code;
      })
      .join(' → ');
    appendLog(state, 'system', '【行動順変更】' + orderLabel);

    return { ok: true, order: order };
  }

  /**
   * プレイヤー・フェーズの全生存味方の行動を順に実行する
   * 途中で敵が全滅した場合は敵フェーズをスキップしてSALVAGEへ遷移する
   */
  function executePlayerPhase(state, rng, internalOpts) {
    if (state.phase !== 'PLAYER') {
      return { ok: false, error: '現在はプレイヤー・フェーズではありません。', events: [] };
    }

    const isPreview = Boolean(internalOpts && internalOpts.preview);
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
      const shieldSurge = (ally.shield || 0) >= 10 ? bonuses.shieldedPowerBonus : 0;
      const mult = (action.powerMultiplier || 1) * (1 + bonuses.powerBonus + shieldSurge);
      const isNoiseAction = Boolean(skill.isNoise || action.isEmptySlot || action.isJammed);
      let noiseShieldGained = 0;
      if (isNoiseAction && bonuses.noiseShieldBonus > 0) {
        const beforeNoiseShd = ally.shield || 0;
        ally.shield = Math.min(CONFIG.MAX_SHIELD, beforeNoiseShd + bonuses.noiseShieldBonus);
        noiseShieldGained = ally.shield - beforeNoiseShd;
      }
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
            const rawBasePower = skill.power + (isNoiseAction ? bonuses.noisePowerBonus : 0);
            const dmgResult = applyDamageToEnemy(enemy, rawBasePower * mult, skill.ignoreShield, bonuses.vulnerableExtraBonus);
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

        // 高リスク自我の反動自傷はHP1で踏みとどまる非致死コストとして処理する
        let actualRecoil = 0;
        if (skill.selfRecoil > 0 && !ally.lost && ally.hp > 1) {
          actualRecoil = Math.min(Math.max(0, ally.hp - 1), Math.round(skill.selfRecoil));
          ally.hp -= actualRecoil;
        }

        const summary = hitDetails
          .map(function (d) {
            return '[' + d.slot + ']' + d.name + ' (' + d.notes.join(', ') + ')';
          })
          .join(' / ');
        const prefix = retargeted ? '[自動再照準] ' : '';
        const extraTags = [];
        if (noiseShieldGained > 0) {
          extraTags.push('変換盾+' + noiseShieldGained);
        }
        if (actualRecoil > 0) {
          extraTags.push('反動自傷-' + actualRecoil);
        }
        const suffix = extraTags.length > 0 ? ' [' + extraTags.join(' / ') + ']' : '';
        const text = ally.code + ' の「' + skill.name + '」→ ' + prefix + summary + suffix;

        appendLog(state, skill.type === 'hack' ? 'hack' : 'player', text);
        events.push({
          type: 'ally_action',
          allyId: ally.id,
          skillName: skill.name,
          skillType: skill.type,
          isUltimate: Boolean(action.isUltimate),
          retargeted: retargeted,
          selfRecoil: actualRecoil,
          noiseShieldGained: noiseShieldGained,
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

        // 撃破した敵ごとに乗っ取り同期確保抽選と改造パーツ拾得抽選を行う（予測時は副作用を起こさない）
        if (!isPreview) {
          newlyDefeated.forEach(function (defeatedEnemy) {
            const offerRes = tryRecruitDefeatedEnemy(state, defeatedEnemy, randomFn, { state: state });
            if (offerRes) {
              events.push({
                type: 'enemy_recruit_offer',
                offerId: offerRes.offerId,
                enemyId: offerRes.enemyId,
                name: offerRes.name,
                isBoss: offerRes.isBoss,
                genLabel: offerRes.genLabel,
                chance: offerRes.chance,
                text: offerRes.text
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
        }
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
          noiseShieldGained: noiseShieldGained,
          targetIds: alliesToBuff.map(function (a) { return a.id; }),
          buffs: buffItems,
          text: text
        });
      }

      // 敵が全滅した時点で敵フェーズをスキップし、即時リザルト（自我回収）へ進む
      if (getLivingEnemies(state).length === 0) {
        if (isPreview) {
          return { ok: true, nextPhase: 'SALVAGE', events: events };
        }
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
   * 現在のコマンド選択内容を実行した場合の予測結果（ダメージ・バグ度・撃破・再照準）を非破壊で算出する
   */
  function previewPlayerPhase(state) {
    if (!state || state.phase !== 'PLAYER') {
      return null;
    }
    try {
      const snap = JSON.parse(JSON.stringify(Object.assign({}, state, { logs: [] })));
      const res = executePlayerPhase(snap, function () { return 0.99; }, { preview: true });
      if (!res || !res.ok) {
        return null;
      }

      const enemies = {};
      let kills = 0;
      state.enemies.forEach(function (enemy) {
        const after = snap.enemies.find(function (e) {
          return e.id === enemy.id;
        }) || enemy;
        const hpBefore = enemy.hp;
        const hpAfter = after.hp;
        const shieldBefore = enemy.shield || 0;
        const shieldAfter = after.shield || 0;
        const bugBefore = enemy.bugRate || 0;
        const bugAfter = after.bugRate || 0;
        const defeated = Boolean(after.defeated);
        const damageTaken = Math.max(0, (hpBefore - hpAfter) + (shieldBefore - shieldAfter));
        const recruitNow = enemy.defeated ? 0 : getEnemyRecruitChance(enemy, { state: state });
        const recruitAfter = enemy.defeated ? 0 : getEnemyRecruitChance(after, { state: snap });
        if (!enemy.defeated && defeated) {
          kills += 1;
        }
        enemies[enemy.id] = {
          hpBefore: hpBefore,
          hpAfter: hpAfter,
          shieldBefore: shieldBefore,
          shieldAfter: shieldAfter,
          bugBefore: bugBefore,
          bugAfter: bugAfter,
          defeated: defeated,
          damageTaken: damageTaken,
          recruitNow: recruitNow,
          recruitAfter: recruitAfter
        };
      });

      const allies = {};
      (res.events || []).forEach(function (ev) {
        if (ev.type === 'ally_action') {
          allies[ev.allyId] = {
            hits: (ev.hits || []).map(function (h) {
              return {
                enemyId: h.enemyId,
                slot: h.slot,
                damage: h.damage,
                defeated: Boolean(h.defeated)
              };
            }),
            buffs: [],
            retargeted: Boolean(ev.retargeted),
            selfRecoil: ev.selfRecoil || 0,
            noiseShieldGained: ev.noiseShieldGained || 0
          };
        } else if (ev.type === 'ally_support') {
          allies[ev.allyId] = {
            hits: [],
            buffs: (ev.buffs || []).map(function (b) {
              return {
                allyId: b.allyId,
                heal: b.heal,
                shield: b.shield
              };
            }),
            retargeted: false,
            selfRecoil: 0,
            noiseShieldGained: ev.noiseShieldGained || 0
          };
        }
      });

      return {
        enemies: enemies,
        allies: allies,
        kills: kills
      };
    } catch (_) {
      return null;
    }
  }

  // バグ誤作動6種の表示順と名称定義（重み設定は prototype/balance.js から読み込む）
  const GLITCH_TYPE_META = [
    { type: 'void_whiff', label: '空間空振り' },
    { type: 'misfire', label: '同士討ち誤射' },
    { type: 'aoe_overflow', label: '暴走全体攻撃' },
    { type: 'expose_crash', label: '制御クラッシュ' },
    { type: 'bug_spread', label: 'バグ伝播' },
    { type: 'mis_assist', label: '味方誤支援' }
  ];

  /**
   * balance.js の誤作動重みを正規化し、累積確率区間 [min, max) のテーブルを返す
   */
  function getGlitchRollTable(customWeights) {
    const cfgWeights = CONFIG && CONFIG.BUG_GLITCH && CONFIG.BUG_GLITCH.weights;
    const raw = customWeights && typeof customWeights === 'object' ? customWeights : (cfgWeights || {});

    const items = GLITCH_TYPE_META.map(function (meta) {
      const n = Number(raw[meta.type]);
      const weight = Number.isFinite(n) && n > 0 ? n : 0;
      return {
        type: meta.type,
        label: meta.label,
        weight: weight,
        chance: 0,
        min: 0,
        max: 0
      };
    });

    const totalWeight = items.reduce(function (acc, item) {
      return acc + item.weight;
    }, 0);

    if (totalWeight <= 0) {
      // 全重みが0以下にされた場合は空間空振り100%へ安全フォールバックする
      return items.map(function (item) {
        if (item.type === 'void_whiff') {
          return {
            type: item.type,
            label: item.label,
            weight: 1,
            chance: 1,
            min: 0,
            max: 1
          };
        }
        return Object.assign({}, item);
      });
    }

    let lastPositiveIdx = -1;
    items.forEach(function (item, idx) {
      if (item.weight > 0) {
        lastPositiveIdx = idx;
      }
    });

    let cursor = 0;
    return items.map(function (item, idx) {
      const chance = item.weight / totalWeight;
      const min = cursor;
      const max = item.weight > 0
        ? (idx === lastPositiveIdx ? 1 : cursor + chance)
        : cursor;
      cursor = max;
      return {
        type: item.type,
        label: item.label,
        weight: item.weight,
        chance: chance,
        min: min,
        max: max
      };
    });
  }

  /**
   * 重みテーブルに基づいてバグ誤作動の種類を1回抽選する
   */
  function rollGlitchType(rng, customWeights) {
    const randomFn = getRng(rng);
    const table = getGlitchRollTable(customWeights);
    const r = Math.max(0, Math.min(0.999999999999, randomFn()));
    for (let i = 0; i < table.length; i += 1) {
      const entry = table[i];
      if (entry.chance > 0 && r >= entry.min && r < entry.max) {
        return entry.type;
      }
    }
    return 'void_whiff';
  }

  /**
   * バグ誤作動時に、対象敵へ仕掛けられた論理爆弾を起爆する共通ヘルパー
   */
  function triggerLogicBombOnGlitch(enemy) {
    if (!enemy || !enemy.logicBomb || enemy.defeated) {
      return { hadLogicBomb: false, bombDamage: 0, defeatedNow: false };
    }
    enemy.logicBomb = false;
    const bombRes = applyDamageToEnemy(enemy, CONFIG.LOGIC_BOMB_DAMAGE, true);
    return {
      hadLogicBomb: true,
      bombDamage: bombRes.totalDamage,
      defeatedNow: bombRes.defeatedNow
    };
  }

  /**
   * 誤作動で撃破された敵の乗っ取り・パーツドロップ報酬を共通処理する
   */
  function handleEnemyDefeatRewards(state, defeatedEnemy, randomFn, hadLogicBomb, events) {
    if (!defeatedEnemy || !defeatedEnemy.defeated) {
      return;
    }
    // 暴走全体攻撃などで味方側も同時に全滅していた場合は敵を加入させず敗北処理を優先する
    if (getLivingAllies(state).length > 0) {
      const offerRes = tryRecruitDefeatedEnemy(state, defeatedEnemy, randomFn, {
        state: state,
        hadLogicBomb: Boolean(hadLogicBomb)
      });
      if (offerRes) {
        events.push({
          type: 'enemy_recruit_offer',
          offerId: offerRes.offerId,
          enemyId: offerRes.enemyId,
          name: offerRes.name,
          isBoss: offerRes.isBoss,
          genLabel: offerRes.genLabel,
          chance: offerRes.chance,
          text: offerRes.text
        });
      }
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
  }

  /**
   * ターン終了時のデバフ・シールド減衰処理
   */
  function applyEndOfTurnDecay(state) {
    const bugDecay = typeof CONFIG.BUG_DECAY_PER_TURN === 'number' && Number.isFinite(CONFIG.BUG_DECAY_PER_TURN)
      ? Math.max(0, CONFIG.BUG_DECAY_PER_TURN)
      : 8;

    state.enemies.forEach(function (enemy) {
      if (enemy.defeated) {
        return;
      }
      if (enemy.vulnerableTurns > 0) {
        enemy.vulnerableTurns -= 1;
      }
      if (enemy.bugRate > enemy.baseBugRate) {
        enemy.bugRate = Math.max(enemy.baseBugRate, enemy.bugRate - bugDecay);
      }
      enemy.shield = Math.floor(enemy.shield * 0.5);
    });

    getLivingAllies(state).forEach(function (ally) {
      ally.shield = Math.floor(ally.shield * 0.5);
    });
  }

  /**
   * 生存中の敵ごとにこのターン予定している行動（インテント）を決定して予告表示用に保持する
   */
  function rollEnemyIntents(state, rng) {
    if (!state || !Array.isArray(state.enemies)) {
      return;
    }
    const randomFn = getRng(rng);
    state.enemies.forEach(function (enemy) {
      if (!enemy || enemy.defeated || enemy.hp <= 0 || !Array.isArray(enemy.skills) || enemy.skills.length === 0) {
        if (enemy) {
          enemy.intent = null;
        }
        return;
      }
      const skillIndex = Math.floor(randomFn() * enemy.skills.length);
      enemy.intent = {
        skillIndex: skillIndex,
        skill: Object.assign({}, enemy.skills[skillIndex])
      };
    });
  }

  /**
   * エネミー・フェーズの実行（予告インテント＋バグ誤作動＋支援/全体/ジャミング）
   */
  function executeEnemyPhase(state, rng) {
    if (state.phase !== 'ENEMY') {
      return { ok: false, error: '現在はエネミー・フェーズではありません。', events: [] };
    }

    const randomFn = getRng(rng);
    const events = [];
    const glitchCfg = (CONFIG && CONFIG.BUG_GLITCH) || {};

    for (let i = 0; i < state.enemies.length; i += 1) {
      const enemy = state.enemies[i];
      if (enemy.defeated || enemy.hp <= 0) {
        continue;
      }
      if (getLivingAllies(state).length === 0) {
        break;
      }

      // 1. 事前予告（intent）があればその技を実行し、未設定時のみランダムで選出する
      const skill = (enemy.intent && enemy.intent.skill)
        ? enemy.intent.skill
        : enemy.skills[Math.floor(randomFn() * enemy.skills.length)];
      enemy.intent = null;
      // 2. バグ誤作動判定
      const isBugged = randomFn() * 100 < enemy.bugRate;

      if (isBugged) {
        const glitchType = rollGlitchType(randomFn);

        if (glitchType === 'void_whiff') {
          // バグ①：何もない空間を殴る（味方無傷・反動自傷は設定確率で発生）
          const voidCfg = glitchCfg.void_whiff || {};
          const recoilChance = typeof voidCfg.recoilChance === 'number' ? voidCfg.recoilChance : 0.4;
          const unstableAlways = voidCfg.unstableAlwaysRecoil !== false;
          const recoilMult = typeof voidCfg.recoilDamageMultiplier === 'number' ? voidCfg.recoilDamageMultiplier : 0.85;
          const minRecoil = typeof voidCfg.minRecoilDamage === 'number' ? voidCfg.minRecoilDamage : 6;

          let recoilDamage = 0;
          let voidDefeatedNow = false;
          const triggersRecoil = (skill.unstable && unstableAlways) || randomFn() < recoilChance;

          if (triggersRecoil) {
            const baseRecoil = skill.recoilPower || Math.max(8, Math.round(skill.power * 0.6));
            const rawRecoil = Math.max(minRecoil, Math.round(baseRecoil * recoilMult));
            const dmgRes = applyDamageToEnemy(enemy, rawRecoil, true);
            recoilDamage = dmgRes.totalDamage;
            if (dmgRes.defeatedNow) {
              voidDefeatedNow = true;
            }
          }

          const bomb = triggerLogicBombOnGlitch(enemy);
          if (bomb.defeatedNow) {
            voidDefeatedNow = true;
          }

          const parts = ['[' + enemy.slot + ']' + enemy.name + ' の「' + skill.name + '」がバグ暴走 → 何もない空間を殴った！'];
          if (recoilDamage > 0) {
            parts.push('反動自傷 ' + recoilDamage + 'ダメ');
          }
          if (bomb.bombDamage > 0) {
            parts.push('論理爆弾起爆 ' + bomb.bombDamage + 'ダメ');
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
            bombDamage: bomb.bombDamage,
            enemyDefeated: enemy.defeated,
            text: text
          });

          if (voidDefeatedNow) {
            handleEnemyDefeatRewards(state, enemy, randomFn, bomb.hadLogicBomb, events);
          }
        } else if (glitchType === 'misfire') {
          // バグ②：敵陣営内への同士討ち誤射（他敵優先、単独時は自爆）
          const misfireCfg = glitchCfg.misfire || {};
          const damageRatio = typeof misfireCfg.damageRatio === 'number' ? misfireCfg.damageRatio : 0.8;
          const minDamage = typeof misfireCfg.minDamage === 'number' ? misfireCfg.minDamage : 10;
          const preferOther = misfireCfg.preferOtherEnemy !== false;

          const livingEnemies = getLivingEnemies(state);
          const otherEnemies = livingEnemies.filter(function (e) {
            return e.id !== enemy.id;
          });
          const candidates = (preferOther && otherEnemies.length > 0) ? otherEnemies : livingEnemies;
          const misfireTarget = candidates[Math.floor(randomFn() * candidates.length)];
          const rawMisfire = Math.max(minDamage, Math.round(skill.power * damageRatio));
          const misfireRes = applyDamageToEnemy(misfireTarget, rawMisfire, false);

          const bomb = triggerLogicBombOnGlitch(enemy);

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
          if (bomb.bombDamage > 0) {
            parts.push('論理爆弾起爆 ' + bomb.bombDamage + 'ダメ');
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
            bombDamage: bomb.bombDamage,
            targetDefeated: misfireTarget.defeated,
            text: text
          });

          if (misfireRes.defeatedNow) {
            handleEnemyDefeatRewards(
              state,
              misfireTarget,
              randomFn,
              misfireTarget.id === enemy.id ? bomb.hadLogicBomb : Boolean(misfireTarget.logicBomb),
              events
            );
          }
          if (bomb.defeatedNow && misfireTarget.id !== enemy.id) {
            handleEnemyDefeatRewards(state, enemy, randomFn, bomb.hadLogicBomb, events);
          }
        } else if (glitchType === 'aoe_overflow') {
          // バグ③：暴走全体攻撃（敵全体へ強め、味方全体へ控えめな拡散ダメージ）
          const aoeCfg = glitchCfg.aoe_overflow || {};
          const allyRatio = typeof aoeCfg.allyDamageRatio === 'number' ? aoeCfg.allyDamageRatio : 0.45;
          const allyMin = typeof aoeCfg.allyMinDamage === 'number' ? aoeCfg.allyMinDamage : 4;
          const enemyRatio = typeof aoeCfg.enemyDamageRatio === 'number' ? aoeCfg.enemyDamageRatio : 0.7;
          const enemyMin = typeof aoeCfg.enemyMinDamage === 'number' ? aoeCfg.enemyMinDamage : 6;
          const selfRatio = typeof aoeCfg.selfDamageRatio === 'number' ? aoeCfg.selfDamageRatio : 0.5;
          const selfMin = typeof aoeCfg.selfMinDamage === 'number' ? aoeCfg.selfMinDamage : 6;

          const rawAllyDmg = Math.max(allyMin, Math.round(skill.power * allyRatio));
          const rawOtherEnemyDmg = Math.max(enemyMin, Math.round(skill.power * enemyRatio));
          const rawSelfDmg = Math.max(selfMin, Math.round(skill.power * selfRatio));

          const enemyHits = [];
          const defeatedEnemiesNow = [];
          const selfHadLogicBombBefore = Boolean(enemy.logicBomb);

          getLivingEnemies(state).forEach(function (targetEnemy) {
            const isSelf = targetEnemy.id === enemy.id;
            const raw = isSelf ? rawSelfDmg : rawOtherEnemyDmg;
            const res = applyDamageToEnemy(targetEnemy, raw, false);
            enemyHits.push({
              enemyId: targetEnemy.id,
              slot: targetEnemy.slot,
              damage: res.totalDamage,
              defeatedNow: res.defeatedNow,
              isSelf: isSelf
            });
            if (res.defeatedNow) {
              defeatedEnemiesNow.push(targetEnemy);
            }
          });

          const allyHits = [];
          let anyAllyLost = false;
          getLivingAllies(state).forEach(function (targetAlly) {
            const res = applyDamageToAlly(targetAlly, rawAllyDmg, false);
            let lostRecord = null;
            if (res.lostNow) {
              anyAllyLost = true;
              lostRecord = permanentlyLoseAlly(state, targetAlly, enemy.name + '（暴走放電）');
            }
            allyHits.push({
              allyId: targetAlly.id,
              code: targetAlly.code,
              damage: res.totalDamage,
              lostNow: Boolean(lostRecord)
            });
          });

          let bomb = { hadLogicBomb: false, bombDamage: 0, defeatedNow: false };
          if (!enemy.defeated) {
            bomb = triggerLogicBombOnGlitch(enemy);
            if (bomb.defeatedNow) {
              defeatedEnemiesNow.push(enemy);
            }
          }

          const enemySummary = enemyHits.map(function (h) {
            return '[' + h.slot + ']' + h.damage + (h.defeatedNow ? '(撃破)' : '');
          }).join(', ');
          const allySummary = allyHits.map(function (h) {
            return h.code + ':' + h.damage + (h.lostNow ? '(ロスト!)' : '');
          }).join(', ');

          const parts = [
            '[' + enemy.slot + ']' + enemy.name + ' の「' + skill.name + '」が過負荷暴走 → 敵味方全体放電！',
            '敵側[' + enemySummary + ']',
            '味方側[' + allySummary + ']'
          ];
          if (bomb.bombDamage > 0) {
            parts.push('論理爆弾起爆 ' + bomb.bombDamage + 'ダメ');
            if (enemy.defeated) {
              parts.push('[' + enemy.slot + ']自爆撃破！');
            }
          }

          const text = parts.join(' / ');
          appendLog(state, 'glitch', text);

          events.push({
            type: 'enemy_glitch_aoe',
            enemyId: enemy.id,
            skillName: skill.name,
            allyHits: allyHits,
            enemyHits: enemyHits,
            bombDamage: bomb.bombDamage,
            anyAllyLost: anyAllyLost,
            text: text
          });

          defeatedEnemiesNow.forEach(function (defEnemy) {
            const useBombBonus = defEnemy.id === enemy.id
              ? (bomb.hadLogicBomb || selfHadLogicBombBefore)
              : Boolean(defEnemy.logicBomb);
            handleEnemyDefeatRewards(state, defEnemy, randomFn, useBombBonus, events);
          });
        } else if (glitchType === 'expose_crash') {
          // バグ④：制御クラッシュ（防壁崩壊＋脆弱化により次ターン以降の撃破好機を作る）
          const exposeCfg = glitchCfg.expose_crash || {};
          const stripShield = exposeCfg.stripShield !== false;
          const displayVuln = Math.max(1, Math.round(exposeCfg.vulnerableTurns || 1));

          const strippedShield = stripShield && enemy.shield > 0 ? enemy.shield : 0;
          if (stripShield) {
            enemy.shield = 0;
          }
          // ターン末の applyEndOfTurnDecay で1減衰するため、次プレイヤーターン開始時に displayVuln 残るよう +1 する
          enemy.vulnerableTurns = Math.max(enemy.vulnerableTurns || 0, displayVuln + 1);

          const bomb = triggerLogicBombOnGlitch(enemy);
          const parts = [
            '[' + enemy.slot + ']' + enemy.name + ' の「' + skill.name + '」が制御クラッシュ → 攻撃失敗＆脆弱(' + displayVuln + 'T)'
          ];
          if (strippedShield > 0) {
            parts.push('防壁 ' + strippedShield + ' 崩壊');
          }
          if (bomb.bombDamage > 0) {
            parts.push('論理爆弾起爆 ' + bomb.bombDamage + 'ダメ');
            if (enemy.defeated) {
              parts.push('[' + enemy.slot + ']自滅撃破！');
            }
          }
          const text = parts.join(' / ');
          appendLog(state, 'glitch', text);

          events.push({
            type: 'enemy_glitch_expose',
            enemyId: enemy.id,
            skillName: skill.name,
            strippedShield: strippedShield,
            vulnerableTurns: displayVuln,
            bombDamage: bomb.bombDamage,
            enemyDefeated: enemy.defeated,
            text: text
          });

          if (bomb.defeatedNow) {
            handleEnemyDefeatRewards(state, enemy, randomFn, bomb.hadLogicBomb, events);
          }
        } else if (glitchType === 'bug_spread') {
          // バグ⑤：エラー伝播（他の敵へバグ度を拡散、単独時は自身のバグ度を増幅）
          const spreadCfg = glitchCfg.bug_spread || {};
          const spreadAdd = typeof spreadCfg.spreadBugAdd === 'number' ? spreadCfg.spreadBugAdd : 18;
          const soloAdd = typeof spreadCfg.soloSelfBugAdd === 'number' ? spreadCfg.soloSelfBugAdd : 18;

          const others = getLivingEnemies(state).filter(function (e) {
            return e.id !== enemy.id;
          });
          const targets = others.length > 0 ? others : [enemy];
          const addAmount = others.length > 0 ? spreadAdd : soloAdd;

          const affected = targets.map(function (t) {
            const before = t.bugRate;
            t.bugRate = Math.min(CONFIG.MAX_BUG_RATE, t.bugRate + addAmount);
            return {
              enemyId: t.id,
              slot: t.slot,
              added: t.bugRate - before,
              afterBugRate: t.bugRate
            };
          });

          const bomb = triggerLogicBombOnGlitch(enemy);
          const spreadSummary = affected.map(function (a) {
            return '[' + a.slot + ']BUG ' + a.afterBugRate + '%(+' + a.added + ')';
          }).join(', ');

          const parts = [
            '[' + enemy.slot + ']' + enemy.name + ' の「' + skill.name + '」がエラー伝播 → ' +
            (others.length > 0 ? '周囲の敵にバグ拡散' : '自己バグ度増幅') + ' [' + spreadSummary + ']'
          ];
          if (bomb.bombDamage > 0) {
            parts.push('論理爆弾起爆 ' + bomb.bombDamage + 'ダメ');
            if (enemy.defeated) {
              parts.push('[' + enemy.slot + ']自滅撃破！');
            }
          }
          const text = parts.join(' / ');
          appendLog(state, 'glitch', text);

          events.push({
            type: 'enemy_glitch_spread',
            enemyId: enemy.id,
            skillName: skill.name,
            affected: affected,
            bombDamage: bomb.bombDamage,
            enemyDefeated: enemy.defeated,
            text: text
          });

          if (bomb.defeatedNow) {
            handleEnemyDefeatRewards(state, enemy, randomFn, bomb.hadLogicBomb, events);
          }
        } else {
          // バグ⑥：識別エラー（味方の最消耗機へ防壁・回復パッチを誤送信）
          const assistCfg = glitchCfg.mis_assist || {};
          const rawShield = Math.max(0, Math.round(assistCfg.shieldAmount || 0));
          const rawHeal = Math.max(0, Math.round(assistCfg.healAmount || 0));
          const livingAllies = getLivingAllies(state);
          const targetAlly = pickLowestEffectiveHpAlly(livingAllies, { heal: rawHeal });

          let shieldAdded = 0;
          let healAdded = 0;
          if (targetAlly) {
            if (rawShield > 0) {
              const beforeShield = targetAlly.shield || 0;
              targetAlly.shield = Math.min(CONFIG.MAX_SHIELD, beforeShield + rawShield);
              shieldAdded = targetAlly.shield - beforeShield;
            }
            if (rawHeal > 0) {
              const beforeHp = targetAlly.hp;
              targetAlly.hp = Math.min(targetAlly.maxHp, beforeHp + rawHeal);
              healAdded = targetAlly.hp - beforeHp;
            }
          }

          const bomb = triggerLogicBombOnGlitch(enemy);
          const assistDetails = [];
          if (shieldAdded > 0) {
            assistDetails.push('シールド+' + shieldAdded);
          } else if (rawShield > 0 && targetAlly) {
            assistDetails.push('シールド上限(+0)');
          }
          if (healAdded > 0) {
            assistDetails.push('HP+' + healAdded);
          }

          const parts = [
            '[' + enemy.slot + ']' + enemy.name + ' の「' + skill.name + '」が識別エラー → 味方 ' +
            (targetAlly ? targetAlly.code : '-') + ' へ誤送信' +
            (assistDetails.length > 0 ? ' (' + assistDetails.join(' / ') + ')' : '')
          ];
          if (bomb.bombDamage > 0) {
            parts.push('論理爆弾起爆 ' + bomb.bombDamage + 'ダメ');
            if (enemy.defeated) {
              parts.push('[' + enemy.slot + ']自滅撃破！');
            }
          }
          const text = parts.join(' / ');
          appendLog(state, 'glitch', text);

          events.push({
            type: 'enemy_glitch_assist',
            enemyId: enemy.id,
            targetAllyId: targetAlly ? targetAlly.id : null,
            skillName: skill.name,
            shieldAdded: shieldAdded,
            healAdded: healAdded,
            bombDamage: bomb.bombDamage,
            enemyDefeated: enemy.defeated,
            text: text
          });

          if (bomb.defeatedNow) {
            handleEnemyDefeatRewards(state, enemy, randomFn, bomb.hadLogicBomb, events);
          }
        }

        // バグ共鳴ハーベスタ：味方が全滅していなければバグ暴走のたびに生存全味方のHPを修復する
        const livingAfterGlitch = getLivingAllies(state);
        const glitchHeal = livingAfterGlitch.length > 0 ? getSquadGlitchHealBonus(state) : 0;
        if (glitchHeal > 0) {
          const healedTargets = [];
          livingAfterGlitch.forEach(function (ally) {
            const beforeHp = ally.hp;
            ally.hp = Math.min(ally.maxHp, ally.hp + glitchHeal);
            healedTargets.push({ allyId: ally.id, code: ally.code, healed: ally.hp - beforeHp });
          });
          const healText = '[バグ共鳴] 敵バグ暴走エネルギーを吸収 → 生存全機HP+' + glitchHeal;
          appendLog(state, 'part', healText);
          events.push({
            type: 'part_glitch_heal',
            enemyId: enemy.id,
            amount: glitchHeal,
            targetIds: livingAfterGlitch.map(function (a) { return a.id; }),
            heals: healedTargets,
            text: healText
          });
        }
      } else {
        // 正常行動：味方支援（敵修復/防壁）、全体攻撃、または単体攻撃（＋ジャミング）を実行する
        let enemySupportNote = '';
        let pureSupportHandled = false;

        if (skill.allyHeal > 0 || skill.allyShield > 0) {
          const livingEnemies = getLivingEnemies(state);
          if (livingEnemies.length > 0) {
            let supportTarget = livingEnemies[0];
            if (skill.allyHeal > 0) {
              livingEnemies.forEach(function (cand) {
                const candRatio = cand.maxHp > 0 ? cand.hp / cand.maxHp : 1;
                const bestRatio = supportTarget.maxHp > 0 ? supportTarget.hp / supportTarget.maxHp : 1;
                if (candRatio < bestRatio) {
                  supportTarget = cand;
                }
              });
            } else {
              livingEnemies.forEach(function (cand) {
                if ((cand.shield || 0) < (supportTarget.shield || 0)) {
                  supportTarget = cand;
                }
              });
            }

            let healAdded = 0;
            let shieldAdded = 0;
            if (skill.allyHeal > 0) {
              const beforeHp = supportTarget.hp;
              supportTarget.hp = Math.min(supportTarget.maxHp, supportTarget.hp + skill.allyHeal);
              healAdded = supportTarget.hp - beforeHp;
            }
            if (skill.allyShield > 0) {
              const beforeShd = supportTarget.shield || 0;
              supportTarget.shield = Math.min(CONFIG.MAX_SHIELD, beforeShd + skill.allyShield);
              shieldAdded = supportTarget.shield - beforeShd;
            }

            let selfShieldAdded = 0;
            if (skill.shield > 0) {
              const beforeSelfShd = enemy.shield || 0;
              enemy.shield = Math.min(CONFIG.MAX_SHIELD, beforeSelfShd + skill.shield);
              selfShieldAdded = enemy.shield - beforeSelfShd;
            }

            const supNotes = [];
            if (healAdded > 0) supNotes.push('HP+' + healAdded);
            if (shieldAdded > 0) supNotes.push('シールド+' + shieldAdded);
            if (supNotes.length === 0) supNotes.push('上限(+0)');
            enemySupportNote = '[' + supportTarget.slot + ']に' + supNotes.join('・');

            if (skill.power <= 0) {
              const supText =
                '[' + enemy.slot + ']' + enemy.name + ' の「' + skill.name + '」→ ' +
                '[' + supportTarget.slot + ']' + supportTarget.name + ' (' + supNotes.join(', ') + ')' +
                (selfShieldAdded > 0 ? ' / 自身シールド+' + selfShieldAdded : '');
              appendLog(state, 'enemy', supText);
              events.push({
                type: 'enemy_support',
                enemyId: enemy.id,
                targetEnemyId: supportTarget.id,
                skillName: skill.name,
                healAdded: healAdded,
                shieldAdded: shieldAdded,
                selfShield: selfShieldAdded,
                text: supText
              });
              pureSupportHandled = true;
            }
          }
        }

        if (!pureSupportHandled) {
          const livingAllies = getLivingAllies(state);
          if (livingAllies.length === 0) {
            break;
          }

          if (skill.targetType === 'all_allies') {
            if (skill.shield > 0 && !(skill.allyHeal > 0 || skill.allyShield > 0)) {
              enemy.shield = Math.min(CONFIG.MAX_SHIELD, enemy.shield + skill.shield);
            }
            const allyHits = [];
            let anyAllyLost = false;
            livingAllies.forEach(function (targetAlly) {
              const dmgRes = applyDamageToAlly(targetAlly, skill.power, false);
              let lostRecord = null;
              if (dmgRes.lostNow) {
                anyAllyLost = true;
                lostRecord = permanentlyLoseAlly(state, targetAlly, enemy.name);
              }
              allyHits.push({
                allyId: targetAlly.id,
                code: targetAlly.code,
                damage: dmgRes.totalDamage,
                lostNow: Boolean(lostRecord)
              });
            });
            const hitSummary = allyHits.map(function (h) {
              return h.code + ':' + h.damage + (h.lostNow ? '(ロスト!)' : '');
            }).join(', ');
            const aoeText =
              '[' + enemy.slot + ']' + enemy.name + ' の全体攻撃「' + skill.name + '」→ [' + hitSummary + ']' +
              (enemySupportNote ? ' / 敵支援:' + enemySupportNote : '') +
              (skill.shield > 0 ? ' (敵シールド+' + skill.shield + ')' : '');
            appendLog(state, 'enemy', aoeText);
            events.push({
              type: 'enemy_aoe_attack',
              enemyId: enemy.id,
              skillName: skill.name,
              allyHits: allyHits,
              anyAllyLost: anyAllyLost,
              text: aoeText
            });
          } else {
            const targetAlly = livingAllies[Math.floor(randomFn() * livingAllies.length)];

            if (skill.shield > 0 && !(skill.allyHeal > 0 || skill.allyShield > 0)) {
              enemy.shield = Math.min(CONFIG.MAX_SHIELD, enemy.shield + skill.shield);
            }

            const dmgRes = applyDamageToAlly(targetAlly, skill.power, false);
            let appliedJam = false;
            if (skill.jamAlly && !dmgRes.lostNow) {
              targetAlly.jammedTurns = Math.max(targetAlly.jammedTurns || 0, 1);
              appliedJam = true;
            }

            const text =
              '[' +
              enemy.slot +
              ']' +
              enemy.name +
              ' の攻撃「' +
              skill.name +
              '」→ ' +
              targetAlly.code +
              ' に ' +
              dmgRes.totalDamage +
              'ダメージ' +
              (appliedJam ? ' (次Tスロット汚染!)' : '') +
              (enemySupportNote ? ' / 敵支援:' + enemySupportNote : '') +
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
              jammed: appliedJam,
              allyLost: Boolean(lostRecord),
              text: text
            });
          }
        }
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

    // 両軍生存時はターン終了処理を行い次ターンのパーツ効果とスキルドロー・敵インテント抽選を実行する
    applyEndOfTurnDecay(state);
    state.turn += 1;
    state.phase = 'PLAYER';
    appendLog(state, 'system', '--- ターン ' + state.turn + ' 開始 ---');
    applyTurnStartPartEffects(state);
    drawTurnSkills(state, randomFn);
    rollEnemyIntents(state, randomFn);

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
        if ((ally.turnAction.isEmptySlot || ally.turnAction.isJammed) && !extraOpt.isEmptySlot && !extraOpt.isJammed) {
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
      const baseSlots = ally.baseEgoSlots || CONFIG.BASE_EGO_SLOTS;
      const nextSlots = Math.max(baseSlots, (ally.egoSlots || baseSlots) - ef.slotBonus);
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
      msg = '【整備: ' + actionDef.name + '】全' + Object.keys(ITEMS).length + '種アイテムを各+1補充しました。';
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
    state.recruitOffers = [];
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
      state.recruitOffers = [];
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
      rollEnemyIntents(state, randomFn);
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
    state.recruitOffers = [];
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
    rollEnemyIntents(state, randomFn);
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
    previewPlayerPhase: previewPlayerPhase,
    moveAllyActionOrder: moveAllyActionOrder,
    executeEnemyPhase: executeEnemyPhase,
    rollEnemyIntents: rollEnemyIntents,
    installSalvagedEgo: installSalvagedEgo,
    discardSalvagedEgo: discardSalvagedEgo,
    uninstallEgo: uninstallEgo,
    equipPart: equipPart,
    unequipPart: unequipPart,
    discardPart: discardPart,
    performRestAction: performRestAction,
    leaveRestPhase: leaveRestPhase,
    getAllyPartBonuses: getAllyPartBonuses,
    getSquadGlitchHealBonus: getSquadGlitchHealBonus,
    pickLowestEffectiveHpAlly: pickLowestEffectiveHpAlly,
    refreshAutoAllyTargets: refreshAutoAllyTargets,
    getNextBossEncounterChance: getNextBossEncounterChance,
    getGlitchRollTable: getGlitchRollTable,
    rollGlitchType: rollGlitchType,
    acceptRecruitOffer: acceptRecruitOffer,
    dismantleRecruitOffer: dismantleRecruitOffer,
    completeVictory: completeVictory,
    proceedToNextWave: proceedToNextWave,
    isFirstRecruitGuaranteeActive: isFirstRecruitGuaranteeActive,
    getEnemyRecruitChance: getEnemyRecruitChance,
    getDisplayOrderedAllies: getDisplayOrderedAllies,
    getLivingAllies: getLivingAllies,
    getLivingEnemies: getLivingEnemies
  };
}));
