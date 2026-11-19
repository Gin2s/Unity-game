import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const protoRoot = path.resolve(__dirname, '..');

// 参考画像 (visual/2.png, visual/64da8278c3f95ef1.png) から抽出した16色パレット
const PALETTE = {
  '.': [0x00, 0x00, 0x00], // 純黒背景
  'w': [0xff, 0xff, 0xff], // 白ハイライト
  'h': [0xd7, 0xd5, 0xdb], // 明シルバー
  'l': [0xa8, 0xa8, 0xa8], // 淡メタル
  'm': [0x8e, 0x90, 0x97], // 標準ガンメタル
  's': [0x5f, 0x5d, 0x63], // 暗メタル
  'd': [0x27, 0x2b, 0x32], // 関節チャコール
  'k': [0x12, 0x12, 0x12], // 暗影
  'c': [0x8c, 0xff, 0xff], // 発光シアン
  't': [0x41, 0x94, 0x94], // 中シアン
  'y': [0xa6, 0xa6, 0x74], // 明黄土・腐食
  'o': [0x9d, 0x90, 0x47], // 黄土錆
  'u': [0x79, 0x72, 0x3f], // オリーブ錆
  'b': [0x7b, 0x63, 0x43], // 茶錆
  'r': [0x70, 0x45, 0x1a], // 赤茶錆
  'e': [0x38, 0x25, 0x16]  // 暗焦げ茶
};

const SPRITE_SIZE = 32;
const SCALE = 8; // 32x32 -> 256x256 PNG

// 敵12種それぞれの 32x32 ドット絵定義（すべて左向き＝プレイヤー側を向く）
const SPRITES = {
  // 1. 旧式暴走ドローン：錆びた回転鋸刃リング＋シアン単眼＋垂れケーブル
  rust_drone: [
    '................................',
    '............rr....rr............',
    '..........rrom....morr..........',
    '........rrmlhm....mhlmrr........',
    '.......rslhhms....smhhlsu.......',
    '......rmmmdskd....dksdmmmr......',
    '.....rlhmd.dddddddddd.dmhlr.....',
    '....rmhm..ddsssssssmmd..mhmr....',
    '...rmmd..dsmmmmmmmmmhmd..dmmr...',
    '...slm..dsmmdkddddkdmhmd..mls...',
    '..rhm..dsmkddddddddddkmmd..mhr..',
    '..slm..dsmkddttttttddkmmd..mls..',
    '.rmmd..smkddtccccccwtdkms..dmmr.',
    '..dmd..smkddtccccccctdkms..dmd..',
    '..dmd..smkddttcccccttdkms..dmd..',
    '..slm..dsmkddttttttddkmmd..mls..',
    '..rhm..dsmkddddddddddkmmd..mhr..',
    '...slm..dsmmdouuuoddmhmd..mls...',
    '...rmmd..dsmmouyuooommd..dmmr...',
    '....rmhm..ddsouuuosddd..mhmr....',
    '.....rlhmd..dddddddd..dmhlr.....',
    '......rmmmd..d.dd.d..dmmmr......',
    '.......rslhm.s.ds.u.mhlsu.......',
    '........rrml.d.sd.r.lmrr........',
    '..........rr.s.ud.e.rr..........',
    '.............d.re.d.............',
    '.............s..d.s.............',
    '.............u..r.d.............',
    '.............e....u.............',
    '..................e.............',
    '................................',
    '................................'
  ],

  // 2. ノイズ・ジャマー：菱形衛星＋歪みアンテナ＋滴るシアンノイズ
  jammer_bit: [
    '................................',
    '..........t.....................',
    '..........c..........m..........',
    '..........c.........ms..........',
    '..........m........msd..........',
    '.........msd......dsd...........',
    '.........msd.....dsd............',
    '........dsmm....dsd.............',
    '.......dsmhlm..dsm..............',
    '......dsmmhhmmssmm..............',
    '.....dsmmdkddddddms.............',
    '....dsmmkdtcccccctms............',
    '...dsmmkdtcwwccccctmd...........',
    '..dsmmkddtccccccccctmd..........',
    '..smmdkdddtctttctctdkmd.........',
    '...dsmmdkdddddddddmmmdms........',
    '....dsmmmouyuoouummmdmhm........',
    '.....dsmmouuuoorrmmdmsmd........',
    '......dsmmrrrrreed..dsd.........',
    '.......dsmm..dd....dsd..........',
    '..c.....dsm..t....dsd...........',
    '..t......ds..c..................',
    '..........d..t.....c............',
    '..c..........c.....t............',
    '..t..........t..................',
    '.............c.....t............',
    '..t..........t..................',
    '................................',
    '.............t..................',
    '................................',
    '................................',
    '................................'
  ],

  // 3. 廃棄防衛タレット：重装甲砲塔＋左向き太砲身＋錆砲口＋シアン照準スリット
  scrap_turret: [
    '................................',
    '................................',
    '................dddddddd........',
    '..............ddmmllllhmmd......',
    '.............dsmhhhhhhhhmsd.....',
    '............dsmmmmmmmmmmmmsd....',
    '....rrro...dsmmddddddddddmsd....',
    '...ryoommmdsmmdcccccccttddmsd...',
    '..reoommmmmmmmmccwwwwccttddms...',
    '..ruommmmmmmmmmmdddddddddmmmsd..',
    '..reoommmmmmmmsssmmmmmmmmmmmms..',
    '...rrro...dsmmssssssouyyuoomms..',
    '...........dsmssssssouuuooommd..',
    '............dsmmssssrrrreemmd...',
    '............dsmmmmmmmmmmmmmd....',
    '...........dsssssssssssssssd....',
    '..........ddmmmmmmmmmmmmmmmdd...',
    '.........dsmhlmmmmmmmmmmmmhmsd..',
    '........dsmmdsssssssssssssdmmsd.',
    '.......dsmmd..dddddddddd...dmmsd',
    '......dsmmd...dmmo..ommd....dmms',
    '.....dsmmd....dmro..ormd.....dmm',
    '....dsmmd.....drre..errd......dm',
    '...dsmmd......dddd..dddd.......d',
    '..dsmmd.......ssss..ssss........',
    '..ssss........rrrr..rrrr........',
    '..rrrr..........................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................'
  ],

  // 4. 欠陥スナイパー：2.png寄りの細身人型＋左向き長距離シアンレールライフル
  glitch_sniper: [
    '................................',
    '..............dddmmm............',
    '.............dsmhhhm............',
    '.............dcccctm............',
    '.............dmmmmmm............',
    '..............ddmmmd............',
    '.............ddsmmmsd...........',
    '............dsmmmmmsd...........',
    '........c..ddsmmmdmsd...........',
    '..t....dwhddsmmmmmdmd...........',
    '.ccddddddddmmmmmmmmsd...........',
    'twhllmmmmmmmmmmmmmmmd...........',
    '.ccdddddddddmmdsmmmd............',
    '....rro.....dmdsmmmd............',
    '.............dduuud.............',
    '.............ddorrd.............',
    '.............dmmmmd.............',
    '.............dsmmmsd............',
    '.............dmm.mmd............',
    '.............dmm.mmd............',
    '.............dmm.mmd............',
    '.............dsm.msd............',
    '.............ddd.ddd............',
    '.............dmm.mmd............',
    '.............dmm.mmd............',
    '............dsmm.mmsd...........',
    '............dmm..mmd............',
    '............dmm..mmd............',
    '...........dsmm..mmsd...........',
    '..........dsmmm..mmmsd..........',
    '..........ddddd..ddddd..........',
    '................................'
  ],

  // 5. 暴走ボマー：蟹脚＋樽型錆ボディ＋前面の発光シアン不安定コア
  logic_bomber: [
    '................................',
    '............dddddddd............',
    '..........ddmmyyyoommdd.........',
    '........ddmmyyoooouummmdd.......',
    '.......dsmmmoooorrrmmmmmsd......',
    '......dsmmmoorrreeermmmmmsd.....',
    '.....dsmmdkdddddddkdmmmmmsd.....',
    '....dsmmkdtccccccctdkmmmmmsd....',
    '...dsmmkdtccwwwwccctdkmmmmsd....',
    '...smmkdtccwwccccwctdkmmmmsd....',
    '..dsmkddtcccwwwwccctdkmmmmsd....',
    '..smmkddtccccccccccctdkmmmsd....',
    '..smmkddttcccccccccctdkmmmsd....',
    '..dsmkdddttttcccccctdkmmmmsd....',
    '...smmkddddtttttttdkmmmmmsd.....',
    '...dsmmddddddddddddmmmmmsd......',
    '....dsmmmmoouuoorrrmmmmsd.......',
    '.....dsmmmoorrreeeemmmsd........',
    '......dddddddddddddddd..........',
    '......dsmm..dsmm..mmsd..........',
    '.....dsmmd..dsmm..mmsd..........',
    '....dsmmd...dsmm...mmsd.........',
    '...dsmmd....dsmm....mmsd........',
    '...smmd.....smmd.....mmd........',
    '..dsmm......smm......mmsd.......',
    '..drr.......drr.......rrd.......',
    '..ee........ee........ee........',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................'
  ],

  // 6. 保守スパイダー：64da8278c3f95ef1.png オマージュ（アーチ甲殻・滴るシアン・錆ドリル・多脚）
  mend_spider: [
    '................................',
    '.....ddddouuuddddmhhs...........',
    '....cttmrrroddmmmssdd...........',
    '....c..ee.......ddsmmd..........',
    '....c.............dsmmd.........',
    '....t............ddsmmmd........',
    '....c...........ddmhhhmsd.......',
    '................dmmswmmmsd......',
    '....c..........dsmccccccmd......',
    '....t.........dsmmttttcccmd.....',
    '.............dsmmmmmmmtttmd.....',
    '........dd..dsmmmmmmmmmmmmsd....',
    '.......cwhddsmmmhmmmwmmmmmmd....',
    '.......cttdsmmmmmlmmmmmmmmsd....',
    '........ctsmmmrreedmmmmmmmsd....',
    '..yoooooommmmddddddddddddmsd....',
    '.yyoooommmmmms..dmm.dmm.dmsd....',
    'yoooommmmuuud...dmm.dmm.dmsd....',
    'yoooorrruudd....dwh.dmm.dmm.d...',
    '.rrooorreed....dsmm.dsm.dsm.md..',
    '..rrrrreee.....dmm..dmm.dmm.sd..',
    '...erree.......dmm..dmm.dmm.md..',
    '....ee.........dwh..dmm.dmm.d...',
    '..............dsmm..dsm.dsm.....',
    '..............dmm...dmm.dmm.....',
    '.............dmm....dmm..mmd....',
    '.............dd.....dm...dd.....',
    '....................d...........',
    '................................',
    '................................',
    '................................',
    '................................'
  ],

  // 7. ウイルス・ハウンド：左向き四足機械猟犬・シアン牙と眼・錆びた背骨装甲
  virus_hound: [
    '................................',
    '................................',
    '......ddd.......................',
    '.....dmmmd......................',
    '....dsmmmmd.....................',
    '...dsmccctm.....................',
    '..dsmmmmmmmdddddddd.............',
    '.dsmmmmmmmmmmmuuuoomdd....dd....',
    '.smmmddddmmmmuuuuooommd..dmr....',
    '..dmm.wcctmmmooooorrmmsddmr.....',
    '...dd.c..dsmmrrrrreemmsdmd......',
    '.........dsmmmmmmmmmmmsd........',
    '........dsmmmddddddmmmmsd.......',
    '........dsmmd......dsmmsd.......',
    '.......dsmmd........dmmmd.......',
    '.......dsmm..........dmmsd......',
    '......dsmm...........dsmmd......',
    '......dmm.............dmmd......',
    '.....dsmm.............dsmm......',
    '.....dmm...............dmm......',
    '....dsmm...............dsmm.....',
    '....drr.................drr.....',
    '...dee..................dee.....',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................'
  ],

  // 8. 過負荷コア：ひび割れた炉心球体＋軌道リング＋左へ漏れるシアン放電
  overload_core: [
    '................................',
    '.............dddddd.............',
    '...........ddmmmmmmdd...........',
    '.........ddmmhccccchmdd.........',
    '........dsmmccwwwwccmsd.........',
    '.......dsmmcwwtddtwwcmsd........',
    '......dsmmcwtdmmmmtdwcmsd.......',
    '.....dsmmcctdmllllmdtcmsd...rr..',
    '..c..smmcctdmlmmmmmdtcmsd..ryo..',
    '..t.dsmcccdmmmkddkmmccmsd.rro...',
    'cwwcdsmcccmmmddddddcccmmdrro....',
    '..c.dsmmcctmmccccccctcmmdro.....',
    '....dsmmcctdmccwwcctdmmsd.......',
    '.....dsmmcctdmccccmdtcmsd.......',
    '..t...dsmmcctdmmmmtdcmsd........',
    'cwt....dsmmcctddddtcmsd.........',
    '..c.....dsmmccctttcmsd..........',
    '.........ddmmccccccmdd..........',
    '.......ro..ddmmmmmmdd...........',
    '......rro....dddddd.............',
    '.....rro........................',
    '....ryo.........................',
    '....rr..........................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................'
  ],

  // 9. 重機動ハンター：広肩重人型＋左に構えた錆びた大型パイル/ブレード
  hunter_mech: [
    '................................',
    '..............ddmmmd............',
    '.............dsmhhhm............',
    '.............dmmcccm............',
    '..........ddddmmmmmmdddd........',
    '........ddmmhhhmmmmhhhmmdd......',
    '.......dsmmmmmmmmmmmmmmmmsd.....',
    '......dsmmmmsddddddddsmmmmsd....',
    '.....dsmmmd.dsmmmmmmsd.dmmsd....',
    '....dsmmmd..dsmllllmsd..dmmsd...',
    '...dsmmmd...dsmmooomsd...dmmsd..',
    '..ryyoomd...dsmmorrmsd...dmmsd..',
    '.ryyyoomd....dsmmrmsd....dmmsd..',
    'ryyoooommddddsmmmmmsd....dmmsd..',
    'ryooorreeeeeeeeeeesd.....dssd...',
    '.rrreee......dsmmmsd............',
    '.............dsm.msd............',
    '............dsmm.mmsd...........',
    '............dsmm.mmsd...........',
    '............dmm..mmd............',
    '............dmm..mmd............',
    '...........dsmm..mmsd...........',
    '...........dsmm..mmsd...........',
    '...........dmm....mmd...........',
    '..........dsmm....mmsd..........',
    '..........dmm.....mmd...........',
    '.........dsmm.....mmsd..........',
    '........dsmmm.....mmmsd.........',
    '........ddddd.....ddddd.........',
    '................................',
    '................................',
    '................................'
  ],

  // 10. ミラージュ機体：水平グリッチ走査線状にズレた浮遊霊型アンドロイド＋シアン双スリット
  mirage_phantom: [
    '................................',
    '............ddmmh...............',
    '..........dsmhhhmd..............',
    '..........dmccctm...............',
    '...........dmccctm..............',
    '..........dmmmmmm...............',
    '...........dddddd...............',
    '.........ddsmmmmsd..............',
    '........dsmmmmmmmsdd............',
    '.......dsmmdmmmmmmsd............',
    '......dsmmd.dsmmmmsd............',
    '.......dsmm..dsmmsd..d..........',
    '.....dsmmm...dsmmsd.............',
    '......dsmm...dsmmd..............',
    '.......dsm...dsmmd..............',
    '.....dsmm....dsmmsd.............',
    '......dsm....duuud..............',
    '.......ds....dorrd..............',
    '......dsm...dsmmsd..............',
    '.......ds..dsmmmsd..............',
    '.....c.d...dsmmsd..c............',
    '.....t....dsmmsd...t............',
    '..........dsmmd.................',
    '.........dsmmd..................',
    '..........dsm....d..............',
    '........c..ds.....t.............',
    '........t.......................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................'
  ],

  // 11. 中枢護衛センチネル：左前面に巨大タワーシールド＋シアン防壁ライン＋槍
  aegis_sentinel: [
    '.........................d......',
    '........................dm......',
    '...........ddmmmmd.....dmd......',
    '..dddddd..dsmhhhmd....dmd.......',
    '.dmmllmmddsmmcccmd...dmd........',
    '.dmmccmmddsmmmmmmd..dmd.........',
    '.dmmccmmddddmmmmmsddmd..........',
    '.dmmttmmddsmmmmmmmsmd...........',
    '.dmhllhmddsmmmmmmmmd............',
    '.dmhmmhmddsmmmddddmd............',
    '.dmmccmmddsmmd...dmmd...........',
    '.dmmccmmddsmmd...dmmd...........',
    '.dmmttmmddsmmd...dmmd...........',
    '.dmmttmmddsmmd...dmmd...........',
    '.dmooommddsmmddddmmd............',
    '.dmouummddsmmmmmmmd.............',
    '.dmmrrmmddsmmmmsmd..............',
    '.dmmccmmddsmm.msd...............',
    '.dmmccmmddsmm.msd...............',
    '.dmmttmmddmm..mmd...............',
    '.dmmllmmddmm..mmd...............',
    '.dmmllmmddsm..msd...............',
    '.dssssssddsm..msd...............',
    '..dddddd..dmm.mmd...............',
    '..........dmm.mmd...............',
    '.........dsmm.mmsd..............',
    '.........dsmm.mmsd..............',
    '........dsmmm.mmmsd.............',
    '........ddddd.ddddd.............',
    '................................',
    '................................',
    '................................'
  ],

  // 12. 【BOSS】アーク・ゼロ：王冠型中枢モノリス＋左右錆翼パイロン＋多層シアン中枢眼
  ark_zero: [
    '.............dd..dd.............',
    '..........ddmhmddmhmd...........',
    '....rr...dsmmmhmmmmmmsd...rr....',
    '...ryo..dsmmmddddddmmmsd..oyr...',
    '..ryoo.dsmmmdccccccdmmsd..ooyr..',
    '.ryoomdsmmmdccwwwwccdmmsd.mooyr.',
    '.rooomdsmmdccwttttwccdmmsdmooor.',
    '.rroomdsmmdcwtddddtwcdmmsdmoorr.',
    '.eeomdsmmmmcwtdccdtcwmmmmsdmoee.',
    '..eomdsmmmmcwtdwwdtcwmmmmsdmoe..',
    '...emdsmmmmcwtdccdtcwmmmmsdme...',
    '....ddsmmmmcwtddddtwcmmmmsdd....',
    '.....dsmmmdcwwttttwwcdmmsd......',
    '.....dsmmmdccwwwwwwccdmmsd......',
    '......dsmmmdccccccccdmmsd.......',
    '......dsmmmddddddddddmmsd.......',
    '.....dsmmmmmouuyyyuoommmsd......',
    '....dsmmmmoouuurrruooommmsd.....',
    '...dsmmmoorrreeeeerrroommmsd....',
    '..dsmmd..ddddddddddddd..dmmsd...',
    '..dmmd...dsmmdddddmmsd...dmmd...',
    '.dsmmd...dsmm.ddd.mmsd...dmmsd..',
    '.dmmd....dmm..ddd..mmd....dmmd..',
    '..dd....dsmm..ccc..mmsd....dd...',
    '........dmm...ttt...mmd.........',
    '.......dsmm...ccc...mmsd........',
    '.......dmm..........mmd.........',
    '......dsmm..........mmsd........',
    '......ddd............ddd........',
    '................................',
    '................................',
    '................................'
  ]
};

// CRC32 計算テーブル（PNG チャンク署名用）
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
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * RGB バッファ (width * height * 3) を PNG バイト列にエンコードする
 */
function encodePngRgb(width, height, rgbBuffer) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // フィルタなし (0x00)
    rgbBuffer.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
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

/**
 * 32x32 グリッドの厳密検証
 */
function validateGrid(name, rows) {
  if (!Array.isArray(rows) || rows.length !== SPRITE_SIZE) {
    throw new Error(`Sprite ${name} must have exactly ${SPRITE_SIZE} rows (got ${rows?.length})`);
  }
  rows.forEach((row, y) => {
    if (typeof row !== 'string' || row.length !== SPRITE_SIZE) {
      throw new Error(`Sprite ${name} row ${y} must be length ${SPRITE_SIZE} (got ${row?.length})`);
    }
    for (let x = 0; x < row.length; x += 1) {
      const ch = row[x];
      if (!PALETTE[ch]) {
        throw new Error(`Sprite ${name} has unknown palette key "${ch}" at (${x}, ${y})`);
      }
    }
  });
}

/**
 * 32x32 グリッドを SCALE 倍のニアレストネイバー RGB バッファへ展開する
 */
function rasterizeGrid(rows) {
  const outSize = SPRITE_SIZE * SCALE;
  const rgb = Buffer.alloc(outSize * outSize * 3);

  for (let sy = 0; sy < SPRITE_SIZE; sy += 1) {
    const row = rows[sy];
    for (let sx = 0; sx < SPRITE_SIZE; sx += 1) {
      const [r, g, b] = PALETTE[row[sx]];
      for (let dy = 0; dy < SCALE; dy += 1) {
        const py = sy * SCALE + dy;
        for (let dx = 0; dx < SCALE; dx += 1) {
          const px = sx * SCALE + dx;
          const idx = (py * outSize + px) * 3;
          rgb[idx] = r;
          rgb[idx + 1] = g;
          rgb[idx + 2] = b;
        }
      }
    }
  }
  return rgb;
}

/**
 * 4x3 コンタクトシート PNG を生成する（目視確認用）
 */
function buildContactSheet(spriteEntries) {
  const cols = 4;
  const rowsCount = 3;
  const cell = SPRITE_SIZE * SCALE;
  const gap = 4;
  const width = cols * cell + (cols - 1) * gap;
  const height = rowsCount * cell + (rowsCount - 1) * gap;
  const sheet = Buffer.alloc(width * height * 3);

  // 区切り線が分かるように全体をチャコールで塗りつぶす
  for (let i = 0; i < width * height; i += 1) {
    sheet[i * 3] = 0x27;
    sheet[i * 3 + 1] = 0x2b;
    sheet[i * 3 + 2] = 0x32;
  }

  spriteEntries.forEach(({ rgb }, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const ox = col * (cell + gap);
    const oy = row * (cell + gap);
    for (let y = 0; y < cell; y += 1) {
      const srcStart = y * cell * 3;
      const dstStart = ((oy + y) * width + ox) * 3;
      rgb.copy(sheet, dstStart, srcStart, srcStart + cell * 3);
    }
  });

  return encodePngRgb(width, height, sheet);
}

function main() {
  const outDir = path.join(protoRoot, 'visual', 'enemies');
  fs.mkdirSync(outDir, { recursive: true });

  const sheetArgIdx = process.argv.indexOf('--sheet');
  const sheetOutPath = sheetArgIdx !== -1 ? process.argv[sheetArgIdx + 1] : null;

  const entries = [];
  for (const [id, grid] of Object.entries(SPRITES)) {
    validateGrid(id, grid);
    const rgb = rasterizeGrid(grid);
    const png = encodePngRgb(SPRITE_SIZE * SCALE, SPRITE_SIZE * SCALE, rgb);
    const outPath = path.join(outDir, `${id}.png`);
    fs.writeFileSync(outPath, png);
    entries.push({ id, rgb });
  }

  if (sheetOutPath) {
    fs.mkdirSync(path.dirname(sheetOutPath), { recursive: true });
    fs.writeFileSync(sheetOutPath, buildContactSheet(entries));
  }

  console.log(`Generated ${entries.length} enemy sprites in ${outDir}`);
}

main();
