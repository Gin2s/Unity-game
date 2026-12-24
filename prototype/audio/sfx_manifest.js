(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ArkAudioManifest = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /**
   * 外部音源マニフェスト：
   * 任意の外部 WAV/OGG/MP3 ファイルへ差し替える場合は、このファイル内の src と volume を変更するだけで調整できます。
   */
  const DEFAULTS = {
    masterVolume: 0.7,
    bgmVolume: 0.42,
    sfxVolume: 0.85
  };

  const SFX = {
    ui_select:     { src: 'audio/sfx/ui_select.wav', volume: 0.55 },
    ui_confirm:    { src: 'audio/sfx/ui_confirm.wav', volume: 0.65 },
    ui_cancel:     { src: 'audio/sfx/ui_cancel.wav', volume: 0.60 },
    item_use:      { src: 'audio/sfx/item_use.wav', volume: 0.75 },
    overclock:     { src: 'audio/sfx/overclock.wav', volume: 0.85 },
    hit_light:     { src: 'audio/sfx/hit_light.wav', volume: 0.80 },
    hit_heavy:     { src: 'audio/sfx/hit_heavy.wav', volume: 0.88 },
    ultimate:      { src: 'audio/sfx/ultimate.wav', volume: 0.92 },
    hack_inject:   { src: 'audio/sfx/hack_inject.wav', volume: 0.78 },
    support_buff:  { src: 'audio/sfx/support_buff.wav', volume: 0.75 },
    enemy_phase:   { src: 'audio/sfx/enemy_phase.wav', volume: 0.72 },
    enemy_attack:  { src: 'audio/sfx/enemy_attack.wav', volume: 0.82 },
    glitch_burst:  { src: 'audio/sfx/glitch_burst.wav', volume: 0.85 },
    enemy_defeat:  { src: 'audio/sfx/enemy_defeat.wav', volume: 0.85 },
    recruit_offer: { src: 'audio/sfx/recruit_offer.wav', volume: 0.85 },
    recruit_join:  { src: 'audio/sfx/recruit_join.wav', volume: 0.85 },
    part_drop:     { src: 'audio/sfx/part_drop.wav', volume: 0.78 },
    ally_lost:     { src: 'audio/sfx/ally_lost.wav', volume: 0.90 },
    victory:       { src: 'audio/sfx/victory.wav', volume: 0.88 },
    defeat:        { src: 'audio/sfx/defeat.wav', volume: 0.88 }
  };

  const BGM = {
    battle: { src: 'audio/bgm/bgm_battle.wav', volume: 0.52 },
    boss:   { src: 'audio/bgm/bgm_boss.wav', volume: 0.60 },
    rest:   { src: 'audio/bgm/bgm_rest.wav', volume: 0.48 }
  };

  return {
    DEFAULTS: DEFAULTS,
    SFX: SFX,
    BGM: BGM
  };
}));
