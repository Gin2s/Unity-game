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

// 敵23種それぞれの 32x32 ドット絵定義（すべて左向き＝プレイヤー側を向く）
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
  ],

  // 13. 【BOSS】スクラップ・タイタン：大型解体クロー＋シアン炉心を持つ重装甲工場ボス
  scrap_titan: [
    '.......................ddd......',
    '......................dmmmd.....',
    '........dddd.........dshhhsd....',
    '.......dmmmmd..ddddd..dmmmd.....',
    '......dsmhhmsddmmmmmsd.drr......',
    '.....dsmmmmmmmmmddddmsd.ro......',
    '....dsmmmmdsmmmmmdcccdmsd.d.....',
    '...doyyyod.dsmmmdcccccdmsd......',
    '..doyyyood.dsmmdccwwtccmsd......',
    '.doyyooood.dsmmdccwwtccmsd......',
    'doyyo..ddd.dsmmmdcccccdmsd......',
    'dyyo.......dsmmmmdddddmmsd......',
    'dyyb..dd...dsmmoouuyyoommd......',
    'doyb.dyyd..dsmmoouurruoomd......',
    '.dob.doyyd.dsmmoorreeeroomd.....',
    '..dd..doyd..dsmmddddddddmsd.....',
    '......dyod..dsmmdccccccdmsd.....',
    '.......dd...dsmmdttttttdmsd.....',
    '............dsmmddddddddmsd.....',
    '...........dmmmsd......dmmsd....',
    '..........dsmmmd........dmmsd...',
    '.........dsmmmd..........dmmd...',
    '........dsmmmd............dmmsd.',
    '........dmmmd..............dmmd.',
    '.......dsmmsd..............dsmmd',
    '......dmmmmd...............dmmmd',
    '.....dsmmmmd...............dsmmd',
    '....dmmmmmmd...............dmmmd',
    '....dddddddd...............ddddd',
    '................................',
    '................................',
    '................................'
  ],

  // 14. 【BOSS】ワーム・マザー：垂れコード触手と腐食コア・5本脚を持つネットワーク層ボス
  worm_mother: [
    '................................',
    '....dddddddd....................',
    '...dmmoyyooooddd................',
    '..dctd.dsmmmmhhsdd..............',
    '..dc.d...dsmmmmmmhsd............',
    '..dt......dsmmmttccmsd..........',
    '..dc.......dsmmtccwccmsd........',
    '..dt........dmmdccwwtcmd........',
    '..dc........dsmmdttccmsd........',
    '..d........dsmmmdddddmmsd.......',
    '..........dsmmmhhmmmmmmmsd......',
    '....dddd..dsmmmdccccccdmmsd.....',
    '...dtcccd.dsmmmdccwwccdmmsd.....',
    '..doyyooodsmmmdmddddddmmmsd.....',
    '.doyyyyyyoommmdoouuyyoommmsd....',
    'doyyyyyyyoooommdoorrruommmmsd...',
    'dyyyyooooobbdddddddddddmmmmsd...',
    'duyoobbbbeed.dsmmd.dsmmd.dmsd...',
    '.deebbeeeed..dmmd...dmmd..dmd...',
    '..dddddddd..dsmmd...dsmmd.dmsd..',
    '....ddddd...dmmd..dddmmd..dmmmd.',
    '...........dsmmd.dsmmmd...dmmmd.',
    '...........dmmd..dmmd......dmmd.',
    '..........dsmmd..dsmmd.....dmsd.',
    '..........dmmd....dmmd......dmd.',
    '.........dsmmd....dsmmd.....dmd.',
    '.........dddd......dddd.....ddd.',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................'
  ],

  // 15. 【BOSS】ヴァルキリー・フレーム：シアン翼ブレード＋ランス装備の高機動人型ボス
  valkyrie_frame: [
    '.............ddd................',
    '............dhhhd.........cc....',
    '...........dsmmmmsd......ctt....',
    '..........dsmccwwmsd....cctd....',
    '..........dsmccctmsd...cctd...cc',
    '...........dsmmmmsd...cctd...ctt',
    '............ddmdd....cctd...cctd',
    '..........dddsmmddd.cctd...cctd.',
    '.........dsmmmhhmmmsctd...cctd..',
    '........dsmmmddddddmsd...cctd...',
    '.......dsmmd.dsmmmmsd...dttd....',
    '......dsmmd..dsmccmsd..ddsd.....',
    'ccctddmmmd...dsmccmsd.dsmmd.....',
    'wwwctsmmmd...dsmmmsd..dmmd......',
    'ccctddmmddddddddmmsd............',
    '......dmmdd..douyood............',
    '.......dd....douruod............',
    '.............dsmmmmsd...........',
    '............dsmmd.dmmsd.........',
    '...........dsmmd...dmmsd........',
    '...........dmmd.....dmmd........',
    '..........dsmmd.....dmmsd.......',
    '..........dmmd.......dmmd.......',
    '.........dsmmd.......dmmsd......',
    '.........dmmd.........dmmd......',
    '........dsmmd.........dmmsd.....',
    '........dmmmmd........dmmmmd....',
    '.......dddddd..........dddddd...',
    '................................',
    '................................',
    '................................',
    '................................'
  ],

  // 16. 暴走溶接ボット：無限軌道・溶断トーチ腕（左向き）・背部錆タンク
  welder_bot: [
    '................................',
    '............dddddd..............',
    '..........ddmhhhhmdd............',
    '.........dsmmmhhmmmsd...........',
    '........dsmmkddddddmsd..........',
    '........dsmkdtcccctkmsd.........',
    '........dsmkdcwwwwckmsd.........',
    '.........dsmkdttttdkmsd..dd.....',
    '.........ddsmmddddmmsdd.rooy....',
    '.........dsmmmhhhhmmsd..rroy....',
    '......dddsmmmmmmmmmmsd..rroy....',
    '..ttcdwmmmmmmmmmmmmmsdd.rroy....',
    'cwwcddddsmmmmsddddmmsdd.erod....',
    '..tc....dsmmmsd..dmmssd..dd.....',
    '........dsmmmmoouoommsd.........',
    '........dsmmmooyuooomsd.........',
    '........dsmmorrreeemsd..........',
    '.........ddddddddddddd..........',
    '........ddsmmmmmmmmmsdd.........',
    '.......dsmmdkdddddkdmmsd........',
    '.......dmmd.dsmhmsd.dmmd........',
    '.......dmm..dmllmd..dmmd........',
    '.......dmm..dmmmd...dmmd........',
    '.......dsmd.dsmmd..dmsd.........',
    '......ddmmddddmmddddmmdd........',
    '.....dsmmmmmmmmmmmmmmmmsd.......',
    '.....dsmkdkdkdkdkdkdkkmsd.......',
    '.....drrrrrrrrrrrrrrrrrrd.......',
    '......eeeeeeeeeeeeeeeeee........',
    '................................',
    '................................',
    '................................'
  ],

  // 17. 帯域寄生ユニット：浮遊パラボラ笠・単眼シアンレンズ・垂下コード触手
  signal_leech: [
    '...............c................',
    '...............t................',
    '.............dddddd.............',
    '..........dddmhhhmmdd...........',
    '........ddmhhmllmmhhmdd.........',
    '.......dsmmmmmmmmmmmmmsd........',
    '......dsmmkdddddddddkmmsd.......',
    '.....dsmkdtccccccccctdkmsd......',
    '....dsmkdtccwwwwwwccctdkmsd.....',
    '....smkdtcccwccccwcccctdkms.....',
    '...dsmkdttcccccccccccctdkmsd....',
    '...smmddttttccccccccctddmmms....',
    '...dsmmmddddtttttttttdddmsd.....',
    '....dsmmmouuooooooouuommsd......',
    '.....dsmmorreeeeerrooomsd.......',
    '......dddd.dd.dd.dd.dddd........',
    '.......dm..ds.dm.ds..md.........',
    '......dmd..tc.dm.ct..dmd........',
    '......dc...c..dt..t...cd........',
    '......t....t..dc..c....t........',
    '.....c.....d..dt..d.....c.......',
    '.....t....dm..c...md............',
    '..........t...t...c.............',
    '....c.....c.......t.....t.......',
    '..........t.......c.............',
    '.................t..............',
    '....t.....c.....................',
    '..........t.....................',
    '................................',
    '................................',
    '................................',
    '................................'
  ],

  // 18. 隔壁ファイアウォール：浮遊重装甲サーバー筐体＋左前面シアン防壁格子
  firewall_cube: [
    '................................',
    '..........dddddddddddd..........',
    '.........dsmhhhhhhhhmsd.........',
    '........dsmmmllllllmmmsd........',
    '.......dsmmddddddddddmmsd.......',
    '......dsmmdccccccccccdmmsd......',
    '......dsmmdcwwttttwwcdmmsd......',
    '......dsmmdctdccccdtcdmmsd......',
    '......dsmmdctdcwwcdtcddmsd......',
    '......dsmmdctdccccdtcdmhsd......',
    '......dsmmdcttttttttcdmhsd......',
    '......dsmmdccccccccccdmhsd......',
    '......dsmmdctdccccdtcdmhsd......',
    '......dsmmdctdcwwcdtcddmsd......',
    '......dsmmdctdccccdtcdmmsd......',
    '......dsmmdcwwttttwwcdmmsd......',
    '......dsmmdccccccccccdmmsd......',
    '.......dsmmddddddddddmmsd.......',
    '.......dsmmoouuyyyuoommsd.......',
    '.......dsmmorreeeerroomsd.......',
    '........dddsmmmmmmmmsddd........',
    '.........c.ddmmmmmmdd.c.........',
    '.........t...dddddd...t.........',
    '............ct....tc............',
    '...........ct......tc...........',
    '......................t.........',
    '.........t......................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................'
  ],

  // 19. 重脚レールストライダー：長砲身シアン肩部レールガン装備の逆関節二足機
  rail_strider: [
    '................................',
    '..................dddmmm........',
    '.................dsmhhhmsd......',
    '........t.d.....dsmmcccmsd......',
    '..tcdddddwhddddddddmmmmmsd......',
    'ccwwwwmmmmmmmmmmmmmmmmmmmsd.....',
    '..tcddddddddddddsmmmmmmmmsd.....',
    '.......orr....dsmmddddmmsd......',
    '..............dsmmhhhhmmsd......',
    '..............dsmmooyoomsd......',
    '...............dsmoorrmsd.......',
    '...............dddsmmmsdd.......',
    '.................dsmmmsd........',
    '.................dmm.mmd........',
    '................dsmm.mmsd.......',
    '...............dsmmd.dmmsd......',
    '..............dsmmd...dmmsd.....',
    '.............dsmmd.....dmmsd....',
    '.............dmmd.......dmmd....',
    '..............dmmd.....dmmd.....',
    '..............dsmm.....mmsd.....',
    '...............dmmd...dmmd......',
    '...............dsmm...mmsd......',
    '...............dmm.....mmd......',
    '..............dsmm.....mmsd.....',
    '..............dmm.......mmd.....',
    '.............dsmm.......mmsd....',
    '............dsmmd.......dmmsd...',
    '...........ddddddd.....ddddddd..',
    '................................',
    '................................',
    '................................'
  ],

  // 20. 冷却暴走セントリー：氷結ホワイト＆シアンドーム＋三脚冷却ノズル機
  cryo_sentry: [
    '................................',
    '............dddddddd............',
    '..........ddmwwwwwwmdd..........',
    '.........dsmwhhhhhhwmsd.........',
    '........dsmwhcccccccwmsd........',
    '........dsmmcwwcccwwcmsd........',
    '........dsmmcccccccccmsd........',
    '........dsmmtttttttttmsd........',
    '........dsmmdddddddddmmd........',
    '...dd..ddsmmmmmmmmmmmmsd........',
    '..cwtdwmmmmmmhhhhmmmmmmsd.......',
    '.cwwcddddsmmdccwwcdmmmmsd.......',
    '..cwtd..dsmmdctttcdmmmmsd.......',
    '...dd...dsmmmdcccdmmmmmsd.......',
    '........dsmmmmddddmmmmmsd.......',
    '........dsmmoouuyyoommsd........',
    '........dsmmorreeerrmmsd........',
    '.........dddddddddddddd.........',
    '.........dsmm..dmm..mmsd........',
    '........dsmmd..dmm...mmsd.......',
    '.......dsmmd...dmm....mmsd......',
    '......dsmmd....dsm.....mmsd.....',
    '......dmmd.....dmm.....dmmd.....',
    '.....dsmmd.....dsm.....dmmsd....',
    '.....dmmd......dmm......dmmd....',
    '....dsmm.......dsm.......mmsd...',
    '....dmmd.......dmm.......dmmd...',
    '...dsmmm......dsmmd......mmmsd..',
    '...ddddd......ddddd......ddddd..',
    '................................',
    '................................',
    '................................'
  ],

  // 21. 解体鋸クローラー：低床履帯と左右二連大型回転鋸刃（左突出）
  buzzsaw_crawler: [
    '................................',
    '................................',
    '................................',
    '.....rr..rr.....................',
    '...rrml..lmrr...................',
    '..rshhmd.dmhhsr..ddddddddd......',
    '.rmmmddmsdmdmmmr.dsmhhhhhmsd....',
    '.smkdtccddcctkmsdsmmmmmmmmmsd...',
    '.rhm.dccwwccd.mhrdsmmkddddkmsd..',
    '..sl.dtcccccd.lsdsmkdtcccctkmsd.',
    '.rmm.dmddddmd.mmmdsmkdcwwwckmsd.',
    '..dm.rsmmmmsr.mddsmmmddddddmmsd.',
    '...rr..rrmmrr..rrsmmmooyuuoomsd.',
    '.....rrr....rrr..dsmmorreeemmsd.',
    '...rrmlhm..mhlmrr.dddddddddddd..',
    '..rshhhmsddsmhhhsr..dsmmmmsd....',
    '.rmmddkdddddkddmmr.dsmmmmmmsd...',
    '.smkdtccccccctdkmsddddddddddddd.',
    '.rhmdtcwwwwwwctdmhdsmmmmmmmmmmsd',
    '..sldttccccccttdlsdsmmhhhhhhhmsd',
    '.rmmddtccccccdtddmmdsmkdkdkdkkms',
    '..dm.dsmmmmmmsd.md.dsmmmmmmmmmms',
    '...rr.dsmmmmsd.rr..drrrrrrrrrrrd',
    '.....rr.dddd.rr.....eeeeeeeeeeee',
    '.......rrrrrr...................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................',
    '................................'
  ],

  // 22. プリズム演算塔：浮遊結晶オベリスク＋軌道プリズム衛星群
  prism_obelisk: [
    '...............dd...............',
    '..............dmmd..............',
    '.............dsmmsd.............',
    '............dsmhhmsd............',
    '............dsmccmsd............',
    '...........dsmmcwmmsd...........',
    '..........dsmmmccmmmsd..........',
    '.....dd...dsmmdccdmmsd...dd.....',
    '....dcmd..dsmmdwwdmmsd..dmcd....',
    '....dcwd.dsmmmccccmmmsd.dwcd....',
    '....dtcd.dsmmdccccdmmsd.dctd....',
    '.....dd..dsmmdccccdmmsd..dd.....',
    '.........dsmmdwwwwdmmsd.........',
    '.........dsmmdccccdmmsd.........',
    '.........dsmmccccccmmsd.........',
    '.........dsmmdttttdmmsd.........',
    '..........dsmddddddmsd..........',
    '..........dsmmmooommsd..........',
    '..........dsmmoorrmmsd..........',
    '.....dd....dsmmmmmmsd....dd.....',
    '....dtcd...dsmmccmmsd...dctd....',
    '....dcwd....dsmccmsd....dwcd....',
    '.....dd.....dsmttmsd.....dd.....',
    '.............dsmmsd.............',
    '.............dsmmsd.............',
    '..............dmmd..............',
    '..............dmmd..............',
    '...............dd...............',
    '...............cc...............',
    '...............tt...............',
    '................................',
    '................................'
  ],

  // 23. 虚無リーパー：フード付き機械死神＋左向き大型プラズマ大鎌
  null_reaper: [
    '................................',
    '..ccctttddddd...................',
    '.cwwwwllmmmmmmmdd...............',
    '.cttdddmmmmhhhhmmd..............',
    '.d.....dmmdmmmmmmmd.............',
    '..c.....ddddsmhhhmsd............',
    '............dsmkdkmsd...........',
    '............dsmccwmmsd..........',
    '............dsmdddmmsd..........',
    '............ddsmmmmsdd..........',
    '..........dddsmmmmmmmsd.........',
    '......ddddmmmdsmmdddmsd.........',
    '.....dmmmmmmd.dsmccmsd..........',
    '.....dmmmmmd..dsmccmsd..........',
    '.....dmmddd...dsmttmsd..........',
    '.....dmd......dsmttmsd..........',
    '.....dmd.....dsmmooomsd.........',
    '.....dmd.....dsmmorrmsd.........',
    '.....dmd....dsmmmreemmsd........',
    '.....dmd....dsmmd..dmmsd........',
    '.....dmd...dsmmd....dmmsd.......',
    '.....dmd...dsmm......mmsd.......',
    '.....dmd..dsmm...cc...mmsd......',
    '.....dmd..dsm...cttc...msd......',
    '.....dsd..ds....tcct....sd......',
    '.....dmd..d......tt......d......',
    '.....dmd.........cc.............',
    '.....drd.........t..............',
    '......e.........................',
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
 * RGB (channels=3) または RGBA (channels=4) バッファを PNG バイト列にエンコードする
 */
function encodePng(width, height, pixelBuffer, channels) {
  const stride = width * channels;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // フィルタなし (0x00)
    pixelBuffer.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = channels === 4 ? 6 : 2; // 6: RGBA, 2: RGB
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

function encodePngRgb(width, height, rgbBuffer) {
  return encodePng(width, height, rgbBuffer, 3);
}

function encodePngRgba(width, height, rgbaBuffer) {
  return encodePng(width, height, rgbaBuffer, 4);
}

/**
 * PNG ファイルをデコードし { width, height, channels, data } を返す（RGB/RGBA 8bit対応）
 */
function decodePng(pngBuf) {
  let off = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  while (off < pngBuf.length) {
    const len = pngBuf.readUInt32BE(off);
    const type = pngBuf.toString('ascii', off + 4, off + 8);
    const payload = pngBuf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = payload.readUInt32BE(0);
      height = payload.readUInt32BE(4);
      bitDepth = payload[8];
      colorType = payload[9];
    } else if (type === 'IDAT') {
      idatChunks.push(payload);
    } else if (type === 'IEND') {
      break;
    }
    off += 12 + len;
  }

  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, colorType=${colorType}`);
  }

  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const out = Buffer.alloc(width * height * channels);

  // PNG のスキャンライン逆フィルタを復元する
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    const filter = inflated[rowStart];
    const src = inflated.subarray(rowStart + 1, rowStart + 1 + stride);
    for (let x = 0; x < stride; x += 1) {
      const a = x >= channels ? out[y * stride + x - channels] : 0;
      const b = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = (x >= channels && y > 0) ? out[(y - 1) * stride + x - channels] : 0;
      let val = src[x];
      if (filter === 1) {
        val = (val + a) & 0xff;
      } else if (filter === 2) {
        val = (val + b) & 0xff;
      } else if (filter === 3) {
        val = (val + ((a + b) >> 1)) & 0xff;
      } else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
        val = (val + pr) & 0xff;
      }
      out[y * stride + x] = val;
    }
  }

  return { width, height, channels, data: out };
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
 * 32x32 グリッドを SCALE 倍のニアレストネイバー RGBA バッファへ展開する
 * 背景キー '.' のみを完全透過にし、ステージ背景上に自然に接地させる
 */
function rasterizeGridRgba(rows) {
  const outSize = SPRITE_SIZE * SCALE;
  const rgba = Buffer.alloc(outSize * outSize * 4);

  for (let sy = 0; sy < SPRITE_SIZE; sy += 1) {
    const row = rows[sy];
    for (let sx = 0; sx < SPRITE_SIZE; sx += 1) {
      const ch = row[sx];
      const [r, g, b] = PALETTE[ch];
      const a = ch === '.' ? 0 : 255;
      for (let dy = 0; dy < SCALE; dy += 1) {
        const py = sy * SCALE + dy;
        for (let dx = 0; dx < SCALE; dx += 1) {
          const px = sx * SCALE + dx;
          const idx = (py * outSize + px) * 4;
          rgba[idx] = r;
          rgba[idx + 1] = g;
          rgba[idx + 2] = b;
          rgba[idx + 3] = a;
        }
      }
    }
  }
  return rgba;
}

/**
 * コンタクトシート PNG を生成する（透過部分はチャコールで合成して視認確認用に出力）
 */
function buildContactSheet(spriteEntries) {
  const cols = 4;
  const rowsCount = Math.ceil(spriteEntries.length / cols);
  const cell = SPRITE_SIZE * SCALE;
  const gap = 4;
  const width = cols * cell + (cols - 1) * gap;
  const height = rowsCount * cell + (rowsCount - 1) * gap;
  const sheet = Buffer.alloc(width * height * 3);

  for (let i = 0; i < width * height; i += 1) {
    sheet[i * 3] = 0x27;
    sheet[i * 3 + 1] = 0x2b;
    sheet[i * 3 + 2] = 0x32;
  }

  spriteEntries.forEach(({ rgba }, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const ox = col * (cell + gap);
    const oy = row * (cell + gap);
    for (let y = 0; y < cell; y += 1) {
      for (let x = 0; x < cell; x += 1) {
        const sIdx = (y * cell + x) * 4;
        const alpha = rgba[sIdx + 3];
        if (alpha === 0) {
          continue;
        }
        const dIdx = ((oy + y) * width + (ox + x)) * 3;
        sheet[dIdx] = rgba[sIdx];
        sheet[dIdx + 1] = rgba[sIdx + 1];
        sheet[dIdx + 2] = rgba[sIdx + 2];
      }
    }
  });

  return encodePngRgb(width, height, sheet);
}

/**
 * 元の味方参考画像 (visual/2.png, 1000x1000 = 50x50ドットx20倍) を壊さずに読み込み、
 * 純黒背景 (#000000) を透過化した 250x250 RGBA PNG (visual/ally_ark01.png) を生成する
 */
function generateTransparentAllySprite() {
  const srcPath = path.join(protoRoot, 'visual', '2.png');
  const outPath = path.join(protoRoot, 'visual', 'ally_ark01.png');
  const decoded = decodePng(fs.readFileSync(srcPath));

  const gridSize = 50;
  const cellPx = Math.floor(decoded.width / gridSize);
  const outScale = 5; // 50x50 -> 250x250 RGBA PNG
  const outSize = gridSize * outScale;
  const rgba = Buffer.alloc(outSize * outSize * 4);

  for (let gy = 0; gy < gridSize; gy += 1) {
    const sy = Math.min(decoded.height - 1, gy * cellPx + Math.floor(cellPx / 2));
    for (let gx = 0; gx < gridSize; gx += 1) {
      const sx = Math.min(decoded.width - 1, gx * cellPx + Math.floor(cellPx / 2));
      const sIdx = (sy * decoded.width + sx) * decoded.channels;
      const r = decoded.data[sIdx];
      const g = decoded.data[sIdx + 1];
      const b = decoded.data[sIdx + 2];
      const srcAlpha = decoded.channels === 4 ? decoded.data[sIdx + 3] : 255;
      // 2.png の本体暗色は #272b32 であり、#000000 は背景のみのため透過にしても輪郭が欠けない
      const a = (srcAlpha === 0 || (r === 0 && g === 0 && b === 0)) ? 0 : 255;

      for (let dy = 0; dy < outScale; dy += 1) {
        const py = gy * outScale + dy;
        for (let dx = 0; dx < outScale; dx += 1) {
          const px = gx * outScale + dx;
          const dIdx = (py * outSize + px) * 4;
          rgba[dIdx] = r;
          rgba[dIdx + 1] = g;
          rgba[dIdx + 2] = b;
          rgba[dIdx + 3] = a;
        }
      }
    }
  }

  fs.writeFileSync(outPath, encodePngRgba(outSize, outSize, rgba));
  return outPath;
}

function main() {
  const outDir = path.join(protoRoot, 'visual', 'enemies');
  fs.mkdirSync(outDir, { recursive: true });

  const sheetArgIdx = process.argv.indexOf('--sheet');
  const sheetOutPath = sheetArgIdx !== -1 ? process.argv[sheetArgIdx + 1] : null;

  const entries = [];
  for (const [id, grid] of Object.entries(SPRITES)) {
    validateGrid(id, grid);
    const rgba = rasterizeGridRgba(grid);
    const png = encodePngRgba(SPRITE_SIZE * SCALE, SPRITE_SIZE * SCALE, rgba);
    const outPath = path.join(outDir, `${id}.png`);
    fs.writeFileSync(outPath, png);
    entries.push({ id, rgba });
  }

  const allyOutPath = generateTransparentAllySprite();

  if (sheetOutPath) {
    fs.mkdirSync(path.dirname(sheetOutPath), { recursive: true });
    fs.writeFileSync(sheetOutPath, buildContactSheet(entries));
  }

  console.log(`Generated ${entries.length} transparent enemy sprites in ${outDir} and ally sprite at ${allyOutPath}`);
}

main();
