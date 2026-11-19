import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const protoRoot = path.resolve(__dirname, '..');

// ベース解像度（10:3 の横長バトルステージにフィット）を 3x ニアレストネイバー拡大 -> 960x288 PNG
const BASE_W = 320;
const BASE_H = 96;
const SCALE = 3;

// キャラクターの既存16色パレットと調和しつつ、前景キャラが沈まない低明度中心の色設計
const COL = {
  voidBlack: [0x06, 0x08, 0x0c],
  deepBg: [0x0b, 0x0f, 0x16],
  slateDark: [0x12, 0x17, 0x20],
  slateMid: [0x1a, 0x21, 0x2d],
  steelDark: [0x27, 0x2b, 0x32],
  steelMid: [0x3c, 0x41, 0x4a],
  steelLight: [0x5f, 0x5d, 0x63],
  silverDim: [0x82, 0x85, 0x8d],
  rustDeep: [0x24, 0x17, 0x0e],
  rustDark: [0x38, 0x25, 0x16],
  rustMid: [0x5c, 0x39, 0x18],
  rustRed: [0x70, 0x45, 0x1a],
  rustOchre: [0x79, 0x72, 0x3f],
  hazardYellow: [0x9d, 0x90, 0x47],
  cyanDeep: [0x11, 0x2a, 0x31],
  cyanDark: [0x1b, 0x47, 0x4d],
  cyanMid: [0x2d, 0x73, 0x77],
  cyanBright: [0x41, 0x94, 0x94],
  cyanGlow: [0x8c, 0xff, 0xff],
  whiteGlow: [0xd7, 0xf7, 0xff],
  purpleVoid: [0x0b, 0x08, 0x14],
  purpleDeep: [0x1b, 0x12, 0x2d],
  purpleMid: [0x3b, 0x21, 0x5e],
  purpleGlow: [0x7e, 0x4b, 0xb8],
  purpleNeon: [0xb4, 0x7c, 0xf2],
  amberSpark: [0xd9, 0x8c, 0x2b]
};

// 4x4 Bayer ディザ閾値テーブル (0..15)
const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5]
];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgb(width, height, rgbBuffer) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgbBuffer.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

function createPrng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * ピクセルキャンバスを生成し描画ヘルパーを提供する
 */
function createCanvas(w, h, fillColor) {
  const data = Buffer.alloc(w * h * 3);
  const c = fillColor || COL.voidBlack;
  for (let i = 0; i < w * h; i += 1) {
    data[i * 3] = c[0];
    data[i * 3 + 1] = c[1];
    data[i * 3 + 2] = c[2];
  }

  function setPx(x, y, color) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= w || iy < 0 || iy >= h) {
      return;
    }
    const idx = (iy * w + ix) * 3;
    data[idx] = color[0];
    data[idx + 1] = color[1];
    data[idx + 2] = color[2];
  }

  function blendPx(x, y, color, alpha) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= w || iy < 0 || iy >= h) {
      return;
    }
    const idx = (iy * w + ix) * 3;
    const inv = 1 - alpha;
    data[idx] = Math.round(data[idx] * inv + color[0] * alpha);
    data[idx + 1] = Math.round(data[idx + 1] * inv + color[1] * alpha);
    data[idx + 2] = Math.round(data[idx + 2] * inv + color[2] * alpha);
  }

  function fillRect(x, y, rw, rh, color) {
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(w, Math.round(x + rw));
    const y1 = Math.min(h, Math.round(y + rh));
    for (let py = y0; py < y1; py += 1) {
      for (let px = x0; px < x1; px += 1) {
        const idx = (py * w + px) * 3;
        data[idx] = color[0];
        data[idx + 1] = color[1];
        data[idx + 2] = color[2];
      }
    }
  }

  // Bayer ディザによるグラデーション矩形（ドット絵らしい陰影を作るため）
  function fillDitherGradientY(x, y, rw, rh, topCol, botCol) {
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(w, Math.round(x + rw));
    const y1 = Math.min(h, Math.round(y + rh));
    const span = Math.max(1, rh - 1);
    for (let py = y0; py < y1; py += 1) {
      const t = (py - y) / span;
      for (let px = x0; px < x1; px += 1) {
        const threshold = (BAYER_4X4[py & 3][px & 3] + 0.5) / 16;
        const col = t > threshold ? botCol : topCol;
        const idx = (py * w + px) * 3;
        data[idx] = col[0];
        data[idx + 1] = col[1];
        data[idx + 2] = col[2];
      }
    }
  }

  function fillDitherRect(x, y, rw, rh, colA, colB, ratio) {
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(w, Math.round(x + rw));
    const y1 = Math.min(h, Math.round(y + rh));
    for (let py = y0; py < y1; py += 1) {
      for (let px = x0; px < x1; px += 1) {
        const threshold = (BAYER_4X4[py & 3][px & 3] + 0.5) / 16;
        const col = ratio > threshold ? colB : colA;
        const idx = (py * w + px) * 3;
        data[idx] = col[0];
        data[idx + 1] = col[1];
        data[idx + 2] = col[2];
      }
    }
  }

  function drawLine(x0, y0, x1, y1, color) {
    let ix0 = Math.round(x0);
    let iy0 = Math.round(y0);
    const ix1 = Math.round(x1);
    const iy1 = Math.round(y1);
    const dx = Math.abs(ix1 - ix0);
    const sx = ix0 < ix1 ? 1 : -1;
    const dy = -Math.abs(iy1 - iy0);
    const sy = iy0 < iy1 ? 1 : -1;
    let err = dx + dy;

    while (true) {
      setPx(ix0, iy0, color);
      if (ix0 === ix1 && iy0 === iy1) {
        break;
      }
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        ix0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        iy0 += sy;
      }
    }
  }

  function drawCircle(cx, cy, r, color, filled) {
    const icx = Math.round(cx);
    const icy = Math.round(cy);
    const ir = Math.round(r);
    for (let dy = -ir; dy <= ir; dy += 1) {
      for (let dx = -ir; dx <= ir; dx += 1) {
        const d2 = dx * dx + dy * dy;
        if (filled) {
          if (d2 <= ir * ir) {
            setPx(icx + dx, icy + dy, color);
          }
        } else if (d2 <= ir * ir && d2 >= (ir - 1.4) * (ir - 1.4)) {
          setPx(icx + dx, icy + dy, color);
        }
      }
    }
  }

  function drawGlow(cx, cy, radius, color, strength) {
    const ir = Math.round(radius);
    const maxD = Math.max(1, radius);
    for (let dy = -ir; dy <= ir; dy += 1) {
      for (let dx = -ir; dx <= ir; dx += 1) {
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > radius) {
          continue;
        }
        const falloff = 1 - dist / maxD;
        const threshold = (BAYER_4X4[(cy + dy) & 3][(cx + dx) & 3] + 0.5) / 16;
        if (falloff * strength > threshold * 0.65) {
          blendPx(cx + dx, cy + dy, color, falloff * strength * 0.65);
        }
      }
    }
  }

  function drawHazardStripe(x, y, rw, rh, colA, colB, step) {
    const s = step || 6;
    for (let py = y; py < y + rh; py += 1) {
      for (let px = x; px < x + rw; px += 1) {
        const band = Math.floor((px + py) / s) % 2 === 0;
        setPx(px, py, band ? colA : colB);
      }
    }
  }

  function drawHangingCable(x0, y0, x1, y1, sag, color, highlight) {
    const steps = Math.max(12, Math.abs(x1 - x0));
    let prevX = x0;
    let prevY = y0;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const cx = x0 + (x1 - x0) * t;
      const cy = y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * sag;
      drawLine(prevX, prevY, cx, cy, color);
      if (highlight && i % 5 === 2) {
        setPx(cx, cy - 1, highlight);
      }
      prevX = cx;
      prevY = cy;
    }
  }

  /**
   * 奥へ収束する遠近鉄板床（全セクター共通で y=66..95 に配置し機体を接地させる）
   */
  function drawPerspectiveFloor(topY, baseCol, darkCol, seamCol, accentCol, options) {
    const opts = options || {};
    fillDitherGradientY(0, topY, w, h - topY, darkCol, baseCol);
    // 床の手前境界に微かな水平継ぎ目線
    for (let y = topY; y < h; y += 1) {
      const t = (y - topY) / (h - topY);
      if (y === topY || y === topY + 3 || y === topY + 8 || y === topY + 15 || y === topY + 24) {
        fillRect(0, y, w, 1, seamCol);
        if (opts.specular && y > topY + 4) {
          fillRect(60, y + 1, w - 120, 1, opts.specular);
        }
      }
      if (t > 0.2) {
        // 遠近ライン
        const vpX = Math.floor(w / 2);
        const lanes = opts.lanes || [-190, -135, -80, -35, 35, 80, 135, 190];
        lanes.forEach((offset) => {
          const px = Math.round(vpX + offset * (0.28 + t * 0.92));
          setPx(px, y, seamCol);
        });
      }
    }
    if (accentCol) {
      fillRect(0, topY, w, 1, accentCol);
    }
  }

  function sprinkleRustAndRivets(x, y, rw, rh, rng, rustChance) {
    for (let py = y; py < y + rh; py += 1) {
      for (let px = x; px < x + rw; px += 1) {
        const r = rng();
        if (r < rustChance) {
          setPx(px, py, r < rustChance * 0.45 ? COL.rustDark : COL.rustOchre);
        }
      }
    }
  }

  return {
    data,
    setPx,
    blendPx,
    fillRect,
    fillDitherGradientY,
    fillDitherRect,
    drawLine,
    drawCircle,
    drawGlow,
    drawHazardStripe,
    drawHangingCable,
    drawPerspectiveFloor,
    sprinkleRustAndRivets
  };
}

/**
 * 1. セクター1：廃棄工場エリア
 */
function generateFactoryBg() {
  const c = createCanvas(BASE_W, BASE_H, COL.voidBlack);
  const rng = createPrng(101);

  // 奥壁（キャラが立つ中景が埋もれないよう暗色中心）
  c.fillDitherGradientY(0, 0, BASE_W, 66, COL.voidBlack, COL.deepBg);

  // 高窓（上部に細長い明かり取り、淡いシアン月光＋薄い斜め光条）
  [36, 94, 152, 210, 268].forEach((wx) => {
    c.fillRect(wx, 7, 16, 15, COL.cyanDeep);
    c.fillRect(wx + 1, 8, 14, 13, COL.cyanDark);
    c.fillRect(wx + 6, 8, 2, 13, COL.deepBg); // 格子
    c.fillRect(wx + 1, 14, 14, 1, COL.deepBg);
    c.drawGlow(wx + 8, 18, 18, COL.cyanMid, 0.35);
    for (let rayY = 22; rayY < 48; rayY += 2) {
      const shift = Math.floor((rayY - 22) * 0.4);
      c.blendPx(wx + 3 + shift, rayY, COL.cyanDark, 0.14);
      c.blendPx(wx + 11 + shift, rayY, COL.cyanDark, 0.12);
    }
  });

  // 遠景のサイロ・解体支柱シルエット
  [24, 62, 128, 186, 248, 290].forEach((px, idx) => {
    const pw = idx % 2 === 0 ? 14 : 10;
    c.fillRect(px, 18, pw, 48, COL.slateDark);
    c.fillRect(px + 1, 18, 1, 48, COL.steelDark);
    c.fillRect(px + pw - 2, 18, 1, 48, COL.voidBlack);
    c.sprinkleRustAndRivets(px, 24, pw, 40, rng, 0.08);
  });

  // 奥の横走配管と破損ダクト＆シアン蒸気
  c.fillRect(14, 46, BASE_W - 28, 3, COL.slateMid);
  c.fillRect(14, 49, BASE_W - 28, 1, COL.voidBlack);
  c.fillRect(70, 22, 54, 7, COL.steelDark);
  c.fillRect(70, 22, 54, 1, COL.steelMid);
  c.fillRect(118, 21, 8, 9, COL.rustMid); // フランジ継手
  c.fillRect(77, 29, 10, 6, COL.rustDark);
  c.fillRect(79, 35, 6, 3, COL.rustDeep);
  c.drawGlow(82, 41, 13, COL.cyanMid, 0.28);

  // 天井鉄骨ビーム＆トラス
  c.fillRect(0, 0, BASE_W, 7, COL.steelDark);
  c.fillRect(0, 7, BASE_W, 1, COL.rustMid);
  for (let x = 0; x < BASE_W; x += 24) {
    c.drawLine(x, 0, x + 12, 7, COL.steelMid);
    c.drawLine(x + 12, 7, x + 24, 0, COL.voidBlack);
    c.setPx(x + 4, 3, COL.rustOchre);
  }

  // クレーンと鎖
  c.fillRect(198, 7, 26, 5, COL.rustMid);
  c.fillDitherRect(202, 8, 18, 3, COL.rustDark, COL.hazardYellow, 0.35);
  for (let y = 12; y < 34; y += 2) {
    c.setPx(211, y, COL.steelLight);
    c.setPx(211, y + 1, COL.steelDark);
  }
  c.fillRect(209, 34, 5, 3, COL.rustOchre);

  // 垂れケーブル
  c.drawHangingCable(18, 6, 68, 9, 10, COL.steelDark, COL.cyanDark);
  c.drawHangingCable(242, 6, 308, 8, 12, COL.rustDark, COL.rustOchre);

  // 左右端の重い工業ピラー＆警告ハザード帯（手前枠）
  [0, BASE_W - 14].forEach((bx) => {
    c.fillRect(bx, 0, 14, 66, COL.steelDark);
    c.fillRect(bx + (bx === 0 ? 12 : 1), 0, 1, 66, COL.steelMid);
    c.sprinkleRustAndRivets(bx + 1, 8, 12, 54, rng, 0.14);
    c.drawHazardStripe(bx + 1, 55, 12, 7, COL.voidBlack, COL.hazardYellow, 4);
  });

  // 遠近鉄板床＋中央の錆オイルしみ＋微かなシアン反射
  c.drawPerspectiveFloor(66, COL.steelDark, COL.slateDark, COL.voidBlack, COL.rustMid, {
    specular: COL.cyanDeep
  });
  c.drawHazardStripe(18, 66, 36, 2, COL.rustDark, COL.hazardYellow, 5);
  c.drawHazardStripe(BASE_W - 54, 66, 36, 2, COL.rustDark, COL.hazardYellow, 5);
  c.fillDitherRect(108, 75, 42, 10, COL.steelDark, COL.rustDeep, 0.55);
  c.drawGlow(160, 74, 24, COL.cyanDark, 0.25);

  return c.data;
}

/**
 * 2. セクター2：汚染ネットワーク層
 */
function generateNetworkBg() {
  const c = createCanvas(BASE_W, BASE_H, COL.voidBlack);
  const rng = createPrng(202);

  c.fillDitherGradientY(0, 0, BASE_W, 66, COL.voidBlack, COL.purpleVoid);

  // 遠景に林立するサーバーラック塔
  const rackXs = [16, 42, 70, 110, 148, 178, 214, 246, 280];
  rackXs.forEach((rx, idx) => {
    const rw = idx % 3 === 0 ? 22 : 18;
    const topY = 8 + (idx % 2) * 4;
    c.fillRect(rx, topY, rw, 66 - topY, COL.slateDark);
    c.fillRect(rx, topY, 1, 66 - topY, COL.steelDark);
    c.fillRect(rx + rw - 1, topY, 1, 66 - topY, COL.voidBlack);

    // 放熱スリットと上端のみ控えめな LED 点滅
    for (let y = topY + 3; y < 63; y += 4) {
      c.fillRect(rx + 2, y, rw - 4, 1, COL.voidBlack);
      if (y < 32 && rng() < 0.65) {
        const corrupted = rng() < 0.35;
        c.setPx(rx + 3 + Math.floor(rng() * (rw - 6)), y - 1, corrupted ? COL.purpleNeon : COL.cyanBright);
        if (rng() < 0.4) {
          c.setPx(rx + 5 + Math.floor(rng() * (rw - 8)), y - 1, corrupted ? COL.purpleGlow : COL.cyanDark);
        }
      }
    }
  });

  // 上空のグリッチ走査裂け目（ノイズ帯）
  [[92, 14, 34, COL.cyanMid], [96, 15, 18, COL.purpleNeon], [196, 20, 28, COL.purpleGlow], [204, 21, 12, COL.cyanGlow]].forEach(
    ([gx, gy, gw, col]) => {
      c.fillRect(gx, gy, gw, 1, col);
    }
  );

  // 天井ケーブルラック＆垂れ下がる束線＋滴るシアンノイズ
  c.fillRect(0, 0, BASE_W, 5, COL.slateDark);
  c.fillRect(0, 5, BASE_W, 1, COL.cyanDeep);
  c.drawHangingCable(4, 5, 86, 6, 13, COL.steelMid, COL.cyanBright);
  c.drawHangingCable(64, 5, 156, 6, 16, COL.steelDark, COL.purpleGlow);
  c.drawHangingCable(166, 5, 254, 5, 14, COL.steelDark, COL.cyanMid);
  c.drawHangingCable(238, 5, 316, 6, 11, COL.steelMid, COL.purpleNeon);

  // 垂れケーブルから滴るデータの雫
  [52, 118, 208].forEach((dx, idx) => {
    const startY = 18 + idx * 2;
    c.setPx(dx, startY, COL.cyanGlow);
    c.setPx(dx, startY + 2, COL.cyanBright);
    c.setPx(dx, startY + 5, COL.cyanDark);
  });

  // 二重底フリーアクセス格子床（光ケーブル走査）
  c.drawPerspectiveFloor(66, COL.slateMid, COL.voidBlack, COL.steelDark, COL.cyanDark, {
    specular: COL.purpleDeep
  });
  // 光導管ライン
  c.drawLine(158, 66, 40, 95, COL.cyanDark);
  c.drawLine(162, 66, 280, 95, COL.cyanDark);
  c.drawLine(160, 66, 160, 95, COL.purpleMid);
  c.setPx(120, 76, COL.cyanGlow);
  c.setPx(200, 76, COL.purpleNeon);

  return c.data;
}

/**
 * 3. セクター3：暴走機甲回廊
 */
function generateCorridorBg() {
  const c = createCanvas(BASE_W, BASE_H, COL.voidBlack);
  const rng = createPrng(303);

  c.fillDitherGradientY(0, 0, BASE_W, 66, COL.voidBlack, COL.rustDeep);

  // 奥へ収束する4段バルクヘッド隔壁フレーム
  const frames = [
    { x0: 8, x1: 312, top: 2, bot: 66, wall: COL.steelDark, edge: COL.steelMid },
    { x0: 44, x1: 276, top: 8, bot: 66, wall: COL.slateMid, edge: COL.steelDark },
    { x0: 80, x1: 240, top: 14, bot: 66, wall: COL.slateDark, edge: COL.rustDark },
    { x0: 116, x1: 204, top: 20, bot: 66, wall: COL.deepBg, edge: COL.steelDark }
  ];

  frames.forEach((f, idx) => {
    const thick = 9 - idx * 2;
    // 左右の傾斜支柱
    c.fillRect(f.x0, f.top, thick, f.bot - f.top, f.wall);
    c.fillRect(f.x1 - thick, f.top, thick, f.bot - f.top, f.wall);
    c.fillRect(f.x0 + thick - 1, f.top, 1, f.bot - f.top, f.edge);
    c.fillRect(f.x1 - thick, f.top, 1, f.bot - f.top, f.edge);
    // 上部梁
    c.fillRect(f.x0, f.top, f.x1 - f.x0, 5 - Math.min(3, idx), f.wall);
    c.fillRect(f.x0, f.top + 5 - Math.min(3, idx), f.x1 - f.x0, 1, f.edge);
    // リベット・錆
    c.sprinkleRustAndRivets(f.x0, f.top + 8, thick, f.bot - f.top - 12, rng, 0.1);
    c.sprinkleRustAndRivets(f.x1 - thick, f.top + 8, thick, f.bot - f.top - 12, rng, 0.1);
  });

  // 最奥の閉鎖ハッチと非常スリット光
  c.fillRect(124, 24, 72, 42, COL.voidBlack);
  c.fillRect(156, 26, 8, 38, COL.rustDeep);
  c.fillRect(159, 34, 2, 16, COL.cyanDark);
  c.drawGlow(160, 42, 16, COL.cyanDark, 0.35);

  // 壁際ハザード帯とパイプ
  c.drawHazardStripe(18, 56, 24, 6, COL.voidBlack, COL.rustOchre, 4);
  c.drawHazardStripe(278, 56, 24, 6, COL.voidBlack, COL.rustOchre, 4);

  // 天井蛍光管と火花スパーク
  c.fillRect(92, 9, 36, 2, COL.cyanBright);
  c.drawGlow(110, 10, 14, COL.cyanMid, 0.3);
  c.fillRect(194, 9, 14, 2, COL.steelMid);
  // 火花散り
  [[204, 14], [207, 17], [202, 20], [209, 23]].forEach(([sx, sy], i) => {
    c.setPx(sx, sy, i % 2 === 0 ? COL.amberSpark : COL.cyanGlow);
  });

  // 機甲搬入レール付きの鋼鉄床
  c.drawPerspectiveFloor(66, COL.steelDark, COL.voidBlack, COL.rustDark, COL.steelMid);
  c.drawLine(144, 66, 86, 95, COL.silverDim);
  c.drawLine(145, 66, 88, 95, COL.voidBlack);
  c.drawLine(176, 66, 234, 95, COL.silverDim);
  c.drawLine(175, 66, 232, 95, COL.voidBlack);

  return c.data;
}

/**
 * 4. セクター4：中枢コア【最終防衛線】
 */
function generateCoreBg() {
  const c = createCanvas(BASE_W, BASE_H, COL.voidBlack);
  const rng = createPrng(404);

  c.fillDitherGradientY(0, 0, BASE_W, 66, COL.voidBlack, COL.cyanDeep);

  // 左右対称の中枢データピラー
  [26, 62, 248, 282].forEach((px, idx) => {
    const rw = idx === 0 || idx === 3 ? 16 : 12;
    c.fillRect(px, 4, rw, 62, COL.slateDark);
    c.fillRect(px + Math.floor(rw / 2), 6, 2, 58, COL.cyanDeep);
    c.fillRect(px + Math.floor(rw / 2), 14, 1, 22, COL.cyanMid);
    c.sprinkleRustAndRivets(px, 6, rw, 58, rng, 0.04);
  });

  // 中央遠景：巨大モノリス＋多重コアリング（アーク・ゼロ中枢を象徴）
  const cx = 160;
  const cy = 28;
  c.fillRect(cx - 18, 0, 36, 66, COL.deepBg);
  c.fillRect(cx - 17, 0, 1, 66, COL.cyanDark);
  c.fillRect(cx + 16, 0, 1, 66, COL.cyanDark);

  c.drawGlow(cx, cy, 34, COL.cyanMid, 0.6);
  c.drawCircle(cx, cy, 19, COL.cyanDark, false);
  c.drawCircle(cx, cy, 15, COL.cyanMid, false);
  c.drawCircle(cx, cy, 11, COL.cyanBright, false);
  c.drawCircle(cx, cy, 7, COL.cyanDark, true);
  c.drawCircle(cx, cy, 4, COL.cyanGlow, true);
  c.fillRect(cx - 1, cy - 2, 2, 4, COL.whiteGlow);

  // 上部データ導管アーチ
  c.drawHangingCable(0, 6, cx - 18, 24, 6, COL.steelMid, COL.cyanMid);
  c.drawHangingCable(cx + 18, 24, BASE_W - 1, 6, 6, COL.steelMid, COL.cyanMid);
  c.drawHangingCable(0, 12, cx - 18, 30, 8, COL.steelDark, COL.cyanDark);
  c.drawHangingCable(cx + 18, 30, BASE_W - 1, 12, 8, COL.steelDark, COL.cyanDark);
  c.fillRect(0, 0, BASE_W, 4, COL.steelDark);
  c.fillRect(0, 4, BASE_W, 1, COL.cyanMid);

  // 鏡面データ床＋コアからの反射光と導管ライン
  c.drawPerspectiveFloor(66, COL.slateMid, COL.voidBlack, COL.cyanDeep, COL.cyanBright, {
    specular: COL.cyanDark
  });
  c.drawGlow(cx, 72, 32, COL.cyanBright, 0.42);
  c.fillRect(cx - 3, 66, 6, 30, COL.cyanDeep);
  c.fillRect(cx - 1, 67, 2, 28, COL.cyanMid);

  // 左右ユニット接地パッド輪郭
  [54, 240].forEach((px) => {
    c.fillRect(px, 76, 26, 2, COL.cyanDark);
    c.fillRect(px + 2, 75, 22, 1, COL.steelMid);
  });

  return c.data;
}

/**
 * 5. セクター5〜：深層エンドレス領域（空間亀裂と崩落格子）
 */
function generateEndlessBg() {
  const c = createCanvas(BASE_W, BASE_H, COL.purpleVoid);
  const rng = createPrng(505);

  c.fillDitherGradientY(0, 0, BASE_W, 66, COL.voidBlack, COL.purpleDeep);

  // 遠景の崩落モノリス（ギザギザな破断面）と斜め傾き鉄骨
  c.fillRect(28, 16, 18, 50, COL.slateDark);
  c.fillRect(28, 11, 7, 5, COL.slateDark);
  c.fillRect(39, 13, 7, 3, COL.slateDark);
  c.fillRect(272, 20, 20, 46, COL.slateDark);
  c.fillRect(272, 15, 9, 5, COL.slateDark);
  c.fillRect(284, 17, 8, 3, COL.slateDark);
  c.drawLine(46, 24, 88, 66, COL.steelDark);
  c.drawLine(272, 22, 232, 66, COL.steelDark);
  c.sprinkleRustAndRivets(28, 16, 18, 48, rng, 0.12);
  c.sprinkleRustAndRivets(272, 20, 20, 44, rng, 0.12);

  // 上空の空間亀裂（ギザギザなシアン＆パープル亀裂）
  let rx = 98;
  let ry = 18;
  for (let i = 0; i < 42; i += 1) {
    const nx = rx + 3;
    const ny = ry + (rng() < 0.5 ? -1 : 1) + (i > 20 ? 0.3 : -0.2);
    c.drawLine(rx, ry, nx, ny, i % 3 === 0 ? COL.cyanGlow : COL.purpleNeon);
    if (i % 4 === 0) {
      c.drawGlow(Math.round(nx), Math.round(ny), 8, COL.purpleGlow, 0.35);
    }
    rx = nx;
    ry = ny;
  }

  // 宙に浮遊する崩壊ピクセル片（上空＆遠景）
  for (let i = 0; i < 36; i += 1) {
    const fx = Math.floor(rng() * BASE_W);
    const fy = 4 + Math.floor(rng() * 34);
    const size = rng() < 0.25 ? 2 : 1;
    const col = rng() < 0.4 ? COL.purpleNeon : (rng() < 0.7 ? COL.cyanBright : COL.rustOchre);
    c.fillRect(fx, fy, size, size, col);
  }

  // 虚空の遠近グリッド床（ところどころ欠落したデジタル廃墟）
  c.drawPerspectiveFloor(66, COL.purpleDeep, COL.voidBlack, COL.purpleMid, COL.purpleGlow, {
    specular: COL.cyanDeep
  });
  for (let x = 20; x < BASE_W; x += 24) {
    if (rng() < 0.7) {
      c.drawLine(160, 66, x, 95, COL.cyanDark);
    }
  }
  // ギザギザの崩壊エッジを持つ虚空亀裂穴
  c.fillRect(142, 74, 18, 6, COL.voidBlack);
  c.fillRect(146, 72, 11, 10, COL.voidBlack);
  c.fillRect(139, 76, 24, 3, COL.voidBlack);
  c.setPx(140, 75, COL.purpleNeon);
  c.setPx(159, 73, COL.cyanBright);
  c.setPx(155, 82, COL.purpleGlow);

  return c.data;
}

/**
 * 320x96 RGB バッファを SCALE 倍拡大して PNG ファイルへ書き出す
 */
function saveScaledBackground(fileName, rgbBuf) {
  const outW = BASE_W * SCALE;
  const outH = BASE_H * SCALE;
  const scaled = Buffer.alloc(outW * outH * 3);

  for (let sy = 0; sy < BASE_H; sy += 1) {
    for (let sx = 0; sx < BASE_W; sx += 1) {
      const sIdx = (sy * BASE_W + sx) * 3;
      const r = rgbBuf[sIdx];
      const g = rgbBuf[sIdx + 1];
      const b = rgbBuf[sIdx + 2];
      for (let dy = 0; dy < SCALE; dy += 1) {
        const py = sy * SCALE + dy;
        for (let dx = 0; dx < SCALE; dx += 1) {
          const px = sx * SCALE + dx;
          const dIdx = (py * outW + px) * 3;
          scaled[dIdx] = r;
          scaled[dIdx + 1] = g;
          scaled[dIdx + 2] = b;
        }
      }
    }
  }

  const outDir = path.join(protoRoot, 'visual', 'backgrounds');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, fileName);
  fs.writeFileSync(outPath, encodePngRgb(outW, outH, scaled));
  return outPath;
}

function main() {
  const specs = [
    ['sector1_factory.png', generateFactoryBg],
    ['sector2_network.png', generateNetworkBg],
    ['sector3_corridor.png', generateCorridorBg],
    ['sector4_core.png', generateCoreBg],
    ['sector5_endless.png', generateEndlessBg]
  ];

  specs.forEach(([fileName, gen]) => {
    const outPath = saveScaledBackground(fileName, gen());
    console.log(`Generated background: ${outPath}`);
  });
}

main();
