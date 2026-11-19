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
    const doc = deps.documentObj;

    const els = {
      sectorLabel: doc.getElementById('sector-label'),
      waveTitle: doc.getElementById('wave-title'),
      turnLabel: doc.getElementById('turn-label'),
      phaseFlow: doc.getElementById('phase-flow'),
      speedToggleBtn: doc.getElementById('speed-toggle-btn'),
      rulesBtn: doc.getElementById('rules-btn'),
      restartBtn: doc.getElementById('restart-btn'),
      alliesList: doc.getElementById('allies-list'),
      enemiesList: doc.getElementById('enemies-list'),
      selectedAllyBanner: doc.getElementById('selected-ally-banner'),
      statusBanner: doc.getElementById('status-banner'),
      itemButtons: doc.getElementById('item-buttons'),
      emergencyOcBtn: doc.getElementById('emergency-oc-btn'),
      executeBtn: doc.getElementById('execute-btn'),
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
      salvagePoolList: doc.getElementById('salvage-pool-list'),
      salvageAlliesDecks: doc.getElementById('salvage-allies-decks'),
      salvageNextBtn: doc.getElementById('salvage-next-btn'),
      salvageVictoryBtn: doc.getElementById('salvage-victory-btn'),
      resultModal: doc.getElementById('result-modal'),
      resultTitle: doc.getElementById('result-title'),
      resultSummary: doc.getElementById('result-summary'),
      resultLostList: doc.getElementById('result-lost-list'),
      resultEndlessBtn: doc.getElementById('result-endless-btn'),
      resultRestartBtn: doc.getElementById('result-restart-btn'),
      rulesModal: doc.getElementById('rules-modal'),
      rulesCloseBtn: doc.getElementById('rules-close-btn')
    };

    let state = engine.createGameState();
    let selectedAllyId = null;
    let instantMode = false;
    let isBusy = false;
    let isLogOpen = false;
    let overclockMode = 'item';
    let flowOverride = null;
    let statusMessage = '';
    let activeFlashes = {};
    let pendingReplace = null;
    const expandedEgoAllies = new Set();
    const draftSelection = new Set();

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
        el.classList.remove('active', 'active-enemy', 'active-salvage');
        const step = el.getAttribute('data-step');
        if (step === currentStep) {
          if (currentStep === 'ENEMY' || currentStep === 'DEFEAT') {
            el.classList.add('active-enemy');
          } else if (currentStep === 'SALVAGE' || currentStep === 'VICTORY') {
            el.classList.add('active-salvage');
          } else {
            el.classList.add('active');
          }
        } else if (currentStep === 'VICTORY' && step === 'SALVAGE') {
          el.classList.add('active-salvage');
        }
      });
    }

    function renderAllies() {
      const livingEnemies = engine.getLivingEnemies(state);
      const livingAllies = engine.getLivingAllies(state);

      const allyCardsHtml = state.allies
        .map(function (ally) {
          const isSelected = ally.id === selectedAllyId && !ally.lost;
          const flashClass = activeFlashes[ally.id] ? ' ' + activeFlashes[ally.id] : '';
          const cardClasses = [
            'unit-card',
            ally.lost ? 'lost-unit' : 'selectable',
            isSelected ? 'selected' : ''
          ].join(' ') + flashClass;

          const hpPct = ally.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((ally.hp / ally.maxHp) * 100))) : 0;
          const hpLowClass = hpPct <= 35 ? ' low' : '';
          const spriteHtml = renderSpriteFrame(ally.iconPath, ally.name, ally.flipIcon);

          if (ally.lost) {
            return (
              '<article class="' + cardClasses + '" data-ally-id="' + escapeHtml(ally.id) + '">' +
                '<div class="unit-main-row">' +
                  spriteHtml +
                  '<div class="unit-body-col">' +
                    '<div class="unit-top">' +
                      '<div class="unit-title-group">' +
                        '<span class="slot-badge ally-code">' + escapeHtml(ally.code) + '</span>' +
                        '<span class="unit-name">' + escapeHtml(ally.name) + '</span>' +
                        '<span class="unit-role">' + escapeHtml(ally.roleLabel) + '</span>' +
                      '</div>' +
                      '<span class="status-tag tag-lost">PERMANENTLY LOST</span>' +
                    '</div>' +
                    '<div class="bars-row">' +
                      '<div class="bar-track"><div class="bar-fill-hp low" style="width:0%"></div></div>' +
                      '<span class="stat-text">HP 0/' + ally.maxHp + '</span>' +
                    '</div>' +
                    '<div class="skill-box">機体とインストール済み自我は永久に失われました。</div>' +
                  '</div>' +
                '</div>' +
              '</article>'
            );
          }

          const action = ally.turnAction;
          let skillHtml = '<div class="skill-box">加入ターン待機中（次ターンから行動）</div>';

          if (action && action.skill) {
            const skill = action.skill;
            const boxClasses = ['skill-box'];
            if (action.isUltimate) {
              boxClasses.push('is-ultimate');
            } else if (action.isEmptySlot) {
              boxClasses.push('is-empty-slot');
            } else if (skill.isNoise) {
              boxClasses.push('is-noise');
            }

            const badges = [];
            if (action.emergencyOverclocked) {
              badges.push('<span class="status-tag tag-lost">非常OC</span>');
            } else if (action.overclocked) {
              badges.push('<span class="status-tag tag-vuln">OVERCLOCK</span>');
            } else if (action.isUltimate) {
              badges.push('<span class="status-tag tag-vuln">偶発★大技</span>');
            } else if (action.isEmptySlot) {
              badges.push('<span class="status-tag tag-defeated">空き枠</span>');
            } else if (skill.isNoise) {
              badges.push('<span class="status-tag tag-lost">手札事故</span>');
            }
            if (action.powerMultiplier > 1) {
              badges.push('<span class="status-tag tag-aim">出力 ' + action.powerMultiplier.toFixed(2) + 'x</span>');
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
                    return (
                      '<button type="button" class="target-chip' + activeCls + '" ' +
                      'data-action="set-target" data-ally-id="' + escapeHtml(ally.id) + '" ' +
                      'data-target-id="' + escapeHtml(targetAlly.id) + '"' +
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

            skillHtml =
              '<div class="' + boxClasses.join(' ') + '">' +
                '<div class="skill-head">' +
                  '<span class="skill-name">' + escapeHtml(skill.name) + '</span>' +
                  '<span>' + badges.join(' ') + '</span>' +
                '</div>' +
                '<div class="skill-origin">自我: [' + escapeHtml(action.egoName) + ']</div>' +
                '<div class="skill-desc">' + escapeHtml(skill.description) + '</div>' +
                '<div class="skill-footer">' +
                  '<span class="panel-hint">現在照準: <strong>' + escapeHtml(formatTargetLabel(ally)) + '</strong></span>' +
                  targetControlsHtml +
                '</div>' +
              '</div>';
          }

          const slotChance = Math.round(100 / data.CONFIG.MAX_EGOS_PER_ALLY);
          const isOpen = expandedEgoAllies.has(ally.id) ? ' open' : '';
          const egoRows = ally.egos.map(function (ego) {
            return (
              '<li><strong>' + escapeHtml(ego.name) + '</strong>：通常[' +
              escapeHtml(ego.normalSkill.name) + '] / 大技[' +
              escapeHtml(ego.ultimateSkill.name) + ']</li>'
            );
          });
          for (let sIdx = ally.egos.length; sIdx < data.CONFIG.MAX_EGOS_PER_ALLY; sIdx += 1) {
            egoRows.push(
              '<li class="ego-empty-row">[空き枠] ' +
              escapeHtml(data.EMPTY_SLOT_SKILL.name) +
              '（' + data.EMPTY_SLOT_SKILL.power + 'ダメ）</li>'
            );
          }

          const egoListHtml =
            '<details class="ego-details" data-ally-egos="' + escapeHtml(ally.id) + '"' + isOpen + '>' +
              '<summary>搭載自我 (' + ally.egos.length + '/' + data.CONFIG.MAX_EGOS_PER_ALLY + '・各枠' + slotChance + '% / 空き枠は基礎打撃)</summary>' +
              '<ul class="ego-mini-list">' +
                egoRows.join('') +
              '</ul>' +
            '</details>';

          return (
            '<article class="' + cardClasses + '" data-ally-id="' + escapeHtml(ally.id) + '">' +
              '<div class="unit-main-row">' +
                spriteHtml +
                '<div class="unit-body-col">' +
                  '<div class="unit-top">' +
                    '<div class="unit-title-group">' +
                      '<span class="slot-badge ally-code">' + escapeHtml(ally.code) + '</span>' +
                      '<span class="unit-name">' + escapeHtml(ally.name) + '</span>' +
                      '<span class="unit-role">' + escapeHtml(ally.roleLabel) + '</span>' +
                    '</div>' +
                    (isSelected ? '<span class="status-tag tag-aim">SELECTED</span>' : '') +
                  '</div>' +
                  '<div class="bars-row">' +
                    '<div class="bar-track"><div class="bar-fill-hp' + hpLowClass + '" style="width:' + hpPct + '%"></div></div>' +
                    '<span class="stat-text">HP ' + ally.hp + '/' + ally.maxHp +
                      (ally.shield > 0 ? ' <span class="shield-text">[SHD +' + ally.shield + ']</span>' : '') +
                    '</span>' +
                  '</div>' +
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

      els.alliesList.innerHTML = allyCardsHtml + emptySlotsHtml;
    }

    function renderEnemies() {
      els.enemiesList.innerHTML = state.enemies
        .map(function (enemy) {
          const flashClass = activeFlashes[enemy.id] ? ' ' + activeFlashes[enemy.id] : '';
          const cardClasses = [
            'unit-card',
            enemy.defeated ? 'defeated-unit' : 'selectable'
          ].join(' ') + flashClass;

          const hpPct = enemy.maxHp > 0 ? Math.max(0, Math.min(100, Math.round((enemy.hp / enemy.maxHp) * 100))) : 0;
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
            if (enemy.vulnerableTurns > 0) {
              statusTags.push('<span class="status-tag tag-vuln">脆弱 ' + enemy.vulnerableTurns + 'T</span>');
            }
            if (enemy.logicBomb) {
              statusTags.push('<span class="status-tag tag-bomb">論理爆弾SET</span>');
            }
          }

          const skillsPreview = enemy.skills
            .map(function (s) {
              return escapeHtml(s.name) + '(' + s.power + (s.unstable ? '!' : '') + ')';
            })
            .join(' / ');

          const spriteHtml = renderSpriteFrame(enemy.iconPath, enemy.name, false);
          const syncPct = Math.round(engine.getEnemyRecruitChance(enemy) * 100);
          const isSyncBoosted = !enemy.defeated && (enemy.bugRate > enemy.baseBugRate || enemy.logicBomb);
          const syncBadge = isSyncBoosted
            ? '<span class="status-tag tag-sync-boost">▲ハック同期中</span>'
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
                  '<div class="bars-row">' +
                    '<div class="bar-track"><div class="bar-fill-hp enemy-hp" style="width:' + hpPct + '%"></div></div>' +
                    '<span class="stat-text">HP ' + enemy.hp + '/' + enemy.maxHp +
                      (enemy.shield > 0 ? ' <span class="shield-text">[SHD +' + enemy.shield + ']</span>' : '') +
                    '</span>' +
                  '</div>' +
                  '<div class="bars-row">' +
                    '<div class="bar-track"><div class="bar-fill-bug" style="width:' + enemy.bugRate + '%"></div></div>' +
                    '<span class="stat-text bug-text">バグ誤爆率 ' + enemy.bugRate + '%</span>' +
                  '</div>' +
                  '<div class="sync-row">' +
                    '<span>乗っ取り加入率: <strong>' + syncPct + '%</strong> ' + syncBadge + '</span>' +
                    '<span>標的: 完全ランダム</span>' +
                  '</div>' +
                  '<div class="enemy-skills-preview">ランダム行動技: ' + skillsPreview + '</div>' +
                  '<div class="enemy-meta-row">' +
                    '<span>回収可能自我: <strong>' + escapeHtml(salvageEgo ? salvageEgo.name : '-') + '</strong></span>' +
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

      els.itemButtons.innerHTML = Object.keys(data.ITEMS)
        .map(function (itemId) {
          const itemDef = data.ITEMS[itemId];
          const count = state.items[itemId] || 0;
          const alreadyOverclocked =
            itemId === 'overclock' &&
            selectedAlly &&
            selectedAlly.turnAction &&
            selectedAlly.turnAction.overclocked;
          const disabled = !canAct || count <= 0 || alreadyOverclocked;

          return (
            '<button type="button" class="btn item-btn" data-item-id="' + escapeHtml(itemId) + '"' +
            (disabled ? ' disabled' : '') +
            ' title="' + escapeHtml(itemDef.description) + '">' +
              '<span class="item-btn-title">' + escapeHtml(itemDef.shortName) + ' (残' + count + ')</span>' +
              '<span class="item-btn-sub">' + escapeHtml(itemDef.name) + '</span>' +
            '</button>'
          );
        })
        .join('');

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
        els.emergencyOcBtn.textContent = '⚠ 非常解除 (-' + ocCost + 'HP)';
        els.emergencyOcBtn.disabled = !canEmergencyOc;
      } else {
        els.emergencyOcBtn.textContent = '⚠ 非常解除';
        els.emergencyOcBtn.disabled = true;
      }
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
      if (state.phase !== 'SALVAGE') {
        els.salvagePanel.classList.add('hidden');
        pendingReplace = null;
        return;
      }

      els.salvagePanel.classList.remove('hidden');
      els.salvageVictoryBtn.classList.toggle('hidden', !state.campaignCleared);

      els.salvageSubtitle.textContent = state.campaignCleared
        ? 'セクター' + state.wave + ' を制圧しました！回収した自我を組み込んでから「制覇リザルトへ」またはエンドレス領域へ進めます。'
        : '撃破した敵のバックアップ自我を回収しました。生存中の味方へ組み込むか、デッキ整理後に次のセクターへ進んでください。';

      const livingAllies = engine.getLivingAllies(state);

      if (state.salvagePool.length === 0) {
        els.salvagePoolList.innerHTML = '<div class="salvage-card">回収待ちの自我データはありません。次のセクターへ進めます。</div>';
      } else {
        els.salvagePoolList.innerHTML = state.salvagePool
          .map(function (item) {
            const ego = item.ego;
            const installButtons = livingAllies
              .map(function (ally) {
                const isFull = ally.egos.length >= data.CONFIG.MAX_EGOS_PER_ALLY;
                return (
                  '<button type="button" class="btn btn-small btn-accent" ' +
                  'data-salvage-action="install" data-salvage-id="' + escapeHtml(item.salvageId) + '" ' +
                  'data-ally-id="' + escapeHtml(ally.id) + '">' +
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
                            '<button type="button" class="btn btn-small btn-danger-outline" ' +
                            'data-salvage-action="confirm-replace" data-salvage-id="' + escapeHtml(item.salvageId) + '" ' +
                            'data-ally-id="' + escapeHtml(targetAlly.id) + '" data-ego-index="' + idx + '">' +
                            escapeHtml(oldEgo.name) + ' を上書き</button>'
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

      els.salvageAlliesDecks.innerHTML = state.allies
        .map(function (ally) {
          if (ally.lost) {
            return (
              '<div class="deck-card lost-unit">' +
                '<strong>' + escapeHtml(ally.code) + ' ' + escapeHtml(ally.name) + '</strong>' +
                '<span class="status-tag tag-lost">永久ロスト済み（組み込み不可）</span>' +
              '</div>'
            );
          }
          const canRemove = ally.egos.length > 1;
          return (
            '<div class="deck-card">' +
              '<div class="unit-top">' +
                '<strong>' + escapeHtml(ally.code) + ' ' + escapeHtml(ally.name) + '</strong>' +
                '<span class="panel-hint">HP ' + ally.hp + '/' + ally.maxHp + ' ｜ 自我 ' + ally.egos.length + '/' + data.CONFIG.MAX_EGOS_PER_ALLY + '</span>' +
              '</div>' +
              ally.egos
                .map(function (ego, idx) {
                  return (
                    '<div class="deck-ego-row">' +
                      '<span>' + escapeHtml(ego.name) + ' (' + escapeHtml(ego.normalSkill.name) + ')</span>' +
                      '<button type="button" class="btn btn-small btn-ghost" ' +
                      'data-salvage-action="uninstall" data-ally-id="' + escapeHtml(ally.id) + '" ' +
                      'data-ego-index="' + idx + '"' + (canRemove ? '' : ' disabled') + '>外す</button>' +
                    '</div>'
                  );
                })
                .join('') +
            '</div>'
          );
        })
        .join('');
    }

    function renderResultModal() {
      if (state.phase !== 'VICTORY' && state.phase !== 'DEFEAT') {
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
            return (
              '<div class="deck-card">' +
                '<strong>[セクター' + rec.wave + ' T' + rec.turn + '] ' + escapeHtml(rec.allyCode) + ' ' + escapeHtml(rec.allyName) + '</strong>' +
                '<div>撃破元: ' + escapeHtml(rec.killerName) + '</div>' +
                '<div>喪失した自我: ' + escapeHtml(egoList) + '</div>' +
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
        els.draftAllyPreview.innerHTML =
          renderSpriteFrame(starter.iconPath, starter.name, starter.flipIcon) +
          '<div>' +
            '<div><span class="slot-badge ally-code">' + escapeHtml(starter.code) + '</span> <strong>' + escapeHtml(starter.name) + '</strong> (' + escapeHtml(starter.roleLabel) + ')</div>' +
            '<div class="panel-hint">最大HP ' + starter.maxHp + ' ｜ 初期スロット 3 / ' + data.CONFIG.MAX_EGOS_PER_ALLY + '</div>' +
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
                '<strong>' + escapeHtml(ego.name) + '</strong>' +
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

    function render() {
      ensureSelectedAlly();
      els.sectorLabel.textContent = 'SECTOR ' + state.wave + (state.endlessMode ? ' [ENDLESS]' : '');
      els.waveTitle.textContent = state.waveTitle;
      els.turnLabel.textContent = 'TURN ' + state.turn;
      els.speedToggleBtn.textContent = instantMode ? '演出: 即時' : '演出: 通常';

      renderPhaseFlow();
      renderAllies();
      renderEnemies();
      renderActionBar();
      renderBattleLog();
      renderDraftModal();
      renderSalvageModal();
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
              '<div><strong>' + escapeHtml(ult.name) + '</strong> （自我: ' + escapeHtml(ego.name) + '）</div>' +
              '<div class="skill-desc">' + escapeHtml(ult.description) + suffix + '</div>' +
            '</button>'
          );
        })
        .join('');
      els.overclockModal.classList.remove('hidden');
    }

    function closeOverclockModal() {
      els.overclockModal.classList.add('hidden');
    }

    async function playEvents(events) {
      const stepMs = instantMode ? 0 : 320;
      for (let i = 0; i < events.length; i += 1) {
        const ev = events[i];
        activeFlashes = {};
        if (ev.type === 'ally_action') {
          activeFlashes[ev.allyId] = 'flash-action';
          (ev.targetIds || []).forEach(function (id) {
            activeFlashes[id] = 'flash-damage';
          });
        } else if (ev.type === 'ally_support') {
          activeFlashes[ev.allyId] = 'flash-action';
          (ev.targetIds || []).forEach(function (id) {
            activeFlashes[id] = 'flash-support';
          });
        } else if (ev.type === 'enemy_attack') {
          activeFlashes[ev.enemyId] = 'flash-action';
          activeFlashes[ev.targetAllyId] = 'flash-damage';
        } else if (ev.type === 'enemy_glitch_void') {
          activeFlashes[ev.enemyId] = 'flash-glitch';
        } else if (ev.type === 'enemy_glitch_misfire') {
          activeFlashes[ev.enemyId] = 'flash-glitch';
          activeFlashes[ev.targetEnemyId] = 'flash-damage';
        } else if (ev.type === 'enemy_recruited') {
          activeFlashes[ev.allyId] = 'flash-recruit';
        }

        render();
        if (stepMs > 0) {
          await delay(stepMs);
        }
      }
      activeFlashes = {};
    }

    async function handleExecuteTurn() {
      if (isBusy || state.phase !== 'PLAYER') {
        return;
      }

      isBusy = true;
      setStatus('');
      flowOverride = 'PLAYER_EXEC';
      render();

      const playerRes = engine.executePlayerPhase(state);
      await playEvents(playerRes.events || []);

      if (state.phase === 'ENEMY') {
        flowOverride = 'ENEMY';
        render();
        if (!instantMode) {
          await delay(260);
        }
        const enemyRes = engine.executeEnemyPhase(state);
        await playEvents(enemyRes.events || []);
      }

      flowOverride = null;
      isBusy = false;
      render();
    }

    function bindEvents() {
      // 初期手札ドラフト選択・再抽選・確定
      els.draftCards.addEventListener('click', function (e) {
        if (state.phase !== 'DRAFT') {
          return;
        }
        const card = e.target.closest('[data-draft-index]');
        if (!card) {
          return;
        }
        const idx = Number(card.getAttribute('data-draft-index'));
        if (draftSelection.has(idx)) {
          draftSelection.delete(idx);
          setStatus('');
        } else if (draftSelection.size >= data.CONFIG.DRAFT_PICK_COUNT) {
          setStatus('選択できる自我データは ' + data.CONFIG.DRAFT_PICK_COUNT + ' つまでです。');
        } else {
          draftSelection.add(idx);
          setStatus('');
        }
        render();
      });

      els.draftRerollBtn.addEventListener('click', function () {
        if (state.phase !== 'DRAFT') {
          return;
        }
        draftSelection.clear();
        const res = engine.rerollStarterDraft(state);
        setStatus(res.ok ? '候補を再抽選しました。' : res.error);
        render();
      });

      els.draftConfirmBtn.addEventListener('click', function () {
        if (state.phase !== 'DRAFT') {
          return;
        }
        const picked = Array.from(draftSelection).sort(function (a, b) { return a - b; });
        const res = engine.confirmStarterDraft(state, picked);
        if (res.ok) {
          draftSelection.clear();
          setStatus('');
        } else {
          setStatus(res.error);
        }
        render();
      });

      // 味方カードの選択＆ターゲット変更ボタン
      els.alliesList.addEventListener('click', function (e) {
        if (isBusy) {
          return;
        }
        const targetBtn = e.target.closest('[data-action="set-target"]');
        if (targetBtn) {
          const allyId = targetBtn.getAttribute('data-ally-id');
          const targetId = targetBtn.getAttribute('data-target-id');
          const res = engine.setAllyTarget(state, allyId, targetId);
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

      // 敵カードクリックで選択中味方の照準を合わせる
      els.enemiesList.addEventListener('click', function (e) {
        if (isBusy || state.phase !== 'PLAYER') {
          return;
        }
        const card = e.target.closest('[data-enemy-id]');
        if (!card) {
          return;
        }
        const enemyId = card.getAttribute('data-enemy-id');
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
      });

      // アイテムボタン
      els.itemButtons.addEventListener('click', function (e) {
        if (isBusy || state.phase !== 'PLAYER') {
          return;
        }
        const btn = e.target.closest('[data-item-id]');
        if (!btn || btn.disabled) {
          return;
        }
        const itemId = btn.getAttribute('data-item-id');
        const selectedAlly = ensureSelectedAlly();
        if (!selectedAlly) {
          return;
        }

        if (itemId === 'overclock') {
          openOverclockModal(selectedAlly, 'item');
          return;
        }

        const res = engine.useItem(state, itemId, selectedAlly.id);
        setStatus(res.ok ? res.message : res.error);
        render();
      });

      // 非常オーバークロックボタン
      els.emergencyOcBtn.addEventListener('click', function () {
        if (isBusy || state.phase !== 'PLAYER') {
          return;
        }
        const selectedAlly = ensureSelectedAlly();
        if (!selectedAlly) {
          return;
        }
        openOverclockModal(selectedAlly, 'emergency');
      });

      // オーバークロック大技選択
      els.overclockOptions.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-overclock-index]');
        if (!btn) {
          return;
        }
        const egoIndex = Number(btn.getAttribute('data-overclock-index'));
        const selectedAlly = ensureSelectedAlly();
        closeOverclockModal();
        if (!selectedAlly) {
          return;
        }
        const res = overclockMode === 'emergency'
          ? engine.useEmergencyOverclock(state, selectedAlly.id, { egoIndex: egoIndex })
          : engine.useItem(state, 'overclock', selectedAlly.id, { egoIndex: egoIndex });
        setStatus(res.ok ? res.message : res.error);
        render();
      });

      els.overclockCancelBtn.addEventListener('click', closeOverclockModal);

      // コマンド実行
      els.executeBtn.addEventListener('click', function () {
        handleExecuteTurn();
      });

      // サルベージ画面の組み込み・上書き・破棄・外す
      els.salvagePanel.addEventListener('click', function (e) {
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

      els.salvageNextBtn.addEventListener('click', function () {
        pendingReplace = null;
        const res = engine.proceedToNextWave(state);
        setStatus(res.ok ? '' : res.error);
        render();
      });

      els.salvageVictoryBtn.addEventListener('click', function () {
        pendingReplace = null;
        engine.completeVictory(state);
        render();
      });

      els.resultEndlessBtn.addEventListener('click', function () {
        const res = engine.proceedToNextWave(state);
        setStatus(res.ok ? '' : res.error);
        render();
      });

      function restartGame() {
        if (isBusy) {
          return;
        }
        closeOverclockModal();
        draftSelection.clear();
        state = engine.createGameState();
        selectedAllyId = null;
        pendingReplace = null;
        activeFlashes = {};
        flowOverride = null;
        setStatus('新規出撃を開始しました。');
        render();
      }

      els.restartBtn.addEventListener('click', restartGame);
      els.resultRestartBtn.addEventListener('click', restartGame);

      els.speedToggleBtn.addEventListener('click', function () {
        instantMode = !instantMode;
        render();
      });

      els.rulesBtn.addEventListener('click', function () {
        els.rulesModal.classList.remove('hidden');
      });
      els.rulesCloseBtn.addEventListener('click', function () {
        els.rulesModal.classList.add('hidden');
      });

      els.logToggleBtn.addEventListener('click', function () {
        isLogOpen = !isLogOpen;
        renderBattleLog();
      });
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
