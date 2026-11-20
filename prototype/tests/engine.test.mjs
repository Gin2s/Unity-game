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
    parts: [],
    egos: egoIds.map((id) => ArkData.cloneEgo(id)),
    turnAction: null
  };
  state.allies.push(ally);
  return ally;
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
  // 6-0: getEnemyRecruitChance の計算検証（基本5% + バグ度*0.25% + 論理爆弾10% + 上限45%）
  {
    const dummy = { bugRate: 24, logicBomb: false };
    assert.ok(Math.abs(ArkEngine.getEnemyRecruitChance(dummy) - 0.11) < 0.0001);

    dummy.bugRate = 60;
    dummy.logicBomb = true;
    assert.ok(Math.abs(ArkEngine.getEnemyRecruitChance(dummy) - 0.3) < 0.0001);

    dummy.bugRate = 200;
    assert.equal(ArkEngine.getEnemyRecruitChance(dummy), ArkData.CONFIG.ENEMY_RECRUIT_MAX_CHANCE);
  }

  // 6-A: rng < chance で加入、rng >= chance で非加入、最大3体上限遵守
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    state.allies[0].turnAction.skill = ArkData.EGOS.glitch_frag.ultimateSkill; // 敵全体34ダメ
    state.enemies.forEach((e) => {
      e.hp = 10;
    });

    // enemyA: recruit(0.05 < 11% -> 加入), drop(0.9 -> 非drop)
    // enemyB: recruit(0.50 >= 12.5% -> 非加入), drop(0.9 -> 非drop)
    // enemyC: recruit(0.05 < 10% -> 加入), drop(0.9 -> 非drop)
    const res = ArkEngine.executePlayerPhase(state, createSeqRng([0.05, 0.9, 0.5, 0.9, 0.05, 0.9], 0.9));
    assert.equal(res.ok, true);
    assert.equal(state.allies.length, 3);
    assert.equal(res.events.filter((e) => e.type === 'enemy_recruited').length, 2);

    const rec1 = state.allies[1];
    assert.equal(rec1.code, 'SUB-01');
    assert.equal(rec1.egoSlots, 3);
    assert.deepEqual(rec1.parts, []);
    assert.equal(rec1.iconPath, state.enemies[0].iconPath);
    assert.equal(rec1.flipIcon, true);
    assert.equal(rec1.egos.length, 1);
    assert.equal(rec1.egos[0].id, state.enemies[0].salvageEgoId);
    assert.equal(rec1.turnAction, null);

    // すでに生存味方3体の状態で次の敵を倒しても MAX_ALLIES=3 を超えて加入しない
    ArkEngine.proceedToNextWave(state, createSeqRng([0.0, 0.9], 0.9));
    assert.ok(state.allies[1].turnAction);
    assert.ok(state.allies[2].turnAction);

    state.enemies[0].hp = 5;
    ArkEngine.setAllyTarget(state, state.allies[0].id, state.enemies[0].id);
    const overCapRes = ArkEngine.executePlayerPhase(state, createSeqRng([0.01, 0.9], 0.9));
    assert.equal(overCapRes.events.filter((e) => e.type === 'enemy_recruited').length, 0);
    assert.equal(state.allies.length, 3);
  }

  // 6-B: 論理爆弾起爆を伴うバグ自滅撃破時に +10% ボーナスが乗って加入し、次ターンからドローする
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    state.phase = 'ENEMY';
    state.enemies[0].bugRate = 100;
    state.enemies[0].logicBomb = true;
    state.enemies[0].hp = 25; // 反動10では生存→論理爆弾22で撃破

    // chance = min(0.45, 0.05 + 100*0.0025 + 0.10) = 0.40 (ボーナスなしなら0.30)
    // recruit rng=0.35 + drop rng=0.9
    const rng = createSeqRng([
      0.0, 0.0, 0.1, 0.1, 0.35, 0.9,
      0.0, 0.99, 0.0,
      0.0, 0.99, 0.0
    ], 0.9);
    const res = ArkEngine.executeEnemyPhase(state, rng);
    assert.equal(res.ok, true);
    assert.equal(state.phase, 'PLAYER');
    assert.equal(state.allies.length, 2);
    assert.ok(res.events.some((e) => e.type === 'enemy_recruited'));
    assert.ok(state.allies[1].turnAction);
  }
});

test('7. 敵フェーズのバグ・ランダム行動（1点集中 / 空間空振り＆論理爆弾自滅 / 誤射 / 自滅全滅）', () => {
  // 7-A: 味方1点集中（バグ不発で全敵が ally[0] を狙う）
  {
    const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'aegis_core']);
    pushTestAlly(state, 'SUB-01', '護衛機', 90);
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

    // eA: skill(0.0), bug(0.0), void(0.1), recoil(0.1), recruit(0.9>=0.25)
    // eB: skill(0.0), bug(0.0), void(0.9 -> 誤射), target living(eB,eC のうち eC -> 0.9), recruit(0.9>=0.25)
    const rng = createSeqRng([
      0.0, 0.0, 0.1, 0.1, 0.9,
      0.0, 0.0, 0.9, 0.9, 0.9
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
    state.phase = 'ENEMY';
    state.enemies[0].defeated = true;
    state.enemies[0].hp = 0;
    state.enemies[1].defeated = true;
    state.enemies[1].hp = 0;
    state.enemies[2].bugRate = 100;
    state.enemies[2].hp = 5;

    const res = ArkEngine.executeEnemyPhase(state, createSeqRng([0.0, 0.0, 0.1, 0.1, 0.9]));
    assert.equal(res.ok, true);
    assert.equal(state.phase, 'SALVAGE');
  }
});

test('8. 味方HP0での永久ロスト（搭載自我の喪失・引き継ぎ不可・全滅で DEFEAT）', () => {
  const state = createDraftedState(['vanguard_blade', 'hex_intruder', 'junk09']);
  const ally1 = pushTestAlly(state, 'SUB-01', '鹵獲ドローン', 70, ['ego_berserker']);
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
  // enemyA だけ加入させて(0.05)、ほかは非加入・非ドロップ(0.9)
  ArkEngine.executePlayerPhase(state, createSeqRng([0.05, 0.9, 0.9, 0.9, 0.9, 0.9]));
  assert.equal(state.phase, 'SALVAGE');
  assert.equal(state.salvagePool.length, 3);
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
    assert.ok(Math.abs(ArkEngine.getEnemyRecruitChance(baseEnemy, { state }) - 0.19) < 0.0001);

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
    'key-guide-bar'
  ].forEach((id) => {
    assert.equal(uiIds.includes(id), true, `ui.js に ${id} の参照がありません`);
  });
  uiIds.forEach((id) => {
    assert.equal(htmlIds.has(id), true, `index.html に id="${id}" が存在しません`);
  });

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

    // その後の戦闘で SUB-02 を新規乗っ取り加入させる
    state.phase = 'PLAYER';
    state.enemies[0].hp = 5;
    state.enemies[0].shield = 0;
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
