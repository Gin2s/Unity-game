(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ArkUI = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /**
   * HTML特殊文字をエスケープして安全な文字列にする
   */
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * 非同期演出用の待機ヘルパー
   */
  function delay(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  /**
   * プロトタイプUIコントローラを生成する
   */
  function createUIController(deps) {
    const data = deps.data;
    const engine = deps.engine;
    const audio = deps.audio || null;
    const doc = deps.documentObj;

    const els = {
      sectorLabel: doc.getElementById('sector-label'),
      waveTitle: doc.getElementById('wave-title'),
      turnLabel: doc.getElementById('turn-label'),
      bossSignalPill: doc.getElementById('boss-signal-pill'),
      phaseFlow: doc.getElementById('phase-flow'),
      audioMuteBtn: doc.getElementById('audio-mute-btn'),
      audioVolumeSlider: doc.getElementById('audio-volume-slider'),
      fullscreenBtn: doc.getElementById('fullscreen-btn'),
      keyGuideBar: doc.getElementById('key-guide-bar'),
      recruitOfferTray: doc.getElementById('recruit-offer-tray'),
      battleStage: doc.getElementById('battle-stage'),
      stageBg: doc.getElementById('stage-bg'),
      stageSectorTag: doc.getElementById('stage-sector-tag'),
      stagePhaseTag: doc.getElementById('stage-phase-tag'),
      stageAllies: doc.getElementById('stage-allies'),
      stageEnemies: doc.getElementById('stage-enemies'),
      stageFxLayer: doc.getElementById('stage-fx-layer'),
      stagePopups: doc.getElementById('stage-popups'),
      stageCallout: doc.getElementById('stage-callout'),
      speedToggleBtn: doc.getElementById('speed-toggle-btn'),
      rulesBtn: doc.getElementById('rules-btn'),
      restartBtn: doc.getElementById('restart-btn'),
      alliesList: doc.getElementById('allies-list'),
      enemiesList: doc.getElementById('enemies-list'),
      selectedAllyBanner: doc.getElementById('selected-ally-banner'),
      statusBanner: doc.getElementById('status-banner'),
      itemButtons: doc.getElementById('item-buttons'),
      emergencyOcBtn: doc.getElementById('emergency-oc-btn'),
      partsBtn: doc.getElementById('parts-btn'),
      executeBtn: doc.getElementById('execute-btn'),
      combatTicker: doc.getElementById('combat-ticker'),
      tickerBadge: doc.getElementById('ticker-badge'),
      tickerText: doc.getElementById('ticker-text'),
      logToggleBtn: doc.getElementById('log-toggle-btn'),
      logToggleIcon: doc.getElementById('log-toggle-icon'),
      logCountBadge: doc.getElementById('log-count-badge'),
      logLatestPreview: doc.getElementById('log-latest-preview'),
      battleLog: doc.getElementById('battle-log'),
      draftModal: doc.getElementById('draft-modal'),
      draftAllyPreview: doc.getElementById('draft-ally-preview'),
      draftCounter: doc.getElementById('draft-counter'),
      draftCards: doc.getElementById('draft-cards'),
      draftRerollBtn: doc.getElementById('draft-reroll-btn'),
      draftConfirmBtn: doc.getElementById('draft-confirm-btn'),
      overclockModal: doc.getElementById('overclock-modal'),
      overclockModalTitle: doc.getElementById('overclock-modal-title'),
      overclockModalDesc: doc.getElementById('overclock-modal-desc'),
      overclockOptions: doc.getElementById('overclock-options'),
      overclockCancelBtn: doc.getElementById('overclock-cancel-btn'),
      salvagePanel: doc.getElementById('salvage-panel'),
      salvageSubtitle: doc.getElementById('salvage-subtitle'),
      salvageRecruitWrap: doc.getElementById('salvage-recruit-wrap'),
      salvageRecruitList: doc.getElementById('salvage-recruit-list'),
      salvagePoolList: doc.getElementById('salvage-pool-list'),
      salvagePartsList: doc.getElementById('salvage-parts-list'),
      salvageAlliesDecks: doc.getElementById('salvage-allies-decks'),
      salvageNextBtn: doc.getElementById('salvage-next-btn'),
      salvageVictoryBtn: doc.getElementById('salvage-victory-btn'),
      partsModal: doc.getElementById('parts-modal'),
      partsModalCloseBtn: doc.getElementById('parts-modal-close-btn'),
      partsInventoryList: doc.getElementById('parts-inventory-list'),
      partsAlliesSummary: doc.getElementById('parts-allies-summary'),
      restModal: doc.getElementById('rest-modal'),
      restSubtitle: doc.getElementById('rest-subtitle'),
      restActionsCounter: doc.getElementById('rest-actions-counter'),
      restActionsGrid: doc.getElementById('rest-actions-grid'),
      restPartsInventory: doc.getElementById('rest-parts-inventory'),
      restAlliesPanel: doc.getElementById('rest-allies-panel'),
      restNextSectorBtn: doc.getElementById('rest-next-sector-btn'),
      resultModal: doc.getElementById('result-modal'),
      resultTitle: doc.getElementById('result-title'),
      resultSummary: doc.getElementById('result-summary'),
      resultLostList: doc.getElementById('result-lost-list'),
      resultEndlessBtn: doc.getElementById('result-endless-btn'),
      resultRestartBtn: doc.getElementById('result-restart-btn'),
      rulesModal: doc.getElementById('rules-modal'),
      rulesCloseBtn: doc.getElementById('rules-close-btn')
    };

    function loadSpeedMode() {
      try {
        if (typeof localStorage === 'undefined') {
          return 'normal';
        }
        const saved = localStorage.getItem('ark_speed_mode');
        if (saved === 'normal' || saved === 'fast' || saved === 'instant') {
          return saved;
        }
        if (localStorage.getItem('ark_instant_mode') === '1') {
          return 'instant';
        }
        return 'normal';
      } catch (_) {
        return 'normal';
      }
    }

    function saveSpeedMode(val) {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('ark_speed_mode', val);
        }
      } catch (_) {
        // localStorage が利用できない環境では無視する
      }
    }

    let state = engine.createGameState();
    let selectedAllyId = null;
    let speedMode = loadSpeedMode();
    let isBusy = false;
    let lastExecuteFinishedAt = 0;
    let lastShortcutAt = 0;
    let isLogOpen = false;
    let overclockMode = 'item';
    let flowOverride = null;
    let displayTurnOverride = null;
    let tickerKind = 'system';
    let tickerMessage = '初期手札を選択して出撃してください。';
    let statusMessage = '';
    let activeFlashes = {};
    let activeStageFx = null;
    let pendingReplace = null;
    const expandedEgoAllies = new Set();
    const draftSelection = new Set();

    function playSfx(key) {
      if (audio && typeof audio.playSfx === 'function') {
        audio.playSfx(key);
      }
    }

    function resolveBgmKey() {
      if (state.phase === 'DEFEAT' || state.phase === 'VICTORY') {
        return null;
      }
      if (state.phase === 'REST') {
        return 'rest';
      }
      if (state.isBossEncounter && state.phase !== 'DRAFT') {
        return 'boss';
      }
      return 'battle';
    }

    function syncBgm() {
      if (!audio || typeof audio.playBgm !== 'function') {
        return;
      }
      const key = resolveBgmKey();
      if (key) {
        audio.playBgm(key);
      } else if (typeof audio.stopBgm === 'function') {
        audio.stopBgm();
      }
    }

    function syncAudioControls() {
      if (!audio) {
        return;
      }
      if (els.audioMuteBtn && typeof audio.isMuted === 'function') {
        const muted = audio.isMuted();
        els.audioMuteBtn.innerHTML = (muted ? '🔇 音: OFF' : '🔊 音: ON') + ' <kbd class="key-hint">M</kbd>';
      }
      if (els.audioVolumeSlider && typeof audio.getVolume === 'function') {
        els.audioVolumeSlider.value = String(Math.round(audio.getVolume() * 100));
      }
    }

    function formatEnemyIntentUi(enemy) {
      if (!enemy || enemy.defeated || !enemy.intent || !enemy.intent.skill) {
        return null;
      }
      const s = enemy.intent.skill;
      if (s.allyHeal > 0 && s.power <= 0) {
        return {
          cls: 'is-support',
          rowText: '次行動: ✚ 敵修復「' + s.name + '」(+HP' + s.allyHeal + (s.shield > 0 ? '/自盾+' + s.shield : '') + ')',
          pillText: '✚修復'
        };
      }
      if (s.allyShield > 0) {
        return {
          cls: 'is-support',
          rowText: '次行動: 🛡 敵防壁「' + s.name + '」(' + (s.power > 0 ? s.power + '+' : '') + '敵盾+' + s.allyShield + ')',
          pillText: '🛡盾' + (s.power > 0 ? s.power : '')
        };
      }
      if (s.targetType === 'all_allies') {
        return {
          cls: 'is-aoe',
          rowText: '次行動: 💥 全体攻撃「' + s.name + '」(全味方 ' + s.power + (s.unstable ? '!' : '') + ')',
          pillText: '💥全' + s.power + (s.unstable ? '!' : '')
        };
      }
      if (s.jamAlly) {
        return {
          cls: 'is-jam',
          rowText: '次行動: ⚡ 汚染攻撃「' + s.name + '」(' + s.power + '＋次T汚染' + (s.unstable ? '!' : '') + ')',
          pillText: '⚡' + s.power + '汚'
        };
      }
      if (s.unstable) {
        return {
          cls: 'is-unstable',
          rowText: '次行動: ⚠ 不安定大技「' + s.name + '」(' + s.power + '!)',
          pillText: '⚠' + s.power + '!'
        };
      }
      return {
        cls: '',
        rowText: '次行動: ⚔「' + s.name + '」(' + s.power + (s.shield > 0 ? '/盾+' + s.shield : '') + ')',
        pillText: '⚔' + s.power
      };
    }

    function renderSpriteFrame(iconPath, altText, flipped) {
      if (!iconPath) {
        return '';
      }
      const cls = flipped ? 'pixel-sprite flipped' : 'pixel-sprite';
      return (
        '<div class="pixel-frame">' +
          '<img class="' + cls + '" src="' + escapeHtml(iconPath) + '" alt="' + escapeHtml(altText) + '">' +
        '</div>'
      );
    }

    function ensureSelectedAlly() {
      const living = engine.getLivingAllies(state);
      if (living.length === 0) {
        selectedAllyId = null;
        return null;
      }
      const exists = living.find(function (a) {
        return a.id === selectedAllyId;
      });
      if (!exists) {
        selectedAllyId = living[0].id;
        return living[0];
      }
      return exists;
    }

    function setStatus(msg) {
      statusMessage = msg || '';
      els.statusBanner.textContent = statusMessage;
    }

    function formatTargetLabel(ally) {
      const action = ally.turnAction;
      if (!action || !action.skill) {
        return '-';
      }
      const t = action.skill.targetType;
      if (t === 'all_enemies') {
        return '敵全体';
      }
      if (t === 'all_allies') {
        return '味方全体';
      }
      if (t === 'self') {
        return '自身 (' + ally.code + ')';
      }
      if (t === 'single_enemy') {
        const enemy = state.enemies.find(function (e) {
          return e.id === action.targetId;
        });
        return enemy ? '[' + enemy.slot + '] ' + enemy.name : '未指定';
      }
      if (t === 'single_ally') {
        const targetAlly = state.allies.find(function (a) {
          return a.id === action.targetId;
        });
        return targetAlly ? targetAlly.code + ' ' + targetAlly.name : '未指定';
      }
      return '-';
    }

    function renderPhaseFlow() {
      const currentStep = flowOverride || state.phase;
      const steps = els.phaseFlow.querySelectorAll('.flow-step');
      steps.forEach(function (el) {
        el.classList.remove('active', 'active-enemy', 'active-salvage', 'active-rest');
        const step = el.getAttribute('data-step');
        if (step === currentStep) {
          if (currentStep === 'ENEMY' || currentStep === 'DEFEAT') {
            el.classList.add('active-enemy');
          } else if (currentStep === 'SALVAGE' || currentStep === 'VICTORY') {
            el.classList.add('active-salvage');
          } else if (currentStep === 'REST') {
            el.classList.add('active-rest');
          } else {
            el.classList.add('active');
          }
        } else if (currentStep === 'VICTORY' && step === 'SALVAGE') {
          el.classList.add('active-salvage');
        }
      });
    }

    /**
     * 味方機体の世代・素体出力・ボス固有フレーム特性バッジを共通生成する
     */
    function renderAllyMetaBadgesHtml(ally) {
      if (!ally) {
        return '';
      }
      const tags = [];
      if (ally.isBossUnit) {
        tags.push('<span class="status-tag gen-badge is-boss-gen">★BOSS ' + escapeHtml(ally.genLabel || '') + '</span>');
      } else if (ally.recruited && ally.genLabel) {
        tags.push('<span class="status-tag gen-badge">' + escapeHtml(ally.genLabel) + '</span>');
      }
      if ((ally.framePowerBonus || 0) > 0) {
        tags.push('<span class="status-tag tag-aim">出力+' + Math.round(ally.framePowerBonus * 100) + '%</span>');
      }
      if (ally.frameTrait) {
        tags.push(
          '<span class="status-tag boss-trait-tag" title="' +
          escapeHtml(ally.frameTrait.name + '：' + ally.frameTrait.description) +
          '">特性:' + escapeHtml(ally.frameTrait.shortName) + '</span>'
        );
      }
      return tags.join(' ');
    }

    /**
     * 同期確保候補の参戦／満員入替／見送り解体ボタン群を生成する
     */
    function renderRecruitOfferActionsHtml(offer, context) {
      const livingAllies = engine.getLivingAllies(state);
      const isFull = livingAllies.length >= data.CONFIG.MAX_ALLIES;
      const isTray = context === 'tray';
      const buttons = [];

      if (!isFull) {
        buttons.push(
          '<button type="button" class="btn btn-small btn-primary" ' +
          'data-offer-action="accept" data-offer-id="' + escapeHtml(offer.offerId) + '">' +
          (isTray ? '＋ 即参戦 <kbd class="key-hint">Y</kbd>' : '＋ 味方に加える') +
          '</button>'
        );
      } else {
        livingAllies.forEach(function (ally) {
          const partsCount = (ally.parts || []).length;
          const hoverNote = partsCount > 0
            ? ally.code + ' と入れ替え（装着パーツ ' + partsCount + '個は自動で所持品へ回収）'
            : ally.code + ' と入れ替え';
          buttons.push(
            '<button type="button" class="btn btn-small btn-accent" ' +
            'data-offer-action="replace" data-offer-id="' + escapeHtml(offer.offerId) + '" ' +
            'data-replace-ally-id="' + escapeHtml(ally.id) + '" ' +
            'data-preview-ally-id="' + escapeHtml(ally.id) + '" ' +
            'title="' + escapeHtml(hoverNote) + '">' +
            '入替:' + escapeHtml(ally.code) + (ally.isStarter ? '[初期]' : '') +
            '</button>'
          );
        });
      }

      const healPct = Math.round(
        (offer.isBoss ? (data.CONFIG.DISMANTLE_BOSS_HEAL_RATIO || 0.25) : (data.CONFIG.DISMANTLE_HEAL_RATIO || 0.12)) * 100
      );
      const highThreshold = data.CONFIG.DISMANTLE_HIGH_GEN_THRESHOLD || 3;
      const itemLabel = (offer.isBoss || offer.gen >= highThreshold) ? '解除セル+1' : '再ドロー+1';
      buttons.push(
        '<button type="button" class="btn btn-small btn-ghost" ' +
        'data-offer-action="dismantle" data-offer-id="' + escapeHtml(offer.offerId) + '">' +
        '解体:全機+' + healPct + '%＆' + itemLabel + (isTray ? ' <kbd class="key-hint">X</kbd>' : '') +
        '</button>'
      );

      return buttons.join('');
    }

    /**
     * 戦闘中（PLAYERフェーズ）の非ブロッキング同期確保トレイを描画する
     */
    function renderRecruitOfferTray() {
      if (!els.recruitOfferTray) {
        return;
      }
      const offers = Array.isArray(state.recruitOffers) ? state.recruitOffers : [];
      if (isBusy || state.phase !== 'PLAYER' || offers.length === 0) {
        els.recruitOfferTray.classList.add('hidden');
        els.recruitOfferTray.classList.remove('is-boss-offer');
        els.recruitOfferTray.innerHTML = '';
        return;
      }

      const offer = offers[0];
      const powerPct = Math.round((offer.powerBonus || 0) * 100);
      const moreCount = offers.length - 1;
      const thumbCls = offer.iconPath ? 'pixel-sprite flipped' : 'pixel-sprite';
      const thumbHtml = offer.iconPath
        ? '<div class="pixel-frame recruit-mini-frame"><img class="' + thumbCls + '" src="' + escapeHtml(offer.iconPath) + '" alt="' + escapeHtml(offer.name) + '"></div>'
        : '';
      const genTagCls = offer.isBoss ? 'status-tag gen-badge is-boss-gen' : 'status-tag gen-badge';

      els.recruitOfferTray.classList.remove('hidden');
      els.recruitOfferTray.classList.toggle('is-boss-offer', Boolean(offer.isBoss));
      els.recruitOfferTray.innerHTML =
        '<div class="recruit-tray-info">' +
          thumbHtml +
          '<div class="recruit-tray-text">' +
            '<strong>' + (offer.isBoss ? '★BOSS同期確保' : '⚡同期確保') + '</strong>' +
            '<span>' + escapeHtml(offer.name) + '</span>' +
            '<span class="' + genTagCls + '">' + escapeHtml(offer.genLabel) + '</span>' +
            '<span class="panel-hint">HP ' + offer.hp + '/' + offer.maxHp + ' ・盾+' + offer.initShield + ' ・枠' + offer.egoSlots +
              (powerPct > 0 ? ' ・出力+' + powerPct + '%' : '') + '</span>' +
            (offer.frameTrait
              ? '<span class="status-tag boss-trait-tag" title="' + escapeHtml(offer.frameTrait.name + '：' + offer.frameTrait.description) + '">特性:' + escapeHtml(offer.frameTrait.shortName) + '</span>'
              : '') +
            (moreCount > 0 ? '<span class="status-tag tag-aim">他+' + moreCount + '件</span>' : '') +
          '</div>' +
        '</div>' +
        '<div class="recruit-tray-actions">' +
          renderRecruitOfferActionsHtml(offer, 'tray') +
        '</div>';
    }

    function renderAllies(preview) {
      const livingEnemies = engine.getLivingEnemies(state);
      const orderedAllies = engine.getDisplayOrderedAllies(state);
      const livingAllies = orderedAllies.filter(function (a) {
        return !a.lost && a.hp > 0;
      });
      const lostAllies = orderedAllies.filter(function (a) {
        return a.lost || a.hp <= 0;
      });

      const allyCardsHtml = livingAllies
        .map(function (ally, allyOrderIdx) {
          const isSelected = ally.id === selectedAllyId;
          const flashClass = activeFlashes[ally.id] ? ' ' + activeFlashes[ally.id] : '';
          const cardClasses = [
            'unit-card',
            'selectable',
            isSelected ? 'selected' : ''
          ].join(' ') + flashClass;

          const hpPct = ally.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((ally.hp / ally.maxHp) * 100))) : 0;
          const hpLowClass = hpPct <= 35 ? ' low' : '';
          const spriteHtml = renderSpriteFrame(ally.iconPath, ally.name, ally.flipIcon);

          const action = ally.turnAction;
          let skillHtml = '<div class="skill-box">加入ターン待機中（次ターンから行動）</div>';

          if (flowOverride === 'ENEMY') {
            // 敵フェーズ演出再生中に次ターンのドロー先漏れを防ぐ
            skillHtml = '<div class="skill-box">エネミー・フェーズ処理中...</div>';
          } else if (action && action.skill) {
            const skill = action.skill;
            const boxClasses = ['skill-box'];
            if (action.isUltimate) {
              boxClasses.push('is-ultimate');
            } else if (action.isEmptySlot) {
              boxClasses.push('is-empty-slot');
            } else if (skill.isNoise || action.isJammed) {
              boxClasses.push('is-noise');
            }

            const badges = [];
            if (action.emergencyOverclocked) {
              badges.push('<span class="status-tag tag-lost">非常OC</span>');
            } else if (action.overclocked) {
              badges.push('<span class="status-tag tag-vuln">OVERCLOCK</span>');
            } else if (action.isUltimate) {
              badges.push('<span class="status-tag tag-vuln">偶発★大技</span>');
            } else if (action.isJammed) {
              badges.push('<span class="status-tag tag-bomb">ジャミング汚染</span>');
            } else if (action.isEmptySlot) {
              badges.push('<span class="status-tag tag-defeated">空き枠</span>');
            } else if (skill.isNoise) {
              badges.push('<span class="status-tag tag-lost">手札事故</span>');
            }
            if (action.powerMultiplier > 1) {
              badges.push('<span class="status-tag tag-aim">出力 ' + action.powerMultiplier.toFixed(2) + 'x</span>');
            }

            let drawOptionsHtml = '';
            const drawnOpts = Array.isArray(action.drawnOptions) ? action.drawnOptions : [];
            if (drawnOpts.length > 1 && !action.overclocked) {
              drawOptionsHtml =
                '<div class="draw-options-bar">' +
                  '<span class="panel-hint">ドロー選択 <kbd class="key-hint">Q/E</kbd>:</span>' +
                  drawnOpts
                    .map(function (opt, optIdx) {
                      const activeCls = optIdx === action.selectedOptionIndex ? ' active' : '';
                      return (
                        '<button type="button" class="draw-opt-btn' + activeCls + '" ' +
                        'data-action="select-draw-option" data-ally-id="' + escapeHtml(ally.id) + '" ' +
                        'data-option-index="' + optIdx + '"' +
                        (isBusy || state.phase !== 'PLAYER' ? ' disabled' : '') + '>' +
                        escapeHtml(opt.skill.name) +
                        '</button>'
                      );
                    })
                    .join('') +
                '</div>';
            }

            let targetControlsHtml = '';
            if (skill.targetType === 'single_enemy') {
              targetControlsHtml =
                '<div class="quick-targets">' +
                livingEnemies
                  .map(function (enemy) {
                    const activeCls = action.targetId === enemy.id ? ' active' : '';
                    return (
                      '<button type="button" class="target-chip' + activeCls + '" ' +
                      'data-action="set-target" data-ally-id="' + escapeHtml(ally.id) + '" ' +
                      'data-target-id="' + escapeHtml(enemy.id) + '"' +
                      (isBusy || state.phase !== 'PLAYER' ? ' disabled' : '') + '>' +
                      '狙:' + escapeHtml(enemy.slot) +
                      '</button>'
                    );
                  })
                  .join('') +
                '</div>';
            } else if (skill.targetType === 'single_ally') {
              targetControlsHtml =
                '<div class="quick-targets">' +
                livingAllies
                  .map(function (targetAlly) {
                    const activeCls = action.targetId === targetAlly.id ? ' active' : '';
                    const effHp = targetAlly.hp + (targetAlly.shield || 0);
                    return (
                      '<button type="button" class="target-chip' + activeCls + '" ' +
                      'data-action="set-target" data-ally-id="' + escapeHtml(ally.id) + '" ' +
                      'data-target-id="' + escapeHtml(targetAlly.id) + '" ' +
                      'title="' + escapeHtml('HP ' + targetAlly.hp + ' + シールド ' + (targetAlly.shield || 0) + ' = ' + effHp) + '"' +
                      (isBusy || state.phase !== 'PLAYER' ? ' disabled' : '') + '>' +
                      '対:' + escapeHtml(targetAlly.code) +
                      '</button>'
                    );
                  })
                  .join('') +
                '</div>';
            } else {
              targetControlsHtml = '<span class="panel-hint">対象: ' + escapeHtml(formatTargetLabel(ally)) + '</span>';
            }

            const autoTargetHint = skill.targetType === 'single_ally'
              ? (!action.manualTarget
                  ? ' <span class="status-tag tag-sync-boost">自動:HP+盾最小</span>'
                  : ' <span class="panel-hint">(手動)</span>')
              : '';

            let predInlineHtml = '';
            const allyPrev = preview && preview.allies ? preview.allies[ally.id] : null;
            if (allyPrev && state.phase === 'PLAYER') {
              const isEnemySkill = skill.targetType === 'single_enemy' || skill.targetType === 'all_enemies';
              const predExtras = [];
              if (allyPrev.noiseShieldGained > 0) {
                predExtras.push('変換盾+' + allyPrev.noiseShieldGained);
              }
              if (allyPrev.selfRecoil > 0) {
                predExtras.push('自傷-' + allyPrev.selfRecoil);
              }
              const extraSuffix = predExtras.length > 0 ? ' / ' + predExtras.join(' / ') : '';

              if (isEnemySkill && Array.isArray(allyPrev.hits) && allyPrev.hits.length > 0) {
                const hitTexts = allyPrev.hits.map(function (h) {
                  if (skill.power > 0 || h.damage > 0) {
                    return '[' + escapeHtml(h.slot) + '] ' + h.damage + 'ダメ' + (h.defeated ? ' KILL' : '');
                  }
                  return '[' + escapeHtml(h.slot) + '] ハック/弱体';
                });
                predInlineHtml =
                  '<span class="pred-line">予測: ' +
                  hitTexts.join(' / ') +
                  extraSuffix +
                  (allyPrev.retargeted ? ' <span class="pred-retarget">(自動再照準)</span>' : '') +
                  '</span>';
              } else if (!isEnemySkill && Array.isArray(allyPrev.buffs) && allyPrev.buffs.length > 0) {
                const buffTexts = allyPrev.buffs.map(function (b) {
                  const tAlly = state.allies.find(function (a) { return a.id === b.allyId; });
                  const code = tAlly ? tAlly.code : '-';
                  const parts = [];
                  if (skill.heal > 0) {
                    parts.push('HP+' + b.heal);
                  }
                  if (skill.shield > 0) {
                    parts.push('盾+' + b.shield);
                  }
                  return escapeHtml(code) + ' ' + (parts.length > 0 ? parts.join('・') : '変化なし');
                });
                predInlineHtml = '<span class="pred-line">予測: ' + buffTexts.join(' / ') + extraSuffix + '</span>';
              }
            }

            skillHtml =
              '<div class="' + boxClasses.join(' ') + '">' +
                drawOptionsHtml +
                '<div class="skill-head">' +
                  '<span class="skill-head-main"><span class="skill-name">' + escapeHtml(skill.name) + '</span> <span class="skill-origin">[' + escapeHtml(action.egoName) + ']</span></span>' +
                  '<span>' + badges.join(' ') + '</span>' +
                '</div>' +
                '<div class="skill-desc" title="' + escapeHtml(skill.description) + '">' + escapeHtml(skill.description) + '</div>' +
                '<div class="skill-footer">' +
                  '<span class="skill-footer-meta">' +
                    '<span class="panel-hint">照準: <strong>' + escapeHtml(formatTargetLabel(ally)) + '</strong>' + autoTargetHint + '</span>' +
                    predInlineHtml +
                  '</span>' +
                  targetControlsHtml +
                '</div>' +
              '</div>';
          }

          const egoSlots = ally.egoSlots || data.CONFIG.BASE_EGO_SLOTS;
          const slotChance = Math.round(100 / egoSlots);
          const isOpen = expandedEgoAllies.has(ally.id) ? ' open' : '';
          const egoRows = ally.egos.map(function (ego) {
            return (
              '<li><strong>' + escapeHtml(ego.name) + '</strong>：通常[' +
              escapeHtml(ego.normalSkill.name) + '] / 大技[' +
              escapeHtml(ego.ultimateSkill.name) + ']</li>'
            );
          });
          for (let sIdx = ally.egos.length; sIdx < egoSlots; sIdx += 1) {
            egoRows.push(
              '<li class="ego-empty-row">[空き枠] ' +
              escapeHtml(data.EMPTY_SLOT_SKILL.name) +
              '（' + data.EMPTY_SLOT_SKILL.power + 'ダメ）</li>'
            );
          }

          const partsList = ally.parts || [];
          const partsBadgesHtml =
            '<div class="part-row-inline">' +
              '<span>改造(' + partsList.length + '/' + data.CONFIG.MAX_PARTS_PER_ALLY + '):</span>' +
              (partsList.length > 0
                ? partsList.map(function (p) {
                    return '<span class="part-tag" title="' + escapeHtml(p.name + ' (' + p.shortName + '): ' + p.description) + '">' + escapeHtml(p.name) + '</span>';
                  }).join('')
                : '<span>なし</span>') +
            '</div>';

          const egoListHtml =
            '<details class="ego-details" data-ally-egos="' + escapeHtml(ally.id) + '"' + isOpen + '>' +
              '<summary>搭載自我 (' + ally.egos.length + '/' + egoSlots + '・各枠' + slotChance + '% / 空き枠は基礎打撃)</summary>' +
              '<ul class="ego-mini-list">' +
                egoRows.join('') +
              '</ul>' +
            '</details>';

          const orderControlsDisabled = isBusy || state.phase !== 'PLAYER' || livingAllies.length <= 1;
          const upDisabled = orderControlsDisabled || allyOrderIdx === 0 ? ' disabled' : '';
          const downDisabled = orderControlsDisabled || allyOrderIdx === livingAllies.length - 1 ? ' disabled' : '';
          const orderControlsHtml =
            '<span class="order-controls" title="行動順（上から順に実行・Shift+↑↓でも入替）">' +
              '<span class="order-badge">#' + (allyOrderIdx + 1) + '</span>' +
              '<button type="button" class="order-btn" data-action="move-order" data-ally-id="' + escapeHtml(ally.id) + '" data-delta="-1" title="行動順を1つ前へ (Shift+↑)"' + upDisabled + '>▲</button>' +
              '<button type="button" class="order-btn" data-action="move-order" data-ally-id="' + escapeHtml(ally.id) + '" data-delta="1" title="行動順を1つ後へ (Shift+↓)"' + downDisabled + '>▼</button>' +
            '</span>';

          return (
            '<article class="' + cardClasses + '" data-ally-id="' + escapeHtml(ally.id) + '">' +
              '<div class="unit-main-row">' +
                spriteHtml +
                '<div class="unit-body-col">' +
                  '<div class="unit-top">' +
                    '<div class="unit-title-group">' +
                      orderControlsHtml +
                      '<span class="slot-badge ally-code">' + escapeHtml(ally.code) + '</span>' +
                      '<span class="unit-name" title="' + escapeHtml(ally.roleLabel) + '">' + escapeHtml(ally.name) + '</span>' +
                      renderAllyMetaBadgesHtml(ally) +
                      ((ally.jammedTurns || 0) > 0 ? ' <span class="status-tag tag-bomb">次T汚染</span>' : '') +
                    '</div>' +
                    (isSelected ? '<span class="status-tag tag-aim">SELECTED</span>' : '') +
                  '</div>' +
                  '<div class="bars-row">' +
                    '<div class="bar-track"><div class="bar-fill-hp' + hpLowClass + '" style="width:' + hpPct + '%"></div></div>' +
                    '<span class="stat-text">HP ' + ally.hp + '/' + ally.maxHp +
                      (ally.shield > 0 ? ' <span class="shield-text">[SHD +' + ally.shield + ']</span>' : '') +
                    '</span>' +
                  '</div>' +
                  partsBadgesHtml +
                  skillHtml +
                  egoListHtml +
                '</div>' +
              '</div>' +
            '</article>'
          );
        })
        .join('');

      const emptyCount = Math.max(0, data.CONFIG.MAX_ALLIES - livingAllies.length);
      let emptySlotsHtml = '';
      for (let i = 0; i < emptyCount; i += 1) {
        emptySlotsHtml +=
          '<div class="empty-slot-card">[空き枠] 敵撃破で乗っ取り加入（ハックでバグ度・論理爆弾を盛ると確率UP／最大' +
          data.CONFIG.MAX_ALLIES +
          '体）</div>';
      }

      // 破壊済み味方の残骸はリスト最下部へコンパクト表示し、稼働中や新規乗っ取り機体を上部に維持する
      const lostCardsHtml = lostAllies
        .map(function (ally) {
          const flashClass = activeFlashes[ally.id] ? ' ' + activeFlashes[ally.id] : '';
          const thumbCls = ally.flipIcon ? 'pixel-sprite flipped' : 'pixel-sprite';
          const thumbHtml = ally.iconPath
            ? '<div class="pixel-frame lost-mini-frame"><img class="' + thumbCls + '" src="' + escapeHtml(ally.iconPath) + '" alt="' + escapeHtml(ally.name) + '"></div>'
            : '';
          return (
            '<article class="unit-card lost-unit lost-unit-compact' + flashClass + '" data-ally-id="' + escapeHtml(ally.id) + '">' +
              '<div class="lost-unit-compact-row">' +
                thumbHtml +
                '<div class="lost-unit-meta">' +
                  '<div class="unit-title-group">' +
                    '<span class="slot-badge ally-code">' + escapeHtml(ally.code) + '</span>' +
                    '<span class="unit-name" title="' + escapeHtml(ally.roleLabel) + '">' + escapeHtml(ally.name) + '</span>' +
                  '</div>' +
                  '<span class="panel-hint">残骸（機体・自我・パーツ永久喪失）</span>' +
                '</div>' +
                '<span class="status-tag tag-lost">PERMANENTLY LOST</span>' +
              '</div>' +
            '</article>'
          );
        })
        .join('');

      els.alliesList.innerHTML = allyCardsHtml + emptySlotsHtml + lostCardsHtml;
    }

    function renderEnemies(preview) {
      const guaranteeActive = typeof engine.isFirstRecruitGuaranteeActive === 'function' && engine.isFirstRecruitGuaranteeActive(state);
      els.enemiesList.innerHTML = state.enemies
        .map(function (enemy) {
          const flashClass = activeFlashes[enemy.id] ? ' ' + activeFlashes[enemy.id] : '';
          const cardClasses = [
            'unit-card',
            enemy.defeated ? 'defeated-unit' : 'selectable'
          ].join(' ') + flashClass;

          const enemyPrev = preview && preview.enemies ? preview.enemies[enemy.id] : null;
          const isKillPredicted = Boolean(!enemy.defeated && enemyPrev && enemyPrev.defeated);
          const hpPct = enemy.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((enemy.hp / enemy.maxHp) * 100))) : 0;
          const hpAfterPct = (!enemy.defeated && enemyPrev && enemy.maxHp > 0)
            ? Math.max(0, Math.min(100, Math.round((enemyPrev.hpAfter / enemy.maxHp) * 100)))
            : hpPct;
          const hpLossPct = Math.max(0, hpPct - hpAfterPct);
          const hpLossBarHtml = hpLossPct > 0
            ? '<div class="bar-preview-loss" style="left:' + hpAfterPct + '%;width:' + hpLossPct + '%"></div>'
            : '';

          const salvageEgo = data.EGOS[enemy.salvageEgoId];

          const aimers = state.allies
            .filter(function (a) {
              return !a.lost && a.turnAction && a.turnAction.targetId === enemy.id;
            })
            .map(function (a) {
              return '<span class="status-tag tag-aim">← ' + escapeHtml(a.code) + '</span>';
            })
            .join(' ');

          const statusTags = [];
          if (enemy.defeated) {
            statusTags.push('<span class="status-tag tag-defeated">DEFEATED</span>');
          } else {
            if (isKillPredicted) {
              statusTags.push('<span class="status-tag tag-kill">KILL予測</span>');
            }
            if (enemy.vulnerableTurns > 0) {
              statusTags.push('<span class="status-tag tag-vuln">脆弱 ' + enemy.vulnerableTurns + 'T</span>');
            }
            if (enemy.logicBomb) {
              statusTags.push('<span class="status-tag tag-bomb">論理爆弾SET</span>');
            }
            if (enemy.syncAnchored) {
              statusTags.push('<span class="status-tag tag-anchor">⚓同期固定</span>');
            }
          }

          const skillsPreview = enemy.skills
            .map(function (s) {
              if (s.allyHeal > 0 && s.power <= 0) {
                return escapeHtml(s.name) + '(修復+' + s.allyHeal + ')';
              }
              const tag = s.targetType === 'all_allies' ? '全体' : '';
              const suffix = (s.unstable ? '!' : '') + (s.jamAlly ? '汚' : '') + (s.allyShield > 0 ? '+盾' : '');
              return escapeHtml(s.name) + '(' + tag + s.power + suffix + ')';
            })
            .join(' / ');
          const intentUi = formatEnemyIntentUi(enemy);
          const intentRowHtml = intentUi
            ? '<div class="enemy-intent-row ' + intentUi.cls + '" title="' + escapeHtml(intentUi.rowText) + '">' + escapeHtml(intentUi.rowText) + '</div>'
            : '';

          const spriteHtml = renderSpriteFrame(enemy.iconPath, enemy.name, false);
          const syncPct = Math.round(engine.getEnemyRecruitChance(enemy, { state: state }) * 100);
          const syncAfterPct = (!enemy.defeated && enemyPrev) ? Math.round(enemyPrev.recruitAfter * 100) : syncPct;
          const isSyncBoosted = !enemy.defeated && (enemy.bugRate > enemy.baseBugRate || enemy.logicBomb);
          const syncBadge = isSyncBoosted
            ? '<span class="status-tag tag-sync-boost">▲ハック同期中</span>'
            : '';
          const guaranteeBadge = (!enemy.defeated && guaranteeActive && syncPct === 100)
            ? '<span class="status-tag tag-sync-boost">初回保証</span>'
            : '';
          const dropPart = enemy.dropPartId ? data.PARTS[enemy.dropPartId] : null;
          const dropPct = Math.round((enemy.isBoss ? data.CONFIG.BOSS_PART_DROP_CHANCE : data.CONFIG.PART_DROP_CHANCE) * 100);
          const dropPartTitle = dropPart
            ? dropPart.name + ' (' + dropPart.shortName + '): ' + dropPart.description
            : '-';

          const hpPredSuffix = (!enemy.defeated && enemyPrev && enemyPrev.hpAfter < enemy.hp)
            ? ' <span class="pred-arrow">→ ' + enemyPrev.hpAfter + '</span>'
            : '';
          let shieldHtml = '';
          if (enemy.shield > 0) {
            const shieldPred = (!enemy.defeated && enemyPrev && enemyPrev.shieldAfter !== enemy.shield)
              ? '→' + enemyPrev.shieldAfter
              : '';
            shieldHtml = ' <span class="shield-text">[S+' + enemy.shield + shieldPred + ']</span>';
          }
          const bugAfter = (!enemy.defeated && enemyPrev) ? enemyPrev.bugAfter : enemy.bugRate;
          const bugGainPct = Math.max(0, bugAfter - enemy.bugRate);
          const bugGainBarHtml = bugGainPct > 0
            ? '<div class="bar-preview-bug" style="left:' + enemy.bugRate + '%;width:' + bugGainPct + '%"></div>'
            : '';
          const bugPredSuffix = bugGainPct > 0
            ? ' <span class="pred-arrow">→ ' + bugAfter + '%</span>'
            : '';
          const syncPredSuffix = (!enemy.defeated && enemyPrev && syncAfterPct !== syncPct)
            ? ' <span class="pred-arrow">→ <strong>' + syncAfterPct + '%</strong></span>'
            : '';

          return (
            '<article class="' + cardClasses + '" data-enemy-id="' + escapeHtml(enemy.id) + '">' +
              '<div class="unit-main-row">' +
                spriteHtml +
                '<div class="unit-body-col">' +
                  '<div class="unit-top">' +
                    '<div class="unit-title-group">' +
                      '<span class="slot-badge enemy-slot">敵 ' + escapeHtml(enemy.slot) + '</span>' +
                      '<span class="unit-name">' + escapeHtml(enemy.name) + '</span>' +
                    '</div>' +
                    '<div>' + aimers + ' ' + statusTags.join(' ') + '</div>' +
                  '</div>' +
                  '<div class="bars-dual-grid">' +
                    '<div class="bars-row">' +
                      '<div class="bar-track"><div class="bar-fill-hp enemy-hp" style="width:' + hpAfterPct + '%"></div>' + hpLossBarHtml + '</div>' +
                      '<span class="stat-text">HP ' + enemy.hp + '/' + enemy.maxHp + hpPredSuffix + shieldHtml + '</span>' +
                    '</div>' +
                    '<div class="bars-row">' +
                      '<div class="bar-track"><div class="bar-fill-bug" style="width:' + enemy.bugRate + '%"></div>' + bugGainBarHtml + '</div>' +
                      '<span class="stat-text bug-text">BUG ' + enemy.bugRate + '%' + bugPredSuffix + '</span>' +
                    '</div>' +
                  '</div>' +
                  intentRowHtml +
                  '<div class="enemy-skills-preview" title="行動パターン: ' + skillsPreview + '">技候補: ' + skillsPreview + '</div>' +
                  '<div class="enemy-compact-meta">' +
                    '<span>加入 <strong>' + syncPct + '%</strong>' + syncPredSuffix + ' ' + syncBadge + guaranteeBadge + (enemy.isBoss ? ' <span class="panel-hint">(BOSS低確率)</span>' : '') + '</span>' +
                    '<span title="' + escapeHtml(dropPartTitle) + '">落(' + dropPct + '%): <strong>' + escapeHtml(dropPart ? dropPart.name : '-') + '</strong></span>' +
                    '<span>自我: <strong>' + escapeHtml(salvageEgo ? salvageEgo.name : '-') + '</strong></span>' +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</article>'
          );
        })
        .join('');
    }

    function renderActionBar() {
      const selectedAlly = ensureSelectedAlly();
      if (selectedAlly && selectedAlly.turnAction) {
        els.selectedAllyBanner.textContent =
          '選択中: ' +
          selectedAlly.code +
          ' ' +
          selectedAlly.name +
          ' ｜ ドロー技: ' +
          selectedAlly.turnAction.skill.name +
          ' → ' +
          formatTargetLabel(selectedAlly);
      } else {
        els.selectedAllyBanner.textContent = '選択中: なし';
      }

      const canAct = state.phase === 'PLAYER' && !isBusy && Boolean(selectedAlly);

      const itemKeys = ['4', '5', '6', '7', '8'];
      const hasUnanchoredEnemy = engine.getLivingEnemies(state).some(function (enemy) {
        return !enemy.syncAnchored;
      });
      els.itemButtons.innerHTML = Object.keys(data.ITEMS)
        .map(function (itemId, idx) {
          const itemDef = data.ITEMS[itemId];
          const count = state.items[itemId] || 0;
          const alreadyOverclocked =
            itemId === 'overclock' &&
            selectedAlly &&
            selectedAlly.turnAction &&
            selectedAlly.turnAction.overclocked;
          const noAnchorTarget = itemId === 'sync_anchor' && !hasUnanchoredEnemy;
          const disabled = !canAct || count <= 0 || alreadyOverclocked || noAnchorTarget;
          const keyBadge = itemKeys[idx] ? ' <kbd class="key-hint">' + itemKeys[idx] + '</kbd>' : '';

          return (
            '<button type="button" class="btn item-btn" data-item-id="' + escapeHtml(itemId) + '"' +
            (disabled ? ' disabled' : '') +
            ' title="' + escapeHtml(itemDef.name + '：' + itemDef.description) + '">' +
              '<span class="item-btn-title">' + escapeHtml(itemDef.shortName) + ' (' + count + ')' + keyBadge + '</span>' +
            '</button>'
          );
        })
        .join('');

      const partCount = (state.partInventory || []).length;
      els.partsBtn.innerHTML = '⚙ 改造 (' + partCount + ') <kbd class="key-hint">P</kbd>';
      els.partsBtn.disabled = state.phase !== 'PLAYER' || isBusy;

      els.executeBtn.disabled = !canAct;

      if (selectedAlly) {
        const ocCost = engine.getEmergencyOverclockCost(selectedAlly);
        const alreadyOc = Boolean(selectedAlly.turnAction && selectedAlly.turnAction.overclocked);
        const canEmergencyOc =
          canAct &&
          Boolean(selectedAlly.turnAction) &&
          !alreadyOc &&
          selectedAlly.egos.length > 0 &&
          selectedAlly.hp > ocCost;
        els.emergencyOcBtn.innerHTML = '⚠ 非常解除 (-' + ocCost + 'HP) <kbd class="key-hint">O</kbd>';
        els.emergencyOcBtn.disabled = !canEmergencyOc;
      } else {
        els.emergencyOcBtn.innerHTML = '⚠ 非常解除 <kbd class="key-hint">O</kbd>';
        els.emergencyOcBtn.disabled = true;
      }
    }

    function renderCombatTicker() {
      const badgeLabels = {
        system: 'LIVE',
        player: 'PLAYER',
        support: 'SUPPORT',
        enemy: 'ENEMY',
        glitch: 'GLITCH',
        recruit: 'HIJACK!',
        part: 'PARTS!',
        lost: 'LOST!'
      };
      els.combatTicker.className = 'combat-ticker ticker-' + tickerKind;
      els.combatTicker.title = tickerMessage;
      els.tickerBadge.textContent = badgeLabels[tickerKind] || 'LIVE';
      els.tickerText.textContent = tickerMessage;
      els.tickerText.title = tickerMessage;
    }

    /**
     * 機体に装着中の全パーツ合計ボーナスを読みやすいタグ配列へ整形する
     */
    function formatAllyPartBonusSummary(ally) {
      const bonuses = engine.getAllyPartBonuses(ally);
      const summary = [];
      if (bonuses.slotBonus > 0) {
        summary.push('自我枠+' + bonuses.slotBonus);
      }
      if (bonuses.maxHpBonus > 0) {
        summary.push('最大HP+' + bonuses.maxHpBonus);
      }
      if (bonuses.drawCountBonus > 0) {
        summary.push('ドロー+' + bonuses.drawCountBonus);
      }
      if (bonuses.powerBonus > 0) {
        summary.push('威力+' + Math.round(bonuses.powerBonus * 100) + '%');
      }
      if (bonuses.ultimateChanceBonus > 0) {
        summary.push('★大技率+' + Math.round(bonuses.ultimateChanceBonus * 100) + '%');
      }
      if (bonuses.emergencyCostDiscount > 0) {
        summary.push('非常OC-' + Math.round(bonuses.emergencyCostDiscount * 100) + '%');
      }
      if (bonuses.recruitChanceBonus > 0) {
        summary.push('加入+' + Math.round(bonuses.recruitChanceBonus * 100) + '%');
      }
      if (bonuses.hackBugBonus > 0) {
        summary.push('ハック+' + bonuses.hackBugBonus + '%');
      }
      if (bonuses.turnStartShield > 0) {
        summary.push('毎T盾+' + bonuses.turnStartShield);
      }
      if (bonuses.noiseShieldBonus > 0) {
        summary.push('ノイズ盾+' + bonuses.noiseShieldBonus);
      }
      if (bonuses.glitchSquadHeal > 0) {
        summary.push('バグ回復+' + bonuses.glitchSquadHeal);
      }
      if (bonuses.vulnerableExtraBonus > 0) {
        summary.push('脆弱+' + Math.round(bonuses.vulnerableExtraBonus * 100) + '%');
      }
      if (bonuses.shieldedPowerBonus > 0) {
        summary.push('盾10+威+' + Math.round(bonuses.shieldedPowerBonus * 100) + '%');
      }
      return summary;
    }

    /**
     * 組み込み・装着モーダル共通で既存パーツの詳細性能＆合計効果を描画する
     */
    function renderInstalledPartsDetailHtml(ally, options) {
      const opts = options || {};
      const parts = ally.parts || [];
      const bonusSummary = formatAllyPartBonusSummary(ally);
      const bonusPillsHtml = bonusSummary.length > 0
        ? '<div class="part-bonus-summary">' +
            bonusSummary.map(function (label) {
              return '<span class="part-bonus-pill">' + escapeHtml(label) + '</span>';
            }).join('') +
          '</div>'
        : '';

      const itemsHtml = parts.length > 0
        ? parts
            .map(function (p, idx) {
              const unequipBtn = opts.allowUnequip
                ? '<button type="button" class="btn btn-small btn-ghost" ' +
                  'data-rest-action="unequip-part" data-ally-id="' + escapeHtml(ally.id) + '" ' +
                  'data-part-index="' + idx + '">取り外す</button>'
                : '';
              return (
                '<div class="installed-part-item">' +
                  '<div class="installed-part-head">' +
                    '<div class="unit-title-group">' +
                      '<strong>' + escapeHtml(p.name) + '</strong>' +
                      '<span class="part-tag">' + escapeHtml(p.shortName) + '</span>' +
                    '</div>' +
                    unequipBtn +
                  '</div>' +
                  '<div class="installed-part-desc">' + escapeHtml(p.description) + '</div>' +
                '</div>'
              );
            })
            .join('')
        : '<div class="panel-hint">装着中の改造パーツなし</div>';

      return (
        '<div class="installed-parts-box">' +
          '<div class="installed-parts-header">' +
            '<span>装着中パーツ (' + parts.length + '/' + data.CONFIG.MAX_PARTS_PER_ALLY + ')</span>' +
            bonusPillsHtml +
          '</div>' +
          itemsHtml +
        '</div>'
      );
    }

    /**
     * 搭載中の既存自我の通常技・★大技性能を並べて確認できるよう整形する
     */
    function renderExistingEgoSpecsHtml(ally, actionKind, canRemove) {
      const attrName = actionKind === 'rest'
        ? 'data-rest-action="uninstall-ego"'
        : 'data-salvage-action="uninstall"';
      return (ally.egos || [])
        .map(function (ego, idx) {
          return (
            '<div class="deck-ego-row">' +
              '<div class="deck-ego-top">' +
                '<strong>' + escapeHtml(ego.name) + '</strong>' +
                '<button type="button" class="btn btn-small btn-ghost" ' +
                attrName + ' data-ally-id="' + escapeHtml(ally.id) + '" ' +
                'data-ego-index="' + idx + '"' + (canRemove ? '' : ' disabled') + '>外す</button>' +
              '</div>' +
              '<div class="deck-ego-spec">' +
                '通常: ' + escapeHtml(ego.normalSkill.name) + ' (' + escapeHtml(ego.normalSkill.description) + ') ／ ' +
                '★大技: ' + escapeHtml(ego.ultimateSkill.name) + ' (' + escapeHtml(ego.ultimateSkill.description) + ')' +
              '</div>' +
            '</div>'
          );
        })
        .join('');
    }

    /**
     * 改造パーツ一覧HTMLを共通生成する（改造モーダル・サルベージ画面共用）
     */
    function renderPartInventoryHtml(parts, livingAllies) {
      if (!parts || parts.length === 0) {
        return '<div class="salvage-card">所持している未装着の改造パーツはありません。</div>';
      }
      return parts
        .map(function (part) {
          const equipButtons = livingAllies
            .map(function (ally) {
              const partsArr = ally.parts || [];
              const partCount = partsArr.length;
              const isFull = partCount >= data.CONFIG.MAX_PARTS_PER_ALLY;
              const slotsFull =
                (part.effects && part.effects.slotBonus > 0) &&
                (ally.egoSlots || data.CONFIG.BASE_EGO_SLOTS) >= data.CONFIG.MAX_EGO_SLOTS;
              const disabled = isFull || slotsFull;
              const partsTooltip = partCount > 0
                ? '装着中(' + partCount + '/' + data.CONFIG.MAX_PARTS_PER_ALLY + '): ' +
                  partsArr.map(function (p) { return p.name + '(' + p.shortName + ')'; }).join(' / ')
                : '装着パーツなし';
              return (
                '<button type="button" class="btn btn-small btn-accent" ' +
                'data-part-action="equip" data-part-instance-id="' + escapeHtml(part.instanceId) + '" ' +
                'data-ally-id="' + escapeHtml(ally.id) + '" ' +
                'data-preview-ally-id="' + escapeHtml(ally.id) + '" ' +
                'title="' + escapeHtml(partsTooltip) + '"' + (disabled ? ' disabled' : '') + '>' +
                escapeHtml(ally.code) + 'へ装着(' + partCount + '/' + data.CONFIG.MAX_PARTS_PER_ALLY + ')' +
                '</button>'
              );
            })
            .join('');

          return (
            '<div class="salvage-card">' +
              '<div class="unit-top">' +
                '<strong>' + escapeHtml(part.name) + '</strong>' +
                '<span class="part-tag">' + escapeHtml(part.shortName) + '</span>' +
              '</div>' +
              '<div class="panel-hint">' + escapeHtml(part.description) + '（拾得元: ' + escapeHtml(part.fromEnemyName || '-') + '）</div>' +
              '<div class="salvage-install-row">' +
                equipButtons +
                '<button type="button" class="btn btn-small btn-ghost" data-part-action="discard" data-part-instance-id="' + escapeHtml(part.instanceId) + '">破棄</button>' +
              '</div>' +
            '</div>'
          );
        })
        .join('');
    }

    function renderAllyModSummaryHtml(ally) {
      if (ally.lost) {
        return (
          '<div class="deck-card lost-unit" data-deck-ally-id="' + escapeHtml(ally.id) + '">' +
            '<strong>' + escapeHtml(ally.code) + ' ' + escapeHtml(ally.name) + '</strong>' +
            '<span class="status-tag tag-lost">永久ロスト済み</span>' +
          '</div>'
        );
      }
      const parts = ally.parts || [];
      const egoSlots = ally.egoSlots || data.CONFIG.BASE_EGO_SLOTS;
      return (
        '<div class="deck-card" data-deck-ally-id="' + escapeHtml(ally.id) + '">' +
          '<div class="unit-top">' +
            '<div class="unit-title-group"><strong>' + escapeHtml(ally.code) + ' ' + escapeHtml(ally.name) + '</strong> ' + renderAllyMetaBadgesHtml(ally) + '</div>' +
            '<span class="panel-hint">HP ' + ally.hp + '/' + ally.maxHp + ' ｜ 自我枠 ' + ally.egos.length + '/' + egoSlots + ' ｜ パーツ ' + parts.length + '/' + data.CONFIG.MAX_PARTS_PER_ALLY + '</span>' +
          '</div>' +
          renderInstalledPartsDetailHtml(ally, { allowUnequip: false }) +
        '</div>'
      );
    }

    function renderPartsModal() {
      if (els.partsModal.classList.contains('hidden')) {
        return;
      }
      const livingAllies = engine.getLivingAllies(state);
      els.partsInventoryList.innerHTML = renderPartInventoryHtml(state.partInventory, livingAllies);
      els.partsAlliesSummary.innerHTML = engine.getDisplayOrderedAllies(state).map(renderAllyModSummaryHtml).join('');
    }

    function renderBattleLog() {
      const logs = state.logs;
      els.logCountBadge.textContent = '(' + logs.length + '件)';

      if (logs.length > 0) {
        const latest = logs[logs.length - 1];
        els.logLatestPreview.textContent = '[S' + latest.wave + '-T' + latest.turn + '] ' + latest.text;
      } else {
        els.logLatestPreview.textContent = '-';
      }

      els.logToggleIcon.textContent = isLogOpen ? '▼' : '▶';
      els.logToggleBtn.setAttribute('aria-expanded', String(isLogOpen));
      els.battleLog.classList.toggle('hidden', !isLogOpen);

      els.battleLog.innerHTML = logs
        .map(function (entry) {
          return (
            '<div class="log-entry log-' + escapeHtml(entry.kind) + '">' +
              '<span class="log-turn">[S' + entry.wave + '-T' + entry.turn + ']</span>' +
              escapeHtml(entry.text) +
            '</div>'
          );
        })
        .join('');

      if (isLogOpen) {
        els.battleLog.scrollTop = els.battleLog.scrollHeight;
      }
    }

    function renderSalvageModal() {
      if (isBusy || state.phase !== 'SALVAGE') {
        els.salvagePanel.classList.add('hidden');
        pendingReplace = null;
        return;
      }

      els.salvagePanel.classList.remove('hidden');
      els.salvageVictoryBtn.classList.toggle('hidden', !state.campaignCleared);

      const nextBossPct = Math.round(engine.getNextBossEncounterChance(state) * 100);
      let nextBtnLabel;
      if (state.isBossEncounter) {
        nextBtnLabel = '整備ドック（休憩フェーズ）へ ▶';
      } else if (nextBossPct >= 100) {
        nextBtnLabel = '⚠ ボス戦へ突入！(100%) ▶';
      } else {
        nextBtnLabel = '次の戦闘へ（BOSS接近 ' + nextBossPct + '%） ▶';
      }
      els.salvageNextBtn.innerHTML = escapeHtml(nextBtnLabel) + ' <kbd class="key-hint">Enter</kbd>';

      if (state.campaignCleared) {
        els.salvageSubtitle.textContent =
          'セクター' + state.wave + ' の中枢ボスを撃破しました！回収した自我やパーツを組み込んでから「制覇リザルトへ」または整備ドック経由でエンドレス領域へ進めます。';
      } else if (state.isBossEncounter) {
        els.salvageSubtitle.textContent =
          'セクター' + state.wave + ' ボスを撃破！回収後に整備ドック（休憩フェーズ：HP30%回復＆パーツ換装・メニュー2選択）へ進みます。';
      } else {
        els.salvageSubtitle.textContent =
          '撃破した敵のバックアップ自我やパーツを回収しました（次の戦闘でセクターボス出現率 ' + nextBossPct + '%）。';
      }

      const livingAllies = engine.getLivingAllies(state);
      const offers = Array.isArray(state.recruitOffers) ? state.recruitOffers : [];

      if (els.salvageRecruitWrap && els.salvageRecruitList) {
        els.salvageRecruitWrap.classList.toggle('hidden', offers.length === 0);
        if (offers.length > 0) {
          els.salvageRecruitList.innerHTML = offers
            .map(function (offer) {
              const initEgo = data.EGOS[offer.salvageEgoId];
              const powerPct = Math.round((offer.powerBonus || 0) * 100);
              const cardCls = offer.isBoss ? 'salvage-card is-boss-offer' : 'salvage-card';
              return (
                '<div class="' + cardCls + '">' +
                  '<div class="unit-top">' +
                    '<div class="unit-title-group">' +
                      '<strong>' + (offer.isBoss ? '★BOSS同期確保: ' : '同期確保: ') + escapeHtml(offer.name) + '</strong>' +
                      '<span class="status-tag gen-badge' + (offer.isBoss ? ' is-boss-gen' : '') + '">' + escapeHtml(offer.genLabel) + '</span>' +
                      (offer.frameTrait
                        ? '<span class="status-tag boss-trait-tag" title="' + escapeHtml(offer.frameTrait.description) + '">特性:' + escapeHtml(offer.frameTrait.name) + '(' + escapeHtml(offer.frameTrait.shortName) + ')</span>'
                        : '') +
                    '</div>' +
                    '<span class="panel-hint">HP ' + offer.hp + '/' + offer.maxHp + ' ｜ 盾+' + offer.initShield + ' ｜ 枠' + offer.egoSlots +
                      (powerPct > 0 ? ' ｜ 出力+' + powerPct + '%' : '') + '</span>' +
                  '</div>' +
                  (initEgo
                    ? '<div class="panel-hint">初期自我: <strong>' + escapeHtml(initEgo.name) + '</strong>（' + escapeHtml(initEgo.normalSkill.name) + ' / ' + escapeHtml(initEgo.ultimateSkill.name) + '）</div>'
                    : '') +
                  '<div class="salvage-install-row">' +
                    renderRecruitOfferActionsHtml(offer, 'salvage') +
                  '</div>' +
                '</div>'
              );
            })
            .join('');
        } else {
          els.salvageRecruitList.innerHTML = '';
        }
      }

      if (state.salvagePool.length === 0) {
        els.salvagePoolList.innerHTML = '<div class="salvage-card">回収待ちの自我データはありません。先へ進めます。</div>';
      } else {
        els.salvagePoolList.innerHTML = state.salvagePool
          .map(function (item) {
            const ego = item.ego;
            const installButtons = livingAllies
              .map(function (ally) {
                const maxSlots = ally.egoSlots || data.CONFIG.BASE_EGO_SLOTS;
                const isFull = ally.egos.length >= maxSlots;
                const partsArr = ally.parts || [];
                const partsSummaryText = partsArr.length > 0
                  ? partsArr.map(function (p) { return p.name + '(' + p.shortName + ')'; }).join(' / ')
                  : 'パーツなし';
                const previewTitle = '自我枠 ' + ally.egos.length + '/' + maxSlots + ' ｜ ' + partsSummaryText;
                return (
                  '<button type="button" class="btn btn-small btn-accent" ' +
                  'data-salvage-action="install" data-salvage-id="' + escapeHtml(item.salvageId) + '" ' +
                  'data-ally-id="' + escapeHtml(ally.id) + '" ' +
                  'data-preview-ally-id="' + escapeHtml(ally.id) + '" ' +
                  'title="' + escapeHtml(previewTitle) + '">' +
                  escapeHtml(ally.code) + 'へ組込' + (isFull ? '(上書き)' : '') +
                  '</button>'
                );
              })
              .join('');

            let replaceHtml = '';
            if (pendingReplace && pendingReplace.salvageId === item.salvageId) {
              const targetAlly = livingAllies.find(function (a) {
                return a.id === pendingReplace.allyId;
              });
              if (targetAlly) {
                replaceHtml =
                  '<div class="skill-box is-noise">' +
                    '<div><strong>' + escapeHtml(targetAlly.code) + '</strong> は満杯です。上書きする自我を選択してください：</div>' +
                    '<div class="salvage-install-row">' +
                      targetAlly.egos
                        .map(function (oldEgo, idx) {
                          return (
                            '<button type="button" class="btn btn-small btn-danger-outline replace-ego-btn" ' +
                            'data-salvage-action="confirm-replace" data-salvage-id="' + escapeHtml(item.salvageId) + '" ' +
                            'data-ally-id="' + escapeHtml(targetAlly.id) + '" data-ego-index="' + idx + '">' +
                              '<span><strong>' + escapeHtml(oldEgo.name) + '</strong> を上書き</span>' +
                              '<span class="replace-ego-spec">通常: ' + escapeHtml(oldEgo.normalSkill.name) + ' — ' + escapeHtml(oldEgo.normalSkill.description) + ' ／ ★大技: ' + escapeHtml(oldEgo.ultimateSkill.name) + '</span>' +
                            '</button>'
                          );
                        })
                        .join('') +
                    '</div>' +
                  '</div>';
              }
            }

            return (
              '<div class="salvage-card">' +
                '<div class="unit-top">' +
                  '<strong>' + escapeHtml(ego.name) + '</strong>' +
                  '<span class="panel-hint">回収元: [' + escapeHtml(item.fromSlot) + ']' + escapeHtml(item.fromEnemyName) + '</span>' +
                '</div>' +
                '<div class="panel-hint">' + escapeHtml(ego.description) + '</div>' +
                '<div class="skill-desc">通常: <strong>' + escapeHtml(ego.normalSkill.name) + '</strong> — ' + escapeHtml(ego.normalSkill.description) + '</div>' +
                '<div class="skill-desc">★大技: <strong>' + escapeHtml(ego.ultimateSkill.name) + '</strong> — ' + escapeHtml(ego.ultimateSkill.description) + '</div>' +
                '<div class="salvage-install-row">' +
                  installButtons +
                  '<button type="button" class="btn btn-small btn-ghost" data-salvage-action="discard" data-salvage-id="' + escapeHtml(item.salvageId) + '">破棄</button>' +
                '</div>' +
                replaceHtml +
              '</div>'
            );
          })
          .join('');
      }

      els.salvagePartsList.innerHTML = renderPartInventoryHtml(state.partInventory, livingAllies);

      els.salvageAlliesDecks.innerHTML = engine.getDisplayOrderedAllies(state)
        .map(function (ally) {
          if (ally.lost) {
            return (
              '<div class="deck-card lost-unit" data-deck-ally-id="' + escapeHtml(ally.id) + '">' +
                '<strong>' + escapeHtml(ally.code) + ' ' + escapeHtml(ally.name) + '</strong>' +
                '<span class="status-tag tag-lost">永久ロスト済み（組み込み不可）</span>' +
              '</div>'
            );
          }
          const canRemove = ally.egos.length > 1;
          const egoSlots = ally.egoSlots || data.CONFIG.BASE_EGO_SLOTS;
          return (
            '<div class="deck-card" data-deck-ally-id="' + escapeHtml(ally.id) + '">' +
              '<div class="unit-top">' +
                '<div class="unit-title-group"><strong>' + escapeHtml(ally.code) + ' ' + escapeHtml(ally.name) + '</strong> ' + renderAllyMetaBadgesHtml(ally) + '</div>' +
                '<span class="panel-hint">HP ' + ally.hp + '/' + ally.maxHp + ' ｜ 自我 ' + ally.egos.length + '/' + egoSlots + '</span>' +
              '</div>' +
              renderInstalledPartsDetailHtml(ally, { allowUnequip: false }) +
              renderExistingEgoSpecsHtml(ally, 'salvage', canRemove) +
            '</div>'
          );
        })
        .join('');
    }

    function renderRestModal() {
      if (isBusy || state.phase !== 'REST') {
        els.restModal.classList.add('hidden');
        return;
      }

      els.restModal.classList.remove('hidden');
      const session = state.restSession || {
        actionsRemaining: 0,
        usedActionIds: [],
        autoHealReports: []
      };
      const livingAllies = engine.getLivingAllies(state);

      els.restActionsCounter.textContent =
        '残り整備: ' + session.actionsRemaining + ' / ' + data.CONFIG.REST_ACTION_LIMIT;
      const healSummary = (session.autoHealReports && session.autoHealReports.length > 0)
        ? '自動修復(30%): ' + session.autoHealReports.join(', ') + ' ｜ '
        : '';
      els.restSubtitle.textContent =
        healSummary + '普段は外せないパーツの取り外し・別機体への移植が自由に行えます。下のメニューからあと ' + session.actionsRemaining + ' つ選択可能。';

      const restActions = Object.values(data.REST_ACTIONS || {});
      els.restActionsGrid.innerHTML = restActions
        .map(function (act, actIdx) {
          const isUsed = session.usedActionIds.indexOf(act.id) !== -1;
          const noTurnsLeft = session.actionsRemaining <= 0;
          let actionButtonsHtml = '';
          if (act.requiresAllyTarget) {
            actionButtonsHtml = '<div class="salvage-install-row">' +
              livingAllies
                .map(function (ally) {
                  const dis = isUsed || noTurnsLeft;
                  return (
                    '<button type="button" class="btn btn-small btn-accent" ' +
                    'data-rest-action="perform-action" data-rest-action-id="' + escapeHtml(act.id) + '" ' +
                    'data-ally-id="' + escapeHtml(ally.id) + '"' + (dis ? ' disabled' : '') + '>' +
                    escapeHtml(ally.code) + 'を補強</button>'
                  );
                })
                .join('') +
              '</div>';
          } else {
            const dis = isUsed || noTurnsLeft;
            actionButtonsHtml =
              '<button type="button" class="btn btn-small btn-accent" ' +
              'data-rest-action="perform-action" data-rest-action-id="' + escapeHtml(act.id) + '"' + (dis ? ' disabled' : '') + '>' +
              (isUsed ? '実施済み' : 'この整備を実施') +
              '</button>';
          }

          return (
            '<div class="rest-action-card' + (isUsed ? ' is-used' : '') + '">' +
              '<div>' +
                '<div class="rest-action-head">' +
                  '<strong><kbd class="key-hint">' + (actIdx + 1) + '</kbd> ' + escapeHtml(act.name) + '</strong>' +
                  '<span class="part-tag">' + escapeHtml(act.shortName) + '</span>' +
                '</div>' +
                '<div class="panel-hint">' + escapeHtml(act.description) + '</div>' +
              '</div>' +
              actionButtonsHtml +
            '</div>'
          );
        })
        .join('');

      els.restPartsInventory.innerHTML = renderPartInventoryHtml(state.partInventory, livingAllies);

      els.restAlliesPanel.innerHTML = engine.getDisplayOrderedAllies(state)
        .map(function (ally) {
          if (ally.lost) {
            return (
              '<div class="deck-card lost-unit" data-deck-ally-id="' + escapeHtml(ally.id) + '">' +
                '<strong>' + escapeHtml(ally.code) + ' ' + escapeHtml(ally.name) + '</strong>' +
                '<span class="status-tag tag-lost">永久ロスト済み</span>' +
              '</div>'
            );
          }
          const canRemoveEgo = ally.egos.length > 1;
          const egoSlots = ally.egoSlots || data.CONFIG.BASE_EGO_SLOTS;
          const parts = ally.parts || [];

          return (
            '<div class="deck-card" data-deck-ally-id="' + escapeHtml(ally.id) + '">' +
              '<div class="unit-top">' +
                '<div class="unit-title-group"><strong>' + escapeHtml(ally.code) + ' ' + escapeHtml(ally.name) + '</strong> ' + renderAllyMetaBadgesHtml(ally) + '</div>' +
                '<span class="panel-hint">HP ' + ally.hp + '/' + ally.maxHp + ' ｜ 自我 ' + ally.egos.length + '/' + egoSlots + ' ｜ パーツ ' + parts.length + '/' + data.CONFIG.MAX_PARTS_PER_ALLY + '</span>' +
              '</div>' +
              renderInstalledPartsDetailHtml(ally, { allowUnequip: true }) +
              '<div class="panel-hint">搭載自我:</div>' +
              renderExistingEgoSpecsHtml(ally, 'rest', canRemoveEgo) +
            '</div>'
          );
        })
        .join('');
    }

    function renderResultModal() {
      if (isBusy || (state.phase !== 'VICTORY' && state.phase !== 'DEFEAT')) {
        els.resultModal.classList.add('hidden');
        return;
      }

      els.resultModal.classList.remove('hidden');
      const isVictory = state.phase === 'VICTORY';
      els.resultTitle.textContent = isVictory
        ? 'MISSION COMPLETE // セクター4制覇'
        : 'MISSION FAILED // 全味方機体ロスト';
      els.resultEndlessBtn.classList.toggle('hidden', !isVictory);

      const livingCount = engine.getLivingAllies(state).length;
      els.resultSummary.innerHTML =
        '<div>到達セクター: <strong>セクター ' + state.wave + '</strong>（ターン ' + state.turn + '）</div>' +
        '<div>生存味方機体: <strong>' + livingCount + ' / ' + state.allies.length + '</strong></div>' +
        '<div>永久ロスト機体数: <strong>' + state.lostRecords.length + '</strong></div>';

      if (state.lostRecords.length === 0) {
        els.resultLostList.innerHTML = '<div class="deck-card">永久ロストした機体・自我はありませんでした。</div>';
      } else {
        els.resultLostList.innerHTML = state.lostRecords
          .map(function (rec) {
            const egoList = rec.lostEgos.map(function (e) { return e.name; }).join(', ') || 'なし';
            const partList = (rec.lostParts || []).map(function (p) { return p.name; }).join(', ') || 'なし';
            return (
              '<div class="deck-card">' +
                '<strong>[セクター' + rec.wave + ' T' + rec.turn + '] ' + escapeHtml(rec.allyCode) + ' ' + escapeHtml(rec.allyName) + '</strong>' +
                '<div>撃破元: ' + escapeHtml(rec.killerName) + '</div>' +
                '<div>喪失した自我: ' + escapeHtml(egoList) + '</div>' +
                '<div>喪失したパーツ: ' + escapeHtml(partList) + '</div>' +
              '</div>'
            );
          })
          .join('');
      }
    }

    function renderDraftModal() {
      if (state.phase !== 'DRAFT') {
        els.draftModal.classList.add('hidden');
        return;
      }

      els.draftModal.classList.remove('hidden');
      const starter = state.allies[0];
      if (starter) {
        const initSlots = starter.egoSlots || data.CONFIG.BASE_EGO_SLOTS;
        els.draftAllyPreview.innerHTML =
          renderSpriteFrame(starter.iconPath, starter.name, starter.flipIcon) +
          '<div>' +
            '<div><span class="slot-badge ally-code">' + escapeHtml(starter.code) + '</span> <strong>' + escapeHtml(starter.name) + '</strong> (' + escapeHtml(starter.roleLabel) + ')</div>' +
            '<div class="panel-hint">最大HP ' + starter.maxHp + ' ｜ 初期自我枠 ' + initSlots + '（パーツ改造で最大' + data.CONFIG.MAX_EGO_SLOTS + 'まで拡張可）</div>' +
          '</div>';
      }

      const pickTarget = data.CONFIG.DRAFT_PICK_COUNT;
      els.draftCounter.textContent = '選択中: ' + draftSelection.size + ' / ' + pickTarget;
      els.draftConfirmBtn.disabled = draftSelection.size !== pickTarget;

      els.draftCards.innerHTML = state.draftPool
        .map(function (ego, idx) {
          const isSelected = draftSelection.has(idx);
          const roleLabels = { attack: '攻撃', hack: 'ハック', support: '支援', chaos: '特殊/カオス' };
          return (
            '<button type="button" class="draft-card' + (isSelected ? ' selected' : '') + '" data-draft-index="' + idx + '">' +
              '<div class="unit-top">' +
                '<strong><kbd class="key-hint">' + (idx + 1) + '</kbd> ' + escapeHtml(ego.name) + '</strong>' +
                '<span class="role-pill">' + escapeHtml(roleLabels[ego.role] || ego.role) + '</span>' +
              '</div>' +
              '<div class="panel-hint">' + escapeHtml(ego.description) + '</div>' +
              '<div class="skill-desc">通常: <strong>' + escapeHtml(ego.normalSkill.name) + '</strong> — ' + escapeHtml(ego.normalSkill.description) + '</div>' +
              '<div class="skill-desc">★大技: <strong>' + escapeHtml(ego.ultimateSkill.name) + '</strong> — ' + escapeHtml(ego.ultimateSkill.description) + '</div>' +
            '</button>'
          );
        })
        .join('');
    }

    function getAimedEnemyIdsForSelectedAlly() {
      const selectedAlly = ensureSelectedAlly();
      if (state.phase !== 'PLAYER' || flowOverride || !selectedAlly || selectedAlly.lost || !selectedAlly.turnAction || !selectedAlly.turnAction.skill) {
        return new Set();
      }
      const skill = selectedAlly.turnAction.skill;
      if (skill.targetType === 'single_enemy' && selectedAlly.turnAction.targetId) {
        return new Set([selectedAlly.turnAction.targetId]);
      }
      if (skill.targetType === 'all_enemies') {
        return new Set(engine.getLivingEnemies(state).map(function (e) { return e.id; }));
      }
      return new Set();
    }

    /**
     * バトルステージ上のユニット位置をもとにロックオン照準線・攻撃ビーム・ポップアップを同期描画する
     */
    function renderStageOverlayFx() {
      if (!els.battleStage || !els.stageFxLayer || !els.stagePopups) {
        return;
      }
      els.stageFxLayer.innerHTML = '';
      els.stagePopups.innerHTML = '';
      if (typeof els.battleStage.getBoundingClientRect !== 'function') {
        return;
      }

      const stageRect = els.battleStage.getBoundingClientRect();
      if (!stageRect || stageRect.width <= 0 || stageRect.height <= 0) {
        return;
      }

      function getUnitPoint(unitId) {
        const el = els.battleStage.querySelector('[data-stage-unit-id="' + unitId + '"] .stage-sprite-wrap');
        if (!el || typeof el.getBoundingClientRect !== 'function') {
          return null;
        }
        const r = el.getBoundingClientRect();
        return {
          x: r.left - stageRect.left + r.width / 2,
          y: r.top - stageRect.top + r.height * 0.45,
          topY: Math.max(24, r.top - stageRect.top - 10)
        };
      }

      const svgNs = 'http://www.w3.org/2000/svg';
      function appendSvgEl(tag, attrs) {
        const node = doc.createElementNS(svgNs, tag);
        Object.keys(attrs).forEach(function (k) {
          node.setAttribute(k, String(attrs[k]));
        });
        els.stageFxLayer.appendChild(node);
      }

      // 通常待機中は選択中味方から照準先（敵または支援対象味方）へ破線ロックオン線を表示
      if (!activeStageFx && state.phase === 'PLAYER' && !flowOverride) {
        const selectedAlly = ensureSelectedAlly();
        if (selectedAlly && !selectedAlly.lost && selectedAlly.turnAction && selectedAlly.turnAction.skill) {
          const fromPt = getUnitPoint(selectedAlly.id);
          const skill = selectedAlly.turnAction.skill;
          if (fromPt) {
            if (skill.targetType === 'single_enemy' || skill.targetType === 'all_enemies') {
              getAimedEnemyIdsForSelectedAlly().forEach(function (enemyId) {
                const toPt = getUnitPoint(enemyId);
                if (toPt) {
                  appendSvgEl('line', {
                    x1: fromPt.x.toFixed(1),
                    y1: fromPt.y.toFixed(1),
                    x2: toPt.x.toFixed(1),
                    y2: toPt.y.toFixed(1),
                    class: 'stage-fx-aim'
                  });
                  appendSvgEl('circle', {
                    cx: toPt.x.toFixed(1),
                    cy: toPt.y.toFixed(1),
                    r: 3.5,
                    fill: 'rgba(140, 255, 255, 0.9)'
                  });
                }
              });
            } else if (skill.targetType === 'single_ally' && selectedAlly.turnAction.targetId && selectedAlly.turnAction.targetId !== selectedAlly.id) {
              const allyPt = getUnitPoint(selectedAlly.turnAction.targetId);
              if (allyPt) {
                appendSvgEl('line', {
                  x1: fromPt.x.toFixed(1),
                  y1: fromPt.y.toFixed(1),
                  x2: allyPt.x.toFixed(1),
                  y2: allyPt.y.toFixed(1),
                  class: 'stage-fx-aim',
                  style: 'stroke: rgba(52, 211, 153, 0.78); filter: drop-shadow(0 0 4px rgba(52, 211, 153, 0.6));'
                });
                appendSvgEl('circle', {
                  cx: allyPt.x.toFixed(1),
                  cy: allyPt.y.toFixed(1),
                  r: 3.5,
                  fill: 'rgba(52, 211, 153, 0.9)'
                });
              }
            }
          }
        }
        return;
      }

      if (!activeStageFx) {
        return;
      }

      // ビーム・アーク・着弾リング描画
      (activeStageFx.beams || []).forEach(function (beam) {
        const fromPt = getUnitPoint(beam.fromId);
        if (!fromPt) {
          return;
        }
        let toPt = null;
        if (beam.toCenterVoid) {
          toPt = {
            x: stageRect.width * 0.48,
            y: stageRect.height * 0.54
          };
        } else if (beam.toId) {
          toPt = getUnitPoint(beam.toId);
        }
        if (!toPt) {
          return;
        }

        if (beam.fromId === beam.toId) {
          appendSvgEl('circle', {
            cx: toPt.x.toFixed(1),
            cy: toPt.y.toFixed(1),
            r: 22,
            class: 'stage-fx-beam',
            stroke: beam.color || '#c084fc',
            'stroke-width': beam.width || 3,
            'stroke-dasharray': '5 3'
          });
        } else if (beam.curved) {
          const midX = (fromPt.x + toPt.x) / 2;
          const midY = Math.min(fromPt.y, toPt.y) - 34;
          appendSvgEl('path', {
            d: 'M ' + fromPt.x.toFixed(1) + ' ' + fromPt.y.toFixed(1) + ' Q ' + midX.toFixed(1) + ' ' + midY.toFixed(1) + ' ' + toPt.x.toFixed(1) + ' ' + toPt.y.toFixed(1),
            class: 'stage-fx-beam',
            stroke: beam.color || '#c084fc',
            'stroke-width': beam.width || 3
          });
        } else {
          appendSvgEl('line', {
            x1: fromPt.x.toFixed(1),
            y1: fromPt.y.toFixed(1),
            x2: toPt.x.toFixed(1),
            y2: toPt.y.toFixed(1),
            class: 'stage-fx-beam',
            stroke: beam.color || '#8cffff',
            'stroke-width': beam.width || 3
          });
        }

        appendSvgEl('circle', {
          cx: toPt.x.toFixed(1),
          cy: toPt.y.toFixed(1),
          r: beam.width && beam.width >= 4 ? 12 : 8,
          fill: 'none',
          stroke: beam.color || '#8cffff',
          'stroke-width': 2,
          class: 'stage-fx-beam'
        });
      });

      // ダメージ・バグ・回復・乗っ取りポップアップ配置
      (activeStageFx.popups || []).forEach(function (pop) {
        const pt = getUnitPoint(pop.unitId);
        const div = doc.createElement('div');
        div.className = 'stage-popup ' + (pop.variant || 'popup-dmg');
        div.textContent = pop.text;
        const leftPx = pt ? pt.x : stageRect.width * 0.5;
        const topPx = (pt ? pt.topY : stageRect.height * 0.4) + (pop.offsetY || 0);
        div.style.left = Math.round(leftPx) + 'px';
        div.style.top = Math.max(8, Math.round(topPx)) + 'px';
        els.stagePopups.appendChild(div);
      });
    }

    /**
     * 上部横長バトルステージ（背景・左右透過ドット機体・状態HUD）を描画する
     */
    function renderBattleStage(preview) {
      if (!els.battleStage) {
        return;
      }
      const themeKey = state.waveTheme || 'factory';
      if (doc.body && typeof doc.body.setAttribute === 'function') {
        doc.body.setAttribute('data-sector-theme', themeKey);
      }

      if (els.stageBg) {
        els.stageBg.style.backgroundImage = state.waveBgPath ? 'url("' + state.waveBgPath + '")' : '';
      }

      const themeMeta = (data.SECTOR_THEMES && data.SECTOR_THEMES[themeKey]) || {};
      if (els.stageSectorTag) {
        const encTag = '[' + state.wave + '-' + (state.encounter || 1) + (state.isBossEncounter ? ' ⚠BOSS' : '') + ']';
        const poolList = typeof data.getWaveEnemyPool === 'function' ? data.getWaveEnemyPool(state.wave) : [];
        const poolLabel = poolList.length > 0
          ? (state.wave > data.WAVES.length ? ' ・ 全' + poolList.length + '種' : ' ・ 出現敵種 ' + poolList.length + '種')
          : '';
        els.stageSectorTag.textContent = (themeMeta.camCode || 'CAM-01') + ' // ' + state.waveTitle + ' ' + encTag + poolLabel;
      }

      const phaseCode = flowOverride || state.phase;
      const phaseNames = {
        DRAFT: 'INITIAL DRAFT',
        PLAYER: 'PLAYER PHASE',
        PLAYER_EXEC: 'EXECUTING COMMAND',
        ENEMY: 'ENEMY PHASE // BUG',
        SALVAGE: 'SECTOR CLEAR',
        REST: 'MAINTENANCE DOCK',
        VICTORY: 'OPERATION COMPLETE',
        DEFEAT: 'SIGNAL LOST'
      };
      if (els.stagePhaseTag) {
        els.stagePhaseTag.textContent = phaseNames[phaseCode] || phaseCode;
        els.stagePhaseTag.classList.toggle('is-enemy', phaseCode === 'ENEMY' || phaseCode === 'DEFEAT');
      }

      els.battleStage.classList.toggle('is-boss-battle', Boolean(state.isBossEncounter));
      els.battleStage.classList.toggle('stage-shake', Boolean(activeStageFx && activeStageFx.shake));

      if (els.stageCallout) {
        if (activeStageFx && activeStageFx.callout) {
          els.stageCallout.textContent = activeStageFx.callout.text;
          els.stageCallout.className = 'stage-callout ' + (activeStageFx.callout.cls || '');
        } else {
          els.stageCallout.className = 'stage-callout hidden';
          els.stageCallout.textContent = '';
        }
      }

      const unitAnimMap = (activeStageFx && activeStageFx.unitAnimMap) || {};
      const aimedIds = getAimedEnemyIdsForSelectedAlly();

      if (els.stageAllies) {
        const orderedStageAllies = engine.getDisplayOrderedAllies(state);
        const livingStageAllies = orderedStageAllies.filter(function (a) {
          return !a.lost && a.hp > 0;
        });
        const lostStageAllies = orderedStageAllies.filter(function (a) {
          return a.lost || a.hp <= 0;
        });
        const curEnc = state.encounter || 1;
        // 過去の戦闘の残骸は次戦ステージから外し、現在戦闘の残骸のみ後方へ配置する
        const currentEncounterLost = lostStageAllies.filter(function (a) {
          return (
            (a.lostWave === state.wave && a.lostEncounter === curEnc) ||
            Boolean(activeFlashes[a.id]) ||
            Boolean(unitAnimMap[a.id])
          );
        });
        const stageAlliesToRender = livingStageAllies.length > 0
          ? currentEncounterLost.concat(livingStageAllies)
          : (currentEncounterLost.length > 0 ? currentEncounterLost : lostStageAllies.slice(-1));

        els.stageAllies.innerHTML = stageAlliesToRender
          .map(function (ally) {
            const isSelected = ally.id === selectedAllyId && !ally.lost;
            const animCls = unitAnimMap[ally.id] ? ' ' + unitAnimMap[ally.id] : '';
            const cls = [
              'stage-unit',
              'ally',
              ally.lost ? 'lost' : 'alive selectable',
              isSelected ? 'selected' : ''
            ].join(' ') + animCls;
            const hpPct = ally.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((ally.hp / ally.maxHp) * 100))) : 0;
            const spriteCls = ally.flipIcon ? 'stage-sprite flipped' : 'stage-sprite';
            const badgeHtml = ally.shield > 0
              ? '<span class="stage-shd-pill">SHD+' + ally.shield + '</span>'
              : (isSelected ? '<span class="stage-shd-pill">SEL</span>' : '<span></span>');

            return (
              '<div class="' + cls + '" data-stage-ally-id="' + escapeHtml(ally.id) + '" data-stage-unit-id="' + escapeHtml(ally.id) + '">' +
                '<div class="stage-unit-hud">' +
                  '<div class="stage-unit-hud-top">' +
                    '<span class="stage-unit-code">' + escapeHtml(ally.code) + '</span>' +
                    '<span class="stage-unit-hp-num">' + ally.hp + '/' + ally.maxHp + '</span>' +
                  '</div>' +
                  '<div class="stage-mini-bar">' +
                    '<div class="stage-mini-fill' + (hpPct <= 35 ? ' low' : '') + '" style="width:' + hpPct + '%"></div>' +
                  '</div>' +
                  '<div class="stage-mini-badges">' + badgeHtml + '<span></span></div>' +
                '</div>' +
                '<div class="stage-sprite-wrap">' +
                  '<div class="stage-shadow"></div>' +
                  '<img class="' + spriteCls + '" src="' + escapeHtml(ally.iconPath || '') + '" alt="' + escapeHtml(ally.name) + '">' +
                  (ally.lost ? '<span class="stage-unit-offline">LOST</span>' : '') +
                '</div>' +
              '</div>'
            );
          })
          .join('');
      }

      if (els.stageEnemies) {
        els.stageEnemies.innerHTML = state.enemies
          .map(function (enemy) {
            const isAimed = !enemy.defeated && aimedIds.has(enemy.id);
            const animCls = unitAnimMap[enemy.id] ? ' ' + unitAnimMap[enemy.id] : '';
            const cls = [
              'stage-unit',
              'enemy',
              enemy.defeated ? 'dead' : 'alive selectable',
              enemy.isBoss ? 'is-boss' : '',
              !enemy.defeated && enemy.bugRate >= 45 ? 'high-bug' : '',
              isAimed ? 'aimed' : ''
            ].join(' ') + animCls;
            const hpPct = enemy.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((enemy.hp / enemy.maxHp) * 100))) : 0;
            const stageKill = Boolean(!enemy.defeated && preview && preview.enemies && preview.enemies[enemy.id] && preview.enemies[enemy.id].defeated);
            const intentUi = formatEnemyIntentUi(enemy);

            return (
              '<div class="' + cls + '" data-stage-enemy-id="' + escapeHtml(enemy.id) + '" data-stage-unit-id="' + escapeHtml(enemy.id) + '">' +
                '<div class="stage-unit-hud">' +
                  '<div class="stage-unit-hud-top">' +
                    '<span class="stage-unit-code">[' + escapeHtml(enemy.slot) + ']</span>' +
                    '<span class="stage-unit-hp-num">' + enemy.hp + '/' + enemy.maxHp + '</span>' +
                  '</div>' +
                  '<div class="stage-mini-bar">' +
                    '<div class="stage-mini-fill enemy" style="width:' + hpPct + '%"></div>' +
                  '</div>' +
                  '<div class="stage-mini-badges">' +
                    '<span class="stage-bug-pill">B' + enemy.bugRate + '%</span>' +
                    (intentUi ? '<span class="stage-intent-pill ' + intentUi.cls + '" title="' + escapeHtml(intentUi.rowText) + '">' + escapeHtml(intentUi.pillText) + '</span>' : '') +
                    (stageKill ? '<span class="stage-kill-pill">KILL</span>' : '') +
                    (enemy.syncAnchored ? '<span class="stage-anchor-pill" title="同期アンカー固定">⚓</span>' : '') +
                    (enemy.shield > 0
                      ? '<span class="stage-shd-pill">S+' + enemy.shield + '</span>'
                      : (enemy.logicBomb ? '<span class="stage-bug-pill">💣</span>' : '')) +
                  '</div>' +
                '</div>' +
                '<div class="stage-sprite-wrap">' +
                  '<div class="stage-shadow"></div>' +
                  (isAimed ? '<div class="stage-reticle"></div>' : '') +
                  '<img class="stage-sprite" src="' + escapeHtml(enemy.iconPath || '') + '" alt="' + escapeHtml(enemy.name) + '">' +
                  (enemy.defeated ? '<span class="stage-unit-offline">OFFLINE</span>' : '') +
                '</div>' +
              '</div>'
            );
          })
          .join('');
      }

      renderStageOverlayFx();
    }

    function isModalOpen(el) {
      return Boolean(el && !el.classList.contains('hidden'));
    }

    /**
     * 現在開いているモーダルまたはフェーズに応じた1行キーボード操作ガイドを描画する
     */
    function renderKeyGuide() {
      if (!els.keyGuideBar) {
        return;
      }

      let items = [];
      if (isModalOpen(els.rulesModal)) {
        items = [
          ['Esc / ?', '説明を閉じる']
        ];
      } else if (isModalOpen(els.overclockModal)) {
        items = [
          ['1-6', '★大技を選択発動'],
          ['Esc', '閉じる']
        ];
      } else if (isModalOpen(els.partsModal)) {
        items = [
          ['Esc / P', '改造モーダルを閉じる']
        ];
      } else if (state.phase === 'DRAFT') {
        items = [
          ['1-6', '自我候補を選択/解除'],
          ['R', '再抽選'],
          ['Enter', '出撃確定 (3枚選択後)']
        ];
      } else if (state.phase === 'SALVAGE') {
        items = [
          ['Enter', pendingReplace ? '上書きする枠をクリック' : '次へ進む']
        ];
      } else if (state.phase === 'REST') {
        items = [
          ['1-4', '整備メニュー実施'],
          ['Enter', '次のセクターへ出撃']
        ];
      } else if (state.phase === 'DEFEAT') {
        items = [
          ['Enter', '新規出撃']
        ];
      } else if (state.phase === 'PLAYER') {
        const offers = Array.isArray(state.recruitOffers) ? state.recruitOffers : [];
        const hasFreeSlot = engine.getLivingAllies(state).length < data.CONFIG.MAX_ALLIES;
        items = [
          ['Enter / Space', 'コマンド実行'],
          ['1-3 / ↑↓', '味方選択'],
          ['Shift+↑↓', '行動順'],
          ['A/B/C / ←→', '敵照準'],
          ['Q/E', '2回ドロー切替'],
          ['4-8', 'アイテム'],
          ['O', '非常解除'],
          ['P', '改造'],
          ['T', '速度'],
          ['M', '音'],
          ['L', 'ログ'],
          ['?', '説明']
        ];
        if (offers.length > 0) {
          items.unshift(hasFreeSlot ? ['Y/X', '同期即参戦/解体'] : ['X', '同期候補解体']);
        }
      } else {
        items = [
          ['?', '仕様・操作説明']
        ];
      }

      els.keyGuideBar.innerHTML = items
        .map(function (pair) {
          return '<span class="key-guide-item"><kbd class="key-hint">' + escapeHtml(pair[0]) + '</kbd>' + escapeHtml(pair[1]) + '</span>';
        })
        .join('');
    }

    function render() {
      ensureSelectedAlly();
      const shownTurn = displayTurnOverride !== null ? displayTurnOverride : state.turn;
      els.sectorLabel.textContent =
        'SECTOR ' + state.wave + '-' + (state.encounter || 1) +
        (state.isBossEncounter ? ' [BOSS]' : '') +
        (state.endlessMode ? ' [ENDLESS]' : '');
      els.waveTitle.textContent = state.waveTitle;
      els.turnLabel.textContent = 'TURN ' + shownTurn;
      if (doc.body && doc.body.dataset) {
        doc.body.dataset.speed = speedMode;
      }
      const speedLabel = speedMode === 'instant' ? '演出: 即時' : (speedMode === 'fast' ? '演出: 高速' : '演出: 通常');
      els.speedToggleBtn.innerHTML = speedLabel + ' <kbd class="key-hint">T</kbd>';
      syncAudioControls();
      syncBgm();

      if (els.bossSignalPill) {
        if (state.isBossEncounter) {
          els.bossSignalPill.textContent = '⚠ BOSS ENCOUNTER';
          els.bossSignalPill.className = 'boss-signal-pill is-danger';
        } else if (state.phase === 'REST') {
          els.bossSignalPill.textContent = 'MAINTENANCE DOCK';
          els.bossSignalPill.className = 'boss-signal-pill';
        } else {
          const bossPct = Math.round(engine.getNextBossEncounterChance(state) * 100);
          els.bossSignalPill.textContent = bossPct >= 100 ? '⚠ 次戦BOSS確定(100%)' : '次戦BOSS: ' + bossPct + '%';
          els.bossSignalPill.className =
            'boss-signal-pill' + (bossPct >= 100 ? ' is-danger' : (bossPct >= 70 ? ' is-warn' : ''));
        }
      }

      const currentPreview = (
        state.phase === 'PLAYER' &&
        !isBusy &&
        !flowOverride &&
        typeof engine.previewPlayerPhase === 'function'
      ) ? engine.previewPlayerPhase(state) : null;

      renderPhaseFlow();
      renderBattleStage(currentPreview);
      renderActionBar();
      renderCombatTicker();
      renderKeyGuide();
      renderRecruitOfferTray();
      renderAllies(currentPreview);
      renderEnemies(currentPreview);
      renderBattleLog();
      renderDraftModal();
      renderPartsModal();
      renderSalvageModal();
      renderRestModal();
      renderResultModal();
    }

    function openOverclockModal(ally, mode) {
      overclockMode = mode === 'emergency' ? 'emergency' : 'item';
      const isEmergency = overclockMode === 'emergency';
      const ocCost = engine.getEmergencyOverclockCost(ally);
      const multLabel = isEmergency
        ? data.CONFIG.EMERGENCY_OC_POWER_MULTIPLIER.toFixed(2)
        : data.CONFIG.OVERCLOCK_POWER_MULTIPLIER.toFixed(2);

      els.overclockModalTitle.textContent = isEmergency
        ? '非常オーバークロック [' + ally.code + ' ' + ally.name + '] // HP ' + ocCost + ' 消費して★大技発動'
        : 'リミッター解除 [' + ally.code + ' ' + ally.name + '] // 発動する★大技を選択';
      els.overclockModalDesc.textContent = isEmergency
        ? 'アイテムを使わずHP ' + ocCost + '（最大HPの25%）を代償に★大技を強制装填し、出力を ' + multLabel + ' 倍にします。'
        : '選択した自我の「本来の実力（★大技）」を確定装填し、さらに出力を ' + multLabel + ' 倍に引き上げます。';

      els.overclockOptions.innerHTML = ally.egos
        .map(function (ego, idx) {
          const ult = ego.ultimateSkill;
          const suffix = isEmergency
            ? ' ＋ HP ' + ocCost + ' 消費 / 全効果 ' + multLabel + ' 倍補正'
            : ' ＋ 全効果 ' + multLabel + ' 倍補正';
          return (
            '<button type="button" class="overclock-option-card" data-overclock-index="' + idx + '">' +
              '<div><kbd class="key-hint">' + (idx + 1) + '</kbd> <strong>' + escapeHtml(ult.name) + '</strong> （自我: ' + escapeHtml(ego.name) + '）</div>' +
              '<div class="skill-desc">' + escapeHtml(ult.description) + suffix + '</div>' +
            '</button>'
          );
        })
        .join('');
      els.overclockModal.classList.remove('hidden');
      renderKeyGuide();
    }

    function closeOverclockModal() {
      els.overclockModal.classList.add('hidden');
      renderKeyGuide();
    }

    function buildStageFxForEvent(ev) {
      const fx = {
        unitAnimMap: {},
        beams: [],
        popups: [],
        callout: null,
        shake: false
      };

      if (ev.type === 'ally_action') {
        fx.unitAnimMap[ev.allyId] = 'stage-lunge-right';
        const beamColor = ev.isUltimate ? '#facc15' : (ev.skillType === 'hack' ? '#8cffff' : '#38bdf8');
        const beamWidth = ev.isUltimate ? 4 : 2.5;
        (ev.targetIds || []).forEach(function (id) {
          fx.unitAnimMap[id] = 'stage-hit';
          fx.beams.push({ fromId: ev.allyId, toId: id, color: beamColor, width: beamWidth });
        });
        (ev.hits || []).forEach(function (hit) {
          let offset = 0;
          if (hit.damage > 0) {
            fx.popups.push({
              unitId: hit.enemyId,
              text: '-' + hit.damage,
              variant: ev.isUltimate ? 'popup-ult' : 'popup-dmg',
              offsetY: offset
            });
            offset -= 16;
          }
          if (hit.bugAdd > 0) {
            fx.popups.push({
              unitId: hit.enemyId,
              text: 'BUG +' + hit.bugAdd + '%',
              variant: 'popup-hack',
              offsetY: offset
            });
            offset -= 16;
          }
          if (hit.appliedLogicBomb) {
            fx.popups.push({
              unitId: hit.enemyId,
              text: 'BOMB SET',
              variant: 'popup-glitch',
              offsetY: offset
            });
          }
        });
        if (ev.isUltimate) {
          fx.callout = { text: '★ OVERCLOCK // ' + ev.skillName, cls: 'callout-ult' };
          fx.shake = true;
        }
      } else if (ev.type === 'ally_support') {
        fx.unitAnimMap[ev.allyId] = 'stage-support-pulse';
        (ev.targetIds || []).forEach(function (id) {
          fx.unitAnimMap[id] = 'stage-support-pulse';
          if (id !== ev.allyId) {
            fx.beams.push({ fromId: ev.allyId, toId: id, color: '#34d399', width: 2.5 });
          }
        });
        (ev.buffs || []).forEach(function (b) {
          let offset = 0;
          if (b.heal > 0) {
            fx.popups.push({ unitId: b.allyId, text: '+' + b.heal + ' HP', variant: 'popup-heal', offsetY: offset });
            offset -= 16;
          }
          if (b.shield > 0) {
            fx.popups.push({ unitId: b.allyId, text: '+' + b.shield + ' SHD', variant: 'popup-shield', offsetY: offset });
          }
        });
        if (ev.isUltimate) {
          fx.callout = { text: '★ SUPPORT // ' + ev.skillName, cls: 'callout-ult' };
        }
      } else if (ev.type === 'enemy_attack') {
        fx.unitAnimMap[ev.enemyId] = 'stage-lunge-left';
        fx.unitAnimMap[ev.targetAllyId] = 'stage-hit';
        fx.beams.push({ fromId: ev.enemyId, toId: ev.targetAllyId, color: '#ef5350', width: 3 });
        let allyPopupOffset = 0;
        if (typeof ev.damage === 'number') {
          fx.popups.push({ unitId: ev.targetAllyId, text: '-' + ev.damage, variant: 'popup-dmg', offsetY: allyPopupOffset });
          allyPopupOffset -= 16;
        }
        if (ev.jammed) {
          fx.popups.push({ unitId: ev.targetAllyId, text: 'JAMMED!', variant: 'popup-glitch', offsetY: allyPopupOffset });
          allyPopupOffset -= 16;
        }
        if (ev.allyLost) {
          fx.popups.push({ unitId: ev.targetAllyId, text: 'SIGNAL LOST', variant: 'popup-lost', offsetY: allyPopupOffset });
          fx.callout = { text: 'SIGNAL LOST // 永久ロスト', cls: 'callout-lost' };
          fx.shake = true;
        } else if (ev.damage && ev.damage >= 22) {
          fx.shake = true;
        }
      } else if (ev.type === 'enemy_aoe_attack') {
        fx.unitAnimMap[ev.enemyId] = 'stage-lunge-left';
        (ev.allyHits || []).forEach(function (hit) {
          fx.unitAnimMap[hit.allyId] = 'stage-hit';
          fx.beams.push({ fromId: ev.enemyId, toId: hit.allyId, color: '#f97316', width: 2.5 });
          fx.popups.push({
            unitId: hit.allyId,
            text: '-' + (hit.damage || 0),
            variant: 'popup-dmg',
            offsetY: 0
          });
          if (hit.lostNow) {
            fx.popups.push({
              unitId: hit.allyId,
              text: 'SIGNAL LOST',
              variant: 'popup-lost',
              offsetY: -18
            });
          }
        });
        fx.shake = true;
        fx.callout = ev.anyAllyLost
          ? { text: 'SIGNAL LOST // 敵全体攻撃で永久ロスト', cls: 'callout-lost' }
          : { text: 'ALERT // ' + ev.skillName + '（全体攻撃）', cls: 'callout-enemy' };
      } else if (ev.type === 'enemy_support') {
        fx.unitAnimMap[ev.enemyId] = 'stage-support-pulse';
        if (ev.targetEnemyId) {
          fx.unitAnimMap[ev.targetEnemyId] = 'stage-support-pulse';
          if (ev.targetEnemyId !== ev.enemyId) {
            fx.beams.push({ fromId: ev.enemyId, toId: ev.targetEnemyId, color: '#34d399', width: 2.5, curved: true });
          }
          let off = 0;
          if (ev.healAdded > 0) {
            fx.popups.push({ unitId: ev.targetEnemyId, text: '+' + ev.healAdded + ' HP', variant: 'popup-heal', offsetY: off });
            off -= 16;
          }
          if (ev.shieldAdded > 0) {
            fx.popups.push({ unitId: ev.targetEnemyId, text: '+' + ev.shieldAdded + ' SHD', variant: 'popup-shield', offsetY: off });
          }
        }
        fx.callout = { text: 'ENEMY ASSIST // ' + ev.skillName, cls: 'callout-enemy' };
      } else if (ev.type === 'part_glitch_heal') {
        (ev.targetIds || []).forEach(function (id) {
          fx.unitAnimMap[id] = 'stage-support-pulse';
          fx.popups.push({ unitId: id, text: '+' + ev.amount + ' HP', variant: 'popup-heal', offsetY: -12 });
        });
        fx.callout = { text: 'HARVESTER // バグ共鳴回復 +' + ev.amount, cls: 'callout-recruit' };
      } else if (ev.type === 'enemy_glitch_void') {
        fx.unitAnimMap[ev.enemyId] = 'stage-glitch-burst';
        fx.beams.push({ fromId: ev.enemyId, toCenterVoid: true, color: '#c084fc', width: 3, curved: true });
        fx.popups.push({ unitId: ev.enemyId, text: 'VOID WHIFF!', variant: 'popup-glitch', offsetY: 0 });
        const selfDmg = (ev.recoilDamage || 0) + (ev.bombDamage || 0);
        if (selfDmg > 0) {
          fx.popups.push({ unitId: ev.enemyId, text: '-' + selfDmg + ' SELF', variant: 'popup-dmg', offsetY: -16 });
        }
        fx.callout = { text: 'GLITCH // 空間誤認空振り', cls: 'callout-glitch' };
      } else if (ev.type === 'enemy_glitch_misfire') {
        fx.unitAnimMap[ev.enemyId] = 'stage-glitch-burst';
        fx.unitAnimMap[ev.targetEnemyId] = 'stage-hit';
        fx.beams.push({
          fromId: ev.enemyId,
          toId: ev.targetEnemyId,
          color: '#c084fc',
          width: 3,
          curved: ev.enemyId !== ev.targetEnemyId
        });
        fx.popups.push({
          unitId: ev.targetEnemyId,
          text: '-' + (ev.damage || 0) + ' MISFIRE',
          variant: 'popup-glitch',
          offsetY: 0
        });
        if (ev.bombDamage > 0) {
          fx.popups.push({
            unitId: ev.enemyId,
            text: '-' + ev.bombDamage + ' BOMB',
            variant: 'popup-glitch',
            offsetY: -16
          });
        }
        fx.callout = { text: 'GLITCH // 敵陣誤射', cls: 'callout-glitch' };
      } else if (ev.type === 'enemy_glitch_aoe') {
        fx.unitAnimMap[ev.enemyId] = 'stage-glitch-burst';
        (ev.enemyHits || []).forEach(function (hit) {
          if (hit.enemyId !== ev.enemyId) {
            fx.unitAnimMap[hit.enemyId] = 'stage-hit';
            fx.beams.push({ fromId: ev.enemyId, toId: hit.enemyId, color: '#e879f9', width: 2.5, curved: true });
          }
          if (hit.damage > 0) {
            fx.popups.push({
              unitId: hit.enemyId,
              text: '-' + hit.damage + ' OVERFLOW',
              variant: 'popup-glitch',
              offsetY: 0
            });
          }
        });
        (ev.allyHits || []).forEach(function (hit) {
          fx.unitAnimMap[hit.allyId] = 'stage-hit';
          fx.beams.push({ fromId: ev.enemyId, toId: hit.allyId, color: '#f97316', width: 2.5, curved: true });
          fx.popups.push({
            unitId: hit.allyId,
            text: '-' + (hit.damage || 0) + ' OVERFLOW',
            variant: 'popup-dmg',
            offsetY: 0
          });
          if (hit.lostNow) {
            fx.popups.push({
              unitId: hit.allyId,
              text: 'SIGNAL LOST',
              variant: 'popup-lost',
              offsetY: -18
            });
          }
        });
        if (ev.bombDamage > 0) {
          fx.popups.push({
            unitId: ev.enemyId,
            text: '-' + ev.bombDamage + ' BOMB',
            variant: 'popup-glitch',
            offsetY: -16
          });
        }
        fx.shake = true;
        fx.callout = ev.anyAllyLost
          ? { text: 'SIGNAL LOST // 暴走放電で永久ロスト', cls: 'callout-lost' }
          : { text: 'GLITCH // 過負荷暴走・敵味方全体放電！', cls: 'callout-glitch' };
      } else if (ev.type === 'enemy_glitch_expose') {
        fx.unitAnimMap[ev.enemyId] = 'stage-glitch-burst';
        fx.popups.push({ unitId: ev.enemyId, text: 'CRASH! 脆弱', variant: 'popup-glitch', offsetY: 0 });
        let offset = -16;
        if (ev.strippedShield > 0) {
          fx.popups.push({ unitId: ev.enemyId, text: '-' + ev.strippedShield + ' SHD', variant: 'popup-shield', offsetY: offset });
          offset -= 16;
        }
        if (ev.bombDamage > 0) {
          fx.popups.push({ unitId: ev.enemyId, text: '-' + ev.bombDamage + ' BOMB', variant: 'popup-glitch', offsetY: offset });
        }
        fx.callout = { text: 'GLITCH // 制御クラッシュ・防壁崩壊＆脆弱化！', cls: 'callout-glitch' };
      } else if (ev.type === 'enemy_glitch_spread') {
        fx.unitAnimMap[ev.enemyId] = 'stage-glitch-burst';
        (ev.affected || []).forEach(function (aff) {
          if (aff.enemyId !== ev.enemyId) {
            fx.unitAnimMap[aff.enemyId] = 'stage-glitch-burst';
            fx.beams.push({ fromId: ev.enemyId, toId: aff.enemyId, color: '#c084fc', width: 2.5, curved: true });
          }
          fx.popups.push({
            unitId: aff.enemyId,
            text: 'BUG +' + aff.added + '%',
            variant: 'popup-hack',
            offsetY: 0
          });
        });
        if (ev.bombDamage > 0) {
          fx.popups.push({
            unitId: ev.enemyId,
            text: '-' + ev.bombDamage + ' BOMB',
            variant: 'popup-glitch',
            offsetY: -16
          });
        }
        fx.callout = { text: 'GLITCH // バグ汚染が敵陣へ伝播！', cls: 'callout-glitch' };
      } else if (ev.type === 'enemy_glitch_assist') {
        fx.unitAnimMap[ev.enemyId] = 'stage-glitch-burst';
        if (ev.targetAllyId) {
          fx.unitAnimMap[ev.targetAllyId] = 'stage-support-pulse';
          fx.beams.push({ fromId: ev.enemyId, toId: ev.targetAllyId, color: '#38bdf8', width: 2.5, curved: true });
          let offset = 0;
          if (ev.shieldAdded > 0) {
            fx.popups.push({
              unitId: ev.targetAllyId,
              text: '+' + ev.shieldAdded + ' SHD (誤送信)',
              variant: 'popup-shield',
              offsetY: offset
            });
            offset -= 16;
          }
          if (ev.healAdded > 0) {
            fx.popups.push({
              unitId: ev.targetAllyId,
              text: '+' + ev.healAdded + ' HP',
              variant: 'popup-heal',
              offsetY: offset
            });
          }
          if (!ev.shieldAdded && !ev.healAdded) {
            fx.popups.push({
              unitId: ev.targetAllyId,
              text: 'SHD FULL',
              variant: 'popup-shield',
              offsetY: 0
            });
          }
        }
        if (ev.bombDamage > 0) {
          fx.popups.push({
            unitId: ev.enemyId,
            text: '-' + ev.bombDamage + ' BOMB',
            variant: 'popup-glitch',
            offsetY: -16
          });
        }
        fx.callout = { text: 'GLITCH // 識別エラー・味方へ防壁誤送信！', cls: 'callout-glitch' };
      } else if (ev.type === 'enemy_recruit_offer') {
        fx.unitAnimMap[ev.enemyId] = 'stage-recruit-flash';
        fx.popups.push({
          unitId: ev.enemyId,
          text: ev.isBoss ? '★ BOSS SYNC!' : 'SYNC LOCKED!',
          variant: 'popup-recruit',
          offsetY: 0
        });
        fx.callout = {
          text: (ev.isBoss ? 'BOSS SYNC LOCKED // ' : 'SYNC LOCKED // ') + ev.name,
          cls: 'callout-recruit'
        };
      } else if (ev.type === 'enemy_recruited') {
        fx.unitAnimMap[ev.enemyId] = 'stage-recruit-flash';
        fx.unitAnimMap[ev.allyId] = 'stage-recruit-flash';
        fx.beams.push({ fromId: ev.enemyId, toId: ev.allyId, color: '#8cffff', width: 3.5, curved: true });
        fx.popups.push({ unitId: ev.allyId, text: 'SYNC HIJACK!', variant: 'popup-recruit', offsetY: 0 });
        fx.callout = { text: 'SYNC COMPLETE // ' + ev.allyCode + ' 加入！', cls: 'callout-recruit' };
      } else if (ev.type === 'part_dropped') {
        fx.unitAnimMap[ev.enemyId] = 'stage-recruit-flash';
        fx.popups.push({
          unitId: ev.enemyId,
          text: '⚙ ' + (ev.shortName || ev.partName || 'PART'),
          variant: 'popup-part',
          offsetY: -4
        });
        fx.callout = { text: 'PART SALVAGE // ' + (ev.partName || ''), cls: 'callout-ult' };
      }

      return fx;
    }

    function mapEventToSfx(ev) {
      if (!ev) {
        return null;
      }
      if (ev.type === 'ally_action') {
        if (ev.isUltimate) return 'ultimate';
        if (Array.isArray(ev.defeatedEnemyIds) && ev.defeatedEnemyIds.length > 0) return 'enemy_defeat';
        if (ev.skillType === 'hack') return 'hack_inject';
        const totalDmg = (ev.hits || []).reduce(function (s, h) { return s + (h.damage || 0); }, 0);
        return totalDmg >= 28 ? 'hit_heavy' : 'hit_light';
      }
      if (ev.type === 'ally_support' || ev.type === 'part_glitch_heal' || ev.type === 'enemy_support') {
        return 'support_buff';
      }
      if (ev.type === 'enemy_attack') {
        return ev.allyLost ? 'ally_lost' : 'enemy_attack';
      }
      if (ev.type === 'enemy_aoe_attack') {
        return ev.anyAllyLost ? 'ally_lost' : 'enemy_attack';
      }
      if (typeof ev.type === 'string' && ev.type.indexOf('enemy_glitch_') === 0) {
        if (ev.anyAllyLost) return 'ally_lost';
        return 'glitch_burst';
      }
      if (ev.type === 'enemy_recruit_offer') return 'recruit_offer';
      if (ev.type === 'enemy_recruited') return 'recruit_join';
      if (ev.type === 'part_dropped') return 'part_drop';
      if (ev.type === 'phase_change') {
        if (ev.phase === 'SALVAGE') return 'victory';
        if (ev.phase === 'DEFEAT') return 'defeat';
      }
      return null;
    }

    function pickRepresentativeSfx(events) {
      const priority = [
        'ally_lost',
        'defeat',
        'victory',
        'recruit_offer',
        'ultimate',
        'enemy_defeat',
        'glitch_burst',
        'enemy_attack',
        'hit_heavy',
        'hack_inject',
        'support_buff',
        'hit_light'
      ];
      const keys = (events || []).map(mapEventToSfx).filter(Boolean);
      for (let i = 0; i < priority.length; i += 1) {
        if (keys.indexOf(priority[i]) !== -1) {
          return priority[i];
        }
      }
      return keys[0] || null;
    }

    function isHighlightHitStop(ev) {
      if (!ev) {
        return false;
      }
      if (ev.isUltimate || ev.type === 'enemy_recruit_offer') {
        return true;
      }
      if (ev.type === 'enemy_attack' && ev.allyLost) {
        return true;
      }
      if (ev.type === 'enemy_aoe_attack' && ev.anyAllyLost) {
        return true;
      }
      if (typeof ev.type === 'string' && ev.type.indexOf('enemy_glitch_') === 0) {
        if (ev.enemyDefeated || ev.anyAllyLost || ev.targetDefeated) {
          return true;
        }
        if (Array.isArray(ev.enemyHits) && ev.enemyHits.some(function (h) { return h.defeatedNow; })) {
          return true;
        }
      }
      return false;
    }

    async function playEvents(events, collectEnemySummary) {
      const stepMs = speedMode === 'instant' ? 0 : (speedMode === 'fast' ? 190 : 460);
      const summaryLines = [];
      if (stepMs === 0) {
        const repSfx = pickRepresentativeSfx(events);
        if (repSfx) {
          playSfx(repSfx);
        }
      }

      for (let i = 0; i < events.length; i += 1) {
        const ev = events[i];
        activeFlashes = {};
        if (ev.type === 'ally_action') {
          activeFlashes[ev.allyId] = 'flash-action';
          (ev.targetIds || []).forEach(function (id) {
            activeFlashes[id] = 'flash-damage';
          });
          tickerKind = 'player';
        } else if (ev.type === 'ally_support') {
          activeFlashes[ev.allyId] = 'flash-action';
          (ev.targetIds || []).forEach(function (id) {
            activeFlashes[id] = 'flash-support';
          });
          tickerKind = 'support';
        } else if (ev.type === 'enemy_attack') {
          activeFlashes[ev.enemyId] = 'flash-action';
          activeFlashes[ev.targetAllyId] = 'flash-damage';
          tickerKind = ev.allyLost ? 'lost' : 'enemy';
        } else if (ev.type === 'enemy_aoe_attack') {
          activeFlashes[ev.enemyId] = 'flash-action';
          (ev.allyHits || []).forEach(function (hit) {
            activeFlashes[hit.allyId] = 'flash-damage';
          });
          tickerKind = ev.anyAllyLost ? 'lost' : 'enemy';
        } else if (ev.type === 'enemy_support') {
          activeFlashes[ev.enemyId] = 'flash-action';
          if (ev.targetEnemyId) {
            activeFlashes[ev.targetEnemyId] = 'flash-support';
          }
          tickerKind = 'enemy';
        } else if (ev.type === 'part_glitch_heal') {
          (ev.targetIds || []).forEach(function (id) {
            activeFlashes[id] = 'flash-support';
          });
          tickerKind = 'part';
        } else if (ev.type === 'enemy_glitch_void') {
          activeFlashes[ev.enemyId] = 'flash-glitch';
          tickerKind = 'glitch';
        } else if (ev.type === 'enemy_glitch_misfire') {
          activeFlashes[ev.enemyId] = 'flash-glitch';
          activeFlashes[ev.targetEnemyId] = 'flash-damage';
          tickerKind = 'glitch';
        } else if (ev.type === 'enemy_glitch_aoe') {
          activeFlashes[ev.enemyId] = 'flash-glitch';
          (ev.enemyHits || []).forEach(function (hit) {
            if (hit.enemyId !== ev.enemyId) {
              activeFlashes[hit.enemyId] = 'flash-damage';
            }
          });
          (ev.allyHits || []).forEach(function (hit) {
            activeFlashes[hit.allyId] = 'flash-damage';
          });
          tickerKind = ev.anyAllyLost ? 'lost' : 'glitch';
        } else if (ev.type === 'enemy_glitch_expose') {
          activeFlashes[ev.enemyId] = 'flash-glitch';
          tickerKind = 'glitch';
        } else if (ev.type === 'enemy_glitch_spread') {
          activeFlashes[ev.enemyId] = 'flash-glitch';
          (ev.affected || []).forEach(function (aff) {
            activeFlashes[aff.enemyId] = 'flash-glitch';
          });
          tickerKind = 'glitch';
        } else if (ev.type === 'enemy_glitch_assist') {
          activeFlashes[ev.enemyId] = 'flash-glitch';
          if (ev.targetAllyId) {
            activeFlashes[ev.targetAllyId] = 'flash-support';
          }
          tickerKind = 'glitch';
        } else if (ev.type === 'enemy_recruit_offer') {
          activeFlashes[ev.enemyId] = 'flash-recruit';
          tickerKind = 'recruit';
        } else if (ev.type === 'enemy_recruited') {
          activeFlashes[ev.allyId] = 'flash-recruit';
          tickerKind = 'recruit';
        } else if (ev.type === 'part_dropped') {
          activeFlashes[ev.enemyId] = 'flash-action';
          tickerKind = 'part';
        } else if (ev.type === 'phase_change') {
          tickerKind = ev.phase === 'DEFEAT' ? 'lost' : 'system';
        }

        if (ev.text) {
          tickerMessage = ev.text;
          if (collectEnemySummary && ev.type !== 'phase_change') {
            summaryLines.push(ev.text);
          }
        }

        if (stepMs > 0) {
          const sfxKey = mapEventToSfx(ev);
          if (sfxKey) {
            playSfx(sfxKey);
          }
        }

        activeStageFx = buildStageFxForEvent(ev);
        render();
        if (stepMs > 0) {
          const extraHitStop = (speedMode === 'fast' && isHighlightHitStop(ev)) ? 110 : 0;
          await delay(stepMs + extraHitStop);
        }
      }
      activeFlashes = {};
      activeStageFx = null;
      return summaryLines;
    }

    async function handleExecuteTurn() {
      if (isBusy || state.phase !== 'PLAYER' || Date.now() - lastExecuteFinishedAt < 180) {
        return;
      }

      const isInstant = speedMode === 'instant';
      const enemyPreWaitMs = isInstant ? 0 : (speedMode === 'fast' ? 120 : 260);

      isBusy = true;
      setStatus('');
      displayTurnOverride = state.turn;
      flowOverride = 'PLAYER_EXEC';
      render();

      const playerRes = engine.executePlayerPhase(state);
      await playEvents(playerRes.events || [], false);

      if (state.phase === 'ENEMY') {
        flowOverride = 'ENEMY';
        tickerKind = 'enemy';
        tickerMessage = 'エネミー・フェーズ突入：敵予告行動＆バグ判定中...';
        playSfx('enemy_phase');
        activeStageFx = isInstant ? null : {
          unitAnimMap: {},
          beams: [],
          popups: [],
          callout: { text: 'ENEMY PHASE // INTENT & BUG', cls: 'callout-enemy' },
          shake: false
        };
        render();
        if (enemyPreWaitMs > 0) {
          await delay(enemyPreWaitMs);
        }
        const enemyRes = engine.executeEnemyPhase(state);
        const enemySummary = await playEvents(enemyRes.events || [], true);
        if (enemySummary.length > 0 && state.phase === 'PLAYER') {
          // 次ターンへ進んだ後も前ターンの敵行動を一目で追えるようテロップに残す
          tickerKind = 'enemy';
          tickerMessage = '【前ターン敵行動】' + enemySummary.join(' ／ ');
        }
      }

      if (isInstant) {
        await delay(80);
      }

      activeStageFx = null;
      displayTurnOverride = null;
      flowOverride = null;
      lastExecuteFinishedAt = Date.now();
      isBusy = false;
      render();
    }

    function bindEvents() {
      // クリック操作とキーボードショートカットで共有する操作ヘルパー群
      function toggleDraftIndex(idx) {
        if (state.phase !== 'DRAFT' || idx < 0 || idx >= state.draftPool.length) {
          return;
        }
        if (draftSelection.has(idx)) {
          draftSelection.delete(idx);
          playSfx('ui_select');
          setStatus('');
        } else if (draftSelection.size >= data.CONFIG.DRAFT_PICK_COUNT) {
          playSfx('ui_cancel');
          setStatus('選択できる自我データは ' + data.CONFIG.DRAFT_PICK_COUNT + ' つまでです。');
        } else {
          draftSelection.add(idx);
          playSfx('ui_select');
          setStatus('');
        }
        render();
      }

      function doDraftReroll() {
        if (state.phase !== 'DRAFT') {
          return;
        }
        draftSelection.clear();
        const res = engine.rerollStarterDraft(state);
        playSfx(res.ok ? 'item_use' : 'ui_cancel');
        setStatus(res.ok ? '候補を再抽選しました。' : res.error);
        render();
      }

      function doDraftConfirm() {
        if (state.phase !== 'DRAFT') {
          return;
        }
        if (draftSelection.size !== data.CONFIG.DRAFT_PICK_COUNT) {
          playSfx('ui_cancel');
          setStatus('自我データを ' + data.CONFIG.DRAFT_PICK_COUNT + ' つ選択してください（現在 ' + draftSelection.size + '）。');
          return;
        }
        const picked = Array.from(draftSelection).sort(function (a, b) { return a - b; });
        const res = engine.confirmStarterDraft(state, picked);
        if (res.ok) {
          playSfx('ui_confirm');
          draftSelection.clear();
          setStatus('');
          tickerKind = 'system';
          tickerMessage = 'セクター' + state.wave + ' 開始！ターゲットやアイテムを決めて実行してください。';
        } else {
          playSfx('ui_cancel');
          setStatus(res.error);
        }
        render();
      }

      function doUseItem(itemId) {
        if (isBusy || state.phase !== 'PLAYER') {
          return;
        }
        const selectedAlly = ensureSelectedAlly();
        if (!selectedAlly) {
          return;
        }
        if ((state.items[itemId] || 0) <= 0) {
          playSfx('ui_cancel');
          setStatus(data.ITEMS[itemId].name + ' は在庫がありません。');
          return;
        }
        if (itemId === 'overclock') {
          if (selectedAlly.turnAction && selectedAlly.turnAction.overclocked) {
            playSfx('ui_cancel');
            setStatus(selectedAlly.code + ' はこのターンすでにリミッター解除済みです。');
            return;
          }
          playSfx('ui_select');
          openOverclockModal(selectedAlly, 'item');
          return;
        }
        const res = engine.useItem(state, itemId, selectedAlly.id);
        playSfx(res.ok ? 'item_use' : 'ui_cancel');
        setStatus(res.ok ? res.message : res.error);
        if (res.ok && itemId === 'sync_anchor') {
          tickerKind = 'recruit';
          tickerMessage = res.message;
        }
        render();
      }

      /**
       * 非ブロッキング同期確保候補への参戦・満員入替・解体操作を共通実行する
       */
      function handleRecruitOfferAction(action, offerId, replaceAllyId) {
        if (isBusy || (state.phase !== 'PLAYER' && state.phase !== 'SALVAGE')) {
          return;
        }
        let res = null;
        if (action === 'accept') {
          res = engine.acceptRecruitOffer(state, offerId, {});
        } else if (action === 'replace') {
          res = engine.acceptRecruitOffer(state, offerId, { replaceAllyId: replaceAllyId });
        } else if (action === 'dismantle') {
          res = engine.dismantleRecruitOffer(state, offerId);
        }
        if (!res) {
          return;
        }
        if (res.ok) {
          playSfx(action === 'dismantle' ? 'support_buff' : 'recruit_join');
        } else {
          playSfx('ui_cancel');
        }
        if (res.ok && res.ally) {
          selectedAllyId = res.ally.id;
        }
        setStatus(res.ok ? res.message : res.error);
        if (res.ok) {
          tickerKind = action === 'dismantle' ? 'part' : 'recruit';
          tickerMessage = res.message;
        }
        render();
      }

      function doOpenEmergencyOverclock() {
        if (isBusy || state.phase !== 'PLAYER') {
          return;
        }
        const selectedAlly = ensureSelectedAlly();
        if (!selectedAlly) {
          return;
        }
        if (selectedAlly.turnAction && selectedAlly.turnAction.overclocked) {
          playSfx('ui_cancel');
          setStatus(selectedAlly.code + ' はこのターンすでにリミッター解除済みです。');
          return;
        }
        const ocCost = engine.getEmergencyOverclockCost(selectedAlly);
        if (selectedAlly.hp <= ocCost) {
          playSfx('ui_cancel');
          setStatus('非常解除にはHPが ' + (ocCost + 1) + ' 以上必要です。');
          return;
        }
        playSfx('ui_select');
        openOverclockModal(selectedAlly, 'emergency');
      }

      function doTriggerOverclockOption(egoIndex) {
        const selectedAlly = ensureSelectedAlly();
        closeOverclockModal();
        if (!selectedAlly || egoIndex < 0 || egoIndex >= selectedAlly.egos.length) {
          return;
        }
        const res = overclockMode === 'emergency'
          ? engine.useEmergencyOverclock(state, selectedAlly.id, { egoIndex: egoIndex })
          : engine.useItem(state, 'overclock', selectedAlly.id, { egoIndex: egoIndex });
        playSfx(res.ok ? 'overclock' : 'ui_cancel');
        setStatus(res.ok ? res.message : res.error);
        render();
      }

      function doSalvageProceed() {
        pendingReplace = null;
        const res = engine.proceedToNextWave(state);
        playSfx(res.ok ? 'ui_confirm' : 'ui_cancel');
        setStatus(res.ok ? '' : res.error);
        if (res.ok) {
          if (res.enteredRest) {
            tickerKind = 'part';
            tickerMessage = 'セクター' + state.wave + ' ボス撃破！整備ドックへ進入しました。';
          } else if (res.isBossEncounter) {
            tickerKind = 'enemy';
            tickerMessage = '⚠ 警報：セクター' + state.wave + ' ボス遭遇！！';
          } else {
            tickerKind = 'system';
            tickerMessage = state.waveTitle + ' [戦闘 ' + state.encounter + '] に進入しました！';
          }
        }
        render();
      }

      function doLeaveRest() {
        const res = engine.leaveRestPhase(state);
        playSfx(res.ok ? 'ui_confirm' : 'ui_cancel');
        setStatus(res.ok ? '' : res.error);
        if (res.ok) {
          tickerKind = 'system';
          tickerMessage = state.waveTitle + ' に進入しました！';
        }
        render();
      }

      // 初期手札ドラフト選択・再抽選・確定
      els.draftCards.addEventListener('click', function (e) {
        if (state.phase !== 'DRAFT') {
          return;
        }
        const card = e.target.closest('[data-draft-index]');
        if (!card) {
          return;
        }
        toggleDraftIndex(Number(card.getAttribute('data-draft-index')));
      });

      els.draftRerollBtn.addEventListener('click', doDraftReroll);
      els.draftConfirmBtn.addEventListener('click', doDraftConfirm);

      // 味方カードの選択＆ターゲット・ドロー候補切替（details 開閉時は再描画を抑止する）
      els.alliesList.addEventListener('click', function (e) {
        if (isBusy) {
          return;
        }
        if (e.target.closest('details')) {
          return;
        }
        const moveOrderBtn = e.target.closest('[data-action="move-order"]');
        if (moveOrderBtn) {
          e.stopPropagation();
          const allyId = moveOrderBtn.getAttribute('data-ally-id');
          const delta = Number(moveOrderBtn.getAttribute('data-delta'));
          const res = engine.moveAllyActionOrder(state, allyId, delta);
          playSfx(res.ok ? 'ui_select' : 'ui_cancel');
          setStatus(res.ok ? '' : res.error);
          render();
          return;
        }
        const drawOptBtn = e.target.closest('[data-action="select-draw-option"]');
        if (drawOptBtn) {
          const allyId = drawOptBtn.getAttribute('data-ally-id');
          const optIdx = Number(drawOptBtn.getAttribute('data-option-index'));
          const res = engine.selectAllyDrawnOption(state, allyId, optIdx);
          playSfx(res.ok ? 'ui_select' : 'ui_cancel');
          setStatus(res.ok ? '' : res.error);
          render();
          return;
        }
        const targetBtn = e.target.closest('[data-action="set-target"]');
        if (targetBtn) {
          const allyId = targetBtn.getAttribute('data-ally-id');
          const targetId = targetBtn.getAttribute('data-target-id');
          const res = engine.setAllyTarget(state, allyId, targetId);
          playSfx(res.ok ? 'ui_select' : 'ui_cancel');
          setStatus(res.ok ? '' : res.error);
          render();
          return;
        }

        const card = e.target.closest('[data-ally-id]');
        if (card) {
          const allyId = card.getAttribute('data-ally-id');
          const ally = state.allies.find(function (a) {
            return a.id === allyId;
          });
          if (ally && !ally.lost) {
            selectedAllyId = ally.id;
            playSfx('ui_select');
            setStatus('');
            render();
          }
        }
      });

      // 詳細リストの開閉状態を保持（再描画で閉じないようにするため）
      els.alliesList.addEventListener('toggle', function (e) {
        const details = e.target;
        if (details && details.hasAttribute('data-ally-egos')) {
          const allyId = details.getAttribute('data-ally-egos');
          if (details.open) {
            expandedEgoAllies.add(allyId);
          } else {
            expandedEgoAllies.delete(allyId);
          }
        }
      }, true);

      function assignEnemyTargetFromClick(enemyId) {
        const selectedAlly = ensureSelectedAlly();
        if (!selectedAlly || !selectedAlly.turnAction) {
          return;
        }
        const skill = selectedAlly.turnAction.skill;
        if (skill.targetType !== 'single_enemy') {
          setStatus(selectedAlly.code + ' の「' + skill.name + '」は単体敵指定ではないため照準変更できません。');
          return;
        }
        const res = engine.setAllyTarget(state, selectedAlly.id, enemyId);
        setStatus(res.ok ? '' : res.error);
        render();
      }

      // 敵カードクリックで選択中味方の照準を合わせる
      els.enemiesList.addEventListener('click', function (e) {
        if (isBusy || state.phase !== 'PLAYER') {
          return;
        }
        const card = e.target.closest('[data-enemy-id]');
        if (!card) {
          return;
        }
        assignEnemyTargetFromClick(card.getAttribute('data-enemy-id'));
      });

      // バトルステージ上の味方・敵クリックでもユニット選択／ターゲット指定を可能にする
      if (els.stageAllies) {
        els.stageAllies.addEventListener('click', function (e) {
          if (isBusy) {
            return;
          }
          const unit = e.target.closest('[data-stage-ally-id]');
          if (!unit) {
            return;
          }
          const allyId = unit.getAttribute('data-stage-ally-id');
          const ally = state.allies.find(function (a) { return a.id === allyId; });
          if (ally && !ally.lost) {
            selectedAllyId = ally.id;
            setStatus('');
            render();
          }
        });
      }

      if (els.stageEnemies) {
        els.stageEnemies.addEventListener('click', function (e) {
          if (isBusy || state.phase !== 'PLAYER') {
            return;
          }
          const unit = e.target.closest('[data-stage-enemy-id]');
          if (!unit) {
            return;
          }
          assignEnemyTargetFromClick(unit.getAttribute('data-stage-enemy-id'));
        });
      }

      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('resize', renderStageOverlayFx);
      }

      // アイテムボタン
      els.itemButtons.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-item-id]');
        if (!btn || btn.disabled) {
          return;
        }
        doUseItem(btn.getAttribute('data-item-id'));
      });

      // 非常オーバークロックボタン
      els.emergencyOcBtn.addEventListener('click', doOpenEmergencyOverclock);

      // オーバークロック大技選択
      els.overclockOptions.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-overclock-index]');
        if (!btn) {
          return;
        }
        doTriggerOverclockOption(Number(btn.getAttribute('data-overclock-index')));
      });

      els.overclockCancelBtn.addEventListener('click', closeOverclockModal);

      // コマンド実行
      els.executeBtn.addEventListener('click', function () {
        handleExecuteTurn();
      });

      // 改造パーツモーダル開閉・装着・破棄（サルベージ画面とも共通処理）
      function handlePartActionClick(e) {
        const btn = e.target.closest('[data-part-action]');
        if (!btn) {
          return false;
        }
        const partAction = btn.getAttribute('data-part-action');
        const instanceId = btn.getAttribute('data-part-instance-id');
        const allyId = btn.getAttribute('data-ally-id');

        if (partAction === 'equip') {
          const res = engine.equipPart(state, instanceId, allyId);
          playSfx(res.ok ? 'ui_confirm' : 'ui_cancel');
          setStatus(res.ok ? res.message : res.error);
          if (res.ok) {
            tickerKind = 'part';
            tickerMessage = res.message;
          }
          render();
          return true;
        }
        if (partAction === 'discard') {
          const res = engine.discardPart(state, instanceId);
          playSfx(res.ok ? 'ui_cancel' : 'ui_cancel');
          setStatus(res.ok ? res.message : res.error);
          render();
          return true;
        }
        return false;
      }

      function openPartsModal() {
        if (isBusy || state.phase !== 'PLAYER') {
          return;
        }
        els.partsModal.classList.remove('hidden');
        renderPartsModal();
        renderKeyGuide();
      }

      function closePartsModal() {
        els.partsModal.classList.add('hidden');
        renderKeyGuide();
      }

      els.partsBtn.addEventListener('click', openPartsModal);
      els.partsModalCloseBtn.addEventListener('click', closePartsModal);
      els.partsInventoryList.addEventListener('click', handlePartActionClick);

      if (els.recruitOfferTray) {
        els.recruitOfferTray.addEventListener('click', function (e) {
          const btn = e.target.closest('[data-offer-action]');
          if (!btn) {
            return;
          }
          handleRecruitOfferAction(
            btn.getAttribute('data-offer-action'),
            btn.getAttribute('data-offer-id'),
            btn.getAttribute('data-replace-ally-id')
          );
        });
      }

      // 装着・組込ボタンにホバー／フォーカスした対象機体の既存パーツ・自我欄を連動強調する
      function bindAllyPreviewHighlight(modalEl) {
        if (!modalEl) {
          return;
        }
        function setPreviewAlly(allyId) {
          modalEl.querySelectorAll('[data-deck-ally-id]').forEach(function (card) {
            card.classList.toggle('is-preview-target', Boolean(allyId) && card.getAttribute('data-deck-ally-id') === allyId);
          });
        }
        modalEl.addEventListener('mouseover', function (e) {
          const trigger = e.target.closest('[data-preview-ally-id]');
          if (trigger) {
            setPreviewAlly(trigger.getAttribute('data-preview-ally-id'));
          }
        });
        modalEl.addEventListener('mouseout', function (e) {
          const trigger = e.target.closest('[data-preview-ally-id]');
          if (!trigger) {
            return;
          }
          const related = e.relatedTarget && typeof e.relatedTarget.closest === 'function'
            ? e.relatedTarget.closest('[data-preview-ally-id]')
            : null;
          if (related !== trigger) {
            setPreviewAlly(related ? related.getAttribute('data-preview-ally-id') : null);
          }
        });
        modalEl.addEventListener('focusin', function (e) {
          const trigger = e.target.closest('[data-preview-ally-id]');
          if (trigger) {
            setPreviewAlly(trigger.getAttribute('data-preview-ally-id'));
          }
        });
        modalEl.addEventListener('focusout', function (e) {
          const trigger = e.target.closest('[data-preview-ally-id]');
          if (!trigger) {
            return;
          }
          const related = e.relatedTarget && typeof e.relatedTarget.closest === 'function'
            ? e.relatedTarget.closest('[data-preview-ally-id]')
            : null;
          setPreviewAlly(related ? related.getAttribute('data-preview-ally-id') : null);
        });
      }

      bindAllyPreviewHighlight(els.partsModal);
      bindAllyPreviewHighlight(els.salvagePanel);
      bindAllyPreviewHighlight(els.restModal);

      // サルベージ画面の同期確保選択・組み込み・上書き・破棄・外す・パーツ装着
      els.salvagePanel.addEventListener('click', function (e) {
        if (handlePartActionClick(e)) {
          return;
        }
        const offerBtn = e.target.closest('[data-offer-action]');
        if (offerBtn) {
          handleRecruitOfferAction(
            offerBtn.getAttribute('data-offer-action'),
            offerBtn.getAttribute('data-offer-id'),
            offerBtn.getAttribute('data-replace-ally-id')
          );
          return;
        }
        const btn = e.target.closest('[data-salvage-action]');
        if (!btn) {
          return;
        }
        const action = btn.getAttribute('data-salvage-action');
        const salvageId = btn.getAttribute('data-salvage-id');
        const allyId = btn.getAttribute('data-ally-id');

        if (action === 'install') {
          const res = engine.installSalvagedEgo(state, salvageId, allyId);
          if (!res.ok && res.needReplace) {
            pendingReplace = { salvageId: salvageId, allyId: allyId };
            setStatus(res.error);
          } else {
            pendingReplace = null;
            setStatus(res.ok ? res.message : res.error);
          }
          render();
          return;
        }

        if (action === 'confirm-replace') {
          const egoIndex = Number(btn.getAttribute('data-ego-index'));
          const res = engine.installSalvagedEgo(state, salvageId, allyId, egoIndex);
          pendingReplace = null;
          setStatus(res.ok ? res.message : res.error);
          render();
          return;
        }

        if (action === 'discard') {
          const res = engine.discardSalvagedEgo(state, salvageId);
          pendingReplace = null;
          setStatus(res.ok ? res.message : res.error);
          render();
          return;
        }

        if (action === 'uninstall') {
          const egoIndex = Number(btn.getAttribute('data-ego-index'));
          const res = engine.uninstallEgo(state, allyId, egoIndex);
          setStatus(res.ok ? res.message : res.error);
          render();
        }
      });

      els.salvageNextBtn.addEventListener('click', doSalvageProceed);

      // 整備ドックモーダル操作（パーツ装着/破棄/取り外し・自我整理・4種整備アクション・次セクター出撃）
      els.restModal.addEventListener('click', function (e) {
        if (handlePartActionClick(e)) {
          return;
        }
        const btn = e.target.closest('[data-rest-action]');
        if (!btn) {
          return;
        }
        const restAction = btn.getAttribute('data-rest-action');
        if (restAction === 'perform-action') {
          const actionId = btn.getAttribute('data-rest-action-id');
          const allyId = btn.getAttribute('data-ally-id');
          const res = engine.performRestAction(state, actionId, { allyId: allyId });
          setStatus(res.ok ? res.message : res.error);
          if (res.ok) {
            tickerKind = 'part';
            tickerMessage = res.message;
          }
          render();
          return;
        }
        if (restAction === 'unequip-part') {
          const allyId = btn.getAttribute('data-ally-id');
          const partIndex = Number(btn.getAttribute('data-part-index'));
          const res = engine.unequipPart(state, allyId, partIndex);
          setStatus(res.ok ? res.message : res.error);
          if (res.ok) {
            tickerKind = 'part';
            tickerMessage = res.message;
          }
          render();
          return;
        }
        if (restAction === 'uninstall-ego') {
          const allyId = btn.getAttribute('data-ally-id');
          const egoIndex = Number(btn.getAttribute('data-ego-index'));
          const res = engine.uninstallEgo(state, allyId, egoIndex);
          setStatus(res.ok ? res.message : res.error);
          render();
        }
      });

      els.restNextSectorBtn.addEventListener('click', doLeaveRest);

      els.salvageVictoryBtn.addEventListener('click', function () {
        pendingReplace = null;
        engine.completeVictory(state);
        render();
      });

      els.resultEndlessBtn.addEventListener('click', function () {
        const res = engine.proceedToNextWave(state);
        setStatus(res.ok ? '' : res.error);
        if (res.ok) {
          tickerKind = 'system';
          tickerMessage = state.waveTitle + ' に進入しました！';
        }
        render();
      });

      function restartGame() {
        if (isBusy) {
          return;
        }
        closeOverclockModal();
        els.partsModal.classList.add('hidden');
        els.restModal.classList.add('hidden');
        draftSelection.clear();
        state = engine.createGameState();
        selectedAllyId = null;
        pendingReplace = null;
        activeFlashes = {};
        activeStageFx = null;
        flowOverride = null;
        displayTurnOverride = null;
        tickerKind = 'system';
        tickerMessage = '初期手札を選択して出撃してください。';
        setStatus('新規出撃を開始しました。');
        render();
      }

      els.restartBtn.addEventListener('click', restartGame);
      els.resultRestartBtn.addEventListener('click', restartGame);

      function toggleSpeedMode() {
        speedMode = speedMode === 'normal' ? 'fast' : (speedMode === 'fast' ? 'instant' : 'normal');
        saveSpeedMode(speedMode);
        playSfx('ui_select');
        render();
      }

      function handleToggleAudioMute() {
        if (!audio) {
          return;
        }
        if (typeof audio.unlock === 'function') {
          audio.unlock();
        }
        audio.toggleMute();
        if (!audio.isMuted()) {
          playSfx('ui_select');
          syncBgm();
        }
        syncAudioControls();
      }

      if (els.audioMuteBtn) {
        els.audioMuteBtn.addEventListener('click', handleToggleAudioMute);
      }
      if (els.audioVolumeSlider) {
        els.audioVolumeSlider.addEventListener('input', function () {
          if (!audio) {
            return;
          }
          if (typeof audio.unlock === 'function') {
            audio.unlock();
          }
          const nextVol = Number(els.audioVolumeSlider.value) / 100;
          audio.setVolume(nextVol);
          if (nextVol > 0 && audio.isMuted()) {
            audio.setMuted(false);
          }
          syncAudioControls();
        });
      }

      // ブラウザ側の Autoplay 制限解除用：初回ユーザー操作でオーディオをアンロックする
      function unlockAudioOnce() {
        if (audio && typeof audio.unlock === 'function') {
          audio.unlock();
          syncBgm();
        }
      }
      doc.addEventListener('pointerdown', unlockAudioOnce, { capture: true, passive: true });

      function toggleRulesModal(forceOpen) {
        const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : isModalOpen(els.rulesModal) === false;
        els.rulesModal.classList.toggle('hidden', !shouldOpen);
        renderKeyGuide();
      }

      els.speedToggleBtn.addEventListener('click', toggleSpeedMode);
      els.rulesBtn.addEventListener('click', function () {
        toggleRulesModal(true);
      });
      els.rulesCloseBtn.addEventListener('click', function () {
        toggleRulesModal(false);
      });

      els.logToggleBtn.addEventListener('click', function () {
        isLogOpen = !isLogOpen;
        renderBattleLog();
      });

      if (els.fullscreenBtn && typeof window !== 'undefined' && window.arkDesktop && typeof window.arkDesktop.toggleFullscreen === 'function') {
        els.fullscreenBtn.classList.remove('hidden');
        els.fullscreenBtn.addEventListener('click', function () {
          window.arkDesktop.toggleFullscreen();
        });
      }

      // フォーカス中ボタンのネイティブ Enter/Space 二重クリックを抑止する
      function consumeShortcutEvent(e) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') {
          const active = doc.activeElement;
          if (active && active !== doc.body && typeof active.blur === 'function') {
            active.blur();
          }
        }
      }

      // キーボードショートカット（モーダル優先 → フェーズ別操作、ボタン二重発火抑止）
      function handleKeyDown(e) {
        unlockAudioOnce();
        if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) {
          return;
        }
        const activeTag = doc.activeElement && doc.activeElement.tagName;
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
          return;
        }

        if (e.key === 'F11' && typeof window !== 'undefined' && window.arkDesktop && typeof window.arkDesktop.toggleFullscreen === 'function') {
          e.preventDefault();
          window.arkDesktop.toggleFullscreen();
          return;
        }

        const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
        if (key === 'm') {
          e.preventDefault();
          handleToggleAudioMute();
          return;
        }

        // 最上位モーダル優先
        if (isModalOpen(els.rulesModal)) {
          if (key === 'Escape' || key === '?' || key === 'h') {
            e.preventDefault();
            toggleRulesModal(false);
          }
          return;
        }

        if (isModalOpen(els.overclockModal)) {
          if (key === 'Escape') {
            e.preventDefault();
            closeOverclockModal();
            return;
          }
          if (key >= '1' && key <= '6') {
            e.preventDefault();
            doTriggerOverclockOption(Number(key) - 1);
          }
          return;
        }

        if (isModalOpen(els.partsModal)) {
          if (key === 'Escape' || key === 'p') {
            e.preventDefault();
            closePartsModal();
          }
          return;
        }

        if (isBusy) {
          if (key === 'Enter' || e.key === ' ' || e.code === 'Space') {
            consumeShortcutEvent(e);
          }
          return;
        }

        if (state.phase === 'DRAFT') {
          if (key >= '1' && key <= '6') {
            e.preventDefault();
            toggleDraftIndex(Number(key) - 1);
          } else if (key === 'r') {
            e.preventDefault();
            doDraftReroll();
          } else if (key === 'Enter') {
            consumeShortcutEvent(e);
            const now = Date.now();
            if (now - lastShortcutAt < 180) {
              return;
            }
            lastShortcutAt = now;
            doDraftConfirm();
          } else if (key === '?' || key === 'h') {
            e.preventDefault();
            toggleRulesModal(true);
          }
          return;
        }

        if (state.phase === 'SALVAGE') {
          if (key === 'Enter' && !pendingReplace) {
            consumeShortcutEvent(e);
            const now = Date.now();
            if (now - lastShortcutAt < 180) {
              return;
            }
            lastShortcutAt = now;
            doSalvageProceed();
          } else if (key === '?' || key === 'h') {
            e.preventDefault();
            toggleRulesModal(true);
          }
          return;
        }

        if (state.phase === 'REST') {
          if (key >= '1' && key <= '4') {
            const restKeys = Object.keys(data.REST_ACTIONS || {});
            const actionId = restKeys[Number(key) - 1];
            if (actionId) {
              e.preventDefault();
              const selectedAlly = ensureSelectedAlly();
              const res = engine.performRestAction(state, actionId, { allyId: selectedAlly ? selectedAlly.id : null });
              setStatus(res.ok ? res.message : res.error);
              if (res.ok) {
                tickerKind = 'part';
                tickerMessage = res.message;
              }
              render();
            }
          } else if (key === 'Enter') {
            consumeShortcutEvent(e);
            const now = Date.now();
            if (now - lastShortcutAt < 180) {
              return;
            }
            lastShortcutAt = now;
            const rem = state.restSession ? state.restSession.actionsRemaining : 0;
            if (rem > 0) {
              setStatus('整備メニューがあと ' + rem + ' 回残っています（そのまま進む場合は「次のセクターへ出撃 ▶」をクリック）。');
              return;
            }
            doLeaveRest();
          } else if (key === '?' || key === 'h') {
            e.preventDefault();
            toggleRulesModal(true);
          }
          return;
        }

        if (state.phase === 'DEFEAT') {
          if (key === 'Enter') {
            consumeShortcutEvent(e);
            const now = Date.now();
            if (now - lastShortcutAt < 180) {
              return;
            }
            lastShortcutAt = now;
            restartGame();
          }
          return;
        }

        if (state.phase !== 'PLAYER') {
          return;
        }

        // 戦闘フェーズ (PLAYER) 操作
        if (key === 'Enter' || e.key === ' ' || e.code === 'Space') {
          consumeShortcutEvent(e);
          const now = Date.now();
          if (now - lastShortcutAt < 180) {
            return;
          }
          lastShortcutAt = now;
          handleExecuteTurn();
          return;
        }

        const livingAllies = engine.getLivingAllies(state);
        if (key === '1' || key === '2' || key === '3') {
          const target = livingAllies[Number(key) - 1];
          if (target) {
            e.preventDefault();
            selectedAllyId = target.id;
            setStatus('');
            render();
          }
          return;
        }

        if (e.shiftKey && (key === 'ArrowUp' || key === 'ArrowDown')) {
          const selectedAlly = ensureSelectedAlly();
          if (selectedAlly && livingAllies.length > 1) {
            e.preventDefault();
            const delta = key === 'ArrowUp' ? -1 : 1;
            const res = engine.moveAllyActionOrder(state, selectedAlly.id, delta);
            setStatus(res.ok ? '' : res.error);
            render();
          }
          return;
        }

        if (key === 'ArrowUp' || key === 'ArrowDown') {
          if (livingAllies.length > 1) {
            e.preventDefault();
            const curIdx = livingAllies.findIndex(function (a) { return a.id === selectedAllyId; });
            const delta = key === 'ArrowDown' ? 1 : -1;
            const nextIdx = (Math.max(0, curIdx) + delta + livingAllies.length) % livingAllies.length;
            selectedAllyId = livingAllies[nextIdx].id;
            setStatus('');
            render();
          }
          return;
        }

        if (key === 'a' || key === 'b' || key === 'c') {
          e.preventDefault();
          const slotLetter = key.toUpperCase();
          const targetEnemy = engine.getLivingEnemies(state).find(function (en) { return en.slot === slotLetter; });
          if (targetEnemy) {
            assignEnemyTargetFromClick(targetEnemy.id);
          } else {
            setStatus('敵 [' + slotLetter + '] はすでに撃破されています。');
          }
          return;
        }

        if (key === 'ArrowLeft' || key === 'ArrowRight') {
          const selectedAlly = ensureSelectedAlly();
          if (selectedAlly && selectedAlly.turnAction && selectedAlly.turnAction.skill) {
            const st = selectedAlly.turnAction.skill.targetType;
            const delta = key === 'ArrowRight' ? 1 : -1;
            if (st === 'single_enemy') {
              const livingEnemies = engine.getLivingEnemies(state);
              if (livingEnemies.length > 0) {
                e.preventDefault();
                const curIdx = livingEnemies.findIndex(function (en) { return en.id === selectedAlly.turnAction.targetId; });
                const base = curIdx === -1 ? 0 : curIdx;
                const nextEnemy = livingEnemies[(base + delta + livingEnemies.length) % livingEnemies.length];
                assignEnemyTargetFromClick(nextEnemy.id);
              }
            } else if (st === 'single_ally' && livingAllies.length > 1) {
              e.preventDefault();
              const curIdx = livingAllies.findIndex(function (a) { return a.id === selectedAlly.turnAction.targetId; });
              const base = curIdx === -1 ? 0 : curIdx;
              const nextAlly = livingAllies[(base + delta + livingAllies.length) % livingAllies.length];
              const res = engine.setAllyTarget(state, selectedAlly.id, nextAlly.id);
              setStatus(res.ok ? '' : res.error);
              render();
            }
          }
          return;
        }

        if (key === 'q' || key === 'e') {
          const selectedAlly = ensureSelectedAlly();
          if (
            selectedAlly &&
            selectedAlly.turnAction &&
            !selectedAlly.turnAction.overclocked &&
            Array.isArray(selectedAlly.turnAction.drawnOptions) &&
            selectedAlly.turnAction.drawnOptions.length > 1
          ) {
            e.preventDefault();
            const len = selectedAlly.turnAction.drawnOptions.length;
            const cur = selectedAlly.turnAction.selectedOptionIndex || 0;
            const delta = key === 'e' ? 1 : -1;
            const nextOpt = (cur + delta + len) % len;
            const res = engine.selectAllyDrawnOption(state, selectedAlly.id, nextOpt);
            setStatus(res.ok ? '' : res.error);
            render();
          }
          return;
        }

        if (key === '4' || key === '5' || key === '6' || key === '7' || key === '8') {
          e.preventDefault();
          const itemIds = Object.keys(data.ITEMS);
          const itemId = itemIds[Number(key) - 4];
          if (itemId) {
            doUseItem(itemId);
          }
          return;
        }

        if (key === 'y' || key === 'x') {
          const offers = Array.isArray(state.recruitOffers) ? state.recruitOffers : [];
          if (offers.length > 0) {
            e.preventDefault();
            const topOffer = offers[0];
            if (key === 'x') {
              handleRecruitOfferAction('dismantle', topOffer.offerId);
            } else if (livingAllies.length < data.CONFIG.MAX_ALLIES) {
              handleRecruitOfferAction('accept', topOffer.offerId);
            } else {
              setStatus('部隊が満員(' + data.CONFIG.MAX_ALLIES + '機)のため、上トレイから入れ替える味方または X で解体を選択してください。');
              render();
            }
          }
          return;
        }

        if (key === 'o') {
          e.preventDefault();
          doOpenEmergencyOverclock();
        } else if (key === 'p') {
          e.preventDefault();
          openPartsModal();
        } else if (key === 't') {
          e.preventDefault();
          toggleSpeedMode();
        } else if (key === 'l') {
          e.preventDefault();
          isLogOpen = !isLogOpen;
          renderBattleLog();
        } else if (key === '?' || key === 'h') {
          e.preventDefault();
          toggleRulesModal(true);
        }
      }

      // ボタン上の Space/Enter 離鍵でネイティブクリックが後追い発火するのを防ぐ
      function handleKeyUp(e) {
        if (e.key === 'Enter' || e.key === ' ' || e.code === 'Space') {
          if (Date.now() - lastShortcutAt < 250) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
      }

      doc.addEventListener('keydown', handleKeyDown, true);
      doc.addEventListener('keyup', handleKeyUp, true);
    }

    function init() {
      bindEvents();
      render();
    }

    return {
      init: init,
      render: render,
      getState: function () { return state; }
    };
  }

  return {
    createUIController: createUIController
  };
}));
