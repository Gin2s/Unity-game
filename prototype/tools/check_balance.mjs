#!/usr/bin/env node
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const protoRoot = path.resolve(__dirname, '..');

const balance = require(path.join(protoRoot, 'balance.js'));
const ArkData = require(path.join(protoRoot, 'src', 'data.js'));
const ArkEngine = require(path.join(protoRoot, 'src', 'engine.js'));

const errors = [];

// 1. 基本レンジ・定数整合性検証
const cfg = ArkData.CONFIG;
if (!(cfg.MIN_BUG_RATE >= 0 && cfg.MIN_BUG_RATE <= cfg.MAX_BUG_RATE && cfg.MAX_BUG_RATE <= 100)) {
  errors.push(
    `MIN_BUG_RATE (${cfg.MIN_BUG_RATE}) <= MAX_BUG_RATE (${cfg.MAX_BUG_RATE}) <= 100 の制約に違反しています。`
  );
}
if (!(cfg.ENEMY_BASE_BUG_RATE_MULTIPLIER >= 0 && Number.isFinite(cfg.ENEMY_BASE_BUG_RATE_MULTIPLIER))) {
  errors.push(`ENEMY_BASE_BUG_RATE_MULTIPLIER (${cfg.ENEMY_BASE_BUG_RATE_MULTIPLIER}) が不正です。`);
}
if (cfg.ENEMY_RECRUIT_BASE_CHANCE > cfg.ENEMY_RECRUIT_MAX_CHANCE) {
  errors.push('ENEMY_RECRUIT_BASE_CHANCE が ENEMY_RECRUIT_MAX_CHANCE を上回っています。');
}

// 2. バグ誤作動重みテーブル検証
const rollTable = ArkEngine.getGlitchRollTable();
const validGlitchTypes = new Set(rollTable.map((entry) => entry.type));
const rawWeights = (balance.BUG_GLITCH && balance.BUG_GLITCH.weights) || {};

Object.entries(rawWeights).forEach(([key, val]) => {
  if (!validGlitchTypes.has(key)) {
    errors.push(`BUG_GLITCH.weights に未知の誤作動種別 "${key}" が含まれています。`);
  }
  if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
    errors.push(`BUG_GLITCH.weights.${key} (${val}) は 0 以上の数値である必要があります。`);
  }
});

const rawWeightTotal = Object.values(rawWeights).reduce(
  (acc, v) => acc + (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0),
  0
);
if (rawWeightTotal <= 0) {
  errors.push('BUG_GLITCH.weights の有効な重み合計が 0 以下です。1つ以上の正の重みを設定してください。');
}

// 3. 敵テンプレート全23種と ENEMY_BASE_BUG_RATES の突き合わせ
const templates = Object.values(ArkData.ENEMY_TEMPLATES);
const templateIds = new Set(templates.map((t) => t.templateId));
const sheetBugRates = (balance && balance.ENEMY_BASE_BUG_RATES) || {};

templates.forEach((tpl) => {
  if (typeof sheetBugRates[tpl.templateId] !== 'number' || !Number.isFinite(sheetBugRates[tpl.templateId])) {
    errors.push(`ENEMY_BASE_BUG_RATES に "${tpl.templateId}" (${tpl.name}) の定義がありません。`);
  } else if (sheetBugRates[tpl.templateId] < 0 || sheetBugRates[tpl.templateId] > 100) {
    errors.push(`ENEMY_BASE_BUG_RATES.${tpl.templateId} (${sheetBugRates[tpl.templateId]}) は 0〜100 の範囲外です。`);
  }
});

Object.keys(sheetBugRates).forEach((key) => {
  if (!templateIds.has(key)) {
    errors.push(`ENEMY_BASE_BUG_RATES に存在しない敵テンプレートID "${key}" があります（タイポの可能性）。`);
  }
});

// テーブル見栄え用の集計・出力
const pad = (str, len) => String(str).padEnd(len, ' ');
const pct = (ratio) => (ratio * 100).toFixed(1) + '%';

console.log('====================================================================');
console.log('ARK バランス設定シート検算レポート (prototype/balance.js)');
console.log('====================================================================');

const glitchCfg = cfg.BUG_GLITCH;
const paramSummaryMap = {
  void_whiff: `通常反動 ${pct(glitchCfg.void_whiff.recoilChance)} / 反動倍率 ${glitchCfg.void_whiff.recoilDamageMultiplier}x / 不安定確定=${glitchCfg.void_whiff.unstableAlwaysRecoil}`,
  misfire: `敵同士誤射 ${glitchCfg.misfire.damageRatio}x (最低${glitchCfg.misfire.minDamage}ダメ / 他敵優先=${glitchCfg.misfire.preferOtherEnemy})`,
  aoe_overflow: `味方 ${glitchCfg.aoe_overflow.allyDamageRatio}x(最低${glitchCfg.aoe_overflow.allyMinDamage}) / 他敵 ${glitchCfg.aoe_overflow.enemyDamageRatio}x / 自己 ${glitchCfg.aoe_overflow.selfDamageRatio}x`,
  expose_crash: `防壁全壊=${glitchCfg.expose_crash.stripShield} / 次ターン脆弱 ${glitchCfg.expose_crash.vulnerableTurns}T`,
  bug_spread: `周囲敵BUG +${glitchCfg.bug_spread.spreadBugAdd}% (単独時 +${glitchCfg.bug_spread.soloSelfBugAdd}%)`,
  mis_assist: `最弱味方シールド +${glitchCfg.mis_assist.shieldAmount} / 回復 +${glitchCfg.mis_assist.healAmount}`
};

console.log('\n[1] バグ誤作動 実効確率テーブル (重み合計: ' + rawWeightTotal + ')');
rollTable.forEach((entry) => {
  console.log(
    `  - ${pad(entry.type, 14)} (${entry.label}): 重み ${String(entry.weight).padStart(3)} -> 実効 ${pct(entry.chance).padStart(6)} | ${paramSummaryMap[entry.type] || ''}`
  );
});

const chanceByType = Object.fromEntries(rollTable.map((e) => [e.type, e.chance]));
const allyHitOnGlitch = chanceByType.aoe_overflow || 0;
const enemyDmgNormalSkill =
  (chanceByType.aoe_overflow || 0) +
  (chanceByType.misfire || 0) +
  (chanceByType.void_whiff || 0) * glitchCfg.void_whiff.recoilChance;
const enemyDmgUnstableSkill =
  (chanceByType.aoe_overflow || 0) +
  (chanceByType.misfire || 0) +
  (chanceByType.void_whiff || 0) * (glitchCfg.void_whiff.unstableAlwaysRecoil ? 1 : glitchCfg.void_whiff.recoilChance);

console.log(
  `  => 誤作動発生時の概算: 味方被弾率=${pct(allyHitOnGlitch)} / 敵側自傷発生率(通常技)=${pct(enemyDmgNormalSkill)} / 敵側自傷発生率(不安定技)=${pct(enemyDmgUnstableSkill)}`
);

const normalEnemies = templates.filter((t) => !t.isBoss);
const bossEnemies = templates.filter((t) => t.isBoss);
const avgNormalBug = normalEnemies.reduce((s, t) => s + t.baseBugRate, 0) / normalEnemies.length;
const avgBossBug = bossEnemies.reduce((s, t) => s + t.baseBugRate, 0) / bossEnemies.length;

console.log(
  `\n[2] 敵基礎バグ度一覧 (全体倍率: ${cfg.ENEMY_BASE_BUG_RATE_MULTIPLIER}x / 下限: ${cfg.MIN_BUG_RATE}% / 上限: ${cfg.MAX_BUG_RATE}% / 減衰: -${cfg.BUG_DECAY_PER_TURN}%/T)`
);
console.log(`  通常敵${normalEnemies.length}種 平均: ${avgNormalBug.toFixed(1)}% | 固有ボス${bossEnemies.length}種 平均: ${avgBossBug.toFixed(1)}%`);

templates.forEach((t) => {
  const kind = t.isBoss ? 'BOSS' : 'NORM';
  const rawVal = sheetBugRates[t.templateId];
  console.log(
    `  [${kind}] ${pad(t.templateId, 17)} ${pad(t.name, 16)} 設定 ${String(rawVal ?? '-').padStart(2)}% -> 実効 ${String(t.baseBugRate).padStart(2)}%`
  );
});

const calcRecruit = (bugRate, logicBomb, isBoss = false, anchored = false) => {
  const baseRaw =
    cfg.ENEMY_RECRUIT_BASE_CHANCE +
    bugRate * cfg.ENEMY_RECRUIT_BUG_FACTOR +
    (logicBomb ? cfg.ENEMY_RECRUIT_LOGIC_BOMB_BONUS : 0);
  const anchorBonus = anchored ? cfg.SYNC_ANCHOR_RECRUIT_BONUS : 0;
  if (isBoss) {
    return Math.min(cfg.BOSS_RECRUIT_MAX_CHANCE, baseRaw * cfg.BOSS_RECRUIT_RATE_MULTIPLIER + anchorBonus);
  }
  const normalMax = anchored
    ? Math.min(0.85, cfg.ENEMY_RECRUIT_MAX_CHANCE + anchorBonus)
    : cfg.ENEMY_RECRUIT_MAX_CHANCE;
  return Math.min(normalMax, baseRaw + anchorBonus);
};

console.log('\n[3] 乗っ取り加入率・ボス鹵獲率の代表値');
console.log(`  - [通常] 素状態 (BUG 14%, 爆弾なし)          : ${pct(calcRecruit(14, false))}`);
console.log(`  - [通常] バグ積み (BUG 44%, 爆弾なし)        : ${pct(calcRecruit(44, false))}`);
console.log(`  - [通常] フル構築 (BUG 60%, 爆弾+アンカー)   : ${pct(calcRecruit(60, true, false, true))} (アンカー込)`);
console.log(`  - [BOSS] 素状態 (BUG 12%, 爆弾なし)          : ${pct(calcRecruit(12, false, true, false))}`);
console.log(`  - [BOSS] フル構築 (BUG 60%, 爆弾あり)        : ${pct(calcRecruit(60, true, true, false))}`);
console.log(`  - [BOSS] フル+同期アンカー (上限 ${pct(cfg.BOSS_RECRUIT_MAX_CHANCE)})  : ${pct(calcRecruit(60, true, true, true))}`);
const firstGuarantee = cfg.FIRST_RECRUIT_GUARANTEE_UNTIL_ENCOUNTER || 0;
console.log(`  - 初回同期保証: ${firstGuarantee > 0 ? `S1-1〜S1-${firstGuarantee}` : '無効'}（0=無効）`);

const gens = cfg.RECRUIT_GENERATIONS;
if (!gens || !Array.isArray(gens.sectors) || gens.sectors.length < 4 || !gens.endless || !gens.bossBonus) {
  errors.push('RECRUIT_GENERATIONS の世代設定が不足しています。');
} else {
  console.log('\n[4] 世代別 鹵獲機体スペック & 解体ボーナス');
  [...gens.sectors, gens.endless].forEach((g) => {
    if (!(g.maxHpCap > 0 && g.baseEgoSlots >= 3 && g.hpScale > 0)) {
      errors.push(`RECRUIT_GENERATIONS (${g.label}) の数値が不正です。`);
    }
    console.log(
      `  - ${pad(g.label, 7)} (Sec${g.gen >= 5 ? '5+' : g.gen}): 最大HP上限 ${String(g.maxHpCap).padStart(3)} / 出力 +${String(Math.round(g.powerBonus * 100)).padStart(2)}% / 初期枠 ${g.baseEgoSlots} / 初期盾 +${g.initShield}`
    );
  });
  const bb = gens.bossBonus;
  console.log(
    `  - BOSS上乗せ       : 最大HP +${bb.maxHpBonus} / 出力 +${Math.round(bb.powerBonus * 100)}% / 最低枠 ${bb.minEgoSlots} / 初期盾 +${bb.initShieldBonus} (+固有特性4種)`
  );
  console.log(
    `  - 解体ボーナス     : 通常=全機HP+${pct(cfg.DISMANTLE_HEAL_RATIO)}＆再ドロー+1 / Gen-${cfg.DISMANTLE_HIGH_GEN_THRESHOLD}+・BOSS=全機HP+${pct(cfg.DISMANTLE_BOSS_HEAL_RATIO)}＆解除セル+1`
  );
  const partCount = Object.keys(ArkData.PARTS || {}).length;
  console.log(`  - 改造パーツプール : 全 ${partCount} 種（敵テンプレート・整備ドック精製から取得可能）`);
}

if (errors.length > 0) {
  console.error('\n[ERROR] 設定ミスが検出されました:');
  errors.forEach((err) => console.error('  * ' + err));
  process.exit(1);
}

console.log('\n[OK] バランス設定の整合性チェックに問題はありませんでした。');
