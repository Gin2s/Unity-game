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
   * 生存敵リストを返す
   */
  function getLivingEnemies(state) {
    return state.enemies.filter(function (enemy) {
      return !enemy.defeated && enemy.hp > 0;
    });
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
      const livingAllies = getLivingAllies(state);
      if (livingAllies.length === 0) {
        return null;
      }
      // 支援技はもっともHP割合が低い味方をデフォルト照準にして操作手間を減らす
      let lowest = livingAllies[0];
      let lowestRatio = lowest.hp / lowest.maxHp;
      for (let i = 1; i < livingAllies.length; i += 1) {
        const ratio = livingAllies[i].hp / livingAllies[i].maxHp;
        if (ratio < lowestRatio) {
          lowest = livingAllies[i];
          lowestRatio = ratio;
        }
      }
      return lowest.id;
    }
    if (skill.targetType === 'self') {
      return ally.id;
    }
    return null;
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
    const waveInfo = ArkData.createWaveEnemies(1, randomFn);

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
      waveTitle: waveInfo.title,
      turn: 1,
      phase: 'DRAFT',
      campaignCleared: false,
      endlessMode: false,
      allies: allies,
      enemies: waveInfo.enemies,
      items: items,
      draftPool: generateDraftPool(randomFn),
      recruitSeq: 0,
      salvagePool: [],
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
    drawTurnSkills(state, getRng(rng));

    return { ok: true, phase: state.phase, egos: starterAlly.egos };
  }

  /**
   * 生存中の全味方機体について、全5スロット（空き枠は弱い基礎打撃）からランダムドローする
   */
  function drawTurnSkills(state, rng) {
    const randomFn = getRng(rng);

    state.allies.forEach(function (ally) {
      if (ally.lost || ally.hp <= 0 || ally.egos.length === 0) {
        ally.turnAction = null;
        return;
      }

      // 常に最大スロット数（5枠＝各20%）から引くことで、空き枠のまま強い自我を絞り込む戦法を防ぐ
      const slotIndex = Math.floor(randomFn() * CONFIG.MAX_EGOS_PER_ALLY);

      if (slotIndex >= ally.egos.length) {
        const emptySkill = Object.assign({}, ArkData.EMPTY_SLOT_SKILL);
        const targetId = resolveDefaultTarget(state, ally, emptySkill);

        ally.turnAction = {
          egoIndex: -1,
          egoId: 'empty_slot',
          egoName: '未搭載スロット',
          skill: emptySkill,
          isUltimate: false,
          isEmptySlot: true,
          overclocked: false,
          emergencyOverclocked: false,
          ampCount: 0,
          powerMultiplier: 1,
          targetId: targetId
        };

        appendLog(
          state,
          'draw',
          ally.code + ' ' + ally.name + ' が [空き枠] から「' + emptySkill.name + '」をドロー 【未搭載スロット】'
        );
        return;
      }

      const ego = ally.egos[slotIndex];
      const isUltimate = randomFn() < CONFIG.NATURAL_ULTIMATE_CHANCE;
      const skill = isUltimate ? ego.ultimateSkill : ego.normalSkill;
      const targetId = resolveDefaultTarget(state, ally, skill);

      ally.turnAction = {
        egoIndex: slotIndex,
        egoId: ego.id,
        egoName: ego.name,
        skill: Object.assign({}, skill),
        isUltimate: isUltimate,
        isEmptySlot: false,
        overclocked: false,
        emergencyOverclocked: false,
        ampCount: 0,
        powerMultiplier: 1,
        targetId: targetId
      };

      const suffix = isUltimate ? '【偶発★大技！】' : (skill.isNoise ? '【手札事故】' : '');
      appendLog(
        state,
        'draw',
        ally.code + ' ' + ally.name + ' が [' + ego.name + '] から「' + skill.name + '」をドロー ' + suffix
      );
    });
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
      const nextTargetId = isTargetValidForSkill(state, ultSkill, prevTargetId)
        ? prevTargetId
        : resolveDefaultTarget(state, ally, ultSkill);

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
      const isUltimate = randomFn() < CONFIG.NATURAL_ULTIMATE_CHANCE;
      const nextSkill = Object.assign({}, isUltimate ? nextEgo.ultimateSkill : nextEgo.normalSkill);
      const prevTargetId = ally.turnAction.targetId;
      const nextTargetId = isTargetValidForSkill(state, nextSkill, prevTargetId)
        ? prevTargetId
        : resolveDefaultTarget(state, ally, nextSkill);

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
   * 非常オーバークロックに必要なHPコストを返す（最大HPの25%切り上げ）
   */
  function getEmergencyOverclockCost(ally) {
    if (!ally) {
      return 0;
    }
    return Math.ceil(ally.maxHp * CONFIG.EMERGENCY_OC_HP_COST_RATIO);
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
    const prevTargetId = ally.turnAction.targetId;
    const nextTargetId = isTargetValidForSkill(state, ultSkill, prevTargetId)
      ? prevTargetId
      : resolveDefaultTarget(state, ally, ultSkill);

    // 過負荷ダメージとしてシールドを介さず直接HPを消費する
    ally.hp -= cost;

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

    ally.lost = true;
    ally.hp = 0;
    ally.shield = 0;
    ally.turnAction = null;
    ally.egos = [];

    const record = {
      wave: state.wave,
      turn: state.turn,
      allyId: ally.id,
      allyCode: ally.code,
      allyName: ally.name,
      lostEgos: lostEgos,
      killerName: killerName
    };
    state.lostRecords.push(record);

    const egoNames = lostEgos.length > 0
      ? lostEgos.map(function (e) { return e.name; }).join(' / ')
      : 'なし';
    const msg =
      '【永久ロスト】' +
      ally.code +
      ' ' +
      ally.name +
      ' が撃破され、搭載自我 (' +
      egoNames +
      ') ごと完全に喪失しました！';
    appendLog(state, 'lost', msg);
    return record;
  }

  /**
   * ハッキング連動・乗っ取り同期（Sync Hijack）：
   * 敵のバグ度上昇と論理爆弾の有無から味方加入率を算出する
   */
  function getEnemyRecruitChance(enemy, options) {
    if (!enemy) {
      return 0;
    }
    const opts = options || {};
    const hasLogicBomb = Boolean(enemy.logicBomb || opts.hadLogicBomb);
    const raw =
      CONFIG.ENEMY_RECRUIT_BASE_CHANCE +
      (enemy.bugRate || 0) * CONFIG.ENEMY_RECRUIT_BUG_FACTOR +
      (hasLogicBomb ? CONFIG.ENEMY_RECRUIT_LOGIC_BOMB_BONUS : 0);
    return Math.min(CONFIG.ENEMY_RECRUIT_MAX_CHANCE, Number(raw.toFixed(4)));
  }

  /**
   * 敵撃破時の乗っ取り加入抽選（バグ度と論理爆弾に応じて確率上昇）
   * 上限（MAX_ALLIES）未満のときのみ抽選し、加入した味方は次ターンから行動可能
   */
  function tryRecruitDefeatedEnemy(state, enemy, randomFn, options) {
    if (!enemy || !enemy.defeated) {
      return null;
    }
    if (getLivingAllies(state).length >= CONFIG.MAX_ALLIES) {
      return null;
    }
    const chance = getEnemyRecruitChance(enemy, options);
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
   * 敵全滅時のリザルト（サルベージ・自我回収）フェーズへ遷移する
   */
  function enterSalvagePhase(state) {
    state.phase = 'SALVAGE';

    // 撃破した敵すべてのバックアップ自我を回収プールへ格納する
    state.salvagePool = state.enemies.map(function (enemy) {
      return {
        salvageId: 'salvage_' + state.wave + '_' + enemy.slot,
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

    // 次ウェーブ用の補給アイテムを配布
    const rewardParts = [];
    Object.keys(ITEMS).forEach(function (key) {
      const reward = ITEMS[key].waveReward || 0;
      if (reward > 0) {
        state.items[key] = (state.items[key] || 0) + reward;
        rewardParts.push(ITEMS[key].shortName + '+' + reward);
      }
    });

    if (state.wave >= CONFIG.BOSS_WAVE && !state.campaignCleared) {
      state.campaignCleared = true;
      appendLog(
        state,
        'victory',
        '★ セクター' + state.wave + ' 中枢防衛線を突破！作戦目標を達成しました（自我回収・エンドレス続行可能）。'
      );
    }

    appendLog(
      state,
      'victory',
      '敵部隊を殲滅！バックアップ自我を ' +
        state.salvagePool.length +
        ' 件回収（応急修復: ' +
        healReports.join(', ') +
        ' / 補給: ' +
        rewardParts.join(', ') +
        '）'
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
      const mult = action.powerMultiplier || 1;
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
          if (skill.power > 0) {
            const dmgResult = applyDamageToEnemy(enemy, skill.power * mult, skill.ignoreShield);
            notes.push(dmgResult.totalDamage + 'ダメ');
            if (dmgResult.defeatedNow) {
              newlyDefeated.push(enemy);
            }
          }
          if (skill.bugDelta > 0 && !enemy.defeated) {
            const bugAdd = Math.round(skill.bugDelta * mult);
            const beforeBug = enemy.bugRate;
            enemy.bugRate = Math.min(CONFIG.MAX_BUG_RATE, enemy.bugRate + bugAdd);
            notes.push('バグ度 ' + beforeBug + '%→' + enemy.bugRate + '%');
          }
          if (skill.vulnerableTurns > 0 && !enemy.defeated) {
            enemy.vulnerableTurns = Math.max(enemy.vulnerableTurns, skill.vulnerableTurns);
            notes.push('脆弱(' + enemy.vulnerableTurns + 'T)');
          }
          if (skill.applyLogicBomb && !enemy.defeated) {
            enemy.logicBomb = true;
            notes.push('論理爆弾付与');
          }
          if (enemy.defeated) {
            notes.push('撃破！');
          }

          hitDetails.push({
            enemyId: enemy.id,
            slot: enemy.slot,
            name: enemy.name,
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
          targetIds: targets.map(function (t) { return t.id; }),
          defeatedEnemyIds: hitDetails.filter(function (d) { return d.defeated; }).map(function (d) { return d.enemyId; }),
          text: text
        });

        // 撃破した敵ごとに低確率で味方化抽選（加入した味方は次ターンから行動）
        newlyDefeated.forEach(function (defeatedEnemy) {
          const recruited = tryRecruitDefeatedEnemy(state, defeatedEnemy, randomFn);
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
          const targetAlly = living.find(function (a) {
            return a.id === action.targetId;
          }) || living[0];
          if (targetAlly) {
            alliesToBuff = [targetAlly];
          }
        }

        const buffDetails = [];
        alliesToBuff.forEach(function (targetAlly) {
          const notes = [];
          if (skill.heal > 0) {
            const healAmt = Math.round(skill.heal * mult);
            const before = targetAlly.hp;
            targetAlly.hp = Math.min(targetAlly.maxHp, targetAlly.hp + healAmt);
            notes.push('HP+' + (targetAlly.hp - before));
          }
          if (skill.shield > 0) {
            const shieldAmt = Math.round(skill.shield * mult);
            const beforeS = targetAlly.shield;
            targetAlly.shield = Math.min(CONFIG.MAX_SHIELD, targetAlly.shield + shieldAmt);
            notes.push('シールド+' + (targetAlly.shield - beforeS));
          }
          buffDetails.push(targetAlly.code + ' (' + notes.join(', ') + ')');
        });

        const text = ally.code + ' の「' + skill.name + '」→ ' + buffDetails.join(' / ');
        appendLog(state, 'support', text);
        events.push({
          type: 'ally_support',
          allyId: ally.id,
          skillName: skill.name,
          targetIds: alliesToBuff.map(function (a) { return a.id; }),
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
            // 論理爆弾消費直後でも乗っ取り率+15%ボーナスを引き継ぐ
            const recruited = tryRecruitDefeatedEnemy(state, enemy, randomFn, { hadLogicBomb: hadLogicBomb });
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
            const misfireOpts = misfireTarget.id === enemy.id ? { hadLogicBomb: hadLogicBomb } : undefined;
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
          }
          if (selfBombDefeatedNow && misfireTarget.id !== enemy.id) {
            const recSelf = tryRecruitDefeatedEnemy(state, enemy, randomFn, { hadLogicBomb: hadLogicBomb });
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

    // 両軍生存時はターン終了処理を行い次ターンのスキルをドローする
    applyEndOfTurnDecay(state);
    state.turn += 1;
    state.phase = 'PLAYER';
    appendLog(state, 'system', '--- ターン ' + state.turn + ' 開始 ---');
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
    let replacedEgoName = null;

    if (ally.egos.length >= CONFIG.MAX_EGOS_PER_ALLY) {
      if (
        typeof replaceEgoIndex !== 'number' ||
        replaceEgoIndex < 0 ||
        replaceEgoIndex >= ally.egos.length
      ) {
        return {
          ok: false,
          needReplace: true,
          error: ally.code + ' の自我スロットが満杯 (' + CONFIG.MAX_EGOS_PER_ALLY + ') です。入れ替える自我を選んでください。'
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
   * 機体に搭載された既存自我を外す（ドロー確率の圧縮・ノイズ削除用、最低1つは残す）
   */
  function uninstallEgo(state, allyId, egoIndex) {
    if (state.phase !== 'SALVAGE') {
      return { ok: false, error: '自我の整理は勝利リザルト中のみ可能です。' };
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
   * セクター4制覇後にゲームクリア画面へ移行する
   */
  function completeVictory(state) {
    if (!state.campaignCleared) {
      return { ok: false, error: 'まだ全セクターを制覇していません。' };
    }
    state.salvagePool = [];
    state.phase = 'VICTORY';
    return { ok: true, phase: 'VICTORY' };
  }

  /**
   * 次のセクター（Wave）へ進み、新しい敵編成と1ターン目のドローを開始する
   */
  function proceedToNextWave(state, rng) {
    if (state.phase !== 'SALVAGE' && state.phase !== 'VICTORY') {
      return { ok: false, error: '現在は次のセクターへ進めません。' };
    }
    if (getLivingAllies(state).length === 0) {
      state.phase = 'DEFEAT';
      return { ok: false, error: '生存している味方機体がいません。' };
    }

    const randomFn = getRng(rng);
    state.salvagePool = [];
    state.wave += 1;
    state.turn = 1;
    state.endlessMode = state.wave > CONFIG.BOSS_WAVE;

    const waveInfo = ArkData.createWaveEnemies(state.wave, randomFn);
    state.waveTitle = waveInfo.title;
    state.enemies = waveInfo.enemies;
    state.phase = 'PLAYER';

    appendLog(state, 'system', '=== ' + state.waveTitle + ' に進入 ===');
    drawTurnSkills(state, randomFn);
    return { ok: true, wave: state.wave, phase: state.phase };
  }

  return {
    createGameState: createGameState,
    rerollStarterDraft: rerollStarterDraft,
    confirmStarterDraft: confirmStarterDraft,
    drawTurnSkills: drawTurnSkills,
    setAllyTarget: setAllyTarget,
    useItem: useItem,
    getEmergencyOverclockCost: getEmergencyOverclockCost,
    useEmergencyOverclock: useEmergencyOverclock,
    executePlayerPhase: executePlayerPhase,
    executeEnemyPhase: executeEnemyPhase,
    installSalvagedEgo: installSalvagedEgo,
    discardSalvagedEgo: discardSalvagedEgo,
    uninstallEgo: uninstallEgo,
    completeVictory: completeVictory,
    proceedToNextWave: proceedToNextWave,
    getEnemyRecruitChance: getEnemyRecruitChance,
    getLivingAllies: getLivingAllies,
    getLivingEnemies: getLivingEnemies
  };
}));
