import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const protoRoot = path.resolve(__dirname, '..');

const ArkData = require(path.join(protoRoot, 'src', 'data.js'));
const ArkEngine = require(path.join(protoRoot, 'src', 'engine.js'));

/**
 * 指定したバグ誤作動種別を確実に抽選するための区間中央値RNGを返す
 */
function midRngForGlitch(glitchType, customWeights) {
  const table = ArkEngine.getGlitchRollTable(customWeights);
  const entry = table.find((item) => item.type === glitchType);
  assert.ok(entry && entry.chance > 0, `有効なバグ誤作動種別が見つかりません: ${glitchType}`);
  return (entry.min + entry.max) / 2;
}

/**
 * テスト用の決定論的RNG（指定配列を順に返し、尽きたら fallback を返す）
 */
function createSeqRng(seq, fallback = 0.5) {
  let idx = 0;
  return function () {
    if (idx < seq.length) {
      const val = seq[idx];
      idx += 1;
      return val;
    }
    return fallback;
  };
}

/**
 * 任意の初期自我3つを確定して PLAYER フェーズに入った状態を作るヘルパー
 */
function createDraftedState(
  egoIds = ['vanguard_blade', 'hex_intruder', 'junk09'],
  drawRng = createSeqRng([0.0, 0.9], 0.9)
) {
  const state = ArkEngine.createGameState(createSeqRng([0.2], 0.5));
  state.draftPool = egoIds.map((id) => ArkData.cloneEgo(id));
  while (state.draftPool.length < ArkData.CONFIG.DRAFT_OFFER_COUNT) {
    state.draftPool.push(ArkData.cloneEgo('aegis_core'));
  }
  const confirmRes = ArkEngine.confirmStarterDraft(state, [0, 1, 2], drawRng);
  assert.equal(confirmRes.ok, true);
  return state;
}

/**
 * テスト用に加入済みの味方を追加するヘルパー
 */
function pushTestAlly(state, code, name, maxHp = 80, egoIds = ['phantom_spike', 'repair_daemon']) {
  const ally = {
    id: 'ally_test_' + (state.allies.length + 1),
    code,
    name,
    roleLabel: 'テスト増援機',
    maxHp,
    hp: maxHp,
    shield: 0,
    iconPath: 'visual/enemies/rust_drone.png',
    flipIcon: true,
    lost: false,
    recruited: true,
    egoSlots: ArkData.CONFIG.BASE_EGO_SLOTS,
    jammedTurns: 0,
    parts: [],
    egos: egoIds.map((id) => ArkData.cloneEgo(id)),
    turnAction: null
  };
  state.allies.push(ally);
  return ally;
}

/**
 * 既存の手動敵フェーズテストで RNG 配列が直接スキル抽選に使われるよう事前インテントを消去する
 */
function clearEnemyIntents(state) {
  (state.enemies || []).forEach((enemy) => {
    enemy.intent = null;
  });
}

test('1. DRAFT フェーズ初期化（味方1体・候補6件の役割保証・再抽選・不正拒否・3枚確定で PLAYER へ）', () => {
  const state = ArkEngine.createGameState(createSeqRng([0.3], 0.4));

  assert.equal(state.phase, 'DRAFT');
  assert.equal(state.wave, 1);
  assert.equal(state.turn, 1);
  assert.equal(state.allies.length, 1);
  assert.equal(state.allies[0].code, 'ARK-01');
  assert.equal(state.allies[0].maxHp, 105);
  assert.equal(state.allies[0].egoSlots, 3);
  assert.deepEqual(state.allies[0].parts, []);
  assert.deepEqual(state.partInventory, []);
  assert.equal(state.allies[0].iconPath, 'visual/ally_ark01.png');
  assert.equal(state.allies[0].egos.length, 0);
  assert.equal(state.enemies.length, 3);
  assert.deepEqual(
    state.enemies.map((e) => e.slot),
    ['A', 'B', 'C']
  );

  // 候補6件の重複なし＆除外自我なし＆最低保証ロール確認（attack>=2, hack>=1, support>=1）
  assert.equal(state.draftPool.length, ArkData.CONFIG.DRAFT_OFFER_COUNT);
  const excludedSet = new Set(ArkData.DRAFT_EXCLUDED_EGO_IDS);
  assert.equal(state.draftPool.some((e) => excludedSet.has(e.id)), false);
  const ids = new Set(state.draftPool.map((e) => e.id));
  assert.equal(ids.size, 6);
  assert.ok(state.draftPool.filter((e) => e.role === 'attack').length >= 2);
  assert.ok(state.draftPool.filter((e) => e.role === 'hack').length >= 1);
  assert.ok(state.draftPool.filter((e) => e.role === 'support').length >= 1);

  // 再抽選が成功する（除外自我も入らない）
  const rerollRes = ArkEngine.rerollStarterDraft(state, createSeqRng([0.7], 0.6));
  assert.equal(rerollRes.ok, true);
  assert.equal(state.draftPool.length, 6);
  assert.equal(state.draftPool.some((e) => excludedSet.has(e.id)), false);

  // 不正な枚数・重複・範囲外は拒否される
  assert.equal(ArkEngine.confirmStarterDraft(state, [0, 1]).ok, false);
  assert.equal(ArkEngine.confirmStarterDraft(state, [0, 0, 1]).ok, false);
  assert.equal(ArkEngine.confirmStarterDraft(state, [0, 1, 99]).ok, false);

  // ちょうど3つ選ぶと PLAYER へ遷移しスキルドローが行われる
  const confirmRes = ArkEngine.confirmStarterDraft(
    state,
    [0, 2, 4],
    createSeqRng([0.1, 0.9], 0.9)
  );
  assert.equal(confirmRes.ok, true);
  assert.equal(state.phase, 'PLAYER');
  assert.equal(state.allies[0].egos.length, 3);
  assert.equal(state.draftPool.length, 0);
  assert.ok(state.allies[0].turnAction);

  // PLAYER 遷移後はドラフト系操作を拒否する
  assert.equal(ArkEngine.rerollStarterDraft(state).ok, false);
});

test('2. 初期3枠固定ドロー：搭載自我・ロスト除外・空き枠（基礎打撃）と再ドロー復帰', () => {
  const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'junk09']);
  const ally2 = pushTestAlly(state, 'SUB-01', '鹵獲ドローン', 70, ['ego_berserker', 'ego_sniper']);
  const ally3 = pushTestAlly(state, 'SUB-02', '鹵獲タレット', 80, ['ego_fortress', 'ego_leech']);

  // 2体目をロスト状態にする
  ally2.lost = true;
  ally2.hp = 0;
  ally2.egos = [];

  ArkEngine.drawTurnSkills(state, createSeqRng([0.0, 0.99, 0.25, 0.99]));

  assert.ok(state.allies[0].turnAction);
  assert.equal(
    state.allies[0].egos.some((e) => e.id === state.allies[0].turnAction.egoId),
    true
  );
  assert.equal(ally2.turnAction, null);
  assert.ok(ally3.turnAction);
  assert.equal(
    ally3.egos.some((e) => e.id === ally3.turnAction.egoId),
    true
  );

  // 分母3の固定リールで、2/3搭載の ally3 が slot 2 (>= 2) を引くと弱い基礎打撃(8ダメ)になる
  ArkEngine.drawTurnSkills(state, createSeqRng([0.0, 0.99, 0.7]));
  assert.equal(ally3.turnAction.isEmptySlot, true);
  assert.equal(ally3.turnAction.egoIndex, -1);
  assert.equal(ally3.turnAction.skill.id, ArkData.EMPTY_SLOT_SKILL.id);
  assert.equal(ally3.turnAction.skill.power, 8);

  // 空き枠を引いた状態で再ドローすると搭載済み自我から引き直せる
  const rerollFromEmpty = ArkEngine.useItem(
    state,
    'reroll',
    ally3.id,
    {},
    createSeqRng([0.0, 0.99])
  );
  assert.equal(rerollFromEmpty.ok, true);
  assert.equal(ally3.turnAction.isEmptySlot, false);
  assert.equal(ally3.turnAction.egoId, 'ego_fortress');
});

test('3. アイテム4種（回復弱体化）＋非常オーバークロックが機能する', () => {
  const state = createDraftedState(
    ['vanguard_blade', 'aegis_core', 'junk09'],
    createSeqRng([0.7, 0.9], 0.9)
  );
  const ally0 = state.allies[0];
  const ally1 = pushTestAlly(state, 'SUB-01', '鹵獲ジャマー', 65, ['ego_scrambler', 'ego_spark']);
  ArkEngine.drawTurnSkills(state, createSeqRng([0.7, 0.9, 0.1, 0.9]));

  // ally0 は index 2 (junk09) を引いている想定
  assert.equal(ally0.turnAction.egoId, 'junk09');
  assert.equal(ally0.turnAction.isUltimate, false);

  // overclock で junk09 の ★大技を確定発動＋1.35倍補正
  const ocRes = ArkEngine.useItem(state, 'overclock', ally0.id, { egoIndex: 2 });
  assert.equal(ocRes.ok, true);
  assert.equal(ally0.turnAction.overclocked, true);
  assert.equal(ally0.turnAction.emergencyOverclocked, false);
  assert.equal(ally0.turnAction.isUltimate, true);
  assert.equal(ally0.turnAction.skill.id, 'junk09_u');
  assert.equal(ally0.turnAction.powerMultiplier, ArkData.CONFIG.OVERCLOCK_POWER_MULTIPLIER);

  // 同ターン同機体への二重オーバークロックは拒否される
  const ocTwice = ArkEngine.useItem(state, 'overclock', ally0.id, { egoIndex: 0 });
  assert.equal(ocTwice.ok, false);

  // amp でさらに1.6倍増幅
  const ampRes = ArkEngine.useItem(state, 'amp', ally0.id);
  assert.equal(ampRes.ok, true);
  assert.ok(
    Math.abs(
      ally0.turnAction.powerMultiplier -
        ArkData.CONFIG.OVERCLOCK_POWER_MULTIPLIER * ArkData.CONFIG.AMP_POWER_MULTIPLIER
    ) < 0.001
  );

  // reroll で別自我を引き直す（ally1）
  const prevEgoId = ally1.turnAction.egoId;
  const rerollRes = ArkEngine.useItem(state, 'reroll', ally1.id, {}, createSeqRng([0.0, 0.9]));
  assert.equal(rerollRes.ok, true);
  assert.notEqual(ally1.turnAction.egoId, prevEgoId);

  // heal で HP 回復（弱体化後の22回復）
  assert.equal(ArkData.CONFIG.HEAL_ITEM_AMOUNT, 22);
  ally1.hp = 20;
  const healRes = ArkEngine.useItem(state, 'heal', ally1.id);
  assert.equal(healRes.ok, true);
  assert.equal(ally1.hp, 42);

  // 非常オーバークロック：アイテム不要でHP25%消費し★大技(1.45倍)を強制装填
  const ocItemsBefore = state.items.overclock;
  const cost = ArkEngine.getEmergencyOverclockCost(ally1); // ceil(65 * 0.25) = 17
  assert.equal(cost, 17);
  const emRes = ArkEngine.useEmergencyOverclock(state, ally1.id, { egoIndex: 1 });
  assert.equal(emRes.ok, true);
  assert.equal(state.items.overclock, ocItemsBefore);
  assert.equal(ally1.hp, 42 - cost);
  assert.equal(ally1.turnAction.emergencyOverclocked, true);
  assert.equal(ally1.turnAction.overclocked, true);
  assert.equal(ally1.turnAction.skill.id, 'ego_spark_u');
  assert.equal(ally1.turnAction.powerMultiplier, ArkData.CONFIG.EMERGENCY_OC_POWER_MULTIPLIER);

  // 二重非常解除は拒否、HP不足も拒否
  assert.equal(ArkEngine.useEmergencyOverclock(state, ally1.id, { egoIndex: 0 }).ok, false);
  ally1.turnAction.overclocked = false;
  ally1.hp = cost; // 残HP1以上必要なため同額以下は拒否
  assert.equal(ArkEngine.useEmergencyOverclock(state, ally1.id, { egoIndex: 0 }).ok, false);

  // ロスト機体には使用不可
  ally1.lost = true;
  ally1.hp = 0;
  const lostHeal = ArkEngine.useItem(state, 'heal', ally1.id);
  assert.equal(lostHeal.ok, false);
});

test('4. ターゲット選択・自動再照準・ハッキング（バグ度上昇＆論理爆弾付与）が機能する', () => {
  const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'logic_weaver']);
  pushTestAlly(state, 'SUB-01', 'ハック補助機', 70, ['hex_intruder']);
  pushTestAlly(state, 'SUB-02', '爆弾補助機', 70, ['logic_weaver']);
  ArkEngine.drawTurnSkills(state, createSeqRng([0.0, 0.9, 0.0, 0.9, 0.0, 0.9]));

  const enemyA = state.enemies[0];
  const enemyB = state.enemies[1];
  const enemyC = state.enemies[2];

  enemyA.hp = 15;
  assert.equal(ArkEngine.setAllyTarget(state, state.allies[0].id, enemyA.id).ok, true);
  assert.equal(ArkEngine.setAllyTarget(state, state.allies[1].id, enemyA.id).ok, true);
  assert.equal(ArkEngine.setAllyTarget(state, state.allies[2].id, enemyC.id).ok, true);

  const prevBugB = enemyB.bugRate;
  const prevBugC = enemyC.bugRate;

  const res = ArkEngine.executePlayerPhase(state, createSeqRng([0.9], 0.9));
  assert.equal(res.ok, true);
  assert.equal(state.phase, 'ENEMY');
  assert.equal(enemyA.defeated, true);

  // ally[1] は enemyA 撃破後に生存先頭である enemyB へ自動再照準される
  assert.equal(state.allies[1].turnAction.targetId, enemyB.id);
  assert.equal(enemyB.bugRate, prevBugB + 20);
  assert.equal(enemyB.vulnerableTurns, 2);

  // ally[2] のハックで enemyC に論理爆弾とバグ度上昇が入る
  assert.equal(enemyC.bugRate, prevBugC + 16);
  assert.equal(enemyC.logicBomb, true);
});

test('5. プレイヤー・フェーズで敵を全滅させたら敵フェーズをスキップして即座に SALVAGE へ遷移する', () => {
  const state = createDraftedState(['glitch_frag', 'vanguard_blade', 'hex_intruder']);
  // 全体攻撃の ★カオス・オーバーライド を強制装填して1機で3体同時撃破
  ArkEngine.useItem(state, 'overclock', state.allies[0].id, { egoIndex: 0 });
  state.enemies.forEach((e) => {
    e.hp = 5;
  });

  const res = ArkEngine.executePlayerPhase(state, createSeqRng([0.9, 0.9, 0.9]));
  assert.equal(res.ok, true);
  assert.equal(state.phase, 'SALVAGE');
  assert.equal(state.salvagePool.length, 3);

  // SALVAGE 中に executeEnemyPhase を呼んでも実行されない
  const enemySkip = ArkEngine.executeEnemyPhase(state);
  assert.equal(enemySkip.ok, false);
});

test('6. ハッキング連動・乗っ取り同期（引き下げ後加入率・上限45%・左右反転・自滅撃破加入）', () => {
  // 6-0: getEnemyRecruitChance の計算検証（balance.js の基本率 + バグ度*係数 + 論理爆弾 + 上限）
  {
    const cfg = ArkData.CONFIG;
    const expected = (bugRate, bomb) => Math.min(
      cfg.ENEMY_RECRUIT_MAX_CHANCE,
      Number((cfg.ENEMY_RECRUIT_BASE_CHANCE + bugRate * cfg.ENEMY_RECRUIT_BUG_FACTOR + (bomb ? cfg.ENEMY_RECRUIT_LOGIC_BOMB_BONUS : 0)).toFixed(4))
    );

    const dummy = { bugRate: 24, logicBomb: false };
    assert.ok(Math.abs(ArkEngine.getEnemyRecruitChance(dummy) - expected(24, false)) < 0.0001);

    dummy.bugRate = 60;
    dummy.logicBomb = true;
    assert.ok(Math.abs(ArkEngine.getEnemyRecruitChance(dummy) - expected(60, true)) < 0.0001);

    dummy.bugRate = 200;
    assert.equal(ArkEngine.getEnemyRecruitChance(dummy), cfg.ENEMY_RECRUIT_MAX_CHANCE);
  }

  // 6-A: rng < chance で同期確保オファー生成 → 選択加入で参戦、満員時は要入替指定
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    state.allies[0].turnAction.skill = ArkData.EGOS.glitch_frag.ultimateSkill; // 敵全体34ダメ
    state.enemies.forEach((e) => {
      e.hp = 10;
    });

    // enemyA: recruit(0.05 < 11% -> 同期確保), drop(0.9 -> 非drop)
    // enemyB: recruit(0.50 >= 12.5% -> 非確保), drop(0.9 -> 非drop)
    // enemyC: recruit(0.05 < 10.5% -> 同期確保), drop(0.9 -> 非drop)
    const res = ArkEngine.executePlayerPhase(state, createSeqRng([0.05, 0.9, 0.5, 0.9, 0.05, 0.9], 0.9));
    assert.equal(res.ok, true);
    assert.equal(state.recruitOffers.length, 2);
    assert.equal(res.events.filter((e) => e.type === 'enemy_recruit_offer').length, 2);

    // 選択式なので確定するまで仲間は1のまま → 2体とも加入させる
    assert.equal(state.allies.length, 1);
    assert.equal(ArkEngine.acceptRecruitOffer(state, state.recruitOffers[0].offerId).ok, true);
    assert.equal(ArkEngine.acceptRecruitOffer(state, state.recruitOffers[0].offerId).ok, true);
    assert.equal(state.allies.length, 3);
    assert.equal(state.recruitOffers.length, 0);

    const rec1 = state.allies[1];
    assert.equal(rec1.code, 'SUB-01');
    assert.equal(rec1.egoSlots, 3);
    assert.deepEqual(rec1.parts, []);
    assert.equal(rec1.iconPath, state.enemies[0].iconPath);
    assert.equal(rec1.flipIcon, true);
    assert.equal(rec1.egos.length, 1);
    assert.equal(rec1.egos[0].id, state.enemies[0].salvageEgoId);
    assert.equal(rec1.turnAction, null);

    // すでに生存味方3体の状態で次の敵を倒すと乗り換え/解体用のオファーは積まれるが、replaceAllyId なしではMAX_ALLIES=3を超えない
    ArkEngine.proceedToNextWave(state, createSeqRng([0.0, 0.9], 0.9));
    assert.ok(state.allies[1].turnAction);
    assert.ok(state.allies[2].turnAction);

    state.enemies[0].hp = 5;
    state.enemies[1].defeated = true;
    state.enemies[1].hp = 0;
    state.enemies[2].defeated = true;
    state.enemies[2].hp = 0;
    ArkEngine.setAllyTarget(state, state.allies[0].id, state.enemies[0].id);
    const overCapRes = ArkEngine.executePlayerPhase(state, createSeqRng([0.01, 0.9], 0.9));
    assert.equal(state.phase, 'SALVAGE');
    assert.equal(overCapRes.events.filter((e) => e.type === 'enemy_recruit_offer').length, 1);
    assert.equal(state.recruitOffers.length, 1);
    const needRep = ArkEngine.acceptRecruitOffer(state, state.recruitOffers[0].offerId);
    assert.equal(needRep.ok, false);
    assert.equal(needRep.needReplaceAlly, true);
    assert.equal(state.allies.length, 3);
  }

  // 6-B: 論理爆弾起爆を伴うバグ自滅撃破時に +10% ボーナスが乗って同期確保され、PLAYER中に即参戦＆即ドローする
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    clearEnemyIntents(state);
    state.phase = 'ENEMY';
    state.enemies[0].bugRate = 100;
    state.enemies[0].logicBomb = true;
    state.enemies[0].hp = 25; // 反動では生存→論理爆弾22で撃破

    // chance = min(0.45, base + 100*0.0025 + 0.10) >= 0.40
    // skill(0.0), bug(0.0), void_whiff, recoil(0.1), recruit(0.35), drop(0.9)
    const rng = createSeqRng([
      0.0, 0.0, midRngForGlitch('void_whiff'), 0.1, 0.35, 0.9,
      0.0, 0.99, 0.0,
      0.0, 0.99, 0.0
    ], 0.9);
    const res = ArkEngine.executeEnemyPhase(state, rng);
    assert.equal(res.ok, true);
    assert.equal(state.phase, 'PLAYER');
    assert.ok(res.events.some((e) => e.type === 'enemy_recruit_offer'));
    assert.equal(state.recruitOffers.length, 1);

    const joinRes = ArkEngine.acceptRecruitOffer(state, state.recruitOffers[0].offerId, {}, createSeqRng([0.0, 0.9]));
    assert.equal(joinRes.ok, true);
    assert.equal(joinRes.drewImmediately, true);
    assert.equal(state.allies.length, 2);
    assert.ok(state.allies[1].turnAction);
  }
});

test('7. 敵フェーズのバグ・ランダム行動（1点集中 / 空間空振り＆論理爆弾自滅 / 誤射 / 自滅全滅）', () => {
  // 7-A: 味方1点集中（バグ不発で全敵が ally[0] を狙う）
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    pushTestAlly(state, 'SUB-01', '護衛機', 90);
    clearEnemyIntents(state);
    state.phase = 'ENEMY';
    state.enemies.forEach((e) => {
      e.bugRate = 0;
    });
    const beforeHp0 = state.allies[0].hp;
    const beforeHp1 = state.allies[1].hp;

    const rng = createSeqRng([0.0, 0.99, 0.0, 0.0, 0.99, 0.0, 0.0, 0.99, 0.0], 0.9);
    const res = ArkEngine.executeEnemyPhase(state, rng);
    assert.equal(res.ok, true);
    assert.ok(state.allies[0].hp < beforeHp0);
    assert.equal(state.allies[1].hp, beforeHp1);
    assert.equal(res.events.filter((e) => e.type === 'enemy_attack').length, 3);
  }

  // 7-B: 空振り＆反動自滅＋論理爆弾起爆＋誤射
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    clearEnemyIntents(state);
    state.phase = 'ENEMY';
    const eA = state.enemies[0];
    const eB = state.enemies[1];
    const eC = state.enemies[2];

    eA.bugRate = 100;
    eA.logicBomb = true;
    eA.hp = 20;

    eB.bugRate = 100;
    eB.hp = 100;

    eC.hp = 5;

    const allyHpBefore = state.allies[0].hp;

    // eA: skill(0.0), bug(0.0), void_whiff, recoil(0.1), recruit(0.9), drop(0.9)
    // eB: skill(0.0), bug(0.0), misfire, target other living(eC -> 0.0), recruit(0.9), drop(0.9)
    const rng = createSeqRng([
      0.0, 0.0, midRngForGlitch('void_whiff'), 0.1, 0.9, 0.9,
      0.0, 0.0, midRngForGlitch('misfire'), 0.0, 0.9, 0.9
    ], 0.9);
    const res = ArkEngine.executeEnemyPhase(state, rng);
    assert.equal(res.ok, true);
    assert.equal(eA.defeated, true);
    assert.equal(eA.logicBomb, false);
    assert.equal(eC.defeated, true);
    assert.equal(state.allies[0].hp, allyHpBefore);
    assert.ok(res.events.some((e) => e.type === 'enemy_glitch_void' && e.bombDamage > 0));
    assert.ok(res.events.some((e) => e.type === 'enemy_glitch_misfire' && e.targetDefeated));
  }

  // 7-C: 最後の敵が自滅したら即座に SALVAGE へ遷移する
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    clearEnemyIntents(state);
    state.phase = 'ENEMY';
    state.enemies[0].defeated = true;
    state.enemies[0].hp = 0;
    state.enemies[1].defeated = true;
    state.enemies[1].hp = 0;
    state.enemies[2].bugRate = 100;
    state.enemies[2].hp = 5;

    const res = ArkEngine.executeEnemyPhase(
      state,
      createSeqRng([0.0, 0.0, midRngForGlitch('void_whiff'), 0.1, 0.9])
    );
    assert.equal(res.ok, true);
    assert.equal(state.phase, 'SALVAGE');
  }
});

test('8. 味方HP0での永久ロスト（搭載自我の喪失・引き継ぎ不可・全滅で DEFEAT）', () => {
  const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'junk09']);
  const ally1 = pushTestAlly(state, 'SUB-01', '鹵獲ドローン', 70, ['ego_berserker']);
  clearEnemyIntents(state);
  state.phase = 'ENEMY';
  state.allies[0].hp = 1;
  state.enemies.forEach((e) => {
    e.bugRate = 0;
  });

  // 敵Aが ally[0] (index 0 -> 0.0) を撃破
  const res = ArkEngine.executeEnemyPhase(
    state,
    createSeqRng([0.0, 0.99, 0.0, 0.0, 0.99, 0.9, 0.0, 0.99, 0.9], 0.9)
  );
  assert.equal(res.ok, true);
  assert.equal(state.allies[0].lost, true);
  assert.equal(state.allies[0].hp, 0);
  assert.equal(state.allies[0].egos.length, 0);
  assert.equal(state.allies[0].turnAction, null);
  assert.equal(state.lostRecords.length, 1);
  assert.equal(state.lostRecords[0].lostEgos.length, 3);

  // 敵を全滅させて次ウェーブへ進んでもロスト機体は復帰・組み込み不可
  state.enemies.forEach((e) => {
    e.hp = 0;
    e.defeated = true;
  });
  state.phase = 'SALVAGE';
  state.salvagePool = [{
    salvageId: 'salvage_test',
    fromEnemyName: 'テスト機',
    fromSlot: 'A',
    ego: ArkData.cloneEgo('ego_berserker')
  }];
  assert.equal(
    ArkEngine.installSalvagedEgo(state, 'salvage_test', state.allies[0].id).ok,
    false
  );

  ArkEngine.proceedToNextWave(state, createSeqRng([0.0, 0.9], 0.9));
  assert.equal(state.allies[0].lost, true);
  assert.equal(state.allies[0].hp, 0);
  assert.equal(state.allies[0].turnAction, null);

  // 残る ally1 も撃破されたら DEFEAT
  state.phase = 'ENEMY';
  ally1.hp = 1;
  state.enemies.forEach((e) => {
    e.bugRate = 0;
  });
  const defeatRes = ArkEngine.executeEnemyPhase(
    state,
    createSeqRng([0.0, 0.99, 0.0], 0.9)
  );
  assert.equal(defeatRes.ok, true);
  assert.equal(state.phase, 'DEFEAT');
});

test('9. 回収した敵バックアップ自我の組み込み・パーツ分母拡張・上書き・実戦ドロー反映', () => {
  const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'junk09']);
  state.allies[0].turnAction.skill = ArkData.EGOS.glitch_frag.ultimateSkill;
  state.enemies.forEach((e) => {
    e.hp = 5;
  });
  // enemyA だけ同期確保させて(0.05)、ほかは非確保・非ドロップ(0.9) → SALVAGE 中に加入確定
  ArkEngine.executePlayerPhase(state, createSeqRng([0.05, 0.9, 0.9, 0.9, 0.9, 0.9]));
  assert.equal(state.phase, 'SALVAGE');
  assert.equal(state.salvagePool.length, 3);
  assert.equal(state.recruitOffers.length, 1);
  assert.equal(ArkEngine.acceptRecruitOffer(state, state.recruitOffers[0].offerId).ok, true);
  assert.equal(state.allies.length, 2);

  const ally0 = state.allies[0];
  const ally1 = state.allies[1]; // 加入味方にも組み込める
  const salvage0 = state.salvagePool[0];
  const salvage1 = state.salvagePool[1];
  const salvage2 = state.salvagePool[2];

  // 加入味方(1/3)へ1件組み込み → 2/3
  assert.equal(ArkEngine.installSalvagedEgo(state, salvage0.salvageId, ally1.id).ok, true);
  assert.equal(ally1.egos.length, 2);

  // ally0 は初期分母3(3/3)なのでこのままでは上書き要求になる
  const fullAt3 = ArkEngine.installSalvagedEgo(state, salvage1.salvageId, ally0.id);
  assert.equal(fullAt3.ok, false);
  assert.equal(fullAt3.needReplace, true);

  // 拡張メモリ・ラックを2つ装着して分母を 3 -> 5 に拡張すると、上書きなしで5枠まで組める
  const mem1 = ArkData.clonePart('memory_expander');
  mem1.instanceId = 'test_mem_1';
  const mem2 = ArkData.clonePart('memory_expander');
  mem2.instanceId = 'test_mem_2';
  state.partInventory.push(mem1, mem2);
  assert.equal(ArkEngine.equipPart(state, 'test_mem_1', ally0.id).ok, true);
  assert.equal(ArkEngine.equipPart(state, 'test_mem_2', ally0.id).ok, true);
  assert.equal(ally0.egoSlots, 5);

  assert.equal(ArkEngine.installSalvagedEgo(state, salvage1.salvageId, ally0.id).ok, true);
  assert.equal(ArkEngine.installSalvagedEgo(state, salvage2.salvageId, ally0.id).ok, true);
  assert.equal(ally0.egos.length, 5);

  const extraSalvage = {
    salvageId: 'salvage_extra',
    fromEnemyName: '追加テスト敵',
    fromSlot: 'X',
    ego: ArkData.cloneEgo('ego_ark_zero')
  };
  state.salvagePool.push(extraSalvage);

  const fullRes = ArkEngine.installSalvagedEgo(state, extraSalvage.salvageId, ally0.id);
  assert.equal(fullRes.ok, false);
  assert.equal(fullRes.needReplace, true);

  const replaceRes = ArkEngine.installSalvagedEgo(state, extraSalvage.salvageId, ally0.id, 2);
  assert.equal(replaceRes.ok, true);
  assert.equal(ally0.egos[2].id, 'ego_ark_zero');

  // 次の戦闘（0.1 < 0.35 でボス戦）へ進むと、組み込んだ敵自我の技が実際にドローされる
  const nextRes = ArkEngine.proceedToNextWave(state, createSeqRng([0.1, 0.45, 0.9, 0.0, 0.9], 0.9));
  assert.equal(nextRes.isBossEncounter, true);
  assert.equal(ally0.turnAction.egoId, 'ego_ark_zero');
});

test('10. セクター1→4（複数戦・ボス・整備ドック）→ クリア → エンドレス 5-1 の通しシミュレーション', () => {
  const state = createDraftedState(['glitch_frag', 'vanguard_blade', 'hex_intruder']);

  for (let w = 1; w <= 4; w += 1) {
    assert.equal(state.wave, w);
    assert.equal(state.encounter, 1);
    assert.equal(state.isBossEncounter, false);

    // 1戦目（通常戦）撃破
    state.allies[0].turnAction.skill = ArkData.EGOS.glitch_frag.ultimateSkill;
    state.enemies.forEach((e) => {
      e.hp = 5;
    });
    ArkEngine.executePlayerPhase(state, createSeqRng([0.9], 0.9));
    assert.equal(state.phase, 'SALVAGE');
    assert.equal(state.campaignCleared, false);

    // 2戦目でボス遭遇 (0.1 < 0.35)
    const enc2Res = ArkEngine.proceedToNextWave(state, createSeqRng([0.1], 0.9));
    assert.equal(enc2Res.ok, true);
    assert.equal(enc2Res.isBossEncounter, true);
    assert.equal(state.encounter, 2);

    // ボス戦撃破（セクター2以降のボスは初期防壁を持つためセットアップで0にして即殲滅させる）
    state.allies[0].turnAction.skill = ArkData.EGOS.glitch_frag.ultimateSkill;
    state.enemies.forEach((e) => {
      e.hp = 5;
      e.shield = 0;
    });
    ArkEngine.executePlayerPhase(state, createSeqRng([0.9], 0.9));
    assert.equal(state.phase, 'SALVAGE');

    if (w < 4) {
      assert.equal(state.campaignCleared, false);
      // ボス戦後の SALVAGE からは整備ドック (REST) へ入り、その後次セクターへ進む
      const restRes = ArkEngine.proceedToNextWave(state, createSeqRng([0.0], 0.9));
      assert.equal(restRes.enteredRest, true);
      assert.equal(state.phase, 'REST');
      const leaveRes = ArkEngine.leaveRestPhase(state, createSeqRng([0.0, 0.9], 0.9));
      assert.equal(leaveRes.ok, true);
    } else {
      assert.equal(state.campaignCleared, true);
    }
  }

  assert.equal(ArkEngine.completeVictory(state).ok, true);
  assert.equal(state.phase, 'VICTORY');
  assert.equal(ArkEngine.proceedToNextWave(state, createSeqRng([0.0, 0.9], 0.9)).ok, true);
  assert.equal(state.wave, 5);
  assert.equal(state.encounter, 1);
  assert.equal(state.endlessMode, true);
  assert.equal(state.phase, 'PLAYER');
  assert.equal(state.enemies.length, 3);
});

test('11. 改造パーツシステム（ドロップ・分母+1・HP+30・2回ドロー・威力/ハック/盾・永久ロスト消失）', () => {
  // 11-A: 通常敵の40%ドロップ、ボスの100%ドロップ確認
  {
    const state = createDraftedState(['glitch_frag', 'vanguard_blade', 'hex_intruder']);
    state.allies[0].turnAction.skill = ArkData.EGOS.glitch_frag.ultimateSkill;
    state.enemies[0].hp = 5;
    state.enemies[1].hp = 5;
    state.enemies[2].hp = 5;
    state.enemies[2].isBoss = true;
    state.enemies[2].dropPartId = 'memory_expander';

    // A: recruit(0.9), drop(0.2 < 0.4 -> ドロップ)
    // B: recruit(0.9), drop(0.6 >= 0.4 -> 非ドロップ)
    // C(Boss): recruit(0.9), drop(0.99 < 1.0 -> 確定ドロップ)
    const res = ArkEngine.executePlayerPhase(state, createSeqRng([0.9, 0.2, 0.9, 0.6, 0.9, 0.99]));
    assert.equal(res.events.filter((e) => e.type === 'part_dropped').length, 2);
    assert.equal(state.partInventory.length, 2);
  }

  // 11-B: 各パーツ装着・即時効果・2回ドロー・選択切替・永久ロスト消失
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    const ally = state.allies[0];

    const pDual = ArkData.clonePart('dual_core_cpu');
    pDual.instanceId = 'p_dual';
    const pHp = ArkData.clonePart('titanium_chassis');
    pHp.instanceId = 'p_hp';
    const pCap = ArkData.clonePart('overclock_capacitor');
    pCap.instanceId = 'p_cap';
    const pExtra = ArkData.clonePart('auto_barrier_unit');
    pExtra.instanceId = 'p_extra';
    state.partInventory.push(pDual, pHp, pCap, pExtra);

    // 戦闘中に dual_core_cpu を装着するとその場で2枚目が追加ドローされる
    assert.equal(ally.turnAction.drawnOptions.length, 1);
    assert.equal(ArkEngine.equipPart(state, 'p_dual', ally.id, createSeqRng([0.34, 0.9])).ok, true);
    assert.equal(ally.turnAction.drawnOptions.length, 2);
    assert.equal(ally.turnAction.drawnOptions[1].egoId, 'hex_intruder');

    // selectAllyDrawnOption で2枚目の候補に切り替え可能
    const selRes = ArkEngine.selectAllyDrawnOption(state, ally.id, 1);
    assert.equal(selRes.ok, true);
    assert.equal(ally.turnAction.egoId, 'hex_intruder');

    // titanium_chassis で maxHp + 30, hp + 30
    const prevMaxHp = ally.maxHp;
    const prevHp = ally.hp;
    assert.equal(ArkEngine.equipPart(state, 'p_hp', ally.id).ok, true);
    assert.equal(ally.maxHp, prevMaxHp + 30);
    assert.equal(ally.hp, prevHp + 30);

    // overclock_capacitor で非常OCコスト軽減 (25% -> 20%) と威力+20%
    assert.equal(ArkEngine.equipPart(state, 'p_cap', ally.id).ok, true);
    assert.equal(ArkEngine.getEmergencyOverclockCost(ally), Math.ceil(ally.maxHp * 0.2));

    // パーツ上限3個を超えると装着拒否
    assert.equal(ArkEngine.equipPart(state, 'p_extra', ally.id).ok, false);

    // 乗っ取りアンテナ・自動バリア・ハックバグ+6%・威力+20%の実戦適用検証
    const ally2 = pushTestAlly(state, 'SUB-01', 'アンテナ機', 80, ['vanguard_blade', 'hex_intruder']);
    const pAnt = ArkData.clonePart('hijack_antenna');
    pAnt.instanceId = 'p_ant';
    const pBar = ArkData.clonePart('auto_barrier_unit');
    pBar.instanceId = 'p_bar';
    state.partInventory.push(pAnt, pBar);
    assert.equal(ArkEngine.equipPart(state, 'p_ant', ally2.id).ok, true);
    assert.equal(ArkEngine.equipPart(state, 'p_bar', ally2.id).ok, true);
    assert.equal(ally2.shield, 8);

    // アンテナ+8%が敵加入率に加算される
    const baseEnemy = { bugRate: 24, logicBomb: false };
    const cfg11 = ArkData.CONFIG;
    const expectedAntennaChance = Math.min(
      cfg11.ENEMY_RECRUIT_MAX_CHANCE,
      Number((cfg11.ENEMY_RECRUIT_BASE_CHANCE + 24 * cfg11.ENEMY_RECRUIT_BUG_FACTOR + 0.08).toFixed(4))
    );
    assert.ok(Math.abs(ArkEngine.getEnemyRecruitChance(baseEnemy, { state }) - expectedAntennaChance) < 0.0001);

    // ally2 が hex_intruder を撃つとハック時バグ度+6%が上乗せされる (20 + 6 = +26)
    ArkEngine.drawTurnSkills(state, createSeqRng([0.0, 0.9, 0.34, 0.9, 0.34, 0.9]));
    const enemyA = state.enemies[0];
    const bugBefore = enemyA.bugRate;
    ArkEngine.setAllyTarget(state, ally.id, enemyA.id);
    ArkEngine.setAllyTarget(state, ally2.id, enemyA.id);
    enemyA.hp = 200;
    const execRes = ArkEngine.executePlayerPhase(state, createSeqRng([0.9], 0.9));
    assert.equal(execRes.ok, true);
    // ally (overclock_capacitor 1.2x) -> 24 * 1.2 = 29 ダメ, ally2 -> 10ダメ + bug (+26)
    assert.equal(enemyA.hp, 200 - 29 - 10);
    assert.equal(enemyA.bugRate, bugBefore + 26);

    // ally が撃破されると装着パーツも失われ lostRecords.lostParts に記録される
    ally.hp = 1;
    clearEnemyIntents(state);
    state.enemies.forEach((e) => { e.bugRate = 0; });
    ArkEngine.executeEnemyPhase(state, createSeqRng([0.0, 0.99, 0.0, 0.0, 0.99, 0.9, 0.0, 0.99, 0.9], 0.9));
    assert.equal(ally.lost, true);
    assert.equal(ally.parts.length, 0);
    assert.equal(state.lostRecords[0].lostParts.length, 3);
  }
});

test('12. 静的整合性チェック：HTML/UI の ID 一致・details ガード・透過スプライト/背景PNG・イベントメタ検証', () => {
  const html = fs.readFileSync(path.join(protoRoot, 'index.html'), 'utf8');
  const uiJs = fs.readFileSync(path.join(protoRoot, 'src', 'ui.js'), 'utf8');

  const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
  const uiIds = [...uiJs.matchAll(/getElementById\('([^']+)'\)/g)].map((m) => m[1]);

  assert.ok(uiIds.length > 0);
  [
    'log-toggle-btn',
    'log-toggle-icon',
    'log-count-badge',
    'log-latest-preview',
    'emergency-oc-btn',
    'overclock-modal-desc',
    'combat-ticker',
    'ticker-badge',
    'ticker-text',
    'parts-btn',
    'parts-modal',
    'parts-modal-close-btn',
    'parts-inventory-list',
    'parts-allies-summary',
    'salvage-parts-list',
    'battle-stage',
    'stage-bg',
    'stage-sector-tag',
    'stage-phase-tag',
    'stage-allies',
    'stage-enemies',
    'stage-fx-layer',
    'stage-popups',
    'stage-callout',
    'boss-signal-pill',
    'rest-modal',
    'rest-subtitle',
    'rest-actions-counter',
    'rest-actions-grid',
    'rest-parts-inventory',
    'rest-allies-panel',
    'rest-next-sector-btn',
    'fullscreen-btn',
    'key-guide-bar',
    'recruit-offer-tray',
    'salvage-recruit-wrap',
    'salvage-recruit-list'
  ].forEach((id) => {
    assert.equal(uiIds.includes(id), true, `ui.js に ${id} の参照がありません`);
  });
  uiIds.forEach((id) => {
    assert.equal(htmlIds.has(id), true, `index.html に id="${id}" が存在しません`);
  });

  // balance.js が src/data.js より先に読み込まれていること
  const balanceScriptIdx = html.indexOf('<script src="balance.js"></script>');
  const dataScriptIdx = html.indexOf('<script src="src/data.js"></script>');
  assert.ok(balanceScriptIdx !== -1 && dataScriptIdx !== -1 && balanceScriptIdx < dataScriptIdx);

  // 搭載自我 <details> のクリックバブリング抑止ガードが存在する
  assert.equal(uiJs.includes("e.target.closest('details')"), true);

  // 初期味方1体と全23種敵（通常19+固有ボス4）の iconPath が実在し、有効な RGBA 透過 PNG (colorType === 6) であることを検証
  const iconPaths = [
    ...ArkData.INITIAL_ALLIES.map((a) => a.iconPath),
    ...Object.values(ArkData.ENEMY_TEMPLATES).map((e) => e.iconPath)
  ];
  assert.equal(iconPaths.length, 24);

  iconPaths.forEach((relPath) => {
    const absPath = path.join(protoRoot, relPath);
    assert.equal(fs.existsSync(absPath), true, `画像ファイルが見つかりません: ${relPath}`);
    const buf = fs.readFileSync(absPath);
    assert.deepEqual(
      Array.from(buf.subarray(0, 8)),
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      `PNG マジックバイトが不正です: ${relPath}`
    );
    assert.equal(buf[25], 6, `透過 RGBA PNG (colorType=6) ではありません: ${relPath}`);
  });

  // 5種のセクター背景がすべて実在し有効な PNG ヘッダを持つことを検証
  const themes = Object.values(ArkData.SECTOR_THEMES);
  assert.equal(themes.length, 5);
  themes.forEach((themeMeta) => {
    const absPath = path.join(protoRoot, themeMeta.bgPath);
    assert.equal(fs.existsSync(absPath), true, `背景PNGが見つかりません: ${themeMeta.bgPath}`);
    const header = fs.readFileSync(absPath).subarray(0, 8);
    assert.deepEqual(
      Array.from(header),
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      `背景PNGヘッダが不正です: ${themeMeta.bgPath}`
    );
  });

  // Wave 1..5 が有効な theme / bgPath を返し、createGameState() とプレイヤー行動イベントメタが揃う
  const gameState = ArkEngine.createGameState(createSeqRng([], 0.1));
  assert.equal(gameState.waveTheme, 'factory');
  assert.equal(gameState.waveBgPath, ArkData.SECTOR_THEMES.factory.bgPath);

  for (let w = 1; w <= 5; w += 1) {
    const waveData = ArkData.createWaveEnemies(w, createSeqRng([], 0.1));
    assert.ok(waveData.theme && ArkData.SECTOR_THEMES[waveData.theme], `Wave ${w} theme invalid`);
    assert.equal(waveData.bgPath, ArkData.SECTOR_THEMES[waveData.theme].bgPath);
  }

  const atkState = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
  atkState.allies[0].turnAction.skill = ArkData.EGOS.vanguard_blade.normalSkill;
  const atkRes = ArkEngine.executePlayerPhase(atkState, createSeqRng([], 0.9));
  const actEv = atkRes.events.find((e) => e.type === 'ally_action');
  assert.ok(actEv && actEv.skillType === 'attack' && Array.isArray(actEv.hits) && actEv.hits.length === 1);
  assert.ok(actEv.hits[0].damage > 0);

  const supState = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
  supState.allies[0].turnAction.skill = ArkData.EGOS.aegis_core.normalSkill;
  supState.allies[0].turnAction.targetId = supState.allies[0].id;
  const supRes = ArkEngine.executePlayerPhase(supState, createSeqRng([], 0.9));
  const supEv = supRes.events.find((e) => e.type === 'ally_support');
  assert.ok(supEv && Array.isArray(supEv.buffs) && supEv.buffs.length === 1);
});

test('13. セクター内複数戦・予兆％ランダムボス遭遇・固有ボス3体・整備ドック（パーツ着脱/移植・4種整備）', () => {
  // 13-A: 1戦目(35%外れ)→2戦目(70%外れ)→3戦目(100%確定ボス戦)と固有ボス検証
  {
    const state = createDraftedState(['glitch_frag', 'vanguard_blade', 'hex_intruder']);
    const ally = state.allies[0];
    assert.equal(state.encounter, 1);
    assert.equal(state.isBossEncounter, false);
    assert.equal(ArkEngine.getNextBossEncounterChance(state), 0.35);

    // 戦闘中はパーツ取り外し不可
    assert.equal(ArkEngine.unequipPart(state, ally.id, 0).ok, false);

    // 1戦目クリア → 2戦目で 0.8 >= 0.35 を引き通常戦継続
    state.allies[0].turnAction.skill = ArkData.EGOS.glitch_frag.ultimateSkill;
    state.enemies.forEach((e) => { e.hp = 5; });
    ArkEngine.executePlayerPhase(state, createSeqRng([0.9], 0.9));
    assert.equal(ArkEngine.unequipPart(state, ally.id, 0).ok, false);

    const enc2 = ArkEngine.proceedToNextWave(state, createSeqRng([0.8, 0.1, 0.2, 0.3], 0.9));
    assert.equal(enc2.encounter, 2);
    assert.equal(enc2.isBossEncounter, false);
    assert.equal(ArkEngine.getNextBossEncounterChance(state), 0.7);

    // 2戦目クリア → 3戦目で 0.8 >= 0.7 を引き通常戦継続
    state.allies[0].turnAction.skill = ArkData.EGOS.glitch_frag.ultimateSkill;
    state.enemies.forEach((e) => { e.hp = 5; });
    ArkEngine.executePlayerPhase(state, createSeqRng([0.9], 0.9));
    const enc3 = ArkEngine.proceedToNextWave(state, createSeqRng([0.8, 0.1, 0.2, 0.3], 0.9));
    assert.equal(enc3.encounter, 3);
    assert.equal(enc3.isBossEncounter, false);
    assert.equal(ArkEngine.getNextBossEncounterChance(state), 1.0);

    // 3戦目クリア → 4戦目は 100% 確定でセクター1固有ボス「スクラップ・タイタン」戦
    state.allies[0].turnAction.skill = ArkData.EGOS.glitch_frag.ultimateSkill;
    state.enemies.forEach((e) => { e.hp = 5; });
    ArkEngine.executePlayerPhase(state, createSeqRng([0.9], 0.9));
    const enc4 = ArkEngine.proceedToNextWave(state, createSeqRng([], 0.9));
    assert.equal(enc4.encounter, 4);
    assert.equal(enc4.isBossEncounter, true);
    assert.equal(state.enemies.some((e) => e.templateId === 'scrap_titan' && e.isBoss), true);

    // セクター2・3のボス編成も固有ボスが出ることを確認
    const w2Boss = ArkData.createWaveEnemies(2, createSeqRng([], 0.5), { encounter: 2, isBossEncounter: true });
    const w3Boss = ArkData.createWaveEnemies(3, createSeqRng([], 0.5), { encounter: 2, isBossEncounter: true });
    assert.equal(w2Boss.enemies.some((e) => e.templateId === 'worm_mother' && e.isBoss), true);
    assert.equal(w3Boss.enemies.some((e) => e.templateId === 'valkyrie_frame' && e.isBoss), true);
  }

  // 13-B: ボス撃破後の整備ドック（30%自動回復・パーツ取り外し＆移植・余剰自我ガード・整備4種）
  {
    const state = createDraftedState(['glitch_frag', 'vanguard_blade', 'hex_intruder']);
    const ally0 = state.allies[0];
    const ally1 = pushTestAlly(state, 'SUB-01', '移設先フレーム', 80, ['vanguard_blade']);

    // ally0 に 枠+1 と 最大HP+30 を装備し、4つ目の自我を入れておく
    const pMem = ArkData.clonePart('memory_expander');
    pMem.instanceId = 'p_mem_rest';
    const pHp = ArkData.clonePart('titanium_chassis');
    pHp.instanceId = 'p_hp_rest';
    state.partInventory.push(pMem, pHp);
    ArkEngine.equipPart(state, 'p_mem_rest', ally0.id);
    ArkEngine.equipPart(state, 'p_hp_rest', ally0.id);
    assert.equal(ally0.egoSlots, 4);
    assert.equal(ally0.maxHp, 135);
    ally0.egos.push(ArkData.cloneEgo('pulse_turret'));

    // 2戦目ボス戦へ即突入して撃破 → サルベージ → 整備ドック(REST)へ
    state.allies[0].turnAction.skill = ArkData.EGOS.glitch_frag.ultimateSkill;
    state.enemies.forEach((e) => { e.hp = 5; });
    ArkEngine.executePlayerPhase(state, createSeqRng([0.9], 0.9));
    ArkEngine.proceedToNextWave(state, createSeqRng([0.1], 0.9));
    assert.equal(state.isBossEncounter, true);

    ally0.hp = 20;
    state.allies[0].turnAction.skill = ArkData.EGOS.glitch_frag.ultimateSkill;
    state.enemies.forEach((e) => { e.hp = 5; });
    ArkEngine.executePlayerPhase(state, createSeqRng([0.9], 0.9)); // サルベージ時10% (+14) -> 34
    assert.equal(state.phase, 'SALVAGE');

    const toRest = ArkEngine.proceedToNextWave(state, createSeqRng([], 0.9));
    assert.equal(toRest.enteredRest, true);
    assert.equal(state.phase, 'REST');
    // 自動修復30% (+41) -> 34 + 41 = 75
    assert.equal(ally0.hp, 75);

    // 余剰自我が4つある状態で memory_expander (index 0) を外そうとすると needUninstallEgo ガードが働く
    const guardRes = ArkEngine.unequipPart(state, ally0.id, 0);
    assert.equal(guardRes.ok, false);
    assert.equal(guardRes.needUninstallEgo, true);

    // 自我を1つ外して3つに減らすと取り外し成功し、別機体 ally1 へ移植できる
    assert.equal(ArkEngine.uninstallEgo(state, ally0.id, 3).ok, true);
    assert.equal(ArkEngine.unequipPart(state, ally0.id, 0).ok, true);
    assert.equal(ally0.egoSlots, 3);
    assert.equal(ArkEngine.equipPart(state, 'p_mem_rest', ally1.id).ok, true);
    assert.equal(ally1.egoSlots, 4);

    // 最大HP+30パーツを外すと maxHp=105 へ戻り、もし hp > maxHp ならクランプされる
    ally0.hp = 120;
    assert.equal(ArkEngine.unequipPart(state, ally0.id, 0).ok, true);
    assert.equal(ally0.maxHp, 105);
    assert.equal(ally0.hp, 105);

    // 整備アクション2種（ジャンク精製 + フレーム補強）＆重複拒否＆上限2回チェック
    const invBefore = state.partInventory.length;
    const forgeRes = ArkEngine.performRestAction(state, 'forge_part', {}, createSeqRng([0.0]));
    assert.equal(forgeRes.ok, true);
    assert.equal(state.partInventory.length, invBefore + 1);
    assert.equal(ArkEngine.performRestAction(state, 'forge_part').ok, false); // 重複禁止

    const reinfRes = ArkEngine.performRestAction(state, 'reinforce_frame', { allyId: ally0.id });
    assert.equal(reinfRes.ok, true);
    assert.equal(ally0.maxHp, 120);
    assert.equal(state.restSession.actionsRemaining, 0);

    // 3回目は回数上限により拒否
    assert.equal(ArkEngine.performRestAction(state, 'full_repair').ok, false);

    // 次セクター（セクター2-1）へ出撃できる
    const nextSec = ArkEngine.leaveRestPhase(state, createSeqRng([], 0.9));
    assert.equal(nextSec.ok, true);
    assert.equal(state.wave, 2);
    assert.equal(state.encounter, 1);
    assert.equal(state.isBossEncounter, false);
    assert.equal(state.phase, 'PLAYER');
  }

  // 13-C: full_repair と supply_drop の効果確認
  {
    const state = createDraftedState(['glitch_frag', 'vanguard_blade', 'hex_intruder']);
    state.phase = 'REST';
    state.restSession = { actionsRemaining: 2, usedActionIds: [], autoHealReports: [] };
    state.allies[0].hp = 30;
    const prevOverclock = state.items.overclock;

    assert.equal(ArkEngine.performRestAction(state, 'full_repair').ok, true);
    assert.equal(state.allies[0].hp, state.allies[0].maxHp);
    assert.equal(ArkEngine.performRestAction(state, 'supply_drop').ok, true);
    assert.equal(state.items.overclock, prevOverclock + 1);
  }
});

test('14. 後半セクタースケーリング強化・ボス初期防壁・キーボード実装＆アプリ基盤存在確認', () => {
  // 14-A: セクター1〜5の敵HP・攻撃倍率とボス初期防壁
  const s1Boss = ArkData.createWaveEnemies(1, createSeqRng([], 0.1), { encounter: 2, isBossEncounter: true }).enemies.find((e) => e.isBoss);
  const s2Boss = ArkData.createWaveEnemies(2, createSeqRng([], 0.1), { encounter: 2, isBossEncounter: true }).enemies.find((e) => e.isBoss);
  const s3Boss = ArkData.createWaveEnemies(3, createSeqRng([], 0.1), { encounter: 2, isBossEncounter: true }).enemies.find((e) => e.isBoss);
  const s4Boss = ArkData.createWaveEnemies(4, createSeqRng([], 0.1), { encounter: 2, isBossEncounter: true }).enemies.find((e) => e.isBoss);
  // 0.0 で bossKeys[0] = ark_zero を確定選出
  const s5Boss = ArkData.createWaveEnemies(5, createSeqRng([], 0.0), { encounter: 2, isBossEncounter: true }).enemies.find((e) => e.isBoss);

  assert.equal(s1Boss.maxHp, Math.round(118 * 1.0 * 1.12));
  assert.equal(s1Boss.shield, 0);
  assert.equal(s2Boss.maxHp, Math.round(145 * 1.35 * 1.12));
  assert.equal(s2Boss.shield, 16);
  assert.equal(s3Boss.maxHp, Math.round(170 * 1.85 * 1.12));
  assert.equal(s3Boss.shield, 24);
  assert.equal(s4Boss.maxHp, Math.round(195 * 2.45 * 1.12));
  assert.equal(s4Boss.shield, 32);
  assert.equal(s5Boss.templateId, 'ark_zero');
  assert.ok(s5Boss.maxHp > s4Boss.maxHp);
  assert.ok(s5Boss.skills[0].power > s4Boss.skills[0].power);
  assert.equal(s5Boss.shield, 35);

  // 14-B: 同セクター内のエンカウント進行でも HP/攻撃力が段階上昇する
  const e1 = ArkData.createWaveEnemies(2, createSeqRng([], 0.0), { encounter: 1 }).enemies[0];
  const e2 = ArkData.createWaveEnemies(2, createSeqRng([], 0.0), { encounter: 2 }).enemies[0];
  const e3 = ArkData.createWaveEnemies(2, createSeqRng([], 0.0), { encounter: 3 }).enemies[0];
  const e4 = ArkData.createWaveEnemies(2, createSeqRng([], 0.0), { encounter: 4 }).enemies[0];
  assert.equal(e1.templateId, e2.templateId);
  assert.ok(e1.maxHp < e2.maxHp && e2.maxHp < e3.maxHp && e3.maxHp < e4.maxHp);
  assert.ok(e1.skills[0].power <= e2.skills[0].power && e2.skills[0].power <= e4.skills[0].power);

  // 14-C: キーボード操作実装とデスクトップアプリ構成ファイルの存在確認
  const uiJs = fs.readFileSync(path.join(protoRoot, 'src', 'ui.js'), 'utf8');
  assert.equal(uiJs.includes("addEventListener('keydown'"), true);
  assert.equal(uiJs.includes("'Enter'"), true);
  assert.equal(uiJs.includes("'Escape'"), true);

  const repoRoot = path.resolve(protoRoot, '..');
  [
    '.gitignore',
    'package.json',
    'start-ark.bat',
    path.join('desktop', 'main.cjs'),
    path.join('desktop', 'preload.cjs')
  ].forEach((relPath) => {
    assert.equal(fs.existsSync(path.join(repoRoot, relPath)), true, `アプリ基盤ファイルが不足しています: ${relPath}`);
  });
});

test('15. 回復・支援スキルのHP+シールド最小自動照準（動的追従・手動優先・分割回復）＆既存パーツ性能表示/ゼロスクロール静的確認', () => {
  // 15-A & 15-C: HP割合ではなく HP+シールド合計 最小を優先し、状態変化で自動追従する
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    const ally0 = state.allies[0];
    const sub01 = pushTestAlly(state, 'SUB-01', '護衛機A', 90, ['repair_daemon']);
    const sub02 = pushTestAlly(state, 'SUB-02', '護衛機B', 90, ['aegis_core']);

    ally0.hp = 50;
    ally0.shield = 25; // 合計75（HP割合47.6%）
    sub01.hp = 55;
    sub01.shield = 0;  // 合計55（HP割合61.1% → 実耐久最小）
    sub02.hp = 70;
    sub02.shield = 10; // 合計80

    ArkEngine.drawTurnSkills(state, createSeqRng([0.0, 0.9, 0.0, 0.9, 0.0, 0.9], 0.9));
    assert.equal(sub01.turnAction.skill.id, 'repair_daemon_n');
    assert.equal(sub02.turnAction.skill.id, 'aegis_core_n');
    assert.equal(sub01.turnAction.targetId, sub01.id);
    assert.equal(sub02.turnAction.targetId, sub01.id);
    assert.equal(sub01.turnAction.manualTarget, false);

    // 修復ゲルを sub01 に使うと 55 -> 77 (> 75) となり、自動で ally0 (75) へ照準が移る
    const healRes = ArkEngine.useItem(state, 'heal', sub01.id);
    assert.equal(healRes.ok, true);
    assert.equal(sub01.hp, 77);
    assert.equal(sub01.turnAction.targetId, ally0.id);
    assert.equal(sub02.turnAction.targetId, ally0.id);

    // 自動バリア生成器を ally0 に装着すると 75+8=83 (> sub01の77) となり、自動で sub01 へ戻る
    const pBar = ArkData.clonePart('auto_barrier_unit');
    pBar.instanceId = 'p_auto_shield_test';
    state.partInventory.push(pBar);
    assert.equal(ArkEngine.equipPart(state, 'p_auto_shield_test', ally0.id).ok, true);
    assert.equal(ally0.hp + ally0.shield, 83);
    assert.equal(sub01.turnAction.targetId, sub01.id);
    assert.equal(sub02.turnAction.targetId, sub01.id);

    // sub02 が非常OCでHP23消費すると 70->47 (+SHD10 = 57) になり、sub01 の自動照準が sub02 へ追従する
    const emRes = ArkEngine.useEmergencyOverclock(state, sub02.id, { egoIndex: 0 });
    assert.equal(emRes.ok, true);
    assert.equal(sub02.hp, 47);
    assert.equal(sub01.turnAction.targetId, sub02.id);
  }

  // 15-B: HP+シールド同点時は回復技なら不足HPが多い機体を優先する
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    const ally0 = state.allies[0];
    const sub01 = pushTestAlly(state, 'SUB-01', '無傷小機', 60, ['repair_daemon']);
    ally0.hp = 45;
    ally0.shield = 15; // 合計60, 不足HP 60
    sub01.hp = 60;
    sub01.shield = 0;  // 合計60, 不足HP 0

    const pickedHeal = ArkEngine.pickLowestEffectiveHpAlly([sub01, ally0], ArkData.EGOS.repair_daemon.normalSkill);
    assert.equal(pickedHeal.id, ally0.id);

    const pickedShield = ArkEngine.pickLowestEffectiveHpAlly([sub01, ally0], ArkData.EGOS.aegis_core.normalSkill);
    assert.equal(pickedShield.id, ally0.id);
  }

  // 15-D: 手動指定 (manualTarget=true) はアイテム使用や実行時再評価で上書きされない
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    const ally0 = state.allies[0];
    const sub01 = pushTestAlly(state, 'SUB-01', '対象A', 90, ['vanguard_blade']);
    const sub02 = pushTestAlly(state, 'SUB-02', '支援機', 90, ['repair_daemon']);
    ally0.hp = 50;
    ally0.shield = 25; // 75
    sub01.hp = 55;
    sub01.shield = 0;  // 55
    sub02.hp = 85;
    sub02.shield = 0;  // 85

    ArkEngine.drawTurnSkills(state, createSeqRng([0.0, 0.9, 0.0, 0.9, 0.0, 0.9], 0.9));
    assert.equal(ArkEngine.setAllyTarget(state, sub02.id, sub01.id).ok, true);
    assert.equal(sub02.turnAction.manualTarget, true);

    ArkEngine.useItem(state, 'heal', sub01.id); // 55 -> 77 (> ally0の75)
    assert.equal(sub02.turnAction.targetId, sub01.id);

    state.enemies.forEach((e) => { e.hp = 200; });
    const execRes = ArkEngine.executePlayerPhase(state, createSeqRng([], 0.9));
    assert.equal(execRes.ok, true);
    assert.equal(sub01.hp, 90); // 77 + 14 -> maxHp 90
    assert.equal(ally0.hp, 50); // 手動指定優先のため ally0 には飛ばない
  }

  // 15-E: 複数の非手動回復があると先行回復後に後続が別機体へ自動分散される
  {
    const state = createDraftedState(['repair_daemon', 'hex_intruder', 'aegis_core']);
    const ally0 = state.allies[0];
    const sub01 = pushTestAlly(state, 'SUB-01', '回復相方', 90, ['repair_daemon']);
    ally0.hp = 50;
    ally0.shield = 0; // 50
    sub01.hp = 40;
    sub01.shield = 0; // 40

    ArkEngine.drawTurnSkills(state, createSeqRng([0.0, 0.9, 0.0, 0.9], 0.9));
    assert.equal(ally0.turnAction.skill.id, 'repair_daemon_n');
    assert.equal(sub01.turnAction.skill.id, 'repair_daemon_n');
    assert.equal(ally0.turnAction.targetId, sub01.id);
    assert.equal(sub01.turnAction.targetId, sub01.id);

    state.enemies.forEach((e) => { e.hp = 200; });
    const execRes = ArkEngine.executePlayerPhase(state, createSeqRng([], 0.9));
    assert.equal(execRes.ok, true);
    assert.equal(sub01.hp, 54); // 40 + 14 (1手目で 54+SHD4=58 > 50)
    assert.equal(ally0.hp, 64); // 50 + 14 (2手目は自動分散で ally0 へ)
  }

  // 15-F: 既存パーツ性能確認UI・ホバー連動・ゼロスクロールレイアウトの静的整合性チェック
  const uiJs = fs.readFileSync(path.join(protoRoot, 'src', 'ui.js'), 'utf8');
  const styleCss = fs.readFileSync(path.join(protoRoot, 'style.css'), 'utf8');
  [
    'renderInstalledPartsDetailHtml',
    'formatAllyPartBonusSummary',
    'data-preview-ally-id',
    'data-deck-ally-id',
    '自動:HP+盾最小'
  ].forEach((token) => {
    assert.equal(uiJs.includes(token), true, `ui.js に ${token} が含まれていません`);
  });
  [
    'overflow: hidden',
    '.bars-dual-grid',
    '.installed-part-item',
    '.is-preview-target'
  ].forEach((token) => {
    assert.equal(styleCss.includes(token), true, `style.css に ${token} が含まれていません`);
  });
});

test('16. ロスト残骸の下部配置ソート（新規加入後も残骸が下）＆後半セクター敵バリエーション段階拡大', () => {
  // 16-A: 味方が破壊された後に新規乗っ取り加入しても getDisplayOrderedAllies が残骸を末尾に並べる
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    const ark01 = state.allies[0];
    const sub01 = pushTestAlly(state, 'SUB-01', '生存護衛機', 80, ['vanguard_blade']);
    state.recruitSeq = 1;

    state.phase = 'ENEMY';
    clearEnemyIntents(state);
    ark01.hp = 1;
    state.enemies.forEach((e) => {
      e.bugRate = 0;
    });
    // enemy[0] が ark01 (index 0) を撃破し、残り敵は sub01 (index 0 in living) を攻撃して生存させる
    const enemyRes = ArkEngine.executeEnemyPhase(
      state,
      createSeqRng([0.0, 0.99, 0.0, 0.0, 0.99, 0.0, 0.0, 0.99, 0.0], 0.9)
    );
    assert.equal(enemyRes.ok, true);
    assert.equal(ark01.lost, true);
    assert.equal(ark01.lostWave, state.wave);
    assert.equal(ark01.lostEncounter, state.encounter);

    // その後の戦闘で敵を撃破し、SUB-02 を同期確保 → 参戦させる
    state.phase = 'PLAYER';
    state.enemies[0].hp = 5;
    state.enemies[0].shield = 0;
    state.enemies[1].defeated = true;
    state.enemies[1].hp = 0;
    state.enemies[2].defeated = true;
    state.enemies[2].hp = 0;
    sub01.turnAction = {
      egoIndex: 0,
      egoId: 'vanguard_blade',
      egoName: '剣聖プロトコル',
      skill: Object.assign({}, ArkData.EGOS.vanguard_blade.normalSkill),
      isUltimate: false,
      isEmptySlot: false,
      drawnOptions: [],
      selectedOptionIndex: 0,
      overclocked: false,
      emergencyOverclocked: false,
      ampCount: 0,
      powerMultiplier: 1,
      targetId: state.enemies[0].id,
      manualTarget: false
    };
    const pRes = ArkEngine.executePlayerPhase(state, createSeqRng([0.01, 0.9], 0.9));
    assert.equal(pRes.ok, true);
    assert.equal(state.recruitOffers.length, 1);
    assert.equal(ArkEngine.acceptRecruitOffer(state, state.recruitOffers[0].offerId).ok, true);
    assert.equal(state.allies.length, 3);

    // 配列順自体は Test 8 互換のため壊さず、表示順だけ生存先頭・残骸末尾になる
    assert.equal(state.allies[0].id, ark01.id);
    assert.deepEqual(
      ArkEngine.getDisplayOrderedAllies(state).map((a) => a.code),
      ['SUB-01', 'SUB-02', 'ARK-01']
    );
  }

  // 16-B: 敵テンプレート全23種（通常19+ボス4）と紐づく回収自我・ドロップパーツの整合性確認
  {
    const templates = Object.values(ArkData.ENEMY_TEMPLATES);
    assert.equal(templates.length, 23);
    templates.forEach((tpl) => {
      assert.ok(ArkData.EGOS[tpl.salvageEgoId], `不明な回収自我: ${tpl.salvageEgoId}`);
      assert.ok(ArkData.PARTS[tpl.dropPartId], `不明なドロップパーツ: ${tpl.dropPartId}`);
      assert.equal(tpl.skills.length, 3, `${tpl.templateId} のスキル数が3ではありません`);
    });
  }

  // 16-C: セクター進行で出現敵バリエーションが 4 -> 7 -> 11 -> 15 -> 19 と段階拡大し、3敵が被らない
  {
    const poolCounts = [1, 2, 3, 4, 5].map((w) => ArkData.getWaveEnemyPool(w).length);
    assert.deepEqual(poolCounts, [4, 7, 11, 15, 19]);

    for (let w = 1; w <= 5; w += 1) {
      const wave = ArkData.createWaveEnemies(w, createSeqRng([0.2, 0.5, 0.8], 0.4), {
        encounter: 2,
        isBossEncounter: false
      });
      const tplIds = wave.enemies.map((e) => e.templateId);
      assert.equal(tplIds.length, 3);
      assert.equal(new Set(tplIds).size, 3, `Wave ${w} で敵種類が重複しました: ${tplIds.join(', ')}`);
    }

    // 追加した終盤自我が初期ドラフトに出ないこと
    const excludedSet = new Set(ArkData.DRAFT_EXCLUDED_EGO_IDS);
    ['ego_railgun', 'ego_shredder', 'ego_prism', 'ego_reaper'].forEach((id) => {
      assert.equal(excludedSet.has(id), true, `${id} が DRAFT_EXCLUDED_EGO_IDS に含まれていません`);
    });
  }

  // 16-D: UI 実装の静的チェック
  const uiJs = fs.readFileSync(path.join(protoRoot, 'src', 'ui.js'), 'utf8');
  ['getDisplayOrderedAllies', 'lost-unit-compact-row', 'getWaveEnemyPool'].forEach((token) => {
    assert.equal(uiJs.includes(token), true, `ui.js に ${token} が含まれていません`);
  });
});

test('17. バランス調整シート(balance.js)統合・基礎バグ率抑制・バグ誤作動6種(敵味方全体暴走含む)網羅', () => {
  const balance = require(path.join(protoRoot, 'balance.js'));

  // 17-A: balance.js ロード・全23敵定義・基礎バグ率引き下げ・加入率補填確認
  {
    const templates = Object.values(ArkData.ENEMY_TEMPLATES);
    assert.equal(templates.length, 23);
    templates.forEach((tpl) => {
      assert.equal(typeof balance.ENEMY_BASE_BUG_RATES[tpl.templateId], 'number', `${tpl.templateId} 未定義`);
      assert.equal(tpl.baseBugRate, ArkData.resolveEnemyBaseBugRate(tpl.templateId));
    });

    const normals = templates.filter((t) => !t.isBoss);
    const bosses = templates.filter((t) => t.isBoss);
    const avgNormal = normals.reduce((s, t) => s + t.baseBugRate, 0) / normals.length;
    const avgBoss = bosses.reduce((s, t) => s + t.baseBugRate, 0) / bosses.length;
    assert.ok(avgNormal < 20, `通常敵平均バグ率が高すぎます: ${avgNormal}`);
    assert.ok(avgBoss <= 16, `ボス平均バグ率が高すぎます: ${avgBoss}`);
    assert.equal(ArkData.CONFIG.ENEMY_RECRUIT_BASE_CHANCE, 0.075);
  }

  // 17-B: getGlitchRollTable の正規化（合計1.0、非100重み正規化、全0フォールバック）
  {
    const defaultTable = ArkEngine.getGlitchRollTable();
    assert.equal(defaultTable.length, 6);
    const totalChance = defaultTable.reduce((s, e) => s + e.chance, 0);
    assert.ok(Math.abs(totalChance - 1.0) < 0.0001);

    const custom = ArkEngine.getGlitchRollTable({ aoe_overflow: 1, void_whiff: 3 });
    assert.ok(Math.abs(custom.find((e) => e.type === 'void_whiff').chance - 0.75) < 0.0001);
    assert.ok(Math.abs(custom.find((e) => e.type === 'aoe_overflow').chance - 0.25) < 0.0001);
    assert.equal(custom.find((e) => e.type === 'mis_assist').chance, 0);
    assert.equal(ArkEngine.rollGlitchType(createSeqRng([0.8]), { aoe_overflow: 1, void_whiff: 3 }), 'aoe_overflow');

    const fallback = ArkEngine.getGlitchRollTable({ void_whiff: 0, misfire: 0 });
    assert.equal(fallback.find((e) => e.type === 'void_whiff').chance, 1);
    assert.equal(ArkEngine.rollGlitchType(createSeqRng([0.5]), { void_whiff: 0 }), 'void_whiff');
  }

  // 17-C: aoe_overflow（暴走全体攻撃：敵全体＋味方全体控えめダメ＆同時全滅時はDEFEAT優先）
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    const sub01 = pushTestAlly(state, 'SUB-01', '前衛機', 90);
    clearEnemyIntents(state);
    state.phase = 'ENEMY';
    state.enemies.forEach((e) => {
      e.hp = 100;
      e.shield = 0;
      e.bugRate = 0;
    });
    const eA = state.enemies[0];
    eA.bugRate = 100;
    // skill 0: power=14 -> 味方=max(4, round(14*0.45))=6, 他敵=max(6, round(14*0.7))=10, 自己=max(6, round(14*0.5))=7
    const aoeRng = createSeqRng([0.0, 0.0, midRngForGlitch('aoe_overflow')], 0.99);
    const ally0HpBefore = state.allies[0].hp;
    const sub01HpBefore = sub01.hp;

    const res = ArkEngine.executeEnemyPhase(state, aoeRng);
    assert.equal(res.ok, true);
    const aoeEv = res.events.find((e) => e.type === 'enemy_glitch_aoe');
    assert.ok(aoeEv);
    assert.equal(aoeEv.allyHits.length, 2);
    assert.equal(aoeEv.enemyHits.length, 3);
    assert.equal(eA.hp, 100 - 7);
    assert.equal(state.enemies[1].hp, 100 - 10);
    assert.ok(state.allies[0].hp < ally0HpBefore);
    assert.ok(sub01.hp < sub01HpBefore);
    assert.equal(aoeEv.allyHits[0].damage, 6);
    assert.ok(aoeEv.allyHits[0].damage < aoeEv.enemyHits[1].damage);

    // 味方生存中に aoe_overflow で他敵を倒せば報酬処理が動き、全員同時0なら DEFEAT 優先＆非加入
    const simState = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    clearEnemyIntents(simState);
    simState.phase = 'ENEMY';
    simState.allies[0].hp = 1;
    simState.allies[0].shield = 0;
    simState.enemies.forEach((e) => {
      e.hp = 1;
      e.shield = 0;
    });
    simState.enemies[0].bugRate = 100;
    const fatalRng = createSeqRng([0.0, 0.0, midRngForGlitch('aoe_overflow')], 0.0);
    const fatalRes = ArkEngine.executeEnemyPhase(simState, fatalRng);
    assert.equal(fatalRes.ok, true);
    assert.equal(simState.phase, 'DEFEAT');
    assert.equal(simState.allies.filter((a) => !a.lost).length, 0);
    assert.equal(fatalRes.events.some((e) => e.type === 'enemy_recruited' || e.type === 'enemy_recruit_offer'), false);
    assert.equal(simState.recruitOffers.length, 0);
  }

  // 17-D: void_whiff（通常技は設定確率未満でのみ反動、unstable技は確定反動）
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    clearEnemyIntents(state);
    state.phase = 'ENEMY';
    const eA = state.enemies[0];
    const eB = state.enemies[1];
    state.enemies[2].defeated = true;
    state.enemies[2].hp = 0;

    eA.bugRate = 100;
    eA.hp = 100;
    eB.bugRate = 100;
    eB.hp = 100;

    // eA: skill[0] (unstable: false), void_whiff, recoilRoll=0.9 (>= 0.4) -> 反動0
    // eB: skill[1] (unstable: true), void_whiff -> 確定反動
    const res = ArkEngine.executeEnemyPhase(
      state,
      createSeqRng([
        0.0, 0.0, midRngForGlitch('void_whiff'), 0.9,
        0.4, 0.0, midRngForGlitch('void_whiff'), 0.9
      ], 0.99)
    );
    const voids = res.events.filter((e) => e.type === 'enemy_glitch_void');
    assert.equal(voids.length, 2);
    assert.equal(voids[0].recoilDamage, 0);
    assert.equal(eA.hp, 100);
    assert.ok(voids[1].recoilDamage > 0);
    assert.ok(eB.hp < 100);
  }

  // 17-E: misfire（複数生存時は他敵優先、1体のみ時は自爆）
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    clearEnemyIntents(state);
    state.phase = 'ENEMY';
    state.enemies[0].bugRate = 100;
    state.enemies[0].hp = 100;
    state.enemies[1].hp = 100;
    state.enemies[1].bugRate = 0;
    state.enemies[2].defeated = true;
    state.enemies[2].hp = 0;

    // e0 と e1 生存中なら random=0.0 でも自分以外の e1 を撃つ
    const res1 = ArkEngine.executeEnemyPhase(
      state,
      createSeqRng([0.0, 0.0, midRngForGlitch('misfire'), 0.0, 0.0, 0.99, 0.0], 0.99)
    );
    const mis1 = res1.events.find((e) => e.type === 'enemy_glitch_misfire');
    assert.equal(mis1.targetEnemyId, state.enemies[1].id);
    assert.equal(state.enemies[0].hp, 100);

    // 単独（e0 のみ生存）時は自爆になる
    state.phase = 'ENEMY';
    clearEnemyIntents(state);
    state.enemies[1].defeated = true;
    state.enemies[1].hp = 0;
    const res2 = ArkEngine.executeEnemyPhase(
      state,
      createSeqRng([0.0, 0.0, midRngForGlitch('misfire'), 0.0], 0.99)
    );
    const mis2 = res2.events.find((e) => e.type === 'enemy_glitch_misfire');
    assert.equal(mis2.targetEnemyId, state.enemies[0].id);
    assert.ok(state.enemies[0].hp < 100);
  }

  // 17-F: expose_crash（防壁崩壊＆次ターン脆弱付与＋論理爆弾連動）
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    clearEnemyIntents(state);
    state.phase = 'ENEMY';
    const eA = state.enemies[0];
    eA.bugRate = 100;
    eA.shield = 18;
    eA.logicBomb = true;
    eA.hp = 60;
    state.enemies[1].bugRate = 0;
    state.enemies[2].bugRate = 0;

    const res = ArkEngine.executeEnemyPhase(
      state,
      createSeqRng([0.0, 0.0, midRngForGlitch('expose_crash')], 0.99)
    );
    assert.equal(res.ok, true);
    assert.equal(state.phase, 'PLAYER');
    const expEv = res.events.find((e) => e.type === 'enemy_glitch_expose');
    assert.ok(expEv);
    const expectedBombDmg = Math.round(ArkData.CONFIG.LOGIC_BOMB_DAMAGE * ArkData.CONFIG.VULNERABLE_MULTIPLIER);
    assert.equal(expEv.strippedShield, 18);
    assert.equal(expEv.bombDamage, expectedBombDmg);
    assert.equal(eA.shield, 0);
    assert.equal(eA.hp, 60 - expectedBombDmg);
    assert.equal(eA.vulnerableTurns, ArkData.CONFIG.BUG_GLITCH.expose_crash.vulnerableTurns);
  }

  // 17-G: bug_spread（複数時は他敵全員へ拡散、単独時は自己加算）
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    clearEnemyIntents(state);
    state.phase = 'ENEMY';
    const eA = state.enemies[0];
    const eB = state.enemies[1];
    state.enemies[2].defeated = true;
    state.enemies[2].hp = 0;
    eA.bugRate = 100;
    eB.bugRate = eB.baseBugRate;

    const resMulti = ArkEngine.executeEnemyPhase(
      state,
      createSeqRng([0.0, 0.0, midRngForGlitch('bug_spread'), 0.0, 0.99, 0.0], 0.99)
    );
    const spEvMulti = resMulti.events.find((e) => e.type === 'enemy_glitch_spread');
    assert.equal(spEvMulti.affected.length, 1);
    assert.equal(spEvMulti.affected[0].enemyId, eB.id);
    // 即時 +18 後にターン末 -8 減衰するため +10 残る
    assert.equal(
      eB.bugRate,
      Math.min(ArkData.CONFIG.MAX_BUG_RATE, eB.baseBugRate + ArkData.CONFIG.BUG_GLITCH.bug_spread.spreadBugAdd) - ArkData.CONFIG.BUG_DECAY_PER_TURN
    );

    // 単独時
    state.phase = 'ENEMY';
    clearEnemyIntents(state);
    eB.defeated = true;
    eB.hp = 0;
    eA.bugRate = 50;
    const resSolo = ArkEngine.executeEnemyPhase(
      state,
      createSeqRng([0.0, 0.0, midRngForGlitch('bug_spread')], 0.99)
    );
    const spEvSolo = resSolo.events.find((e) => e.type === 'enemy_glitch_spread');
    assert.equal(spEvSolo.affected[0].enemyId, eA.id);
    assert.equal(
      eA.bugRate,
      50 + ArkData.CONFIG.BUG_GLITCH.bug_spread.soloSelfBugAdd - ArkData.CONFIG.BUG_DECAY_PER_TURN
    );
  }

  // 17-H: mis_assist（HP+シールド最小の味方へシールド誤付与）
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    clearEnemyIntents(state);
    const ark01 = state.allies[0];
    const sub01 = pushTestAlly(state, 'SUB-01', '消耗味方', 90);
    ark01.hp = 90;
    ark01.shield = 10; // 合計100
    sub01.hp = 30;
    sub01.shield = 4; // 合計34 (最小)

    state.phase = 'ENEMY';
    state.enemies[0].bugRate = 100;
    state.enemies[1].defeated = true;
    state.enemies[1].hp = 0;
    state.enemies[2].defeated = true;
    state.enemies[2].hp = 0;

    const res = ArkEngine.executeEnemyPhase(
      state,
      createSeqRng([0.0, 0.0, midRngForGlitch('mis_assist')], 0.99)
    );
    const assistEv = res.events.find((e) => e.type === 'enemy_glitch_assist');
    assert.ok(assistEv);
    assert.equal(assistEv.targetAllyId, sub01.id);
    assert.equal(assistEv.shieldAdded, ArkData.CONFIG.BUG_GLITCH.mis_assist.shieldAmount);
    // 付与 4 + 10 = 14 -> ターン終了時の半減 Decay 後 7
    assert.equal(sub01.shield, Math.floor((4 + ArkData.CONFIG.BUG_GLITCH.mis_assist.shieldAmount) * 0.5));
  }

  // 17-I: UI に全4種の新規バグ演出ハンドリングが含まれる
  const uiJs = fs.readFileSync(path.join(protoRoot, 'src', 'ui.js'), 'utf8');
  ['enemy_glitch_aoe', 'enemy_glitch_expose', 'enemy_glitch_spread', 'enemy_glitch_assist'].forEach((evType) => {
    assert.equal(uiJs.includes(evType), true, `ui.js に ${evType} の演出がありません`);
  });
});

test('18. 選択式即参戦・後半世代強化・低確率ボス鹵獲＆特性・解体＆パーツ自動回収・同期アンカー網羅', () => {
  // 18-A: 戦闘中(PLAYER)に撃破→同期確保→即参戦＆即ドローして同ターン攻撃可能（逆転参戦フロー）
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    clearEnemyIntents(state);
    // 敵0がバグ自滅で倒れ同期確保された直後の次PLAYERフェーズで、即参戦＆同ターン行動する流れを検証する
    state.phase = 'ENEMY';
    state.enemies[0].bugRate = 100;
    state.enemies[0].hp = 5;
    state.enemies[1].bugRate = 0;
    state.enemies[2].bugRate = 0;
    // e0 が void_whiff で自滅 → 確保オファー獲得 (recruit=0.0 < chance, drop=0.9) → e1/e2攻撃 → PLAYERへ
    const enemyRes = ArkEngine.executeEnemyPhase(
      state,
      createSeqRng([
        0.0, 0.0, midRngForGlitch('void_whiff'), 0.1, 0.0, 0.9,
        0.0, 0.99, 0.0,
        0.0, 0.99, 0.0
      ], 0.99)
    );
    assert.equal(enemyRes.ok, true);
    assert.equal(state.phase, 'PLAYER');
    assert.equal(state.recruitOffers.length, 1);
    assert.equal(state.allies.length, 1);

    // PLAYER フェーズ開始直後に「即参戦」するとその場でスキルドローされ、同ターンの executePlayerPhase で行動できる
    const joinRes = ArkEngine.acceptRecruitOffer(
      state,
      state.recruitOffers[0].offerId,
      {},
      createSeqRng([0.0, 0.9])
    );
    assert.equal(joinRes.ok, true);
    assert.equal(joinRes.drewImmediately, true);
    assert.equal(state.allies.length, 2);
    const newcomer = state.allies[1];
    assert.ok(newcomer.turnAction && newcomer.turnAction.skill);

    const enemy1HpBefore = state.enemies[1].hp;
    ArkEngine.setAllyTarget(state, newcomer.id, state.enemies[1].id);
    const pRes = ArkEngine.executePlayerPhase(state, createSeqRng([], 0.9));
    assert.equal(pRes.ok, true);
    assert.equal(pRes.events.some((e) => e.allyId === newcomer.id), true);
    assert.ok(state.enemies[1].hp < enemy1HpBefore);
  }

  // 18-B: 後半セクターの鹵獲機ほど最大HP・初期シールド・初期自我枠・素体出力が強い
  {
    const e1 = ArkData.createWaveEnemies(1, createSeqRng([], 0.1), { encounter: 1 }).enemies[0];
    const e3 = ArkData.createWaveEnemies(3, createSeqRng([], 0.1), { encounter: 1 }).enemies[0];
    const e4 = ArkData.createWaveEnemies(4, createSeqRng([], 0.1), { encounter: 1 }).enemies[0];
    const spec1 = ArkData.getRecruitSpecForEnemy(e1, 1);
    const spec3 = ArkData.getRecruitSpecForEnemy(e3, 3);
    const spec4 = ArkData.getRecruitSpecForEnemy(e4, 4);

    assert.equal(spec1.genLabel, 'Gen-1');
    assert.equal(spec1.egoSlots, 3);
    assert.equal(spec1.powerBonus, 0);

    assert.equal(spec3.genLabel, 'Gen-3');
    assert.equal(spec3.egoSlots, 4);
    assert.ok(Math.abs(spec3.powerBonus - 0.18) < 0.0001);
    assert.ok(spec3.maxHp > spec1.maxHp && spec3.maxHp <= 165);

    assert.equal(spec4.genLabel, 'Gen-4');
    assert.equal(spec4.egoSlots, 4);
    assert.ok(Math.abs(spec4.powerBonus - 0.28) < 0.0001);
    assert.ok(spec4.maxHp > spec3.maxHp && spec4.maxHp <= 200);
    assert.ok(spec4.initShield > spec3.initShield);
  }

  // 18-C: 低確率ボス鹵獲（BOSS-01 & 固有特性4種 & 4枠下限維持）
  {
    const cfg = ArkData.CONFIG;
    const bossDummy = { templateId: 'scrap_titan', isBoss: true, bugRate: 12, logicBomb: false, syncAnchored: false };
    const normalDummy = { templateId: 'rust_drone', isBoss: false, bugRate: 12, logicBomb: false, syncAnchored: false };
    assert.ok(ArkEngine.getEnemyRecruitChance(bossDummy) < ArkEngine.getEnemyRecruitChance(normalDummy));

    // ボス上限（同期アンカー込みでも BOSS_RECRUIT_MAX_CHANCE = 0.30 を超えない）
    const anchoredBoss = { templateId: 'ark_zero', isBoss: true, bugRate: 200, logicBomb: true, syncAnchored: true };
    assert.equal(ArkEngine.getEnemyRecruitChance(anchoredBoss), cfg.BOSS_RECRUIT_MAX_CHANCE);

    // 4ボスそれぞれの固有特性・実戦効果確認
    const testCases = [
      { wave: 1, bossId: 'scrap_titan', traitName: '廃鉄重装甲炉' },
      { wave: 2, bossId: 'worm_mother', traitName: '寄生演算母核' },
      { wave: 3, bossId: 'valkyrie_frame', traitName: '高速戦乙女演算' },
      { wave: 4, bossId: 'ark_zero', traitName: '中枢支配権限' }
    ];
    testCases.forEach((tc) => {
      const st = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
      st.wave = tc.wave;
      const bossWave = ArkData.createWaveEnemies(tc.wave, createSeqRng([], 0.1), { encounter: 2, isBossEncounter: true });
      const bossEnemy = bossWave.enemies.find((e) => e.templateId === tc.bossId);
      assert.ok(bossEnemy, `${tc.bossId} が生成されません`);
      bossEnemy.hp = 1;
      bossEnemy.shield = 0;
      st.enemies = bossWave.enemies.map((e) => {
        if (e.templateId !== tc.bossId) {
          e.defeated = true;
          e.hp = 0;
        }
        return e;
      });

      ArkEngine.setAllyTarget(st, st.allies[0].id, bossEnemy.id);
      const pRes = ArkEngine.executePlayerPhase(st, createSeqRng([0.0, 0.9], 0.9));
      assert.equal(pRes.ok, true);
      assert.equal(st.recruitOffers.length, 1);
      assert.equal(st.recruitOffers[0].isBoss, true);
      assert.equal(st.recruitOffers[0].frameTrait.name, tc.traitName);

      const joinRes = ArkEngine.acceptRecruitOffer(st, st.recruitOffers[0].offerId);
      assert.equal(joinRes.ok, true);
      const bossAlly = joinRes.ally;
      assert.equal(bossAlly.code, 'BOSS-01');
      assert.equal(bossAlly.isBossUnit, true);
      assert.ok(bossAlly.egoSlots >= 4);

      if (tc.bossId === 'scrap_titan') {
        const bonuses = ArkEngine.getAllyPartBonuses(bossAlly);
        assert.equal(bonuses.turnStartShield, 10);
      } else if (tc.bossId === 'worm_mother') {
        const bonuses = ArkEngine.getAllyPartBonuses(bossAlly);
        assert.equal(bonuses.hackBugBonus, 8);
        assert.ok(Math.abs(bonuses.ultimateChanceBonus - 0.08) < 0.0001);
      } else if (tc.bossId === 'valkyrie_frame') {
        st.phase = 'PLAYER';
        ArkEngine.drawTurnSkills(st, createSeqRng([], 0.9));
        assert.equal(bossAlly.turnAction.drawnOptions.length, 2);
      } else if (tc.bossId === 'ark_zero') {
        const bonuses = ArkEngine.getAllyPartBonuses(bossAlly);
        // Gen-4(0.28) + bossBonus(0.15) + ark_zero固有(0.20) = 0.63
        assert.ok(Math.abs(bonuses.powerBonus - 0.63) < 0.0001);
        assert.equal(bonuses.turnStartShield, 8);
      }

      // memory_expander を着脱してもボスの基礎4枠 (baseEgoSlots=4) は維持される
      st.phase = 'REST';
      const mem = ArkData.clonePart('memory_expander');
      mem.instanceId = 'p_boss_mem';
      st.partInventory.push(mem);
      assert.equal(ArkEngine.equipPart(st, 'p_boss_mem', bossAlly.id).ok, true);
      assert.equal(bossAlly.egoSlots, 5);
      assert.equal(ArkEngine.unequipPart(st, bossAlly.id, 0).ok, true);
      assert.equal(bossAlly.egoSlots, 4);
    });
  }

  // 18-D: 案A（見送り解体ボーナス＆満員入替時のパーツ自動回収）
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    // 3体構成にしてパーツを2つ装備させる
    const oldSub = pushTestAlly(state, 'SUB-01', '既存機', 80, ['vanguard_blade']);
    pushTestAlly(state, 'SUB-02', '護衛機', 80, ['aegis_core']);
    const pCh = ArkData.clonePart('titanium_chassis');
    pCh.instanceId = 'p_keep_1';
    const pAmp = ArkData.clonePart('overclock_capacitor');
    pAmp.instanceId = 'p_keep_2';
    state.partInventory.push(pCh, pAmp);
    ArkEngine.equipPart(state, 'p_keep_1', oldSub.id);
    ArkEngine.equipPart(state, 'p_keep_2', oldSub.id);
    assert.equal(oldSub.parts.length, 2);

    // 1) Gen-1 候補を解体すると 12%修復 + reroll +1
    state.allies[0].hp = 50;
    const rerollBefore = state.items.reroll;
    state.recruitOffers.push({
      offerId: 'offer_gen1',
      enemyId: 'e_g1',
      templateId: 'rust_drone',
      slot: 'A',
      name: '旧式暴走ドローン',
      iconPath: 'visual/enemies/rust_drone.png',
      isBoss: false,
      gen: 1,
      genLabel: 'Gen-1',
      maxHp: 60,
      hp: 42,
      initShield: 8,
      powerBonus: 0,
      egoSlots: 3,
      frameTrait: null,
      salvageEgoId: 'ego_berserker',
      chance: 0.11,
      capturedWave: 1
    });
    const dRes1 = ArkEngine.dismantleRecruitOffer(state, 'offer_gen1');
    assert.equal(dRes1.ok, true);
    assert.equal(dRes1.rewardItemId, 'reroll');
    assert.equal(state.items.reroll, rerollBefore + 1);
    assert.equal(state.allies[0].hp, 50 + Math.ceil(state.allies[0].maxHp * ArkData.CONFIG.DISMANTLE_HEAL_RATIO));

    // 2) ボス/Gen-3 候補を解体すると 25%/12%修復 + overclock +1
    const ocBefore = state.items.overclock;
    state.allies[0].hp = 40;
    state.recruitOffers.push({
      offerId: 'offer_gen3',
      enemyId: 'e_g3',
      templateId: 'scrap_titan',
      slot: 'B',
      name: '【BOSS】スクラップ・タイタン',
      iconPath: 'visual/enemies/scrap_titan.png',
      isBoss: true,
      gen: 3,
      genLabel: 'Gen-3',
      maxHp: 205,
      hp: 144,
      initShield: 24,
      powerBonus: 0.33,
      egoSlots: 4,
      frameTrait: ArkData.BOSS_FRAME_TRAITS.scrap_titan,
      salvageEgoId: 'ego_scrap_titan',
      chance: 0.15,
      capturedWave: 3
    });
    const dRes2 = ArkEngine.dismantleRecruitOffer(state, 'offer_gen3');
    assert.equal(dRes2.ok, true);
    assert.equal(dRes2.rewardItemId, 'overclock');
    assert.equal(state.items.overclock, ocBefore + 1);
    assert.equal(state.allies[0].hp, 40 + Math.ceil(state.allies[0].maxHp * ArkData.CONFIG.DISMANTLE_BOSS_HEAL_RATIO));

    // 3) 満員時に oldSub と入れ替えると装着パーツ2個が自動回収され、lostRecords には入らず新機体が即ドロー参戦する
    state.recruitOffers.push({
      offerId: 'offer_swap',
      enemyId: 'e_swap',
      templateId: 'rail_strider',
      slot: 'C',
      name: '重脚レールストライダー',
      iconPath: 'visual/enemies/rail_strider.png',
      isBoss: false,
      gen: 4,
      genLabel: 'Gen-4',
      maxHp: 190,
      hp: 133,
      initShield: 20,
      powerBonus: 0.28,
      egoSlots: 4,
      frameTrait: null,
      salvageEgoId: 'ego_railgun',
      chance: 0.2,
      capturedWave: 4
    });
    const invCountBefore = state.partInventory.length;
    const lostBefore = state.lostRecords.length;
    const swapRes = ArkEngine.acceptRecruitOffer(
      state,
      'offer_swap',
      { replaceAllyId: oldSub.id },
      createSeqRng([0.0, 0.9])
    );
    assert.equal(swapRes.ok, true);
    assert.equal(swapRes.returnedParts.length, 2);
    assert.equal(state.partInventory.length, invCountBefore + 2);
    assert.equal(state.lostRecords.length, lostBefore);
    assert.equal(state.allies.length, 3);
    assert.equal(state.allies[1].id, swapRes.ally.id);
    assert.equal(state.allies[1].genLabel, 'Gen-4');
    assert.ok(state.allies[1].turnAction);
  }

  // 18-E: 案B（同期アンカー：敵/ボス+15%、二重使用拒否、ボス報酬＆整備ドック補充）
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    assert.equal(state.items.sync_anchor, ArkData.CONFIG.SYNC_ANCHOR_INITIAL_COUNT);
    const wave2 = ArkData.createWaveEnemies(2, createSeqRng([], 0.1), { encounter: 2, isBossEncounter: true });
    state.enemies = wave2.enemies;
    const boss = state.enemies.find((e) => e.isBoss);
    assert.ok(boss);

    const beforeRate = ArkEngine.getEnemyRecruitChance(boss, { state });
    const useRes = ArkEngine.useItem(state, 'sync_anchor', state.allies[0].id, { enemyId: boss.id });
    assert.equal(useRes.ok, true);
    assert.equal(boss.syncAnchored, true);
    assert.equal(state.items.sync_anchor, 0);
    const afterRate = ArkEngine.getEnemyRecruitChance(boss, { state });
    assert.ok(afterRate >= beforeRate + ArkData.CONFIG.SYNC_ANCHOR_RECRUIT_BONUS - 0.0001);

    // 整備ドック supply_drop で再補充され、同一敵への二重使用は拒否される
    state.phase = 'REST';
    state.restSession = { actionsRemaining: 2, usedActionIds: [], autoHealReports: [] };
    assert.equal(ArkEngine.performRestAction(state, 'supply_drop').ok, true);
    assert.equal(state.items.sync_anchor, 1);

    state.phase = 'PLAYER';
    const dupRes = ArkEngine.useItem(state, 'sync_anchor', state.allies[0].id, { enemyId: boss.id });
    assert.equal(dupRes.ok, false);
  }

  // 18-F: UI/HTML/CSS 新要素の静的整合性チェック
  const html = fs.readFileSync(path.join(protoRoot, 'index.html'), 'utf8');
  const uiJs = fs.readFileSync(path.join(protoRoot, 'src', 'ui.js'), 'utf8');
  const styleCss = fs.readFileSync(path.join(protoRoot, 'style.css'), 'utf8');
  assert.equal(html.includes('id="recruit-offer-tray"'), true);
  assert.equal(html.includes('id="salvage-recruit-list"'), true);
  ['renderRecruitOfferTray', 'acceptRecruitOffer', 'dismantleRecruitOffer', 'enemy_recruit_offer'].forEach((token) => {
    assert.equal(uiJs.includes(token), true, `ui.js に ${token} が含まれていません`);
  });
  ['.recruit-offer-tray', '.gen-badge', '.boss-trait-tag', '.tag-anchor'].forEach((token) => {
    assert.equal(styleCss.includes(token), true, `style.css に ${token} が含まれていません`);
  });
});

test('19. Phase 1 改修（初回同期保証 / 行動順入替 / 非破壊ダメージ予測 / 3段階演出・UI整合性）', () => {
  // 19-A: 初回同期保証（S1-1 最後の1体で100%、S1-2 や既確保時は無効）
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    state.wave = 1;
    state.encounter = 1;
    state.offerSeq = 0;
    assert.equal(ArkEngine.isFirstRecruitGuaranteeActive(state), true);

    // 敵A・Bを撃破済みにし、残りC(通常敵)1体の時点で加入率100%になる
    state.enemies[0].hp = 0;
    state.enemies[0].defeated = true;
    state.enemies[1].hp = 0;
    state.enemies[1].defeated = true;
    const lastEnemy = state.enemies[2];
    lastEnemy.isBoss = false;
    lastEnemy.bugRate = 5;
    lastEnemy.logicBomb = false;
    lastEnemy.syncAnchored = false;
    assert.equal(ArkEngine.getEnemyRecruitChance(lastEnemy, { state }), 1);

    // 乱数0.99（本来なら絶対落ちる値）でも最後の1体撃破時に同期確保オファーが発生する
    state.allies[0].turnAction.skill = Object.assign({}, ArkData.EGOS.vanguard_blade.ultimateSkill, { power: 999 });
    state.allies[0].turnAction.targetId = lastEnemy.id;
    const execRes = ArkEngine.executePlayerPhase(state, createSeqRng([0.99, 0.99, 0.99], 0.99));
    assert.equal(execRes.ok, true);
    assert.equal(state.recruitOffers.length, 1);
    assert.equal(state.recruitOffers[0].enemyId, lastEnemy.id);
    assert.ok(state.offerSeq > 0);
  }

  {
    // S1-2 では初回保証が無効
    const s12 = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    s12.wave = 1;
    s12.encounter = 2;
    s12.offerSeq = 0;
    assert.equal(ArkEngine.isFirstRecruitGuaranteeActive(s12), false);
    s12.enemies[0].hp = 0;
    s12.enemies[0].defeated = true;
    s12.enemies[1].hp = 0;
    s12.enemies[1].defeated = true;
    s12.enemies[2].isBoss = false;
    s12.enemies[2].bugRate = 10;
    assert.ok(ArkEngine.getEnemyRecruitChance(s12.enemies[2], { state: s12 }) < 1);
    s12.allies[0].turnAction.skill = Object.assign({}, ArkData.EGOS.vanguard_blade.ultimateSkill, { power: 999 });
    s12.allies[0].turnAction.targetId = s12.enemies[2].id;
    ArkEngine.executePlayerPhase(s12, createSeqRng([0.99], 0.99));
    assert.equal(s12.recruitOffers.length, 0);

    // offerSeq > 0 なら S1-1 でも保証無効
    const alreadyOffered = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    alreadyOffered.wave = 1;
    alreadyOffered.encounter = 1;
    alreadyOffered.offerSeq = 1;
    assert.equal(ArkEngine.isFirstRecruitGuaranteeActive(alreadyOffered), false);
    alreadyOffered.enemies[0].hp = 0;
    alreadyOffered.enemies[0].defeated = true;
    alreadyOffered.enemies[1].hp = 0;
    alreadyOffered.enemies[1].defeated = true;
    alreadyOffered.enemies[2].isBoss = false;
    alreadyOffered.enemies[2].bugRate = 10;
    assert.ok(ArkEngine.getEnemyRecruitChance(alreadyOffered.enemies[2], { state: alreadyOffered }) < 1);
  }

  // 19-B: previewPlayerPhase の非破壊性・実戦ダメージ一致・先行脆弱1.35倍反映
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    const ally2 = pushTestAlly(state, 'SUB-01', '2号機', 90, ['vanguard_blade']);
    ArkEngine.drawTurnSkills(state, createSeqRng([0.9], 0.9));

    const enemyA = state.enemies[0];
    enemyA.hp = 120;
    enemyA.maxHp = 120;
    enemyA.shield = 0;
    enemyA.vulnerableTurns = 0;

    // #1 が脆弱(2T)+10ダメ、#2 が24ダメ（脆弱1.35倍で32ダメ）
    state.allies[0].turnAction.skill = Object.assign({}, ArkData.EGOS.hex_intruder.normalSkill); // 10ダメ + 脆弱(2T)
    state.allies[0].turnAction.powerMultiplier = 1;
    state.allies[0].turnAction.targetId = enemyA.id;
    ally2.turnAction.skill = Object.assign({}, ArkData.EGOS.vanguard_blade.normalSkill); // 24ダメ
    ally2.turnAction.powerMultiplier = 1;
    ally2.turnAction.targetId = enemyA.id;

    const beforeJson = JSON.stringify(state);
    const preview = ArkEngine.previewPlayerPhase(state);
    assert.equal(JSON.stringify(state), beforeJson, 'previewPlayerPhase は state を変更してはいけません');

    assert.ok(preview);
    assert.equal(preview.allies[state.allies[0].id].hits[0].damage, 10);
    assert.equal(preview.allies[ally2.id].hits[0].damage, Math.round(24 * ArkData.CONFIG.VULNERABLE_MULTIPLIER));
    assert.equal(preview.enemies[enemyA.id].damageTaken, 10 + Math.round(24 * ArkData.CONFIG.VULNERABLE_MULTIPLIER));

    // 実際に実行した結果と予測ダメージが完全一致する
    ArkEngine.executePlayerPhase(state, createSeqRng([0.99], 0.99));
    assert.equal(enemyA.hp, preview.enemies[enemyA.id].hpAfter);
  }

  // 19-C: moveAllyActionOrder による行動順入替と実行ダメージ差（脆弱→攻撃 vs 攻撃→脆弱）
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    const ally2 = pushTestAlly(state, 'SUB-01', '2号機', 90, ['hex_intruder']);
    ArkEngine.drawTurnSkills(state, createSeqRng([0.9], 0.9));

    const enemyA = state.enemies[0];
    enemyA.hp = 150;
    enemyA.maxHp = 150;
    enemyA.shield = 0;
    enemyA.vulnerableTurns = 0;

    // 初期順: [0]ARK-01(24ダメ) -> [1]SUB-01(10ダメ+脆弱) = 計34ダメ
    state.allies[0].turnAction.skill = Object.assign({}, ArkData.EGOS.vanguard_blade.normalSkill);
    state.allies[0].turnAction.targetId = enemyA.id;
    ally2.turnAction.skill = Object.assign({}, ArkData.EGOS.hex_intruder.normalSkill);
    ally2.turnAction.targetId = enemyA.id;

    const previewBeforeSwap = ArkEngine.previewPlayerPhase(state);
    assert.equal(previewBeforeSwap.enemies[enemyA.id].damageTaken, 34);

    // SUB-01 を先頭へ移動すると 10ダメ+脆弱 → 24*1.35=32ダメ = 計42ダメに上昇する
    const moveRes = ArkEngine.moveAllyActionOrder(state, ally2.id, -1);
    assert.equal(moveRes.ok, true);
    assert.deepEqual(moveRes.order, ['SUB-01', 'ARK-01']);

    const previewAfterSwap = ArkEngine.previewPlayerPhase(state);
    assert.equal(previewAfterSwap.enemies[enemyA.id].damageTaken, 42);

    ArkEngine.executePlayerPhase(state, createSeqRng([0.99], 0.99));
    assert.equal(150 - enemyA.hp, 42);

    // PLAYER 以外では拒否される
    state.phase = 'SALVAGE';
    assert.equal(ArkEngine.moveAllyActionOrder(state, ally2.id, 1).ok, false);
  }

  // 19-D: UI/HTML/CSS の Phase 1 要素整合性チェック
  const html = fs.readFileSync(path.join(protoRoot, 'index.html'), 'utf8');
  const uiJs = fs.readFileSync(path.join(protoRoot, 'src', 'ui.js'), 'utf8');
  const styleCss = fs.readFileSync(path.join(protoRoot, 'style.css'), 'utf8');
  assert.equal(html.includes('id="hud-strip"'), true);
  ['speedMode', 'previewPlayerPhase', 'moveAllyActionOrder', 'isFirstRecruitGuaranteeActive'].forEach((token) => {
    assert.equal(uiJs.includes(token), true, `ui.js に ${token} が含まれていません`);
  });
  ['.bar-preview-loss', '.tag-kill', '.pred-line', '.order-controls', 'min-width: 1500px', 'min-width: 1800px'].forEach((token) => {
    assert.equal(styleCss.includes(token), true, `style.css に ${token} が含まれていません`);
  });
});

test('20. Phase 1-C（外部音源WAV・マニフェスト）＆ Phase 2（敵インテント・敵新行動・ジャミング・ピーキー自我・シナジー新パーツ4種）', () => {
  // 20-A: 外部音源マニフェストの全20 SE・全3 BGM WAV実在と RIFF/WAVE ヘッダ検証、audio.js の安全動作
  {
    const manifest = require(path.join(protoRoot, 'audio', 'sfx_manifest.js'));
    const ArkAudio = require(path.join(protoRoot, 'src', 'audio.js'));
    const sfxKeys = Object.keys(manifest.SFX);
    const bgmKeys = Object.keys(manifest.BGM);
    assert.equal(sfxKeys.length, 20);
    assert.equal(bgmKeys.length, 3);

    [...sfxKeys.map((k) => manifest.SFX[k].src), ...bgmKeys.map((k) => manifest.BGM[k].src)].forEach((relPath) => {
      const absPath = path.join(protoRoot, relPath);
      assert.equal(fs.existsSync(absPath), true, `音声ファイルが見つかりません: ${relPath}`);
      const buf = fs.readFileSync(absPath);
      assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `RIFF ヘッダ不正: ${relPath}`);
      assert.equal(buf.subarray(8, 12).toString('ascii'), 'WAVE', `WAVE ヘッダ不正: ${relPath}`);
    });

    const mgr = ArkAudio.createAudioManager(manifest);
    assert.equal(mgr.isMuted(), false);
    assert.equal(mgr.toggleMute(), true);
    assert.equal(mgr.toggleMute(), false);
    mgr.setVolume(0.45);
    assert.ok(Math.abs(mgr.getVolume() - 0.45) < 0.001);
    mgr.unlock();
    mgr.playBgm('battle');
    mgr.playSfx('ui_confirm');
    mgr.stopBgm();
  }

  // 20-B: 敵インテント（確定後付与、予告通りの技を実行、次ターンに再抽選）
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    state.enemies.forEach((e) => {
      assert.ok(e.intent && e.intent.skill, `${e.slot} に初期インテントが付与されていません`);
      e.bugRate = 0;
    });
    const plannedId = state.enemies[0].intent.skill.id;
    const plannedName = state.enemies[0].intent.skill.name;
    // 次敵が固定技を撃てるよう 0, 1 とも低確率にしつつ、e0 の予告技がスキル番号2等でも実行されることを検証
    state.enemies[0].intent = { skillIndex: 1, skill: Object.assign({}, state.enemies[0].skills[1]) };
    state.phase = 'ENEMY';
    const res = ArkEngine.executeEnemyPhase(state, createSeqRng([0.99, 0.0, 0.99, 0.0, 0.99, 0.0], 0.99));
    assert.equal(res.ok, true);
    const e0Attack = res.events.find((e) => e.enemyId === state.enemies[0].id);
    assert.ok(e0Attack);
    assert.equal(e0Attack.skillName, state.enemies[0].skills[1].name);
    assert.equal(state.phase, 'PLAYER');
    state.enemies.forEach((e) => {
      if (!e.defeated) {
        assert.ok(e.intent && e.intent.skill, `${e.slot} の次ターンインテントが再抽選されていません`);
      }
    });
    assert.ok(plannedId && plannedName);
  }

  // 20-C: 敵新行動（敵修復 enemy_support / 全体攻撃 enemy_aoe_attack / ジャミング汚染 & 2回ドロー回避）
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    const ally2 = pushTestAlly(state, 'SUB-01', '前衛機', 90, ['vanguard_blade', 'hex_intruder', 'aegis_core']);
    const w2 = ArkData.createWaveEnemies(2, createSeqRng([], 0.2), { encounter: 1, isBossEncounter: false });
    state.enemies = w2.enemies;

    // 修復スパイダー(mend_spider)が別敵を回復し、過負荷コアが全体攻撃し、ジャマーが次T汚染を付与する
    const eHeal = Object.assign({}, state.enemies[0], {
      id: 'e_mend',
      slot: 'A',
      hp: 80,
      maxHp: 80,
      bugRate: 0,
      skills: ArkData.ENEMY_TEMPLATES.mend_spider.skills.map((s) => Object.assign({}, s)),
      intent: { skillIndex: 1, skill: Object.assign({}, ArkData.ENEMY_TEMPLATES.mend_spider.skills[1]) }
    });
    const eWounded = Object.assign({}, state.enemies[1], {
      id: 'e_aoe',
      slot: 'B',
      hp: 40,
      maxHp: 100,
      bugRate: 0,
      skills: ArkData.ENEMY_TEMPLATES.overload_core.skills.map((s) => Object.assign({}, s)),
      intent: { skillIndex: 1, skill: Object.assign({}, ArkData.ENEMY_TEMPLATES.overload_core.skills[1]) }
    });
    const eJam = Object.assign({}, state.enemies[2], {
      id: 'e_jam',
      slot: 'C',
      hp: 60,
      maxHp: 60,
      bugRate: 0,
      skills: ArkData.ENEMY_TEMPLATES.jammer_bit.skills.map((s) => Object.assign({}, s)),
      intent: { skillIndex: 1, skill: Object.assign({}, ArkData.ENEMY_TEMPLATES.jammer_bit.skills[1]) }
    });
    state.enemies = [eHeal, eWounded, eJam];
    state.phase = 'ENEMY';

    const a0HpBefore = state.allies[0].hp;
    const a1HpBefore = ally2.hp;
    // bug判定はいずれも 0.99 で正常行動、eJam 対象は 0.0 で allies[0] を狙う
    const res = ArkEngine.executeEnemyPhase(state, createSeqRng([0.99, 0.99, 0.99, 0.0], 0.99));
    assert.equal(res.ok, true);
    assert.ok(res.events.some((e) => e.type === 'enemy_support' && e.healAdded > 0 && e.targetEnemyId === 'e_aoe'));
    assert.equal(eWounded.hp, 40 + 24);
    assert.ok(res.events.some((e) => e.type === 'enemy_aoe_attack' && e.allyHits.length === 2));
    assert.ok(state.allies[0].hp < a0HpBefore);
    assert.ok(ally2.hp < a1HpBefore);
    assert.ok(res.events.some((e) => e.type === 'enemy_attack' && e.jammed === true && e.targetAllyId === state.allies[0].id));
    // executeEnemyPhase 末尾で次ターンドローが実行された結果、allies[0] の先頭枠がジャミング汚染され jammedTurns は消費済み
    assert.equal(state.allies[0].jammedTurns, 0);
    assert.equal(state.allies[0].turnAction.isJammed, true);
    assert.equal(state.allies[0].turnAction.skill.id, ArkData.JAMMED_SLOT_SKILL.id);

    // 2回ドロー機ならジャミング時でも2枠目の通常技が自動初期選択されて汚染を回避できる
    const dualPart = ArkData.clonePart('dual_core_cpu');
    dualPart.instanceId = 'p_dual_jam';
    ally2.parts.push(dualPart);
    ally2.jammedTurns = 1;
    ArkEngine.drawTurnSkills(state, createSeqRng([0.0, 0.9, 0.0, 0.9], 0.9));
    assert.equal(ally2.turnAction.drawnOptions[0].isJammed, true);
    assert.equal(ally2.turnAction.drawnOptions.length, 2);
    assert.equal(ally2.turnAction.isJammed, false);
    assert.notEqual(ally2.turnAction.skill.id, ArkData.JAMMED_SLOT_SKILL.id);
  }

  // 20-D: 後半ピーキー自我（ego_shredder の通常ノイズ、ego_reaper / ego_ark_zero の HP1止め非致死反動＆予測一致）
  {
    assert.equal(ArkData.EGOS.ego_shredder.normalSkill.isNoise, true);
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    state.allies[0].egos[0] = ArkData.cloneEgo('ego_reaper');
    state.allies[0].hp = 10; // 反動14だが最低HP1で止まりロストしない
    state.enemies[0].hp = 200;
    state.enemies[0].shield = 20;
    state.allies[0].turnAction.skill = Object.assign({}, ArkData.EGOS.ego_reaper.normalSkill);
    state.allies[0].turnAction.powerMultiplier = 1;
    state.allies[0].turnAction.targetId = state.enemies[0].id;

    const prev = ArkEngine.previewPlayerPhase(state);
    assert.equal(prev.allies[state.allies[0].id].selfRecoil, 9);
    const execRes = ArkEngine.executePlayerPhase(state, createSeqRng([], 0.99));
    assert.equal(execRes.ok, true);
    assert.equal(state.allies[0].lost, false);
    assert.equal(state.allies[0].hp, 1);
    assert.equal(state.enemies[0].hp, 200 - 44); // 防壁貫通
  }

  // 20-E: シナジー新パーツ4種＆全10パーツ整合性
  {
    assert.equal(Object.keys(ArkData.PARTS).length, 10);

    // noise_converter: 空き枠/ノイズ実行時に威力+10＆シールド+14
    const s1 = createDraftedState(['junk09', 'hex_intruder', 'aegis_core']);
    const pNoise = ArkData.clonePart('noise_converter');
    pNoise.instanceId = 'p_nc';
    s1.partInventory.push(pNoise);
    assert.equal(ArkEngine.equipPart(s1, 'p_nc', s1.allies[0].id).ok, true);
    s1.allies[0].turnAction.skill = Object.assign({}, ArkData.EMPTY_SLOT_SKILL); // 素威力8
    s1.allies[0].turnAction.isEmptySlot = true;
    s1.allies[0].turnAction.targetId = s1.enemies[0].id;
    s1.enemies[0].hp = 100;
    s1.enemies[0].shield = 0;
    const prev1 = ArkEngine.previewPlayerPhase(s1);
    assert.equal(prev1.allies[s1.allies[0].id].noiseShieldGained, 14);
    assert.equal(prev1.enemies[s1.enemies[0].id].damageTaken, 18); // 8 + 10
    ArkEngine.executePlayerPhase(s1, createSeqRng([], 0.99));
    assert.equal(s1.allies[0].shield, 14);
    assert.equal(s1.enemies[0].hp, 82);

    // vuln_amplifier: 脆弱1.35+0.25=1.60倍 / shield_surge_coil: 盾10以上で威力+25%
    const s2 = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    const pVuln = ArkData.clonePart('vuln_amplifier');
    pVuln.instanceId = 'p_va';
    const pCoil = ArkData.clonePart('shield_surge_coil');
    pCoil.instanceId = 'p_sc';
    s2.partInventory.push(pVuln, pCoil);
    ArkEngine.equipPart(s2, 'p_va', s2.allies[0].id);
    ArkEngine.equipPart(s2, 'p_sc', s2.allies[0].id);
    s2.allies[0].shield = 12; // >= 10 なので +25% 有効
    s2.enemies[0].hp = 200;
    s2.enemies[0].vulnerableTurns = 1;
    s2.allies[0].turnAction.skill = Object.assign({}, ArkData.EGOS.vanguard_blade.normalSkill); // power 24
    s2.allies[0].turnAction.targetId = s2.enemies[0].id;
    // raw = 24 * 1.25 = 30 -> vuln 1.60x = 48
    const prev2 = ArkEngine.previewPlayerPhase(s2);
    assert.equal(prev2.enemies[s2.enemies[0].id].damageTaken, 48);
    ArkEngine.executePlayerPhase(s2, createSeqRng([], 0.99));
    assert.equal(s2.enemies[0].hp, 152);

    // glitch_harvester: バグ暴走のたび生存味方全体HP+6（全滅時は回復しない）
    const s3 = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    const pHarv = ArkData.clonePart('glitch_harvester');
    pHarv.instanceId = 'p_gh';
    s3.partInventory.push(pHarv);
    ArkEngine.equipPart(s3, 'p_gh', s3.allies[0].id);
    const ally2 = pushTestAlly(s3, 'SUB-01', '共鳴テスト機', 100, ['vanguard_blade']);
    s3.allies[0].hp = 50;
    ally2.hp = 60;
    clearEnemyIntents(s3);
    s3.enemies[0].bugRate = 100;
    s3.enemies[1].defeated = true;
    s3.enemies[1].hp = 0;
    s3.enemies[2].defeated = true;
    s3.enemies[2].hp = 0;
    s3.phase = 'ENEMY';
    const res3 = ArkEngine.executeEnemyPhase(s3, createSeqRng([0.0, 0.0, midRngForGlitch('void_whiff'), 0.9], 0.99));
    assert.ok(res3.events.some((e) => e.type === 'part_glitch_heal' && e.amount === 6));
    assert.equal(s3.allies[0].hp, 56);
    assert.equal(ally2.hp, 66);
  }

  // 20-F: HTML/UI/CSS の Phase 1-C & Phase 2 静的整合性
  {
    const html = fs.readFileSync(path.join(protoRoot, 'index.html'), 'utf8');
    const uiJs = fs.readFileSync(path.join(protoRoot, 'src', 'ui.js'), 'utf8');
    const styleCss = fs.readFileSync(path.join(protoRoot, 'style.css'), 'utf8');
    assert.equal(html.includes('id="audio-mute-btn"'), true);
    assert.equal(html.includes('id="audio-volume-slider"'), true);
    assert.equal(html.includes('src="audio/sfx_manifest.js"'), true);
    assert.equal(html.includes('src="src/audio.js"'), true);
    ['formatEnemyIntentUi', 'enemy_aoe_attack', 'enemy_support', 'part_glitch_heal', 'playBgm', 'playSfx'].forEach((token) => {
      assert.equal(uiJs.includes(token), true, `ui.js に ${token} が含まれていません`);
    });
    ['.enemy-intent-row', '.stage-intent-pill', '.audio-volume-slider'].forEach((token) => {
      assert.equal(styleCss.includes(token), true, `style.css に ${token} が含まれていません`);
    });
  }
});
