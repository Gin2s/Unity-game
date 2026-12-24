(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ArkAudio = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MUTE_STORAGE_KEY = 'ark_audio_muted';
  const VOLUME_STORAGE_KEY = 'ark_audio_volume';
  const POOL_SIZE = 3;

  function clamp01(val, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) {
      return fallback;
    }
    return Math.max(0, Math.min(1, n));
  }

  /**
   * file:// 起動（Electron および直開きブラウザ）でも確実に再生できる HTMLAudioElement ベースの音声管理
   */
  function createAudioManager(manifest) {
    const cfg = manifest && typeof manifest === 'object' ? manifest : {};
    const defaults = cfg.DEFAULTS || { masterVolume: 0.7, bgmVolume: 0.42, sfxVolume: 0.85 };
    const sfxMap = cfg.SFX || {};
    const bgmMap = cfg.BGM || {};
    const hasAudioApi = typeof Audio !== 'undefined';

    let muted = false;
    let masterVolume = clamp01(defaults.masterVolume, 0.7);

    try {
      if (typeof localStorage !== 'undefined') {
        if (localStorage.getItem(MUTE_STORAGE_KEY) === '1') {
          muted = true;
        }
        const rawVol = localStorage.getItem(VOLUME_STORAGE_KEY);
        if (rawVol !== null && rawVol !== '') {
          masterVolume = clamp01(rawVol, masterVolume);
        }
      }
    } catch (_) {
      // localStorage が制限された環境では既定値を使う
    }

    const sfxPools = {};
    const bgmElements = {};
    let currentBgmKey = null;
    let desiredBgmKey = null;
    let unlocked = false;

    function persistSettings() {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
          localStorage.setItem(VOLUME_STORAGE_KEY, String(Number(masterVolume.toFixed(2))));
        }
      } catch (_) {
        // localStorage 書き込み不可時は無視する
      }
    }

    function computeBgmVolume(key) {
      const entry = bgmMap[key];
      const base = entry && typeof entry.volume === 'number' ? entry.volume : 0.5;
      return clamp01(masterVolume * (defaults.bgmVolume || 0.42) * base * 2, 0.3);
    }

    function computeSfxVolume(key) {
      const entry = sfxMap[key];
      const base = entry && typeof entry.volume === 'number' ? entry.volume : 0.8;
      return clamp01(masterVolume * (defaults.sfxVolume || 0.85) * base, 0.6);
    }

    function syncBgmVolumeAndPlayback() {
      if (!hasAudioApi || !currentBgmKey) {
        return;
      }
      const el = bgmElements[currentBgmKey];
      if (!el) {
        return;
      }
      el.volume = muted ? 0 : computeBgmVolume(currentBgmKey);
      if (muted) {
        if (!el.paused) {
          el.pause();
        }
      } else if (unlocked && el.paused) {
        const p = el.play();
        if (p && typeof p.catch === 'function') {
          p.catch(function () {});
        }
      }
    }

    function getOrCreateBgmElement(key) {
      if (!hasAudioApi || !bgmMap[key]) {
        return null;
      }
      if (!bgmElements[key]) {
        const el = new Audio(bgmMap[key].src);
        el.loop = true;
        el.preload = 'auto';
        bgmElements[key] = el;
      }
      return bgmElements[key];
    }

    function startBgmPlayback(key) {
      const el = getOrCreateBgmElement(key);
      if (!el) {
        return;
      }
      el.volume = computeBgmVolume(key);
      if (muted) {
        return;
      }
      const p = el.play();
      if (p && typeof p.then === 'function') {
        p.then(function () {
          unlocked = true;
        }).catch(function () {
          // ブラウザ Autoplay 制限中は初回ユーザー操作の unlock() まで待機する
        });
      }
    }

    function playBgm(key) {
      if (!key || !bgmMap[key]) {
        stopBgm();
        return;
      }
      desiredBgmKey = key;
      if (currentBgmKey === key) {
        syncBgmVolumeAndPlayback();
        return;
      }
      if (currentBgmKey && bgmElements[currentBgmKey]) {
        const prev = bgmElements[currentBgmKey];
        prev.pause();
        try {
          prev.currentTime = 0;
        } catch (_) {
          // 未ロード時の currentTime 代入例外を無視
        }
      }
      currentBgmKey = key;
      startBgmPlayback(key);
    }

    function stopBgm() {
      desiredBgmKey = null;
      if (currentBgmKey && bgmElements[currentBgmKey]) {
        const prev = bgmElements[currentBgmKey];
        prev.pause();
        try {
          prev.currentTime = 0;
        } catch (_) {
          // 無視
        }
      }
      currentBgmKey = null;
    }

    function unlock() {
      unlocked = true;
      if (desiredBgmKey) {
        const target = desiredBgmKey;
        if (currentBgmKey !== target) {
          playBgm(target);
        } else {
          syncBgmVolumeAndPlayback();
        }
      }
    }

    function playSfx(key) {
      if (!hasAudioApi || muted || masterVolume <= 0 || !sfxMap[key]) {
        return false;
      }
      if (!sfxPools[key]) {
        sfxPools[key] = [];
      }
      const pool = sfxPools[key];
      let target = pool.find(function (audioEl) {
        return audioEl.ended || audioEl.paused;
      });
      if (!target) {
        if (pool.length < POOL_SIZE) {
          target = new Audio(sfxMap[key].src);
          target.preload = 'auto';
          pool.push(target);
        } else {
          target = pool[0];
        }
      }
      try {
        target.currentTime = 0;
      } catch (_) {
        // 未ロード時は 0 から再生される
      }
      target.volume = computeSfxVolume(key);
      const p = target.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function () {});
      }
      return true;
    }

    function isMuted() {
      return muted;
    }

    function setMuted(nextMuted) {
      muted = Boolean(nextMuted);
      persistSettings();
      syncBgmVolumeAndPlayback();
      return muted;
    }

    function toggleMute() {
      return setMuted(!muted);
    }

    function getVolume() {
      return masterVolume;
    }

    function setVolume(nextVal) {
      masterVolume = clamp01(nextVal, masterVolume);
      persistSettings();
      syncBgmVolumeAndPlayback();
      return masterVolume;
    }

    return {
      unlock: unlock,
      playSfx: playSfx,
      playBgm: playBgm,
      stopBgm: stopBgm,
      isMuted: isMuted,
      setMuted: setMuted,
      toggleMute: toggleMute,
      getVolume: getVolume,
      setVolume: setVolume
    };
  }

  return {
    createAudioManager: createAudioManager
  };
}));
