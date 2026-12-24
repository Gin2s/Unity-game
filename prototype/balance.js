(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ArkBalance = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /*
   * ============================================================================
   * ARK バランス調整シート (Balance Sheet)
   * ============================================================================
   * 長いソースコード全体を読まずに、ゲーム全体の確率・倍率・敵バグ度を
   * この1ファイルだけで確認・微調整できるように分離した設定ファイルです。
   *
   * 【調整のしかた】
   *   1. 下の数値を好みに合わせて書き換えて保存（UTF-8 / BOMなし）。
   *   2. デスクトップアプリ起動中なら `Ctrl+R` でリロード、または再起動で即反映。
   *   3. 編集後はターミナルで `npm run balance` を実行すると、
   *      重みの合計・正規化後の実効確率(%)・設定ミスを一括検算できます。
   * ============================================================================
   */

  // --------------------------------------------------------------------------
  // 1. バグ度システム全体の基本設定 (単位: % / ダメージ)
  // --------------------------------------------------------------------------
  const BUG_SYSTEM = {
    ENEMY_BASE_BUG_RATE_MULTIPLIER: 1.0, // 全敵の基礎バグ度に一括で掛ける全体倍率（例: 0.8 で全体2割減）
    MIN_BUG_RATE: 5,                     // バグ度下限 (%)
    MAX_BUG_RATE: 80,                    // バグ度上限 (%) ※常時自滅張り付きを抑えるため85→80へ調整
    BUG_DECAY_PER_TURN: 8,               // ターン終了時のバグ度自然減衰量 (%)
    LOGIC_BOMB_DAMAGE: 22                // 論理爆弾の誤作動時追加ダメージ
  };

  // --------------------------------------------------------------------------
  // 2. バグ誤作動の出現比率（weights）と各誤作動の挙動パラメータ
  //    ※ weights は合計100でなくても自動で比率計算（正規化）されます
  // --------------------------------------------------------------------------
  const BUG_GLITCH = {
    weights: {
      void_whiff:   22, // 空間空振り（味方無傷・反動自傷は低確率）
      misfire:      20, // 同士討ち誤射（他の敵を優先して攻撃）
      aoe_overflow: 20, // 暴走全体攻撃（過負荷放電で敵全体＋味方全体へ拡散ダメージ）
      expose_crash: 16, // 制御クラッシュ（敵自身のシールド消滅＋脆弱状態付与）
      bug_spread:   12, // バグ伝播（他の敵のバグ度を上昇、単独時は自分のバグ度上昇）
      mis_assist:   10  // 識別エラー（HP+シールド最小の味方1機にシールド誤送信）
    },

    // 暴走全体攻撃：敵全体にも大ダメージが入る一方、味方全体にも控えめな巻き込みが発生する
    aoe_overflow: {
      allyDamageRatio:  0.45, // 味方へのダメージ倍率（控えめ）
      allyMinDamage:    4,    // 味方への最低巻き込みダメージ
      enemyDamageRatio: 0.7,  // 他の敵への拡散ダメージ倍率
      enemyMinDamage:   6,    // 他の敵への最低ダメージ
      selfDamageRatio:  0.5,  // 暴走した本人への反動ダメージ倍率
      selfMinDamage:    6     // 本人への最低反動ダメージ
    },

    // 空間空振り：従来は70%で高反動だったため、反動確率を下げて自滅しすぎないように調整
    void_whiff: {
      recoilChance:           0.4,  // 通常技での反動自傷発生確率 (0.0〜1.0)
      unstableAlwaysRecoil:   true, // 技に「不安定(!)」が付いている場合は確定で反動
      recoilDamageMultiplier: 0.85, // 基礎反動ダメージに対する倍率
      minRecoilDamage:        6     // 反動が発生したときの最低ダメージ
    },

    // 同士討ち誤射：味方の代わりに同じ敵陣営の別ユニットを撃つ
    misfire: {
      damageRatio:      0.8,  // 使用技パワーに対する誤射ダメージ倍率
      minDamage:        10,   // 最低誤射ダメージ
      preferOtherEnemy: true  // 他に生存敵がいれば自分を除外して誤射する
    },

    // 制御クラッシュ：自滅ではなく「次ターンにプレイヤーが叩き潰しやすい隙」を作る
    expose_crash: {
      stripShield:     true, // 敵自身のシールドをすべて消去する
      vulnerableTurns: 1     // 次味方ターン開始時に有効な脆弱（被ダメ1.35倍）の残ターン数
    },

    // バグ伝播：敵1体あたりの直接自滅を減らしつつ、周囲の敵へ汚染を広げる
    bug_spread: {
      spreadBugAdd:   18, // 周囲の生存敵に加算するバグ度（ターン終了減衰-8%後も約+10%残る）
      soloSelfBugAdd: 18  // 他に生存敵がいない場合に自分へ加算するバグ度
    },

    // 識別エラー（味方誤支援）：敵味方識別がバグり、最も消耗した味方へバリア等を送ってしまう
    mis_assist: {
      shieldAmount: 10, // HP＋シールド合計が最小の味方1機へ付与するシールド量
      healAmount:   0   // 必要なら回復量も設定可能 (0=回復なし)
    }
  };

  // --------------------------------------------------------------------------
  // 3. 敵ごとの基礎バグ度 (%)
  //    通常敵旧平均25.7% → 通常平均15.3% / ボス平均13.0%へ抑制し、バグ積みを戦術として狙うメリハリを強化
  // --------------------------------------------------------------------------
  const ENEMY_BASE_BUG_RATES = {
    // --- 通常敵 (19種) ---
    rust_drone:      14, // 旧式暴走ドローン
    jammer_bit:      18, // ノイズ・ジャマー
    scrap_turret:    12, // 廃棄防衛タレット
    glitch_sniper:   15, // 欠陥スナイパー
    logic_bomber:    20, // 暴走ボマー
    mend_spider:     13, // 保守スパイダー
    virus_hound:     15, // ウイルス・ハウンド
    overload_core:   22, // 過負荷コア
    hunter_mech:     11, // 重機動ハンター
    mirage_phantom:  17, // ミラージュ機体
    aegis_sentinel:  10, // 中枢護衛センチネル
    welder_bot:      15, // 暴走溶接ボット
    signal_leech:    22, // 帯域寄生ユニット
    firewall_cube:   10, // 隔壁ファイアウォール
    rail_strider:    14, // 重脚レールストライダー
    cryo_sentry:     12, // 冷却暴走セントリー
    buzzsaw_crawler: 19, // 解体鋸クローラー
    prism_obelisk:   15, // プリズム演算塔
    null_reaper:     16, // 虚無リーパー

    // --- 各セクター固有ボス (4種) ---
    scrap_titan:     12, // [S1] 【BOSS】スクラップ・タイタン
    worm_mother:     16, // [S2] 【BOSS】ワーム・マザー
    valkyrie_frame:  12, // [S3] 【BOSS】ヴァルキリー・フレーム
    ark_zero:        12  // [S4] 【BOSS】アーク・ゼロ
  };

  // --------------------------------------------------------------------------
  // 4. 乗っ取り加入・ボス鹵獲・同期アンカー・解体・パーツドロップ率
  // --------------------------------------------------------------------------
  const RECRUIT_AND_DROPS = {
    ENEMY_RECRUIT_BASE_CHANCE:      0.075, // 基礎加入率 7.5%（基礎バグ度低下分の加入率を維持）
    ENEMY_RECRUIT_BUG_FACTOR:       0.0025,// バグ度1%あたりの加入率加算 (+0.25%/pt)
    ENEMY_RECRUIT_LOGIC_BOMB_BONUS: 0.1,   // 論理爆弾付与中の加入率ボーナス (+10%)
    ENEMY_RECRUIT_MAX_CHANCE:       0.45,  // 通常敵の乗っ取り加入率上限 (45%)
    FIRST_RECRUIT_GUARANTEE_UNTIL_ENCOUNTER: 1, // セクター1でこの戦闘番号以下、かつランでまだ一度も同期確保が出ていない場合、最後の1体の撃破で確定同期確保（0で無効）
    BOSS_RECRUIT_RATE_MULTIPLIER:   0.35,  // ボス撃破時の通常乗っ取り率に対する倍率 (35%)
    BOSS_RECRUIT_MAX_CHANCE:        0.30,  // ボス乗っ取り率の上限 (30%・同期アンカー併用時の上限)
    SYNC_ANCHOR_RECRUIT_BONUS:      0.15,  // 同期アンカー使用時の乗っ取り同期率加算 (+15%)
    SYNC_ANCHOR_INITIAL_COUNT:      1,     // 同期アンカーの初期所持数
    SYNC_ANCHOR_BOSS_REWARD:        1,     // ボス撃破時の同期アンカー自動補充数
    DISMANTLE_HEAL_RATIO:           0.12,  // 通常候補を見送り解体した際の生存全機HP修復割合 (12%)
    DISMANTLE_BOSS_HEAL_RATIO:      0.25,  // ボス候補を見送り解体した際の生存全機HP修復割合 (25%)
    DISMANTLE_HIGH_GEN_THRESHOLD:   3,     // この世代以上またはボスの解体で解除セル+1（未満は再ドロー+1）
    RECRUIT_HP_RATIO:               0.7,   // 鹵獲加入時の初期HP割合 (最大HPの70%)
    RECRUIT_INITIAL_SHIELD:         10,    // 鹵獲加入時の初期シールド（世代未使用時の既定）
    PART_DROP_CHANCE:               0.4,   // 通常敵撃破時のパーツドロップ率 (40%)
    BOSS_PART_DROP_CHANCE:          1.0    // ボス撃破時のパーツドロップ率 (100%)
  };

  // --------------------------------------------------------------------------
  // 4-B. 後半世代別 鹵獲機体スペック＆ボス上乗せ
  //      後半セクターで確保した機体ほど高HP上限・素体出力倍率・初期4枠・厚い初期盾を持つ
  // --------------------------------------------------------------------------
  const RECRUIT_GENERATIONS = {
    sectors: [
      { gen: 1, label: 'Gen-1', maxHpCap: 95,  hpScale: 0.90, powerBonus: 0.00, baseEgoSlots: 3, initShield: 8 },
      { gen: 2, label: 'Gen-2', maxHpCap: 130, hpScale: 0.95, powerBonus: 0.08, baseEgoSlots: 3, initShield: 12 },
      { gen: 3, label: 'Gen-3', maxHpCap: 165, hpScale: 0.95, powerBonus: 0.18, baseEgoSlots: 4, initShield: 16 },
      { gen: 4, label: 'Gen-4', maxHpCap: 200, hpScale: 0.95, powerBonus: 0.28, baseEgoSlots: 4, initShield: 20 }
    ],
    endless:   { gen: 5, label: 'Gen-EX', maxHpCap: 230, hpScale: 0.95, powerBonus: 0.35, baseEgoSlots: 4, initShield: 24 },
    bossBonus: { maxHpBonus: 40, powerBonus: 0.15, minEgoSlots: 4, initShieldBonus: 8 }
  };

  // --------------------------------------------------------------------------
  // 5. 戦闘・スロット・整備の各種数値設定
  // --------------------------------------------------------------------------
  const COMBAT_AND_SLOTS = {
    MAX_ALLIES:                    3,    // 生存味方の上限機数
    BASE_EGO_SLOTS:                3,    // 初期の自我スロット数（分母）
    MAX_EGO_SLOTS:                 6,    // 改造パーツによる自我スロット上限
    MAX_PARTS_PER_ALLY:            3,    // 1機あたりの改造パーツ装着上限
    DRAFT_OFFER_COUNT:             6,    // 初期ドラフトの提示候補数
    DRAFT_PICK_COUNT:              3,    // 初期ドラフトの選択数
    NATURAL_ULTIMATE_CHANCE:       0.15, // 通常ドロー時の偶発★大技発生率 (15%)
    OVERCLOCK_POWER_MULTIPLIER:    1.35, // 解除セル使用時の出力倍率
    EMERGENCY_OC_HP_COST_RATIO:    0.25, // 非常解除時のHP消費割合 (最大HPの25%)
    EMERGENCY_OC_POWER_MULTIPLIER: 1.45, // 非常解除時の出力倍率
    AMP_POWER_MULTIPLIER:          1.6,  // 出力ブースター使用時の出力倍率
    VULNERABLE_MULTIPLIER:         1.35, // 脆弱状態の被ダメージ倍率
    HEAL_ITEM_AMOUNT:              22,   // 緊急修復ゲルの回復量
    MAX_SHIELD:                    35,   // シールド上限
    BETWEEN_WAVE_HEAL_RATIO:       0.1,  // 戦闘勝利ごとの自動応急修復割合 (10%)
    REST_AUTO_HEAL_RATIO:          0.3,  // 整備ドック進入時の自動修復割合 (30%)
    REST_ACTION_LIMIT:             2,    // 整備ドックでのアクション選択回数
    REST_REINFORCE_MAX_HP_BONUS:   15    // フレーム補強での最大HP増加量
  };

  // --------------------------------------------------------------------------
  // 6. セクター進行・ボス予兆率・敵スケーリング倍率
  // --------------------------------------------------------------------------
  const SECTOR_PROGRESSION = {
    BOSS_WAVE: 4,
    MAX_ENCOUNTERS_PER_SECTOR: 4,
    BOSS_ENCOUNTER_CHANCES: [0, 0.35, 0.7, 1.0],
    SECTOR_SCALING: [
      { hpMult: 1.0,  atkMult: 1.0,  bossStartShield: 0 },
      { hpMult: 1.35, atkMult: 1.08, bossStartShield: 16 },
      { hpMult: 1.85, atkMult: 1.18, bossStartShield: 24 },
      { hpMult: 2.45, atkMult: 1.28, bossStartShield: 32 }
    ],
    ENCOUNTER_HP_STEP:         0.12,
    ENCOUNTER_ATK_STEP:        0.05,
    ENDLESS_HP_GROWTH:         1.3,
    ENDLESS_ATK_GROWTH:        1.12,
    ENDLESS_BOSS_START_SHIELD: 35
  };

  return {
    BUG_SYSTEM: BUG_SYSTEM,
    BUG_GLITCH: BUG_GLITCH,
    ENEMY_BASE_BUG_RATES: ENEMY_BASE_BUG_RATES,
    RECRUIT_AND_DROPS: RECRUIT_AND_DROPS,
    RECRUIT_GENERATIONS: RECRUIT_GENERATIONS,
    COMBAT_AND_SLOTS: COMBAT_AND_SLOTS,
    SECTOR_PROGRESSION: SECTOR_PROGRESSION
  };
}));
