(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ArkData = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ゲーム全体のバランス調整を1か所で管理するための定数群
  const CONFIG = {
    MAX_ALLIES: 3,
    BASE_EGO_SLOTS: 3,
    MAX_EGO_SLOTS: 6,
    MAX_PARTS_PER_ALLY: 3,
    PART_DROP_CHANCE: 0.4,
    BOSS_PART_DROP_CHANCE: 1.0,
    DRAFT_OFFER_COUNT: 6,
    DRAFT_PICK_COUNT: 3,
    ENEMY_RECRUIT_BASE_CHANCE: 0.05,
    ENEMY_RECRUIT_BUG_FACTOR: 0.0025,
    ENEMY_RECRUIT_LOGIC_BOMB_BONUS: 0.1,
    ENEMY_RECRUIT_MAX_CHANCE: 0.45,
    RECRUIT_HP_RATIO: 0.7,
    RECRUIT_INITIAL_SHIELD: 10,
    OVERCLOCK_POWER_MULTIPLIER: 1.35,
    EMERGENCY_OC_HP_COST_RATIO: 0.25,
    EMERGENCY_OC_POWER_MULTIPLIER: 1.45,
    AMP_POWER_MULTIPLIER: 1.6,
    VULNERABLE_MULTIPLIER: 1.35,
    HEAL_ITEM_AMOUNT: 22,
    NATURAL_ULTIMATE_CHANCE: 0.15,
    GLITCH_VOID_RATIO: 0.65,
    VOID_RECOIL_CHANCE: 0.7,
    LOGIC_BOMB_DAMAGE: 22,
    BETWEEN_WAVE_HEAL_RATIO: 0.1,
    MAX_SHIELD: 35,
    MIN_BUG_RATE: 15,
    MAX_BUG_RATE: 85,
    BOSS_WAVE: 4,
    BOSS_ENCOUNTER_CHANCES: [0, 0.35, 0.7, 1.0],
    MAX_ENCOUNTERS_PER_SECTOR: 4,
    REST_AUTO_HEAL_RATIO: 0.3,
    REST_ACTION_LIMIT: 2,
    REST_REINFORCE_MAX_HP_BONUS: 15,
    // 後半の敵が柔らかくなりすぎないようセクター別HP・攻撃力倍率とボス初期防壁を設定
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
      description: '解除セル・再ドロー・ブースター・修復ゲルの全4アイテムを各1個補充する。'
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
    'ego_valkyrie'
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
    }
  };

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
      description: '中枢ボスから抜き取った最高位の自我。全敵を焼き払いバグで満たす。',
      normalSkill: {
        id: 'ego_ark_zero_n',
        name: '支配コード照射',
        type: 'attack',
        targetType: 'all_enemies',
        power: 22,
        shield: 0,
        heal: 0,
        bugDelta: 20,
        vulnerableTurns: 1,
        applyLogicBomb: false,
        ignoreShield: false,
        isNoise: false,
        isUltimate: false,
        description: '敵全体に22ダメージ＋バグ度+20%＋脆弱(1T)。'
      },
      ultimateSkill: {
        id: 'ego_ark_zero_u',
        name: '★創世オーバーライト',
        type: 'attack',
        targetType: 'all_enemies',
        power: 56,
        shield: 0,
        heal: 0,
        bugDelta: 35,
        vulnerableTurns: 2,
        applyLogicBomb: true,
        ignoreShield: true,
        isNoise: false,
        isUltimate: true,
        description: '敵全体にシールド貫通56ダメージ＋バグ度+35%＋脆弱(2T)＋論理爆弾付与。'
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

  // 敵テンプレート（12種）。各敵は3つのランダム行動パターンと固有ドットアイコンを持つ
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
        { id: 'jb_2', name: '高圧ジャミング波', power: 16, recoilPower: 12, shield: 6, unstable: true },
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
      dropPartId: 'overclock_capacitor',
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
      dropPartId: 'memory_expander',
      iconPath: 'visual/enemies/logic_bomber.png',
      skills: [
        { id: 'lb_1', name: '不安定ミサイル', power: 19, recoilPower: 15, shield: 0, unstable: true },
        { id: 'lb_2', name: '焼夷クラスター', power: 16, recoilPower: 12, shield: 0, unstable: false },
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
        { id: 'ms_2', name: '緊急バリア＆酸弾', power: 14, recoilPower: 10, shield: 14, unstable: false },
        { id: 'ms_3', name: '過剰放電ショック', power: 22, recoilPower: 16, shield: 0, unstable: true }
      ]
    },
    virus_hound: {
      templateId: 'virus_hound',
      name: 'ウイルス・ハウンド',
      hp: 94,
      baseBugRate: 26,
      salvageEgoId: 'ego_corruptor',
      dropPartId: 'hijack_antenna',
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
        { id: 'oc_2', name: '磁気嵐バースト', power: 30, recoilPower: 22, shield: 0, unstable: true },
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
        { id: 'as_1', name: '防衛シールド展開撃', power: 20, recoilPower: 13, shield: 18, unstable: false },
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
        { id: 'az_2', name: '終末オーバークロック', power: 40, recoilPower: 26, shield: 0, unstable: true },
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
        { id: 'wm_b3', name: 'データ殻防壁＆放電', power: 18, recoilPower: 12, shield: 16, unstable: false }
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
        { id: 'vf_b2', name: 'オーバードライブ斬閃', power: 35, recoilPower: 24, shield: 0, unstable: true },
        { id: 'vf_b3', name: '翼ブレード防壁撃', power: 22, recoilPower: 15, shield: 18, unstable: false }
      ]
    }
  };

  // 全4セクター（各セクター複数戦：1戦目基本編成・通常抽選プール・固有ボス戦編成を保持）
  const WAVES = [
    {
      wave: 1,
      title: 'セクター1：廃棄工場エリア',
      theme: 'factory',
      bgPath: SECTOR_THEMES.factory.bgPath,
      enemyTemplateIds: ['rust_drone', 'jammer_bit', 'scrap_turret'],
      normalPool: ['rust_drone', 'jammer_bit', 'scrap_turret', 'glitch_sniper'],
      bossFormationIds: ['rust_drone', 'scrap_titan', 'scrap_turret']
    },
    {
      wave: 2,
      title: 'セクター2：汚染ネットワーク層',
      theme: 'network',
      bgPath: SECTOR_THEMES.network.bgPath,
      enemyTemplateIds: ['glitch_sniper', 'logic_bomber', 'mend_spider'],
      normalPool: ['glitch_sniper', 'logic_bomber', 'mend_spider', 'jammer_bit'],
      bossFormationIds: ['jammer_bit', 'worm_mother', 'mend_spider']
    },
    {
      wave: 3,
      title: 'セクター3：暴走機甲回廊',
      theme: 'corridor',
      bgPath: SECTOR_THEMES.corridor.bgPath,
      enemyTemplateIds: ['virus_hound', 'overload_core', 'hunter_mech'],
      normalPool: ['virus_hound', 'overload_core', 'hunter_mech', 'glitch_sniper'],
      bossFormationIds: ['virus_hound', 'valkyrie_frame', 'overload_core']
    },
    {
      wave: 4,
      title: 'セクター4：中枢コア【最終防衛線】',
      theme: 'core',
      bgPath: SECTOR_THEMES.core.bgPath,
      enemyTemplateIds: ['mirage_phantom', 'hunter_mech', 'aegis_sentinel'],
      normalPool: ['mirage_phantom', 'hunter_mech', 'aegis_sentinel', 'overload_core'],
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
        const pool = waveDef.normalPool || waveDef.enemyTemplateIds;
        templateIds = ENEMY_SLOTS.map(function () {
          return pool[Math.floor(randomFn() * pool.length)];
        });
      }
    } else {
      const normalKeys = Object.keys(ENEMY_TEMPLATES).filter(function (k) {
        return !ENEMY_TEMPLATES[k].isBoss;
      });
      const bossKeys = Object.keys(ENEMY_TEMPLATES).filter(function (k) {
        return Boolean(ENEMY_TEMPLATES[k].isBoss);
      });

      templateIds = ENEMY_SLOTS.map(function (_, idx) {
        if (isBossEncounter && idx === 1) {
          return bossKeys[Math.floor(randomFn() * bossKeys.length)];
        }
        return normalKeys[Math.floor(randomFn() * normalKeys.length)];
      });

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
            unstable: Boolean(s.unstable)
          };
        }),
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
    CONFIG: CONFIG,
    SECTOR_THEMES: SECTOR_THEMES,
    REST_ACTIONS: REST_ACTIONS,
    DRAFT_EXCLUDED_EGO_IDS: DRAFT_EXCLUDED_EGO_IDS,
    EMPTY_SLOT_SKILL: EMPTY_SLOT_SKILL,
    ITEMS: ITEMS,
    PARTS: PARTS,
    EGOS: EGOS,
    INITIAL_ALLIES: INITIAL_ALLIES,
    ENEMY_TEMPLATES: ENEMY_TEMPLATES,
    WAVES: WAVES,
    ENEMY_SLOTS: ENEMY_SLOTS,
    cloneEgo: cloneEgo,
    clonePart: clonePart,
    createWaveEnemies: createWaveEnemies
  };
}));
