import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SAMPLE_RATE = 22050;
const protoRoot = path.resolve(__dirname, '..');
const sfxDir = path.join(protoRoot, 'audio', 'sfx');
const bgmDir = path.join(protoRoot, 'audio', 'bgm');

/**
 * 22050Hz / 16bit PCM / モノラル WAV ファイルを書き出す
 */
function writeWav(absPath, samples) {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  const dataBytes = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16); // PCM チャンクサイズ
  buffer.writeUInt16LE(1, 20);  // PCM フォーマット
  buffer.writeUInt16LE(1, 22);  // モノラル
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  fs.writeFileSync(absPath, buffer);
}

// 決定論的疑似乱数（ノイズ系効果音の再現性を保つため固定シード）
function createNoiseGen(seed = 1337) {
  let s = seed >>> 0;
  return function () {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };
}

function oscSine(phase) {
  return Math.sin(phase);
}

function oscSquare(phase, duty = 0.5) {
  const norm = ((phase / (Math.PI * 2)) % 1 + 1) % 1;
  return norm < duty ? 1 : -1;
}

function oscSaw(phase) {
  const norm = ((phase / (Math.PI * 2)) % 1 + 1) % 1;
  return norm * 2 - 1;
}

function oscTri(phase) {
  const norm = ((phase / (Math.PI * 2)) % 1 + 1) % 1;
  return 1 - 4 * Math.abs(norm - 0.5);
}

function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * 時間ごとの周波数関数を使って位相を積分しながらサンプル列を生成する
 */
function renderSynth(durationSec, sampleFn) {
  const count = Math.max(1, Math.round(durationSec * SAMPLE_RATE));
  const out = new Float64Array(count);
  const fadeSamples = Math.min(Math.floor(count * 0.1), Math.round(0.008 * SAMPLE_RATE));

  for (let i = 0; i < count; i += 1) {
    const t = i / SAMPLE_RATE;
    const prog = count > 1 ? i / (count - 1) : 0;
    let v = sampleFn(t, prog, i);
    // クリックノイズを防ぐため先頭と末尾を極短フェードする
    if (i < fadeSamples) {
      v *= i / fadeSamples;
    } else if (i >= count - fadeSamples) {
      v *= (count - 1 - i) / fadeSamples;
    }
    out[i] = v;
  }
  return out;
}

function mixInto(dest, src, offsetSec, gain = 1.0) {
  const start = Math.round(offsetSec * SAMPLE_RATE);
  for (let i = 0; i < src.length; i += 1) {
    const idx = start + i;
    if (idx >= 0 && idx < dest.length) {
      dest[idx] += src[i] * gain;
    }
  }
}

function renderSequence(durationSec, notes) {
  const count = Math.max(1, Math.round(durationSec * SAMPLE_RATE));
  const buf = new Float64Array(count);
  notes.forEach((n) => {
    const len = n.dur;
    const freq0 = n.freq;
    const freq1 = n.freqEnd || n.freq;
    let phase = 0;
    const chunk = renderSynth(len, (t, p) => {
      const f = freq0 + (freq1 - freq0) * p;
      phase += (2 * Math.PI * f) / SAMPLE_RATE;
      const env = Math.pow(1 - p, n.decay || 1.3);
      let wave;
      if (n.wave === 'square') wave = oscSquare(phase, n.duty || 0.5);
      else if (n.wave === 'saw') wave = oscSaw(phase);
      else if (n.wave === 'tri') wave = oscTri(phase);
      else wave = oscSine(phase);
      return wave * env;
    });
    mixInto(buf, chunk, n.start, n.gain ?? 0.5);
  });
  return buf;
}

function normalize(samples, peak = 0.88) {
  let maxVal = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const a = Math.abs(samples[i]);
    if (a > maxVal) maxVal = a;
  }
  if (maxVal <= 1e-6) return samples;
  const scale = peak / maxVal;
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] *= scale;
  }
  return samples;
}

function generateSfx() {
  const noise = createNoiseGen(4096);
  const files = {};

  // 1. ui_select: 軽いクリック電子音
  files.ui_select = normalize(renderSequence(0.09, [
    { start: 0, dur: 0.085, freq: 880, freqEnd: 1120, wave: 'tri', decay: 2.2, gain: 0.65 }
  ]), 0.6);

  // 2. ui_confirm: 2音上昇チャイム
  files.ui_confirm = normalize(renderSequence(0.16, [
    { start: 0, dur: 0.075, freq: 660, wave: 'square', duty: 0.35, decay: 1.8, gain: 0.45 },
    { start: 0.055, dur: 0.10, freq: 990, wave: 'tri', decay: 1.6, gain: 0.65 }
  ]), 0.72);

  // 3. ui_cancel: 低め2音下降
  files.ui_cancel = normalize(renderSequence(0.14, [
    { start: 0, dur: 0.07, freq: 440, wave: 'tri', decay: 1.7, gain: 0.55 },
    { start: 0.055, dur: 0.08, freq: 290, wave: 'tri', decay: 1.9, gain: 0.55 }
  ]), 0.68);

  // 4. item_use: 回路起動アルペジオ
  files.item_use = normalize(renderSequence(0.24, [
    { start: 0.00, dur: 0.09, freq: 523.25, wave: 'square', duty: 0.3, decay: 1.7, gain: 0.45 },
    { start: 0.06, dur: 0.09, freq: 659.25, wave: 'square', duty: 0.3, decay: 1.7, gain: 0.45 },
    { start: 0.12, dur: 0.12, freq: 1046.5, wave: 'tri', decay: 1.5, gain: 0.6 }
  ]), 0.78);

  // 5. overclock: 急上昇リミッター解除
  {
    let phase = 0;
    let modPhase = 0;
    const n = createNoiseGen(202);
    files.overclock = normalize(renderSynth(0.45, (t, p) => {
      const f = 220 * Math.pow(6.2, p);
      phase += (2 * Math.PI * f) / SAMPLE_RATE;
      modPhase += (2 * Math.PI * (28 + 60 * p)) / SAMPLE_RATE;
      const fm = oscSine(phase + 0.65 * oscSine(modPhase));
      const spark = p > 0.65 ? n() * (1 - p) * 1.4 : 0;
      const env = Math.sin(Math.min(1, p * 4) * Math.PI * 0.5) * Math.pow(1 - p, 0.7);
      return (fm * 0.65 + oscSaw(phase * 0.5) * 0.3 + spark) * env;
    }), 0.85);
  }

  // 6. hit_light: 短ノイズ＋打撃パンチ
  {
    let phase = 0;
    let lp = 0;
    const n = createNoiseGen(77);
    files.hit_light = normalize(renderSynth(0.18, (t, p) => {
      const f = 210 * Math.pow(0.32, p);
      phase += (2 * Math.PI * f) / SAMPLE_RATE;
      lp = lp * 0.6 + n() * 0.4;
      const punch = oscSine(phase) * Math.pow(1 - p, 2.2);
      const snap = lp * Math.pow(1 - p, 3.8);
      return punch * 0.75 + snap * 0.55;
    }), 0.82);
  }

  // 7. hit_heavy: 重低音＋金属インパクト
  {
    let phase = 0;
    let metalPhase = 0;
    let lp = 0;
    const n = createNoiseGen(188);
    files.hit_heavy = normalize(renderSynth(0.32, (t, p) => {
      const f = 155 * Math.pow(0.24, p);
      phase += (2 * Math.PI * f) / SAMPLE_RATE;
      metalPhase += (2 * Math.PI * (420 - 190 * p)) / SAMPLE_RATE;
      lp = lp * 0.5 + n() * 0.5;
      const sub = oscTri(phase) * Math.pow(1 - p, 1.5);
      const crunch = (lp * 0.6 + oscSquare(metalPhase, 0.25) * 0.4) * Math.pow(1 - p, 2.8);
      return sub * 0.8 + crunch * 0.55;
    }), 0.88);
  }

  // 8. ultimate: 必殺★大技ブラスト
  {
    let p1 = 0;
    let p2 = 0;
    let p3 = 0;
    const n = createNoiseGen(555);
    files.ultimate = normalize(renderSynth(0.55, (t, p) => {
      const base = p < 0.25 ? 293.66 * (1 + p * 2.2) : 587.33 * Math.pow(0.65, p - 0.25);
      p1 += (2 * Math.PI * base) / SAMPLE_RATE;
      p2 += (2 * Math.PI * base * 1.5) / SAMPLE_RATE;
      p3 += (2 * Math.PI * base * 2.01) / SAMPLE_RATE;
      const chord = oscSaw(p1) * 0.45 + oscSquare(p2, 0.4) * 0.3 + oscSine(p3) * 0.35;
      const blast = n() * Math.exp(-t * 8) * 0.45;
      const env = Math.min(1, p * 12) * Math.pow(1 - p, 0.85);
      return chord * env + blast;
    }), 0.9);
  }

  // 9. hack_inject: 高速デジタルビープ列
  files.hack_inject = normalize(renderSequence(0.30, [
    { start: 0.00, dur: 0.055, freq: 1180, wave: 'square', duty: 0.25, decay: 1.5, gain: 0.5 },
    { start: 0.05, dur: 0.055, freq: 1480, wave: 'square', duty: 0.25, decay: 1.5, gain: 0.5 },
    { start: 0.10, dur: 0.055, freq: 980, wave: 'square', duty: 0.25, decay: 1.5, gain: 0.5 },
    { start: 0.15, dur: 0.14, freq: 1760, freqEnd: 1320, wave: 'square', duty: 0.3, decay: 1.8, gain: 0.55 }
  ]), 0.75);

  // 10. support_buff: 温かいシールド/回復和音
  files.support_buff = normalize(renderSequence(0.35, [
    { start: 0.00, dur: 0.28, freq: 523.25, wave: 'tri', decay: 1.2, gain: 0.45 },
    { start: 0.04, dur: 0.28, freq: 659.25, wave: 'tri', decay: 1.2, gain: 0.45 },
    { start: 0.08, dur: 0.26, freq: 783.99, wave: 'sine', decay: 1.1, gain: 0.55 }
  ]), 0.78);

  // 11. enemy_phase: 敵ターン開始2拍アラート
  files.enemy_phase = normalize(renderSequence(0.34, [
    { start: 0.00, dur: 0.13, freq: 310, freqEnd: 240, wave: 'saw', decay: 1.4, gain: 0.55 },
    { start: 0.16, dur: 0.17, freq: 310, freqEnd: 195, wave: 'saw', decay: 1.3, gain: 0.65 }
  ]), 0.78);

  // 12. enemy_attack: 敵攻撃レーザー衝撃
  {
    let phase = 0;
    const n = createNoiseGen(901);
    files.enemy_attack = normalize(renderSynth(0.26, (t, p) => {
      const f = 540 * Math.pow(0.18, p);
      phase += (2 * Math.PI * f) / SAMPLE_RATE;
      const laser = oscSaw(phase) * Math.pow(1 - p, 1.3);
      const hit = n() * Math.pow(1 - p, 3.2) * 0.45;
      return laser * 0.7 + hit;
    }), 0.85);
  }

  // 13. glitch_burst: バグ暴走ビットクラッシュ＋ランダム跳躍
  {
    let phase = 0;
    let hold = 0;
    const n = createNoiseGen(777);
    files.glitch_burst = normalize(renderSynth(0.40, (t, p, i) => {
      if (i % 420 === 0) {
        hold = 180 + Math.abs(n()) * 1450;
      }
      phase += (2 * Math.PI * hold) / SAMPLE_RATE;
      const crushed = Math.round((oscSquare(phase, 0.3) * 0.6 + n() * 0.4) * 5) / 5;
      const env = (1 - p * 0.6) * ((i % 700 < 520) ? 1 : 0.35);
      return crushed * env;
    }), 0.82);
  }

  // 14. enemy_defeat: 撃破爆散＋シャットダウン下降
  {
    let phase = 0;
    let lp = 0;
    const n = createNoiseGen(303);
    files.enemy_defeat = normalize(renderSynth(0.46, (t, p) => {
      const f = 320 * Math.pow(0.16, p);
      phase += (2 * Math.PI * f) / SAMPLE_RATE;
      lp = lp * 0.72 + n() * 0.28;
      const expNoise = lp * Math.pow(1 - p, 1.4);
      const powerDown = oscSquare(phase, 0.45) * 0.35 * Math.pow(1 - p, 1.8);
      return expNoise * 0.8 + powerDown;
    }), 0.88);
  }

  // 15. recruit_offer: 同期ロックオン成功チャイム
  files.recruit_offer = normalize(renderSequence(0.42, [
    { start: 0.00, dur: 0.11, freq: 587.33, wave: 'square', duty: 0.35, decay: 1.5, gain: 0.4 },
    { start: 0.09, dur: 0.11, freq: 880.00, wave: 'square', duty: 0.35, decay: 1.5, gain: 0.45 },
    { start: 0.18, dur: 0.23, freq: 1174.66, wave: 'tri', decay: 1.2, gain: 0.65 }
  ]), 0.8);

  // 16. recruit_join: 即参戦起動シークエンス
  files.recruit_join = normalize(renderSequence(0.38, [
    { start: 0.00, dur: 0.09, freq: 440, wave: 'tri', decay: 1.4, gain: 0.5 },
    { start: 0.07, dur: 0.09, freq: 554.37, wave: 'tri', decay: 1.4, gain: 0.5 },
    { start: 0.14, dur: 0.09, freq: 659.25, wave: 'tri', decay: 1.4, gain: 0.55 },
    { start: 0.21, dur: 0.16, freq: 880, wave: 'square', duty: 0.4, decay: 1.3, gain: 0.5 }
  ]), 0.8);

  // 17. part_drop: パーツドロップ金属チャイム
  files.part_drop = normalize(renderSequence(0.28, [
    { start: 0.00, dur: 0.12, freq: 1318.5, wave: 'sine', decay: 2.0, gain: 0.6 },
    { start: 0.08, dur: 0.19, freq: 1760.0, wave: 'sine', decay: 1.6, gain: 0.65 }
  ]), 0.76);

  // 18. ally_lost: 永久ロスト警告＋フラットライン
  {
    const base = renderSequence(0.62, [
      { start: 0.00, dur: 0.12, freq: 493.88, freqEnd: 415.30, wave: 'saw', decay: 1.2, gain: 0.55 },
      { start: 0.13, dur: 0.12, freq: 415.30, freqEnd: 311.13, wave: 'saw', decay: 1.2, gain: 0.55 },
      { start: 0.26, dur: 0.35, freq: 196.00, freqEnd: 92.50, wave: 'square', duty: 0.5, decay: 1.1, gain: 0.55 }
    ]);
    files.ally_lost = normalize(base, 0.85);
  }

  // 19. victory: セクター突破・勝利ジングル
  files.victory = normalize(renderSequence(0.65, [
    { start: 0.00, dur: 0.12, freq: 523.25, wave: 'square', duty: 0.35, decay: 1.4, gain: 0.45 },
    { start: 0.10, dur: 0.12, freq: 659.25, wave: 'square', duty: 0.35, decay: 1.4, gain: 0.45 },
    { start: 0.20, dur: 0.12, freq: 783.99, wave: 'square', duty: 0.35, decay: 1.4, gain: 0.45 },
    { start: 0.30, dur: 0.34, freq: 1046.50, wave: 'tri', decay: 1.1, gain: 0.7 }
  ]), 0.84);

  // 20. defeat: 敗北シャットダウン
  files.defeat = normalize(renderSequence(0.68, [
    { start: 0.00, dur: 0.18, freq: 293.66, wave: 'saw', decay: 1.2, gain: 0.5 },
    { start: 0.16, dur: 0.18, freq: 261.63, wave: 'saw', decay: 1.2, gain: 0.5 },
    { start: 0.32, dur: 0.35, freq: 196.00, freqEnd: 82.41, wave: 'saw', decay: 1.1, gain: 0.6 }
  ]), 0.82);

  return files;
}

/**
 * 継ぎ目のないループ用 BGM を1小節・拍の整数サンプル数で生成する
 */
function renderLoopBgm({ bpm, bars, stepFn }) {
  const stepsPerBar = 16;
  const totalSteps = bars * stepsPerBar;
  const stepSec = 60 / bpm / 4;
  const totalSamples = Math.round(totalSteps * stepSec * SAMPLE_RATE);
  const buf = new Float64Array(totalSamples);
  const noise = createNoiseGen(9876);

  let bassPhase = 0;
  let arpPhase = 0;
  let padPhase1 = 0;
  let padPhase2 = 0;

  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / SAMPLE_RATE;
    const exactStep = (i / totalSamples) * totalSteps;
    const step = Math.floor(exactStep);
    const stepFrac = exactStep - step;
    const state = stepFn(step, stepFrac, totalSteps);

    let mix = 0;

    if (state.bassHz > 0) {
      bassPhase += (2 * Math.PI * state.bassHz) / SAMPLE_RATE;
      const bassEnv = Math.pow(1 - stepFrac, 1.4);
      mix += (oscSaw(bassPhase) * 0.55 + oscSine(bassPhase * 0.5) * 0.45) * bassEnv * (state.bassGain ?? 0.35);
    }

    if (state.arpHz > 0) {
      arpPhase += (2 * Math.PI * state.arpHz) / SAMPLE_RATE;
      const arpEnv = Math.pow(1 - stepFrac, 1.8);
      mix += oscSquare(arpPhase, 0.3) * arpEnv * (state.arpGain ?? 0.22);
    }

    if (state.padHz1 > 0) {
      padPhase1 += (2 * Math.PI * state.padHz1) / SAMPLE_RATE;
      padPhase2 += (2 * Math.PI * (state.padHz2 || state.padHz1 * 1.5)) / SAMPLE_RATE;
      const breathe = 0.78 + 0.22 * Math.sin(2 * Math.PI * (i / totalSamples) * 2);
      mix += (oscSine(padPhase1) * 0.55 + oscTri(padPhase2) * 0.45) * breathe * (state.padGain ?? 0.24);
    }

    if (state.kick) {
      const kt = stepFrac * stepSec;
      const kFreq = 125 * Math.exp(-kt * 28) + 38;
      mix += Math.sin(2 * Math.PI * kFreq * kt) * Math.exp(-kt * 16) * (state.kickGain ?? 0.36);
    }

    if (state.hat) {
      const ht = stepFrac * stepSec;
      mix += noise() * Math.exp(-ht * 45) * (state.hatGain ?? 0.14);
    }

    buf[i] = mix;
  }

  // ループ境界の20msクロスフェードで継ぎ目ノイズをゼロにする
  const xfade = Math.min(Math.floor(totalSamples * 0.05), Math.round(0.02 * SAMPLE_RATE));
  for (let i = 0; i < xfade; i += 1) {
    const a = i / xfade;
    const tailIdx = totalSamples - xfade + i;
    const blended = buf[i] * a + buf[tailIdx] * (1 - a);
    buf[i] = blended;
  }

  return normalize(buf, 0.72);
}

function generateBgm() {
  const files = {};

  // 1. bgm_battle: 通常戦闘（Dマイナー 128BPM 8小節 = 15秒）
  const dMinorRoots = [38, 38, 41, 43]; // D2, D2, F2, G2
  const dMinorArp = [62, 65, 69, 72, 69, 65, 62, 69]; // Dm7
  files.bgm_battle = renderLoopBgm({
    bpm: 128,
    bars: 8,
    stepFn: (step) => {
      const bar = Math.floor(step / 16);
      const s = step % 16;
      const rootMidi = dMinorRoots[Math.floor(bar / 2) % dMinorRoots.length];
      const bassStep = (s % 4 === 0 || s % 4 === 2) ? rootMidi + (s === 14 ? 12 : 0) : 0;
      const arpMidi = (s % 2 === 0) ? dMinorArp[(step / 2) % dMinorArp.length] + (bar >= 6 ? 2 : 0) : 0;
      return {
        bassHz: bassStep ? midiToHz(bassStep) : 0,
        bassGain: 0.34,
        arpHz: arpMidi ? midiToHz(arpMidi) : 0,
        arpGain: 0.18,
        padHz1: midiToHz(rootMidi + 12),
        padHz2: midiToHz(rootMidi + 19),
        padGain: 0.14,
        kick: s === 0 || s === 4 || s === 8 || s === 12,
        kickGain: 0.34,
        hat: s % 2 === 1,
        hatGain: 0.11
      };
    }
  });

  // 2. bgm_boss: ボス戦（F#マイナー 144BPM 8小節 = 13.33秒）
  const fsRoots = [42, 42, 45, 44]; // F#2, F#2, A2, G#2
  const fsArp = [66, 69, 73, 78, 73, 69, 72, 73];
  files.bgm_boss = renderLoopBgm({
    bpm: 144,
    bars: 8,
    stepFn: (step) => {
      const bar = Math.floor(step / 16);
      const s = step % 16;
      const rootMidi = fsRoots[Math.floor(bar / 2) % fsRoots.length];
      const bassMidi = (s % 2 === 0) ? rootMidi + (s % 4 === 2 ? 12 : 0) : 0;
      const arpMidi = fsArp[step % fsArp.length];
      return {
        bassHz: bassMidi ? midiToHz(bassMidi) : 0,
        bassGain: 0.36,
        arpHz: midiToHz(arpMidi),
        arpGain: (s % 4 === 0) ? 0.24 : 0.14,
        padHz1: midiToHz(rootMidi + 12),
        padHz2: midiToHz(rootMidi + 18), // 緊張感のあるトライトーン寄りの響きを少し混ぜる
        padGain: 0.12,
        kick: s === 0 || s === 4 || s === 8 || s === 12 || s === 14,
        kickGain: 0.38,
        hat: s % 2 === 1,
        hatGain: 0.15
      };
    }
  });

  // 3. bgm_rest: 整備ドック（Aマイナー9 / Cメジャー7 90BPM 4小節 = 10.67秒）
  const restChords = [
    [57, 64, 67, 71], // Am9
    [53, 60, 64, 69]  // Fmaj7
  ];
  files.bgm_rest = renderLoopBgm({
    bpm: 90,
    bars: 4,
    stepFn: (step) => {
      const bar = Math.floor(step / 16);
      const s = step % 16;
      const chord = restChords[Math.floor(bar / 2) % restChords.length];
      const bellNote = (s === 0 || s === 6 || s === 12) ? chord[(s / 2) % chord.length] + 12 : 0;
      return {
        bassHz: s === 0 ? midiToHz(chord[0] - 12) : 0,
        bassGain: 0.22,
        arpHz: bellNote ? midiToHz(bellNote) : 0,
        arpGain: 0.14,
        padHz1: midiToHz(chord[0]),
        padHz2: midiToHz(chord[1]),
        padGain: 0.28,
        kick: false,
        hat: false
      };
    }
  });

  return files;
}

function main() {
  const sfxFiles = generateSfx();
  const bgmFiles = generateBgm();
  let totalBytes = 0;

  Object.keys(sfxFiles).forEach((key) => {
    const outPath = path.join(sfxDir, key + '.wav');
    writeWav(outPath, sfxFiles[key]);
    totalBytes += fs.statSync(outPath).size;
  });

  Object.keys(bgmFiles).forEach((key) => {
    const outPath = path.join(bgmDir, key + '.wav');
    writeWav(outPath, bgmFiles[key]);
    totalBytes += fs.statSync(outPath).size;
  });

  console.log(
    '[audio] Generated ' +
    Object.keys(sfxFiles).length + ' SFX + ' +
    Object.keys(bgmFiles).length + ' BGM WAV files (' +
    Math.round(totalBytes / 1024) + ' KB total)'
  );
}

main();
