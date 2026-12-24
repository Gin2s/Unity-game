(function () {
  'use strict';

  function bootstrap() {
    if (
      typeof window === 'undefined' ||
      !window.ArkData ||
      !window.ArkEngine ||
      !window.ArkUI
    ) {
      return;
    }
    const audio = window.ArkAudio && typeof window.ArkAudio.createAudioManager === 'function'
      ? window.ArkAudio.createAudioManager(window.ArkAudioManifest)
      : null;
    const controller = window.ArkUI.createUIController({
      data: window.ArkData,
      engine: window.ArkEngine,
      audio: audio,
      documentObj: document
    });
    controller.init();
    // デバッグ・手動検証時にコンソールから状態を参照できるように公開する
    window.__arkController = controller;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bootstrap);
    } else {
      bootstrap();
    }
  }
}());
