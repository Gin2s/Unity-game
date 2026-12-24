(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    const balance = require('../balance.js');
    module.exports = factory(balance);
  } else {
    root.ArkData = factory(root.ArkBalance || {});
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (ArkBalance) {
  'use strict';

  const balance = ArkBalance && typeof ArkBalance === 'object' ? ArkBalance : {};

  // balance.js で一部項目が省略されても安全に動くようフォールバック用既定値を用意する
  const DEFAULT_BUG_GLITCH = {
    weights: {
      void_whiff: 22,
      misfire: 20,
      aoe_overflow: 20,
      expose_crash: 16,
      bug_spread: 12,
      mis_assist: 10
    },
    aoe_overflow: {
      allyDamageRatio: 0.45,
      allyMinDamage: 4,
      enemyDamageRatio: 0.7,
      enemyMinDamage: 6,
      selfDamageRatio: 0.5,
      selfMinDamage: 6
    },
    void_whiff: {
      recoilChance: 0.4,
      unstableAlwaysRecoil: true,
      recoilDamageMultiplier: 0.85,
      minRecoilDamage: 6
    },
    misfire: {
      damageRatio: 0.8,
      minDamage: 10,
      preferOtherEnemy: true
    },
    expose_crash: {
      stripShield: true,
      vulnerableTurns: 1
    },
    bug_spread: {
      spreadBugAdd: 18,
      soloSelfBugAdd: 18
    },
    mis_assist: {
      shieldAmount: 10,
      healAmount: 0
    }
  };

  function mergeBugGlitch(rawGlitch) {
    const src = rawGlitch && typeof rawGlitch === 'object' ? rawGlitch : {};
    const merged = {};
    Object.keys(DEFAULT_BUG_GLITCH).forEach(function (sectionKey) {
      merged[sectionKey] = Object.assign(
        {},
        DEFAULT_BUG_GLITCH[sectionKey],
        src[sectionKey] && typeof src[sectionKey] === 'object' ? src[sectionKey] : {}
      );
    });
    return merged;
  }

  function mergeKnownKeys(defaults, source) {
    if (!source || typeof source !== 'object') {
      return defaults;
    }
    const out = Object.assign({}, defaults);
    Object.keys(defaults).forEach(function (key) {
      const val = source[key];
      if (val !== undefined && val !== null) {
        out[key] = Array.isArray(val) ? val.slice() : val;
      }
    });
    return out;
  }

  // ゲーム全体のバランス調整定数（本体は prototype/balance.js で管理しここで安全統合する）
  const DEFAULT_CONFIG = {
    MAX_ALLIES: 3,
    BASE_EGO_SLOTS: 3,
    MAX_EGO_SLOTS: 6,
    MAX_PARTS_PER_ALLY: 3,
    PART_DROP_CHANCE: 0.4,
    BOSS_PART_DROP_CHANCE: 1.0,
    DRAFT_OFFER_COUNT: 6,
    DRAFT_PICK_COUNT: 3,
    ENEMY_RECRUIT_BASE_CHANCE: 0.075,
    ENEMY_RECRUIT_BUG_FACTOR: 0.0025,
    ENEMY_RECRUIT_LOGIC_BOMB_BONUS: 0.1,
    ENEMY_RECRUIT_MAX_CHANCE: 0.45,
    FIRST_RECRUIT_GUARANTEE_UNTIL_ENCOUNTER: 1,
    BOSS_RECRUIT_RATE_MULTIPLIER: 0.35,
    BOSS_RECRUIT_MAX_CHANCE: 0.30,
    SYNC_ANCHOR_RECRUIT_BONUS: 0.15,
    SYNC_ANCHOR_INITIAL_COUNT: 1,
    SYNC_ANCHOR_BOSS_REWARD: 1,
    DISMANTLE_HEAL_RATIO: 0.12,
    DISMANTLE_BOSS_HEAL_RATIO: 0.25,
    DISMANTLE_HIGH_GEN_THRESHOLD: 3,
    RECRUIT_HP_RATIO: 0.7,
    RECRUIT_INITIAL_SHIELD: 10,
    OVERCLOCK_POWER_MULTIPLIER: 1.35,
    EMERGENCY_OC_HP_COST_RATIO: 0.25,
    EMERGENCY_OC_POWER_MULTIPLIER: 1.45,
    AMP_POWER_MULTIPLIER: 1.6,
    VULNERABLE_MULTIPLIER: 1.35,
    HEAL_ITEM_AMOUNT: 22,
    NATURAL_ULTIMATE_CHANCE: 0.15,
    ENEMY_BASE_BUG_RATE_MULTIPLIER: 1.0,
    GLITCH_VOID_RATIO: 0.22,
    VOID_RECOIL_CHANCE: 0.4,
    BUG_DECAY_PER_TURN: 8,
    LOGIC_BOMB_DAMAGE: 22,
    BETWEEN_WAVE_HEAL_RATIO: 0.1,
    MAX_SHIELD: 35,
    MIN_BUG_RATE: 5,
    MAX_BUG_RATE: 80,
    BOSS_WAVE: 4,
    BOSS_ENCOUNTER_CHANCES: [0, 0.35, 0.7, 1.0],
    MAX_ENCOUNTERS_PER_SECTOR: 4,
    REST_AUTO_HEAL_RATIO: 0.3,
    REST_ACTION_LIMIT: 2,
    REST_REINFORCE_MAX_HP_BONUS: 15,
    SECTOR_SCALING: [
      { hpMult: 1.0, atkMult: 1.0, bossStartShield: 0 },
      { hpMult: 1.35, atkMult: 1.08, bossStartShield: 16 },
      { hpMult: 1.85, atkMult: 1.18, bossStartShield: 24 },
      { hpMult: 2.45, atkMult: 1.28, bossStartShield: 32 }
    ],
    ENCOUNTER_HP_STEP: 0.12,
    ENCOUNTER_ATK_STEP: 0.05,
    ENDLESS_HP_GROWTH: 1.3,
    ENDLESS_ATK_GROWTH: 1.12,
    ENDLESS_BOSS_START_SHIELD: 35
  };

  const DEFAULT_RECRUIT_GENERATIONS = {
    sectors: [
      { gen: 1, label: 'Gen-1', maxHpCap: 95, hpScale: 0.90, powerBonus: 0.00, baseEgoSlots: 3, initShield: 8 },
      { gen: 2, label: 'Gen-2', maxHpCap: 130, hpScale: 0.95, powerBonus: 0.08, baseEgoSlots: 3, initShield: 12 },
      { gen: 3, label: 'Gen-3', maxHpCap: 165, hpScale: 0.95, powerBonus: 0.18, baseEgoSlots: 4, initShield: 16 },
      { gen: 4, label: 'Gen-4', maxHpCap: 200, hpScale: 0.95, powerBonus: 0.28, baseEgoSlots: 4, initShield: 20 }
    ],
    endless: { gen: 5, label: 'Gen-EX', maxHpCap: 230, hpScale: 0.95, powerBonus: 0.35, baseEgoSlots: 4, initShield: 24 },
    bossBonus: { maxHpBonus: 40, powerBonus: 0.15, minEgoSlots: 4, initShieldBonus: 8 }
  };

  function mergeRecruitGenerations(rawGen) {
    const src = rawGen && typeof rawGen === 'object' ? rawGen : {};
    const sectors = DEFAULT_RECRUIT_GENERATIONS.sectors.map(function (def, idx) {
      const override = Array.isArray(src.sectors) && src.sectors[idx] && typeof src.sectors[idx] === 'object'
        ? src.sectors[idx]
        : {};
      return Object.assign({}, def, override);
    });
    return {
      sectors: sectors,
      endless: Object.assign({}, DEFAULT_RECRUIT_GENERATIONS.endless, src.endless && typeof src.endless === 'object' ? src.endless : {}),
      bossBonus: Object.assign({}, DEFAULT_RECRUIT_GENERATIONS.bossBonus, src.bossBonus && typeof src.bossBonus === 'object' ? src.bossBonus : {})
    };
  }

  let CONFIG = mergeKnownKeys(DEFAULT_CONFIG, balance.BUG_SYSTEM);
  CONFIG = mergeKnownKeys(CONFIG, balance.RECRUIT_AND_DROPS);
  CONFIG = mergeKnownKeys(CONFIG, balance.COMBAT_AND_SLOTS);
  CONFIG = mergeKnownKeys(CONFIG, balance.SECTOR_PROGRESSION);
  CONFIG.BUG_GLITCH = mergeBugGlitch(balance.BUG_GLITCH);
  CONFIG.RECRUIT_GENERATIONS = mergeRecruitGenerations(balance.RECRUIT_GENERATIONS);

  // 旧定数キーを参照する既存ロジックやテストとの後方互換を保つ
  CONFIG.VOID_RECOIL_CHANCE = CONFIG.BUG_GLITCH.void_whiff.recoilChance;
  const rawWeights = CONFIG.BUG_GLITCH.weights || {};
  const totalGlitchWeight = Object.keys(rawWeights).reduce(function (acc, k) {
    const n = Number(rawWeights[k]);
    return acc + (Number.isFinite(n) && n > 0 ? n : 0);
  }, 0);
  const voidWeight = Math.max(0, Number(rawWeights.void_whiff) || 0);
  CONFIG.GLITCH_VOID_RATIO = totalGlitchWeight > 0 ? voidWeight / totalGlitchWeight : 1;

  const ENEMY_BASE_BUG_RATES = Object.assign(
    {},
    balance.ENEMY_BASE_BUG_RATES && typeof balance.ENEMY_BASE_BUG_RATES === 'object'
      ? balance.ENEMY_BASE_BUG_RATES
      : {}
  );

  /**
   * 敵テンプレートの基礎バグ度を balance.js の個別値・全体倍率・上下限で解決する
   */
  function resolveEnemyBaseBugRate(templateId, fallbackRate) {
    const custom = ENEMY_BASE_BUG_RATES[templateId];
    const base = typeof custom === 'number' && Number.isFinite(custom)
      ? custom
      : (typeof fallbackRate === 'number' && Number.isFinite(fallbackRate) ? fallbackRate : CONFIG.MIN_BUG_RATE);
    const mult = typeof CONFIG.ENEMY_BASE_BUG_RATE_MULTIPLIER === 'number' && Number.isFinite(CONFIG.ENEMY_BASE_BUG_RATE_MULTIPLIER)
      ? CONFIG.ENEMY_BASE_BUG_RATE_MULTIPLIER
      : 1.0;
    const scaled = Math.round(base * mult);
    return Math.max(CONFIG.MIN_BUG_RATE, Math.min(CONFIG.MAX_BUG_RATE, scaled));
  }

  // ボス撃破後の整備ドック（休憩フェーズ）で2つまで選べる整備アクション定義
  const REST_ACTIONS = {
    full_repair: {
      id: 'full_repair',
      name: '精密オーバーホール',
      shortName: '全機HP100%修復',
      requiresAllyTarget: false,
      description: '生存しているすべての味方機体のHPを最大値まで完全修復する。'
    },
    supply_drop: {
      id: 'supply_drop',
      name: '戦術物資の緊急補充',
      shortName: '全アイテム+1',
      requiresAllyTarget: false,
      description: '全アイテム（解除セル・再ドロー・ブースター・修復ゲル・同期アンカー）を各1個補充する。'
    },
    forge_part: {
      id: 'forge_part',
      name: 'ジャンク工房精製',
      shortName: '改造パーツ+1',
      requiresAllyTarget: false,
      description: '回収ジャンクから改造パーツを1個精製し、パーツインベントリへ追加する。'
    },
    reinforce_frame: {
      id: 'reinforce_frame',
      name: 'フレーム補強溶接',
      shortName: '単機最大HP+15',
      requiresAllyTarget: true,
      description: '指定した生存味方機体1機の最大HPと現在HPを恒久的に+15底上げする。'
    }
  };

  // セクターごとのドット背景・環境ビジュアルテーマ定義
  const SECTOR_THEMES = {
    factory: {
      key: 'factory',
      camCode: 'CAM-01',
      bgPath: 'visual/backgrounds/sector1_factory.png',
      ambientLabel: '錆廃工場 // CYAN VAPOR'
    },
    network: {
      key: 'network',
      camCode: 'CAM-02',
      bgPath: 'visual/backgrounds/sector2_network.png',
      ambientLabel: '汚染サーバー層 // GLITCH NOISE'
    },
    corridor: {
      key: 'corridor',
      camCode: 'CAM-03',
      bgPath: 'visual/backgrounds/sector3_corridor.png',
      ambientLabel: '装甲隔壁回廊 // SPARK ALERT'
    },
    core: {
      key: 'core',
      camCode: 'CAM-04',
      bgPath: 'visual/backgrounds/sector4_core.png',
      ambientLabel: '中枢演算コア // ARK ZERO LINK'
    },
    endless: {
      key: 'endless',
      camCode: 'CAM-XX',
      bgPath: 'visual/backgrounds/sector5_endless.png',
      ambientLabel: '深層電脳亀裂 // VOID SECTOR'
    }
  };

  // 改造パーツ定義（敵撃破で拾得し味方機体へ最大3個まで装着可能）
  const PARTS = {
    memory_expander: {
      id: 'memory_expander',
      name: '拡張メモリ・ラック',
      shortName: '枠+1/大技+5%',
      effects: { slotBonus: 1, ultimateChanceBonus: 0.05 },
      description: '自我スロット分母+1（最大6）、偶発★大技率+5%。'
    },
    titanium_chassis: {
      id: 'titanium_chassis',
      name: '増設装甲フレーム',
      shortName: '最大HP+30',
      effects: { maxHpBonus: 30 },
      description: '最大HP+30＆現在HP+30。'
    },
    dual_core_cpu: {
      id: 'dual_core_cpu',
      name: 'デュアルコア演算器',
      shortName: '2回ドロー',
      effects: { drawCountBonus: 1 },
      description: '1ターンに2回ドローし、好きな方の技を選択して実行できる（最大3択）。'
    },
    overclock_capacitor: {
      id: 'overclock_capacitor',
      name: '過負荷コンデンサ',
      shortName: '威力+20%/OC軽減',
      effects: { powerBonus: 0.2, emergencyCostDiscount: 0.05 },
      description: '全技の威力・効果+20%、非常解除のHP消費を5%軽減。'
    },
    hijack_antenna: {
      id: 'hijack_antenna',
      name: '乗っ取り同調アンテナ',
      shortName: '加入+8%/ハック+6',
      effects: { recruitChanceBonus: 0.08, hackBugBonus: 6 },
      description: '部隊全体の敵乗っ取り加入率+8%、装着機のハック時バグ度+6%。'
    },
    auto_barrier_unit: {
      id: 'auto_barrier_unit',
      name: '自動バリア生成器',
      shortName: '毎T盾+8',
      effects: { turnStartShield: 8 },
      description: '装着時および毎ターン開始時にシールド+8を自動展開。'
    },
    noise_converter: {
      id: 'noise_converter',
      name: 'ノイズ変換コンバータ',
      shortName: 'ノイズ→盾+14/威+10',
      effects: { noiseShieldBonus: 14, noisePowerBonus: 10 },
      description: 'ノイズ技・空き枠・ジャミング実行時、威力+10かつ自身にシールド+14を変換展開。'
    },
    glitch_harvester: {
      id: 'glitch_harvester',
      name: 'バグ共鳴ハーベスタ',
      shortName: 'バグ暴走で全機HP+6',
      effects: { glitchSquadHeal: 6 },
      description: '敵がバグ誤作動を起こすたび、生存中の味方全体のHPを+6修復する（重複可）。'
    },
    vuln_amplifier: {
      id: 'vuln_amplifier',
      name: '弱点解析モジュール',
      shortName: '脆弱+25%/大技+5%',
      effects: { vulnerableExtraBonus: 0.25, ultimateChanceBonus: 0.05 },
      description: '脆弱状態の敵への与ダメージ倍率を+25%（1.35x→1.60x）、偶発★大技率+5%。'
    },
    shield_surge_coil: {
      id: 'shield_surge_coil',
      name: '防壁連動コイル',
      shortName: '盾10+で威+25%/毎T盾+4',
      effects: { shieldedPowerBonus: 0.25, turnStartShield: 4 },
      description: '毎ターン開始時にシールド+4。自身のシールドが10以上の間、全技の威力・効果+25%。'
    }
  };

  // 初期ドラフトで序盤から出るとバランスが崩壊する後半・ボス級自我は除外する
  const DRAFT_EXCLUDED_EGO_IDS = [
    'ego_ark_zero',
    'ego_executioner',
    'ego_sentinel',
    'ego_mirror',
    'ego_scrap_titan',
    'ego_worm_mother',
    'ego_valkyrie',
    'ego_railgun',
    'ego_shredder',
    'ego_prism',
    'ego_reaper'
  ];

  // 自我スロットが埋まっていない空き枠を引いたときに出る弱い攻撃（強い手札のみの固定化を防ぐ）
  const EMPTY_SLOT_SKILL = {
    id: 'empty_slot_strike',
    name: '基礎打撃（空き枠）',
    type: 'attack',
    targetType: 'single_enemy',
    power: 8,
    shield: 0,
    heal: 0,
    bugDelta: 0,
    vulnerableTurns: 0,
    applyLogicBomb: false,
    ignoreShield: false,
    isNoise: true,
    isEmptySlot: true,
    isUltimate: false,
    description: '【未搭載枠】自我が入っていないスロット。敵1体にわずか8ダメージ。回収した自我で枠を埋めよう。'
  };

  // 敵のジャミング攻撃によって味方の次ターンドロー枠が1ターンだけ汚染されたときに差し込まれる妨害技
  const JAMMED_SLOT_SKILL = {
    id: 'jammed_slot_noise',
    name: '通信ジャミング（汚染）',
    type: 'attack',
    targetType: 'single_enemy',
    power: 6,
    shield: 0,
    heal: 0,
    bugDelta: 0,
    vulnerableTurns: 0,
    applyLogicBomb: false,
    ignoreShield: false,
    isNoise: true,
    isEmptySlot: false,
    isJammed: true,
    isUltimate: false,
    description: '【ジャミング汚染】敵の妨害波でスロットが汚染された。敵1体に6ダメージ（再ドロー・解除セル・ノイズ変換で対処可）。'
  };

  // アイテム定義（プレイヤー・フェーズで任意に使用可能）
  const ITEMS = {
    overclock: {
      id: 'overclock',
      name: 'リミッター解除セル',
      shortName: '解除セル',
      initialCount: 2,
      waveReward: 1,
      description: '対象機体のリミッターを解除し、搭載自我の中から好きな★大技を確定発動＋威力1.35倍にする。'
    },
    reroll: {
      id: 'reroll',
      name: '再ドローチップ',
      shortName: '再ドロー',
      initialCount: 3,
      waveReward: 1,
      description: '手札事故を解消するため、対象機体の今ターンの技を別の自我から引き直す。'
    },
    amp: {
      id: 'amp',
      name: '出力ブースター',
      shortName: 'ブースター',
      initialCount: 2,
      waveReward: 0,
      description: '対象機体の今ターンの技の威力・回復・シールド・ハック出力を1.6倍に増幅する。'
    },
    heal: {
      id: 'heal',
      name: '緊急修復ゲル',
      shortName: '修復ゲル',
      initialCount: 1,
      waveReward: 1,
      description: '生存中の味方1機のHPを22回復する（永久ロストした機体には使用不可）。'
    },
    sync_anchor: {
      id: 'sync_anchor',
      name: '同期アンカー',
      shortName: '同期アンカー',
      targetKind: 'enemy',
      initialCount: CONFIG.SYNC_ANCHOR_INITIAL_COUNT,
      waveReward: CONFIG.SYNC_ANCHOR_BOSS_REWARD,
      description:
        '照準中の敵1体（ボス含む）へ同期ピンを打ち込み、撃破時の乗っ取り同期率を+' +
        Math.round((CONFIG.SYNC_ANCHOR_RECRUIT_BONUS || 0.15) * 100) +
        '%引き上げる（1体1回）。'
    }
  };

  // ボス機体を低確率で鹵獲した際に備わる固有フレーム特性（パッシブ）
  const BOSS_FRAME_TRAITS = {
    scrap_titan: {
      name: '廃鉄重装甲炉',
      shortName: '毎T盾+10',
      effects: { turnStartShield: 10 },
      description: '毎ターン開始時に自動でシールド+10を展開する。'
    },
    worm_mother: {
      name: '寄生演算母核',
      shortName: 'ハック+8/大技+8%',
      effects: { hackBugBonus: 8, ultimateChanceBonus: 0.08 },
      description: 'ハック時バグ度+8%、偶発★大技率+8%。'
    },
    valkyrie_frame: {
      name: '高速戦乙女演算',
      shortName: '常時2回ドロー',
      effects: { drawCountBonus: 1 },
      description: 'パーツなしで毎ターン2回ドローして技を選択できる。'
    },
    ark_zero: {
      name: '中枢支配権限',
      shortName: '出力+20%/毎T盾+8',
      effects: { powerBonus: 0.2, turnStartShield: 8 },
      description: '全技出力+20%、毎ターン開始時にシールド+8を展開する。'
    }
  };

  /**
   * 撃破時のセクター世代・ボス種別に応じて鹵獲機体のスペックと固有特性を算出する
   */
  function getRecruitSpecForEnemy(enemy, waveNumber) {
    const gens = CONFIG.RECRUIT_GENERATIONS || DEFAULT_RECRUIT_GENERATIONS;
    const wave = Math.max(1, Math.round(waveNumber || 1));
    const baseSpec = wave <= gens.sectors.length
      ? gens.sectors[wave - 1]
      : gens.endless;
    const isBoss = Boolean(enemy && enemy.isBoss);
    const bossBonus = gens.bossBonus || DEFAULT_RECRUIT_GENERATIONS.bossBonus;

    const maxHpCap = baseSpec.maxHpCap + (isBoss ? bossBonus.maxHpBonus : 0);
    const scaledEnemyHp = Math.round((enemy ? enemy.maxHp : 60) * baseSpec.hpScale) + (isBoss ? bossBonus.maxHpBonus : 0);
    const maxHp = Math.min(maxHpCap, Math.max(60, scaledEnemyHp));
    const hp = Math.max(1, Math.round(maxHp * CONFIG.RECRUIT_HP_RATIO));
    const initShield = Math.min(CONFIG.MAX_SHIELD, baseSpec.initShield + (isBoss ? bossBonus.initShieldBonus : 0));
    const powerBonus = Number((baseSpec.powerBonus + (isBoss ? bossBonus.powerBonus : 0)).toFixed(4));
    const egoSlots = Math.min(
      CONFIG.MAX_EGO_SLOTS,
      isBoss ? Math.max(baseSpec.baseEgoSlots, bossBonus.minEgoSlots) : baseSpec.baseEgoSlots
    );

    const rawTrait = isBoss && enemy && enemy.templateId ? BOSS_FRAME_TRAITS[enemy.templateId] : null;
    const frameTrait = rawTrait
      ? {
          name: rawTrait.name,
          shortName: rawTrait.shortName,
          effects: Object.assign({}, rawTrait.effects),
          description: rawTrait.description
        }
      : null;

    return {
      gen: baseSpec.gen,
      genLabel: baseSpec.label,
      maxHp: maxHp,
      hp: hp,
      initShield: initShield,
      powerBonus: powerBonus,
      egoSlots: egoSlots,
      isBossUnit: isBoss,
      frameTrait: frameTrait
    };
  }

  // 初期自我9種＋敵から回収できる自我12種（計21種）
  // 通常時は出力が抑えられた通常技だが、リミッター解除時は「本来の実力（★大技）」を出せる設計
  const EGOS = {
    // --- 初期自我（9種） ---
    vanguard_blade: {
      id: 'vanguard_blade',
      name: '剣聖プロトコル',
      role: 'attack',
      source: 'starter',
      description: '白兵戦に特化した標準戦闘自我。安定した単体火力を提供する。',
      normalSkill: {
        id: 'vanguard_blade_n',
        name: 'プラズマ・スラッシュ',
        type: 'attack',
        targetType: 'single_enemy',
        power: 24,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵1体に24ダメージ。'
      },
      ultimateSkill: {
        id: 'vanguard_blade_u',
        name: '★ブレイク・キャノン',
        type: 'attack',
        targetType: 'single_enemy',
        power: 54,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: true,
        description: '敵1体にシールド貫通54ダメージ。'
      }
    },
    aegis_core: {
      id: 'aegis_core',
      name: 'イージス・コア',
      role: 'support',
      source: 'starter',
      description: '防御演算を担う守護自我。味方の生存率を高め、永久ロストを防ぐ。',
      normalSkill: {
        id: 'aegis_core_n',
        name: 'バリア・パッチ',
        type: 'support',
        targetType: 'single_ally',
        power: 0,
        shield: 15,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '味方1機にシールド+15。'
      },
      ultimateSkill: {
        id: 'aegis_core_u',
        name: '★絶対イージス展開',
        type: 'support',
        targetType: 'all_allies',
        power: 0,
        shield: 22,
        heal: 8,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '生存中の味方全体にシールド+22、HP+8。'
      }
    },
    junk09: {
      id: 'junk09',
      name: 'ジャンク自我-09',
      role: 'chaos',
      source: 'starter',
      description: '旧世代の封印済みメモリ。通常時はノイズしか出ないが、リミッター解除で高出力兵器へ変貌する。',
      normalSkill: {
        id: 'junk09_n',
        name: '空砲ノイズ',
        type: 'attack',
        targetType: 'single_enemy',
        power: 6,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: true,
        isUltimate: false,
        description: '【手札事故】敵1体にわずか6ダメージ。リミッター解除で真価を発揮。'
      },
      ultimateSkill: {
        id: 'junk09_u',
        name: '★リミットブレイク・ゼロ',
        type: 'attack',
        targetType: 'single_enemy',
        power: 68,
        shield: 0,
        heal: 0,
        bugDelta: 10,
        vulnerableTurns: 2,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: true,
        description: '敵1体にシールド貫通68ダメージ＋脆弱(2T)＋バグ度+10%。'
      }
    },
    phantom_spike: {
      id: 'phantom_spike',
      name: 'ファントム・スパイク',
      role: 'attack',
      source: 'starter',
      description: '装甲の隙間を突く暗殺用自我。敵のシールドを無視して本体を削る。',
      normalSkill: {
        id: 'phantom_spike_n',
        name: '貫通ダガー',
        type: 'attack',
        targetType: 'single_enemy',
        power: 20,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: false,
        description: '敵1体にシールド貫通20ダメージ。'
      },
      ultimateSkill: {
        id: 'phantom_spike_u',
        name: '★零式ファントム・ピアース',
        type: 'attack',
        targetType: 'single_enemy',
        power: 60,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 1,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: true,
        description: '敵1体にシールド貫通60ダメージ＋脆弱(1T)。'
      }
    },
    hex_intruder: {
      id: 'hex_intruder',
      name: 'ヘックス侵入者',
      role: 'hack',
      source: 'starter',
      description: '敵の認識ルーチンを書き換えてバグ度（誤爆率）を跳ね上げる電脳戦自我。',
      normalSkill: {
        id: 'hex_intruder_n',
        name: 'バグ・インジェクト',
        type: 'hack',
        targetType: 'single_enemy',
        power: 10,
        shield: 0,
        heal: 0,
        bugDelta: 20,
        vulnerableTurns: 2,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵1体に10ダメージ＋バグ度+20%＋脆弱(2T)。'
      },
      ultimateSkill: {
        id: 'hex_intruder_u',
        name: '★カーネル・クラッシュ',
        type: 'hack',
        targetType: 'single_enemy',
        power: 26,
        shield: 0,
        heal: 0,
        bugDelta: 38,
        vulnerableTurns: 2,
        applyLogicBomb: true,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '敵1体に26ダメージ＋バグ度+38%＋脆弱(2T)＋論理爆弾付与。'
      }
    },
    glitch_frag: {
      id: 'glitch_frag',
      name: 'グリッチの断片',
      role: 'chaos',
      source: 'starter',
      description: '破損セクタから拾った未知の自我。通常時は不発気味だが、解除すると敵全体を狂わせる。',
      normalSkill: {
        id: 'glitch_frag_n',
        name: 'メモリ・リーク',
        type: 'hack',
        targetType: 'single_enemy',
        power: 4,
        shield: 0,
        heal: 0,
        bugDelta: 10,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: true,
        isUltimate: false,
        description: '【手札事故】敵1体に4ダメージ＋バグ度+10%。'
      },
      ultimateSkill: {
        id: 'glitch_frag_u',
        name: '★カオス・オーバーライド',
        type: 'hack',
        targetType: 'all_enemies',
        power: 34,
        shield: 0,
        heal: 0,
        bugDelta: 30,
        vulnerableTurns: 1,
        applyLogicBomb: true,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '敵全体に34ダメージ＋バグ度+30%＋脆弱(1T)＋論理爆弾付与。'
      }
    },
    repair_daemon: {
      id: 'repair_daemon',
      name: '修復デーモン',
      role: 'support',
      source: 'starter',
      description: '機体ナノマシンの制御自我。ダメージを受けた味方を立て直す。',
      normalSkill: {
        id: 'repair_daemon_n',
        name: 'ナノ・リペア',
        type: 'support',
        targetType: 'single_ally',
        power: 0,
        shield: 4,
        heal: 14,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '味方1機のHP+14、シールド+4。'
      },
      ultimateSkill: {
        id: 'repair_daemon_u',
        name: '★緊急システム再起動',
        type: 'support',
        targetType: 'all_allies',
        power: 0,
        shield: 10,
        heal: 20,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '生存中の味方全体のHP+20、シールド+10。'
      }
    },
    logic_weaver: {
      id: 'logic_weaver',
      name: '論理爆弾ウィーバー',
      role: 'hack',
      source: 'starter',
      description: '敵のバグ誤作動時に起爆するトラップコードを埋め込む特殊自我。',
      normalSkill: {
        id: 'logic_weaver_n',
        name: '論理爆弾インジェクト',
        type: 'hack',
        targetType: 'single_enemy',
        power: 8,
        shield: 0,
        heal: 0,
        bugDelta: 16,
        vulnerableTurns: 0,
        applyLogicBomb: true,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵1体に8ダメージ＋バグ度+16%＋論理爆弾(誤作動時22追加ダメ)。'
      },
      ultimateSkill: {
        id: 'logic_weaver_u',
        name: '★連鎖バグ・カスケード',
        type: 'hack',
        targetType: 'all_enemies',
        power: 22,
        shield: 0,
        heal: 0,
        bugDelta: 26,
        vulnerableTurns: 0,
        applyLogicBomb: true,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '敵全体に22ダメージ＋バグ度+26%＋全員に論理爆弾付与。'
      }
    },
    pulse_turret: {
      id: 'pulse_turret',
      name: 'パルス砲手AI',
      role: 'attack',
      source: 'starter',
      description: '中距離射撃と軽微な妨害電波を兼ね備えた汎用自我。',
      normalSkill: {
        id: 'pulse_turret_n',
        name: 'パルス連射',
        type: 'attack',
        targetType: 'single_enemy',
        power: 18,
        shield: 0,
        heal: 0,
        bugDelta: 8,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵1体に18ダメージ＋バグ度+8%。'
      },
      ultimateSkill: {
        id: 'pulse_turret_u',
        name: '★高出力プラズマ斉射',
        type: 'attack',
        targetType: 'all_enemies',
        power: 34,
        shield: 0,
        heal: 0,
        bugDelta: 12,
        vulnerableTurns: 1,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '敵全体に34ダメージ＋バグ度+12%＋脆弱(1T)。'
      }
    },

    // --- 敵から回収できるバックアップ自我（12種） ---
    ego_berserker: {
      id: 'ego_berserker',
      name: '狂戦士AI [サルベージ]',
      role: 'attack',
      source: 'enemy',
      description: '暴走ドローンから抜いた戦闘自我。高火力の直接攻撃を叩き込む。',
      normalSkill: {
        id: 'ego_berserker_n',
        name: '暴走斬撃',
        type: 'attack',
        targetType: 'single_enemy',
        power: 29,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵1体に29ダメージ。'
      },
      ultimateSkill: {
        id: 'ego_berserker_u',
        name: '★殲滅プロトコル',
        type: 'attack',
        targetType: 'single_enemy',
        power: 70,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 1,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '敵1体に70ダメージ＋脆弱(1T)。'
      }
    },
    ego_scrambler: {
      id: 'ego_scrambler',
      name: '妨害電脳 [サルベージ]',
      role: 'hack',
      source: 'enemy',
      description: '敵偵察機の電子妨害自我。相手の照準エラー率を大きく引き上げる。',
      normalSkill: {
        id: 'ego_scrambler_n',
        name: '照準ジャミング',
        type: 'hack',
        targetType: 'single_enemy',
        power: 12,
        shield: 0,
        heal: 0,
        bugDelta: 25,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵1体に12ダメージ＋バグ度+25%。'
      },
      ultimateSkill: {
        id: 'ego_scrambler_u',
        name: '★全域バグ汚染',
        type: 'hack',
        targetType: 'all_enemies',
        power: 18,
        shield: 0,
        heal: 0,
        bugDelta: 35,
        vulnerableTurns: 1,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '敵全体に18ダメージ＋バグ度+35%＋脆弱(1T)。'
      }
    },
    ego_fortress: {
      id: 'ego_fortress',
      name: '重装甲OS [サルベージ]',
      role: 'support',
      source: 'enemy',
      description: '装甲タレットの防衛自我。分厚いシールドを即座に生成する。',
      normalSkill: {
        id: 'ego_fortress_n',
        name: '複合装甲展開',
        type: 'support',
        targetType: 'single_ally',
        power: 0,
        shield: 20,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '味方1機にシールド+20。'
      },
      ultimateSkill: {
        id: 'ego_fortress_u',
        name: '★絶対防衛壁',
        type: 'support',
        targetType: 'all_allies',
        power: 0,
        shield: 28,
        heal: 6,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '生存中の味方全体にシールド+28、HP+6。'
      }
    },
    ego_sniper: {
      id: 'ego_sniper',
      name: '精密狙撃AI [サルベージ]',
      role: 'attack',
      source: 'enemy',
      description: 'スナイパー機の照準自我。シールドを貫通して確実にコアを撃ち抜く。',
      normalSkill: {
        id: 'ego_sniper_n',
        name: '装甲貫通弾',
        type: 'attack',
        targetType: 'single_enemy',
        power: 26,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: false,
        description: '敵1体にシールド貫通26ダメージ。'
      },
      ultimateSkill: {
        id: 'ego_sniper_u',
        name: '★衛星狙撃レーザー',
        type: 'attack',
        targetType: 'single_enemy',
        power: 72,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: true,
        description: '敵1体にシールド貫通72ダメージ。'
      }
    },
    ego_bomber: {
      id: 'ego_bomber',
      name: '論理爆撃機 [サルベージ]',
      role: 'hack',
      source: 'enemy',
      description: '自爆型ユニットの起爆制御自我。ダメージと論理爆弾を同時にばら撒く。',
      normalSkill: {
        id: 'ego_bomber_n',
        name: '遅延爆弾設置',
        type: 'hack',
        targetType: 'single_enemy',
        power: 14,
        shield: 0,
        heal: 0,
        bugDelta: 18,
        vulnerableTurns: 0,
        applyLogicBomb: true,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵1体に14ダメージ＋バグ度+18%＋論理爆弾付与。'
      },
      ultimateSkill: {
        id: 'ego_bomber_u',
        name: '★大規模論理爆発',
        type: 'hack',
        targetType: 'all_enemies',
        power: 30,
        shield: 0,
        heal: 0,
        bugDelta: 26,
        vulnerableTurns: 0,
        applyLogicBomb: true,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '敵全体に30ダメージ＋バグ度+26%＋全員に論理爆弾付与。'
      }
    },
    ego_leech: {
      id: 'ego_leech',
      name: 'リソース再配分 [サルベージ]',
      role: 'support',
      source: 'enemy',
      description: '保守ドローンの修復アルゴリズム。大きな回復力を持つ。',
      normalSkill: {
        id: 'ego_leech_n',
        name: '強制修復パッチ',
        type: 'support',
        targetType: 'single_ally',
        power: 0,
        shield: 4,
        heal: 18,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '味方1機のHP+18、シールド+4。'
      },
      ultimateSkill: {
        id: 'ego_leech_u',
        name: '★フル・リカバリ',
        type: 'support',
        targetType: 'all_allies',
        power: 0,
        shield: 10,
        heal: 24,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '生存中の味方全体のHP+24、シールド+10。'
      }
    },
    ego_corruptor: {
      id: 'ego_corruptor',
      name: '汚染ウイルス [サルベージ]',
      role: 'hack',
      source: 'enemy',
      description: '感染機体から抽出したウイルス自我。脆弱とバグを同時に広げる。',
      normalSkill: {
        id: 'ego_corruptor_n',
        name: '深層メモリ破壊',
        type: 'hack',
        targetType: 'single_enemy',
        power: 15,
        shield: 0,
        heal: 0,
        bugDelta: 22,
        vulnerableTurns: 2,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵1体に15ダメージ＋バグ度+22%＋脆弱(2T)。'
      },
      ultimateSkill: {
        id: 'ego_corruptor_u',
        name: '★パンデミック・バグ',
        type: 'hack',
        targetType: 'all_enemies',
        power: 24,
        shield: 0,
        heal: 0,
        bugDelta: 40,
        vulnerableTurns: 2,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '敵全体に24ダメージ＋バグ度+40%＋脆弱(2T)。'
      }
    },
    ego_spark: {
      id: 'ego_spark',
      name: '過負荷コア [サルベージ]',
      role: 'chaos',
      source: 'enemy',
      description: '不安定炉心ユニットの制御自我。通常技から範囲攻撃が可能。',
      normalSkill: {
        id: 'ego_spark_n',
        name: '不安定放電',
        type: 'attack',
        targetType: 'all_enemies',
        power: 16,
        shield: 0,
        heal: 0,
        bugDelta: 10,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵全体に16ダメージ＋バグ度+10%。'
      },
      ultimateSkill: {
        id: 'ego_spark_u',
        name: '★臨界メルトダウン',
        type: 'attack',
        targetType: 'all_enemies',
        power: 46,
        shield: 0,
        heal: 0,
        bugDelta: 15,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: true,
        description: '敵全体にシールド貫通46ダメージ＋バグ度+15%。'
      }
    },
    ego_executioner: {
      id: 'ego_executioner',
      name: '処刑人OS [サルベージ]',
      role: 'attack',
      source: 'enemy',
      description: '重機動ハンターから回収した処刑自我。単体殲滅力が極めて高い。',
      normalSkill: {
        id: 'ego_executioner_n',
        name: '断頭プログラム',
        type: 'attack',
        targetType: 'single_enemy',
        power: 33,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵1体に33ダメージ。'
      },
      ultimateSkill: {
        id: 'ego_executioner_u',
        name: '★強制シャットダウン',
        type: 'attack',
        targetType: 'single_enemy',
        power: 84,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: true,
        description: '敵1体にシールド貫通84ダメージ。'
      }
    },
    ego_mirror: {
      id: 'ego_mirror',
      name: '擬態デーモン [サルベージ]',
      role: 'chaos',
      source: 'enemy',
      description: '撹乱型ファントムの自我。攻撃・バグ・脆弱を同時に与える。',
      normalSkill: {
        id: 'ego_mirror_n',
        name: '乱数シフト攻撃',
        type: 'attack',
        targetType: 'single_enemy',
        power: 21,
        shield: 0,
        heal: 0,
        bugDelta: 14,
        vulnerableTurns: 1,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵1体に21ダメージ＋バグ度+14%＋脆弱(1T)。'
      },
      ultimateSkill: {
        id: 'ego_mirror_u',
        name: '★位相崩壊アタック',
        type: 'attack',
        targetType: 'all_enemies',
        power: 40,
        shield: 0,
        heal: 0,
        bugDelta: 22,
        vulnerableTurns: 2,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '敵全体に40ダメージ＋バグ度+22%＋脆弱(2T)。'
      }
    },
    ego_sentinel: {
      id: 'ego_sentinel',
      name: '衛兵AI [サルベージ]',
      role: 'support',
      source: 'enemy',
      description: '中枢護衛機の支援自我。修復とシールド供給を両立する。',
      normalSkill: {
        id: 'ego_sentinel_n',
        name: '戦術バリア供給',
        type: 'support',
        targetType: 'single_ally',
        power: 0,
        shield: 18,
        heal: 8,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '味方1機にシールド+18、HP+8。'
      },
      ultimateSkill: {
        id: 'ego_sentinel_u',
        name: '★戦線再構築',
        type: 'support',
        targetType: 'all_allies',
        power: 0,
        shield: 22,
        heal: 18,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '生存中の味方全体にシールド+22、HP+18。'
      }
    },
    ego_ark_zero: {
      id: 'ego_ark_zero',
      name: 'アーク・ゼロ中枢 [サルベージ]',
      role: 'chaos',
      source: 'enemy',
      description: '中枢ボスから抜き取った最高位の自我。自機反動を代償に全敵を焼き払いバグで満たす。',
      normalSkill: {
        id: 'ego_ark_zero_n',
        name: '支配コード照射',
        type: 'attack',
        targetType: 'all_enemies',
        power: 42,
        shield: 0,
        heal: 0,
        bugDelta: 20,
        vulnerableTurns: 1,
        applyLogicBomb: false,
        ignoreShield: false,
        selfRecoil: 12,
        isNoise: false,
        isUltimate: false,
        description: '敵全体に42ダメージ＋バグ度+20%＋脆弱(1T)（反動：自機HP-12・最低HP1残し）。'
      },
      ultimateSkill: {
        id: 'ego_ark_zero_u',
        name: '★創世オーバーライト',
        type: 'attack',
        targetType: 'all_enemies',
        power: 64,
        shield: 0,
        heal: 0,
        bugDelta: 25,
        vulnerableTurns: 2,
        applyLogicBomb: true,
        ignoreShield: true,
        isNoise: false,
        isUltimate: true,
        description: '敵全体にシールド貫通64ダメージ＋バグ度+25%＋脆弱(2T)＋論理爆弾付与。'
      }
    },
    ego_scrap_titan: {
      id: 'ego_scrap_titan',
      name: '解体炉心AI [BOSS]',
      role: 'attack',
      source: 'enemy',
      description: '廃棄工場ボスから抽出した重解体AI。敵全体を重圧で粉砕する。',
      normalSkill: {
        id: 'ego_scrap_titan_n',
        name: 'クラッシャー・クロー',
        type: 'attack',
        targetType: 'single_enemy',
        power: 26,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 1,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵1体に26ダメージ＋脆弱(1T)を付与。'
      },
      ultimateSkill: {
        id: 'ego_scrap_titan_u',
        name: '★重機解体プレス',
        type: 'attack',
        targetType: 'all_enemies',
        power: 34,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 1,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: true,
        description: '敵全体にシールド貫通34ダメージ＋脆弱(1T)。'
      }
    },
    ego_worm_mother: {
      id: 'ego_worm_mother',
      name: '感染母体AI [BOSS]',
      role: 'hack',
      source: 'enemy',
      description: '汚染ネットワーク層ボスの自我。高密度のバグと論理爆弾をばら撒く。',
      normalSkill: {
        id: 'ego_worm_mother_n',
        name: 'ワーム拡散パルス',
        type: 'hack',
        targetType: 'all_enemies',
        power: 12,
        shield: 0,
        heal: 0,
        bugDelta: 18,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵全体に12ダメージ＋バグ度+18%。'
      },
      ultimateSkill: {
        id: 'ego_worm_mother_u',
        name: '★深層ワーム氾濫',
        type: 'hack',
        targetType: 'all_enemies',
        power: 28,
        shield: 0,
        heal: 0,
        bugDelta: 30,
        vulnerableTurns: 0,
        applyLogicBomb: true,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '敵全体に28ダメージ＋バグ度+30%＋論理爆弾付与。'
      }
    },
    ego_valkyrie: {
      id: 'ego_valkyrie',
      name: '戦乙女戦闘AI [BOSS]',
      role: 'attack',
      source: 'enemy',
      description: '暴走機甲回廊ボスの高機動演算自我。シールドを貫き戦場を殲滅する。',
      normalSkill: {
        id: 'ego_valkyrie_n',
        name: '蒼穹パイルランス',
        type: 'attack',
        targetType: 'single_enemy',
        power: 32,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: false,
        description: '敵1体にシールド貫通32ダメージ。'
      },
      ultimateSkill: {
        id: 'ego_valkyrie_u',
        name: '★蒼穹ランス・オーバードライブ',
        type: 'attack',
        targetType: 'all_enemies',
        power: 46,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 2,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: true,
        description: '敵全体にシールド貫通46ダメージ＋脆弱(2T)。'
      }
    },
    ego_welder: {
      id: 'ego_welder',
      name: '溶接制御AI [サルベージ]',
      role: 'attack',
      source: 'enemy',
      description: '工業用溶接機の加熱制御自我。装甲を溶かして脆弱を付与する。',
      normalSkill: {
        id: 'ego_welder_n',
        name: 'プラズマ溶断',
        type: 'attack',
        targetType: 'single_enemy',
        power: 20,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 1,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵1体に20ダメージ＋脆弱(1T)。'
      },
      ultimateSkill: {
        id: 'ego_welder_u',
        name: '★超高温メルトビーム',
        type: 'attack',
        targetType: 'single_enemy',
        power: 56,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 2,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: true,
        description: '敵1体にシールド貫通56ダメージ＋脆弱(2T)。'
      }
    },
    ego_leech_net: {
      id: 'ego_leech_net',
      name: '帯域寄生OS [サルベージ]',
      role: 'hack',
      source: 'enemy',
      description: '通信寄生ドローンの侵入自我。敵の帯域を奪いバグを広げる。',
      normalSkill: {
        id: 'ego_leech_net_n',
        name: 'ドレイン・ハック',
        type: 'hack',
        targetType: 'single_enemy',
        power: 13,
        shield: 0,
        heal: 0,
        bugDelta: 18,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵1体に13ダメージ＋バグ度+18%。'
      },
      ultimateSkill: {
        id: 'ego_leech_net_u',
        name: '★帯域乗っ取りパルス',
        type: 'hack',
        targetType: 'all_enemies',
        power: 26,
        shield: 0,
        heal: 0,
        bugDelta: 32,
        vulnerableTurns: 0,
        applyLogicBomb: true,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '敵全体に26ダメージ＋バグ度+32%＋全員に論理爆弾付与。'
      }
    },
    ego_firewall: {
      id: 'ego_firewall',
      name: '隔壁防壁OS [サルベージ]',
      role: 'support',
      source: 'enemy',
      description: 'サーバー隔壁機の防衛OS。強固なシールドを即座に展開する。',
      normalSkill: {
        id: 'ego_firewall_n',
        name: 'オート・ファイアウォール',
        type: 'support',
        targetType: 'single_ally',
        power: 0,
        shield: 22,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '味方1機にシールド+22。'
      },
      ultimateSkill: {
        id: 'ego_firewall_u',
        name: '★鉄壁ポート封鎖',
        type: 'support',
        targetType: 'all_allies',
        power: 0,
        shield: 30,
        heal: 8,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '生存中の味方全体にシールド+30、HP+8。'
      }
    },
    ego_railgun: {
      id: 'ego_railgun',
      name: '電磁砲手AI [サルベージ]',
      role: 'attack',
      source: 'enemy',
      description: '長距離レール機体の射撃自我。シールドを貫通する超高速弾を放つ。',
      normalSkill: {
        id: 'ego_railgun_n',
        name: '電磁貫通ショット',
        type: 'attack',
        targetType: 'single_enemy',
        power: 28,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: false,
        description: '敵1体にシールド貫通28ダメージ。'
      },
      ultimateSkill: {
        id: 'ego_railgun_u',
        name: '★超電磁レールキャノン',
        type: 'attack',
        targetType: 'single_enemy',
        power: 76,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 1,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: true,
        description: '敵1体にシールド貫通76ダメージ＋脆弱(1T)。'
      }
    },
    ego_cryo: {
      id: 'ego_cryo',
      name: '冷却制御AI [サルベージ]',
      role: 'support',
      source: 'enemy',
      description: '低温管理セントリーの制御自我。修復とシールド供給を安定して行う。',
      normalSkill: {
        id: 'ego_cryo_n',
        name: 'クールダウン修復',
        type: 'support',
        targetType: 'single_ally',
        power: 0,
        shield: 8,
        heal: 16,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '味方1機のHP+16、シールド+8。'
      },
      ultimateSkill: {
        id: 'ego_cryo_u',
        name: '★極低温スタシス保護',
        type: 'support',
        targetType: 'all_allies',
        power: 0,
        shield: 18,
        heal: 22,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: true,
        description: '生存中の味方全体のHP+22、シールド+18。'
      }
    },
    ego_shredder: {
      id: 'ego_shredder',
      name: '解体鋸AI [サルベージ]',
      role: 'attack',
      source: 'enemy',
      description: 'クローラー機の粉砕ルーチン。通常時はノイズ暴発のリスクがある一方、★大技の制圧力が極めて高い。',
      normalSkill: {
        id: 'ego_shredder_n',
        name: '暴走空転ノイズ',
        type: 'attack',
        targetType: 'single_enemy',
        power: 10,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: true,
        isUltimate: false,
        description: '【暴走ノイズ】刃が空転し敵1体に10ダメージ。超火力★大技狙いのハイリスク自我。'
      },
      ultimateSkill: {
        id: 'ego_shredder_u',
        name: '★全周シュレッド嵐',
        type: 'attack',
        targetType: 'all_enemies',
        power: 58,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 2,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: true,
        description: '敵全体にシールド貫通58ダメージ＋脆弱(2T)。'
      }
    },
    ego_prism: {
      id: 'ego_prism',
      name: '分光演算コア [サルベージ]',
      role: 'chaos',
      source: 'enemy',
      description: '中枢演算塔の分光アルゴリズム。敵全体にレーザーとバグを拡散させる。',
      normalSkill: {
        id: 'ego_prism_n',
        name: 'プリズム乱反射',
        type: 'attack',
        targetType: 'all_enemies',
        power: 18,
        shield: 0,
        heal: 0,
        bugDelta: 12,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵全体に18ダメージ＋バグ度+12%。'
      },
      ultimateSkill: {
        id: 'ego_prism_u',
        name: '★収束プリズム・ノヴァ',
        type: 'attack',
        targetType: 'all_enemies',
        power: 50,
        shield: 0,
        heal: 0,
        bugDelta: 20,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: true,
        description: '敵全体にシールド貫通50ダメージ＋バグ度+20%。'
      }
    },
    ego_reaper: {
      id: 'ego_reaper',
      name: '虚無刈取AI [サルベージ]',
      role: 'attack',
      source: 'enemy',
      description: '中枢防衛型死神機体の処刑自我。自機への反動と引き換えに防壁を貫通する超威力を放つ。',
      normalSkill: {
        id: 'ego_reaper_n',
        name: '虚無逆流サイズ',
        type: 'attack',
        targetType: 'single_enemy',
        power: 44,
        shield: 0,
        heal: 0,
        bugDelta: 10,
        vulnerableTurns: 0,
        applyLogicBomb: false,
        ignoreShield: true,
        selfRecoil: 14,
        isNoise: false,
        isUltimate: false,
        description: '敵1体にシールド貫通44ダメージ＋バグ度+10%（反動：自機HP-14・最低HP1残し）。'
      },
      ultimateSkill: {
        id: 'ego_reaper_u',
        name: '★虚無終焉リープ',
        type: 'attack',
        targetType: 'single_enemy',
        power: 105,
        shield: 0,
        heal: 0,
        bugDelta: 0,
        vulnerableTurns: 2,
        applyLogicBomb: false,
        ignoreShield: true,
        isNoise: false,
        isUltimate: true,
        description: '敵1体にシールド貫通105ダメージ＋脆弱(2T)。'
      }
    }
  };

  // 初期味方機体は1体から開始し、初期自我は開始時ドラフトでプレイヤーが3つ選ぶ
  const INITIAL_ALLIES = [
    {
      id: 'ally_1',
      code: 'ARK-01',
      name: 'ヴァンガード',
      roleLabel: '初期機体 / 汎用フレーム',
      maxHp: 105,
      iconPath: 'visual/ally_ark01.png',
      flipIcon: false,
      egoIds: []
    }
  ];

  // 敵テンプレート（23種：通常19種＋固有ボス4体）。各敵は3つのランダム行動パターンと固有ドットアイコンを持つ
  const ENEMY_TEMPLATES = {
    rust_drone: {
      templateId: 'rust_drone',
      name: '旧式暴走ドローン',
      hp: 52,
      baseBugRate: 24,
      salvageEgoId: 'ego_berserker',
      dropPartId: 'memory_expander',
      iconPath: 'visual/enemies/rust_drone.png',
      skills: [
        { id: 'rd_1', name: '錆びた回転刃', power: 14, recoilPower: 10, shield: 0, unstable: false },
        { id: 'rd_2', name: '無差別タックル', power: 19, recoilPower: 14, shield: 0, unstable: true },
        { id: 'rd_3', name: '破損サーボ連撃', power: 12, recoilPower: 9, shield: 0, unstable: false }
      ]
    },
    jammer_bit: {
      templateId: 'jammer_bit',
      name: 'ノイズ・ジャマー',
      hp: 46,
      baseBugRate: 30,
      salvageEgoId: 'ego_scrambler',
      dropPartId: 'dual_core_cpu',
      iconPath: 'visual/enemies/jammer_bit.png',
      skills: [
        { id: 'jb_1', name: 'スパーク照射', power: 12, recoilPower: 9, shield: 0, unstable: false },
        { id: 'jb_2', name: '高圧ジャミング波', power: 12, recoilPower: 12, shield: 4, jamAlly: true, unstable: true },
        { id: 'jb_3', name: '不規則レーザー', power: 14, recoilPower: 10, shield: 0, unstable: false }
      ]
    },
    scrap_turret: {
      templateId: 'scrap_turret',
      name: '廃棄防衛タレット',
      hp: 64,
      baseBugRate: 20,
      salvageEgoId: 'ego_fortress',
      dropPartId: 'titanium_chassis',
      iconPath: 'visual/enemies/scrap_turret.png',
      skills: [
        { id: 'st_1', name: '重機関砲掃射', power: 15, recoilPower: 11, shield: 0, unstable: false },
        { id: 'st_2', name: '装甲展開＆砲撃', power: 12, recoilPower: 9, shield: 14, unstable: false },
        { id: 'st_3', name: '過加熱徹甲弾', power: 21, recoilPower: 16, shield: 0, unstable: true }
      ]
    },
    glitch_sniper: {
      templateId: 'glitch_sniper',
      name: '欠陥スナイパー',
      hp: 68,
      baseBugRate: 26,
      salvageEgoId: 'ego_sniper',
      dropPartId: 'vuln_amplifier',
      iconPath: 'visual/enemies/glitch_sniper.png',
      skills: [
        { id: 'gs_1', name: '精密ライフル', power: 20, recoilPower: 13, shield: 0, unstable: false },
        { id: 'gs_2', name: '暴発レールガン', power: 28, recoilPower: 19, shield: 0, unstable: true },
        { id: 'gs_3', name: '跳弾ショット', power: 17, recoilPower: 11, shield: 0, unstable: false }
      ]
    },
    logic_bomber: {
      templateId: 'logic_bomber',
      name: '暴走ボマー',
      hp: 72,
      baseBugRate: 34,
      salvageEgoId: 'ego_bomber',
      dropPartId: 'glitch_harvester',
      iconPath: 'visual/enemies/logic_bomber.png',
      skills: [
        { id: 'lb_1', name: '不安定ミサイル', power: 19, recoilPower: 15, shield: 0, unstable: true },
        { id: 'lb_2', name: '焼夷クラスター', power: 11, recoilPower: 12, shield: 0, targetType: 'all_allies', unstable: false },
        { id: 'lb_3', name: '自爆突撃シークエンス', power: 26, recoilPower: 21, shield: 0, unstable: true }
      ]
    },
    mend_spider: {
      templateId: 'mend_spider',
      name: '保守スパイダー',
      hp: 82,
      baseBugRate: 22,
      salvageEgoId: 'ego_leech',
      dropPartId: 'auto_barrier_unit',
      iconPath: 'visual/enemies/mend_spider.png',
      skills: [
        { id: 'ms_1', name: '溶断アーム', power: 17, recoilPower: 11, shield: 0, unstable: false },
        { id: 'ms_2', name: '修復ナノボット散布', power: 0, recoilPower: 10, shield: 8, allyHeal: 24, unstable: false },
        { id: 'ms_3', name: '過剰放電ショック', power: 22, recoilPower: 16, shield: 0, unstable: true }
      ]
    },
    virus_hound: {
      templateId: 'virus_hound',
      name: 'ウイルス・ハウンド',
      hp: 94,
      baseBugRate: 26,
      salvageEgoId: 'ego_corruptor',
      dropPartId: 'glitch_harvester',
      iconPath: 'visual/enemies/virus_hound.png',
      skills: [
        { id: 'vh_1', name: '牙撃コマンド', power: 22, recoilPower: 14, shield: 0, unstable: false },
        { id: 'vh_2', name: '腐食バイト', power: 26, recoilPower: 17, shield: 0, unstable: true },
        { id: 'vh_3', name: '狂乱突進', power: 20, recoilPower: 13, shield: 0, unstable: false }
      ]
    },
    overload_core: {
      templateId: 'overload_core',
      name: '過負荷コア',
      hp: 88,
      baseBugRate: 35,
      salvageEgoId: 'ego_spark',
      dropPartId: 'overclock_capacitor',
      iconPath: 'visual/enemies/overload_core.png',
      skills: [
        { id: 'oc_1', name: 'アーク放電', power: 21, recoilPower: 16, shield: 0, unstable: false },
        { id: 'oc_2', name: '磁気嵐バースト', power: 20, recoilPower: 22, shield: 0, targetType: 'all_allies', unstable: true },
        { id: 'oc_3', name: 'コア・スパーク', power: 24, recoilPower: 18, shield: 10, unstable: true }
      ]
    },
    hunter_mech: {
      templateId: 'hunter_mech',
      name: '重機動ハンター',
      hp: 112,
      baseBugRate: 18,
      salvageEgoId: 'ego_executioner',
      dropPartId: 'titanium_chassis',
      iconPath: 'visual/enemies/hunter_mech.png',
      skills: [
        { id: 'hm_1', name: '処刑ブレード', power: 25, recoilPower: 15, shield: 0, unstable: false },
        { id: 'hm_2', name: 'パイルバンカー', power: 32, recoilPower: 20, shield: 0, unstable: true },
        { id: 'hm_3', name: '制圧キャノン', power: 22, recoilPower: 14, shield: 14, unstable: false }
      ]
    },
    mirage_phantom: {
      templateId: 'mirage_phantom',
      name: 'ミラージュ機体',
      hp: 98,
      baseBugRate: 28,
      salvageEgoId: 'ego_mirror',
      dropPartId: 'dual_core_cpu',
      iconPath: 'visual/enemies/mirage_phantom.png',
      skills: [
        { id: 'mp_1', name: '位相ブレード', power: 23, recoilPower: 15, shield: 0, unstable: false },
        { id: 'mp_2', name: '虚像強襲', power: 28, recoilPower: 19, shield: 0, unstable: true },
        { id: 'mp_3', name: '光学フラッシュ砲', power: 20, recoilPower: 13, shield: 12, unstable: false }
      ]
    },
    aegis_sentinel: {
      templateId: 'aegis_sentinel',
      name: '中枢護衛センチネル',
      hp: 116,
      baseBugRate: 16,
      salvageEgoId: 'ego_sentinel',
      dropPartId: 'auto_barrier_unit',
      iconPath: 'visual/enemies/aegis_sentinel.png',
      skills: [
        { id: 'as_1', name: '中枢防壁プロトコル', power: 12, recoilPower: 13, shield: 12, allyShield: 18, unstable: false },
        { id: 'as_2', name: '制裁ビーム', power: 27, recoilPower: 16, shield: 0, unstable: false },
        { id: 'as_3', name: '過負荷ランス', power: 32, recoilPower: 20, shield: 0, unstable: true }
      ]
    },
    ark_zero: {
      templateId: 'ark_zero',
      name: '【BOSS】アーク・ゼロ',
      hp: 195,
      baseBugRate: 22,
      salvageEgoId: 'ego_ark_zero',
      dropPartId: 'memory_expander',
      isBoss: true,
      iconPath: 'visual/enemies/ark_zero.png',
      skills: [
        { id: 'az_1', name: 'システム・パージ砲', power: 30, recoilPower: 20, shield: 0, unstable: false },
        { id: 'az_2', name: '終末オーバークロック', power: 26, recoilPower: 26, shield: 0, targetType: 'all_allies', unstable: true },
        { id: 'az_3', name: '中枢防壁＆照射', power: 25, recoilPower: 16, shield: 20, unstable: false }
      ]
    },
    scrap_titan: {
      templateId: 'scrap_titan',
      name: '【BOSS】スクラップ・タイタン',
      hp: 118,
      baseBugRate: 20,
      salvageEgoId: 'ego_scrap_titan',
      dropPartId: 'titanium_chassis',
      isBoss: true,
      iconPath: 'visual/enemies/scrap_titan.png',
      skills: [
        { id: 'st_b1', name: '解体ギロチン爪', power: 20, recoilPower: 14, shield: 0, unstable: false },
        { id: 'st_b2', name: '炉心暴走プレス', power: 25, recoilPower: 18, shield: 0, unstable: true },
        { id: 'st_b3', name: '廃鉄バルク展開', power: 16, recoilPower: 11, shield: 16, unstable: false }
      ]
    },
    worm_mother: {
      templateId: 'worm_mother',
      name: '【BOSS】ワーム・マザー',
      hp: 145,
      baseBugRate: 28,
      salvageEgoId: 'ego_worm_mother',
      dropPartId: 'dual_core_cpu',
      isBoss: true,
      iconPath: 'visual/enemies/worm_mother.png',
      skills: [
        { id: 'wm_b1', name: '侵食コード鞭', power: 21, recoilPower: 15, shield: 0, unstable: false },
        { id: 'wm_b2', name: 'プロトコル破砕波', power: 29, recoilPower: 21, shield: 0, unstable: true },
        { id: 'wm_b3', name: 'データ殻再生', power: 10, recoilPower: 12, shield: 14, allyHeal: 26, unstable: false }
      ]
    },
    valkyrie_frame: {
      templateId: 'valkyrie_frame',
      name: '【BOSS】ヴァルキリー・フレーム',
      hp: 170,
      baseBugRate: 22,
      salvageEgoId: 'ego_valkyrie',
      dropPartId: 'overclock_capacitor',
      isBoss: true,
      iconPath: 'visual/enemies/valkyrie_frame.png',
      skills: [
        { id: 'vf_b1', name: 'シアン・ランス突撃', power: 26, recoilPower: 17, shield: 0, unstable: false },
        { id: 'vf_b2', name: 'オーバードライブ斬閃', power: 22, recoilPower: 24, shield: 0, targetType: 'all_allies', unstable: true },
        { id: 'vf_b3', name: '翼ブレード防壁撃', power: 22, recoilPower: 15, shield: 18, unstable: false }
      ]
    },
    welder_bot: {
      templateId: 'welder_bot',
      name: '暴走溶接ボット',
      hp: 58,
      baseBugRate: 25,
      salvageEgoId: 'ego_welder',
      dropPartId: 'hijack_antenna',
      iconPath: 'visual/enemies/welder_bot.png',
      skills: [
        { id: 'wb_1', name: '溶断バーナー', power: 13, recoilPower: 10, shield: 0, unstable: false },
        { id: 'wb_2', name: '過圧プラズマ弧', power: 18, recoilPower: 14, shield: 0, unstable: true },
        { id: 'wb_3', name: 'スパーク散布', power: 11, recoilPower: 8, shield: 8, unstable: false }
      ]
    },
    signal_leech: {
      templateId: 'signal_leech',
      name: '帯域寄生ユニット',
      hp: 62,
      baseBugRate: 36,
      salvageEgoId: 'ego_leech_net',
      dropPartId: 'noise_converter',
      iconPath: 'visual/enemies/signal_leech.png',
      skills: [
        { id: 'sl_1', name: '寄生ドレイン波', power: 15, recoilPower: 11, shield: 0, unstable: false },
        { id: 'sl_2', name: 'ノイズ過負荷注入', power: 16, recoilPower: 16, shield: 0, jamAlly: true, unstable: true },
        { id: 'sl_3', name: '帯域障壁＆吸収', power: 13, recoilPower: 9, shield: 10, unstable: false }
      ]
    },
    firewall_cube: {
      templateId: 'firewall_cube',
      name: '隔壁ファイアウォール',
      hp: 78,
      baseBugRate: 18,
      salvageEgoId: 'ego_firewall',
      dropPartId: 'shield_surge_coil',
      iconPath: 'visual/enemies/firewall_cube.png',
      skills: [
        { id: 'fc_1', name: '隔壁バリア配信', power: 8, recoilPower: 10, shield: 10, allyShield: 16, unstable: false },
        { id: 'fc_2', name: 'ポート閉鎖パルス', power: 18, recoilPower: 12, shield: 0, unstable: false },
        { id: 'fc_3', name: '逆流ファイアウォール', power: 24, recoilPower: 17, shield: 0, unstable: true }
      ]
    },
    rail_strider: {
      templateId: 'rail_strider',
      name: '重脚レールストライダー',
      hp: 96,
      baseBugRate: 24,
      salvageEgoId: 'ego_railgun',
      dropPartId: 'overclock_capacitor',
      iconPath: 'visual/enemies/rail_strider.png',
      skills: [
        { id: 'rs_1', name: '高速レール弾', power: 23, recoilPower: 15, shield: 0, unstable: false },
        { id: 'rs_2', name: '過充電電磁砲', power: 31, recoilPower: 21, shield: 0, unstable: true },
        { id: 'rs_3', name: '牽制バースト', power: 19, recoilPower: 12, shield: 0, unstable: false }
      ]
    },
    cryo_sentry: {
      templateId: 'cryo_sentry',
      name: '冷却暴走セントリー',
      hp: 104,
      baseBugRate: 21,
      salvageEgoId: 'ego_cryo',
      dropPartId: 'shield_surge_coil',
      iconPath: 'visual/enemies/cryo_sentry.png',
      skills: [
        { id: 'cs_1', name: '液体窒素噴射', power: 20, recoilPower: 13, shield: 0, unstable: false },
        { id: 'cs_2', name: '氷結バリア＆冷気弾', power: 17, recoilPower: 11, shield: 16, unstable: false },
        { id: 'cs_3', name: '絶対零度バースト', power: 28, recoilPower: 19, shield: 0, unstable: true }
      ]
    },
    buzzsaw_crawler: {
      templateId: 'buzzsaw_crawler',
      name: '解体鋸クローラー',
      hp: 92,
      baseBugRate: 32,
      salvageEgoId: 'ego_shredder',
      dropPartId: 'noise_converter',
      iconPath: 'visual/enemies/buzzsaw_crawler.png',
      skills: [
        { id: 'bc_1', name: '双鋸連斬', power: 22, recoilPower: 14, shield: 0, unstable: false },
        { id: 'bc_2', name: '暴走シュレッダー突撃', power: 30, recoilPower: 22, shield: 0, unstable: true },
        { id: 'bc_3', name: '鉄片バラ撒き', power: 18, recoilPower: 12, shield: 8, unstable: false }
      ]
    },
    prism_obelisk: {
      templateId: 'prism_obelisk',
      name: 'プリズム演算塔',
      hp: 108,
      baseBugRate: 26,
      salvageEgoId: 'ego_prism',
      dropPartId: 'overclock_capacitor',
      iconPath: 'visual/enemies/prism_obelisk.png',
      skills: [
        { id: 'po_1', name: '屈折シアン光線', power: 24, recoilPower: 15, shield: 0, unstable: false },
        { id: 'po_2', name: '臨界プリズム爆裂', power: 33, recoilPower: 22, shield: 0, unstable: true },
        { id: 'po_3', name: '光学ジャミング結界', power: 16, recoilPower: 13, shield: 12, jamAlly: true, unstable: false }
      ]
    },
    null_reaper: {
      templateId: 'null_reaper',
      name: '虚無リーパー',
      hp: 106,
      baseBugRate: 28,
      salvageEgoId: 'ego_reaper',
      dropPartId: 'vuln_amplifier',
      iconPath: 'visual/enemies/null_reaper.png',
      skills: [
        { id: 'nr_1', name: '虚無サイズ閃', power: 26, recoilPower: 16, shield: 0, unstable: false },
        { id: 'nr_2', name: 'ゼロ除算・断罪', power: 34, recoilPower: 23, shield: 0, unstable: true },
        { id: 'nr_3', name: '死神の揺らぎ撃', power: 22, recoilPower: 14, shield: 10, unstable: false }
      ]
    }
  };

  // バランスシート(balance.js)の基礎バグ度と全体倍率を全テンプレートへ反映する
  Object.keys(ENEMY_TEMPLATES).forEach(function (tplId) {
    const tpl = ENEMY_TEMPLATES[tplId];
    tpl.baseBugRate = resolveEnemyBaseBugRate(tplId, tpl.baseBugRate);
  });

  // 全4セクター（進むにつれ出現敵種が 4 -> 7 -> 11 -> 15 -> 全19種 へ段階拡大する）
  const WAVES = [
    {
      wave: 1,
      title: 'セクター1：廃棄工場エリア',
      theme: 'factory',
      bgPath: SECTOR_THEMES.factory.bgPath,
      enemyTemplateIds: ['rust_drone', 'jammer_bit', 'scrap_turret'],
      featuredPool: ['rust_drone', 'jammer_bit', 'scrap_turret', 'welder_bot'],
      normalPool: ['rust_drone', 'jammer_bit', 'scrap_turret', 'welder_bot'],
      bossFormationIds: ['rust_drone', 'scrap_titan', 'scrap_turret']
    },
    {
      wave: 2,
      title: 'セクター2：汚染ネットワーク層',
      theme: 'network',
      bgPath: SECTOR_THEMES.network.bgPath,
      enemyTemplateIds: ['glitch_sniper', 'logic_bomber', 'mend_spider'],
      featuredPool: ['glitch_sniper', 'logic_bomber', 'mend_spider', 'signal_leech', 'firewall_cube'],
      normalPool: ['glitch_sniper', 'logic_bomber', 'mend_spider', 'signal_leech', 'firewall_cube', 'jammer_bit', 'welder_bot'],
      bossFormationIds: ['jammer_bit', 'worm_mother', 'mend_spider']
    },
    {
      wave: 3,
      title: 'セクター3：暴走機甲回廊',
      theme: 'corridor',
      bgPath: SECTOR_THEMES.corridor.bgPath,
      enemyTemplateIds: ['virus_hound', 'overload_core', 'hunter_mech'],
      featuredPool: ['virus_hound', 'overload_core', 'hunter_mech', 'rail_strider', 'cryo_sentry', 'buzzsaw_crawler'],
      normalPool: [
        'virus_hound',
        'overload_core',
        'hunter_mech',
        'rail_strider',
        'cryo_sentry',
        'buzzsaw_crawler',
        'glitch_sniper',
        'logic_bomber',
        'mend_spider',
        'signal_leech',
        'firewall_cube'
      ],
      bossFormationIds: ['virus_hound', 'valkyrie_frame', 'overload_core']
    },
    {
      wave: 4,
      title: 'セクター4：中枢コア【最終防衛線】',
      theme: 'core',
      bgPath: SECTOR_THEMES.core.bgPath,
      enemyTemplateIds: ['mirage_phantom', 'hunter_mech', 'aegis_sentinel'],
      featuredPool: ['mirage_phantom', 'aegis_sentinel', 'prism_obelisk', 'null_reaper'],
      normalPool: [
        'mirage_phantom',
        'aegis_sentinel',
        'prism_obelisk',
        'null_reaper',
        'virus_hound',
        'overload_core',
        'hunter_mech',
        'rail_strider',
        'cryo_sentry',
        'buzzsaw_crawler',
        'glitch_sniper',
        'logic_bomber',
        'mend_spider',
        'signal_leech',
        'firewall_cube'
      ],
      bossFormationIds: ['mirage_phantom', 'ark_zero', 'aegis_sentinel']
    }
  ];

  // スロット記号はUI・ログで右側に並ぶ敵A・B・Cを明示するために固定
  const ENEMY_SLOTS = ['A', 'B', 'C'];

  /**
   * 連想データのディープコピー相当（安全に状態を生成するため）
   */
  function cloneSkill(skill) {
    return Object.assign({}, skill);
  }

  function cloneEgo(egoId) {
    const src = EGOS[egoId];
    if (!src) {
      throw new Error('Unknown ego id: ' + egoId);
    }
    return {
      id: src.id,
      name: src.name,
      role: src.role,
      source: src.source,
      description: src.description,
      normalSkill: cloneSkill(src.normalSkill),
      ultimateSkill: cloneSkill(src.ultimateSkill)
    };
  }

  function clonePart(partId) {
    const src = PARTS[partId];
    if (!src) {
      throw new Error('Unknown part id: ' + partId);
    }
    return {
      id: src.id,
      name: src.name,
      shortName: src.shortName,
      effects: Object.assign({}, src.effects),
      description: src.description
    };
  }

  /**
   * 指定セクターで出現し得る通常敵テンプレートID配列を返す（進行に応じて種数が増加）
   */
  function getWaveEnemyPool(waveNumber) {
    if (waveNumber >= 1 && waveNumber <= WAVES.length) {
      const def = WAVES[waveNumber - 1];
      return (def.normalPool || def.enemyTemplateIds).slice();
    }
    return Object.keys(ENEMY_TEMPLATES).filter(function (k) {
      return !ENEMY_TEMPLATES[k].isBoss;
    });
  }

  /**
   * 同じ戦闘で敵が被らないよう重複なしで選出する（2枠目はその層の新登場枠を優先）
   */
  function pickUniqueEnemies(pool, featuredPool, count, randomFn) {
    const remaining = pool.slice();
    const featuredSet = new Set(Array.isArray(featuredPool) ? featuredPool : []);
    const picked = [];

    for (let i = 0; i < count; i += 1) {
      if (remaining.length === 0) {
        picked.push(pool[Math.floor(randomFn() * pool.length)]);
        continue;
      }
      let candidateList = remaining;
      if (i === 1 && featuredSet.size > 0) {
        const featuredUnused = remaining.filter(function (id) {
          return featuredSet.has(id);
        });
        if (featuredUnused.length > 0) {
          candidateList = featuredUnused;
        }
      }
      const chosen = candidateList[Math.floor(randomFn() * candidateList.length)];
      picked.push(chosen);
      const remIdx = remaining.indexOf(chosen);
      if (remIdx !== -1) {
        remaining.splice(remIdx, 1);
      }
    }
    return picked;
  }

  /**
   * セクター番号とエンカウント（通常戦 / ボス戦）に応じた敵A・B・Cのインスタンス配列を生成する
   * Wave 5 以降はエンドレス検証用にHP・攻撃力を段階スケーリングする
   */
  function createWaveEnemies(waveNumber, rng, options) {
    const randomFn = typeof rng === 'function' ? rng : Math.random;
    const opts = options || {};
    const encounter = opts.encounter || 1;
    const isBossEncounter = Boolean(opts.isBossEncounter);

    let templateIds;
    let hpWaveScale = 1;
    let atkWaveScale = 1;
    let bossStartShield = 0;
    let title;
    let theme;
    let bgPath;

    if (waveNumber <= WAVES.length) {
      const waveDef = WAVES[waveNumber - 1];
      const scaling = (CONFIG.SECTOR_SCALING && CONFIG.SECTOR_SCALING[waveNumber - 1]) || {
        hpMult: 1,
        atkMult: 1,
        bossStartShield: 0
      };
      hpWaveScale = scaling.hpMult;
      atkWaveScale = scaling.atkMult;
      bossStartShield = scaling.bossStartShield;
      title = waveDef.title;
      theme = waveDef.theme;
      bgPath = waveDef.bgPath;

      if (isBossEncounter) {
        templateIds = waveDef.bossFormationIds;
      } else if (encounter === 1) {
        templateIds = waveDef.enemyTemplateIds;
      } else {
        const pool = getWaveEnemyPool(waveNumber);
        templateIds = pickUniqueEnemies(pool, waveDef.featuredPool, ENEMY_SLOTS.length, randomFn);
      }
    } else {
      const normalKeys = getWaveEnemyPool(waveNumber);
      const bossKeys = Object.keys(ENEMY_TEMPLATES).filter(function (k) {
        return Boolean(ENEMY_TEMPLATES[k].isBoss);
      });

      if (isBossEncounter) {
        const flanks = pickUniqueEnemies(normalKeys, [], 2, randomFn);
        const bossId = bossKeys[Math.floor(randomFn() * bossKeys.length)];
        templateIds = [flanks[0], bossId, flanks[1]];
      } else {
        templateIds = pickUniqueEnemies(normalKeys, [], ENEMY_SLOTS.length, randomFn);
      }

      const over = waveNumber - WAVES.length;
      const baseLast = (CONFIG.SECTOR_SCALING && CONFIG.SECTOR_SCALING[CONFIG.SECTOR_SCALING.length - 1]) || {
        hpMult: 2.45,
        atkMult: 1.28
      };
      hpWaveScale = baseLast.hpMult * Math.pow(CONFIG.ENDLESS_HP_GROWTH || 1.3, over);
      atkWaveScale = baseLast.atkMult * Math.pow(CONFIG.ENDLESS_ATK_GROWTH || 1.12, over);
      bossStartShield = CONFIG.ENDLESS_BOSS_START_SHIELD || 35;
      title = 'セクター' + waveNumber + '：深層エンドレス領域';
      theme = SECTOR_THEMES.endless.key;
      bgPath = SECTOR_THEMES.endless.bgPath;
    }

    // 同セクター内の2戦目以降も段階強化し、粘る・進む判断に重みを出す
    const encHpScale = 1 + Math.max(0, encounter - 1) * (CONFIG.ENCOUNTER_HP_STEP || 0.12);
    const encAtkScale = 1 + Math.max(0, encounter - 1) * (CONFIG.ENCOUNTER_ATK_STEP || 0.05);
    const hpScale = hpWaveScale * encHpScale;
    const atkScale = atkWaveScale * encAtkScale;

    const enemies = templateIds.map(function (tplId, index) {
      const tpl = ENEMY_TEMPLATES[tplId];
      const slot = ENEMY_SLOTS[index];
      const scaledHp = Math.round(tpl.hp * hpScale);
      const initShield = tpl.isBoss ? Math.min(CONFIG.MAX_SHIELD, bossStartShield) : 0;
      return {
        id: 'enemy_' + waveNumber + '_' + encounter + '_' + slot,
        slot: slot,
        templateId: tpl.templateId,
        name: tpl.name,
        iconPath: tpl.iconPath,
        maxHp: scaledHp,
        hp: scaledHp,
        shield: initShield,
        baseBugRate: tpl.baseBugRate,
        bugRate: tpl.baseBugRate,
        vulnerableTurns: 0,
        logicBomb: false,
        syncAnchored: false,
        salvageEgoId: tpl.salvageEgoId,
        dropPartId: tpl.dropPartId,
        isBoss: Boolean(tpl.isBoss),
        skills: tpl.skills.map(function (s) {
          return {
            id: s.id,
            name: s.name,
            power: Math.round(s.power * atkScale),
            recoilPower: Math.round(s.recoilPower * atkScale),
            shield: Math.round(s.shield * atkScale),
            targetType: s.targetType || 'single_ally',
            allyHeal: s.allyHeal ? Math.round(s.allyHeal * hpScale) : 0,
            allyShield: s.allyShield ? Math.round(s.allyShield * atkScale) : 0,
            jamAlly: Boolean(s.jamAlly),
            unstable: Boolean(s.unstable)
          };
        }),
        intent: null,
        defeated: false
      };
    });

    return {
      title: title,
      theme: theme,
      bgPath: bgPath,
      encounter: encounter,
      isBossEncounter: isBossEncounter,
      enemies: enemies
    };
  }

  return {
    BALANCE: balance,
    CONFIG: CONFIG,
    SECTOR_THEMES: SECTOR_THEMES,
    REST_ACTIONS: REST_ACTIONS,
    DRAFT_EXCLUDED_EGO_IDS: DRAFT_EXCLUDED_EGO_IDS,
    EMPTY_SLOT_SKILL: EMPTY_SLOT_SKILL,
    JAMMED_SLOT_SKILL: JAMMED_SLOT_SKILL,
    ITEMS: ITEMS,
    PARTS: PARTS,
    BOSS_FRAME_TRAITS: BOSS_FRAME_TRAITS,
    EGOS: EGOS,
    INITIAL_ALLIES: INITIAL_ALLIES,
    ENEMY_TEMPLATES: ENEMY_TEMPLATES,
    WAVES: WAVES,
    ENEMY_SLOTS: ENEMY_SLOTS,
    cloneEgo: cloneEgo,
    clonePart: clonePart,
    resolveEnemyBaseBugRate: resolveEnemyBaseBugRate,
    getRecruitSpecForEnemy: getRecruitSpecForEnemy,
    getWaveEnemyPool: getWaveEnemyPool,
    createWaveEnemies: createWaveEnemies
  };
}));
