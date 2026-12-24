'use strict';

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const isSmokeTest = process.env.ARK_SMOKE_TEST === '1';
let mainWindow = null;

function getWindowStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadWindowState() {
  const fallback = { fullscreen: true, maximized: false, bounds: null };
  try {
    const raw = fs.readFileSync(getWindowStatePath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return fallback;
    }
    const b = parsed.bounds;
    const validBounds = b &&
      typeof b.width === 'number' && b.width >= 960 &&
      typeof b.height === 'number' && b.height >= 680
      ? {
          width: Math.round(b.width),
          height: Math.round(b.height),
          x: typeof b.x === 'number' && Number.isFinite(b.x) ? Math.round(b.x) : undefined,
          y: typeof b.y === 'number' && Number.isFinite(b.y) ? Math.round(b.y) : undefined
        }
      : null;
    return {
      fullscreen: typeof parsed.fullscreen === 'boolean' ? parsed.fullscreen : true,
      maximized: Boolean(parsed.maximized),
      bounds: validBounds
    };
  } catch (_) {
    return fallback;
  }
}

function saveWindowState(win) {
  if (isSmokeTest || !win || win.isDestroyed()) {
    return;
  }
  try {
    const payload = {
      fullscreen: win.isFullScreen(),
      maximized: win.isMaximized(),
      bounds: win.getNormalBounds()
    };
    fs.mkdirSync(path.dirname(getWindowStatePath()), { recursive: true });
    fs.writeFileSync(getWindowStatePath(), JSON.stringify(payload, null, 2), 'utf8');
  } catch (_) {
    // ユーザーデータ保存に失敗してもアプリ本体は継続する
  }
}

/**
 * メインゲームウィンドウを生成する（既存の prototype/index.html を独立アプリとして起動）
 */
function createMainWindow() {
  const winState = isSmokeTest
    ? { fullscreen: false, maximized: false, bounds: null }
    : loadWindowState();

  const winOpts = {
    width: winState.bounds ? winState.bounds.width : 1360,
    height: winState.bounds ? winState.bounds.height : 880,
    minWidth: 960,
    minHeight: 680,
    title: 'ARK // 自我ドロー×バグ敵タクティカル',
    backgroundColor: '#080a0e',
    autoHideMenuBar: true,
    show: !isSmokeTest,
    icon: path.join(__dirname, '..', 'prototype', 'visual', 'ally_ark01.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  };
  if (winState.bounds && typeof winState.bounds.x === 'number' && typeof winState.bounds.y === 'number') {
    winOpts.x = winState.bounds.x;
    winOpts.y = winState.bounds.y;
  }

  const win = new BrowserWindow(winOpts);

  // ゲーム画面以外の不要なトップメニューは非表示にする
  win.setMenuBarVisibility(false);

  if (!isSmokeTest) {
    // 初回既定および前回終了時のフルスクリーン/最大化状態を復元し、状態変更時に永続化する
    if (winState.fullscreen) {
      win.setFullScreen(true);
    } else if (winState.maximized) {
      win.maximize();
    }
    win.on('enter-full-screen', () => saveWindowState(win));
    win.on('leave-full-screen', () => saveWindowState(win));
    win.on('close', () => saveWindowState(win));
  }

  if (isSmokeTest) {
    const consoleErrors = [];
    const timer = setTimeout(() => {
      console.error('ELECTRON_SMOKE_TIMEOUT');
      app.exit(1);
    }, 12000);

    win.webContents.on('console-message', (ev) => {
      if (ev && ev.level === 'error') {
        consoleErrors.push(ev.message || 'unknown error');
      }
    });

    win.webContents.on('did-fail-load', (_ev, code, desc) => {
      clearTimeout(timer);
      console.error('ELECTRON_SMOKE_LOAD_FAIL:', code, desc);
      app.exit(1);
    });

    win.webContents.once('did-finish-load', async () => {
      try {
        const probe = await win.webContents.executeJavaScript(`
          (function () {
            const imgs = Array.from(document.querySelectorAll('img')).filter((img) => Boolean(img.getAttribute('src')));
            const brokenImgs = imgs.filter((img) => !img.complete || img.naturalWidth <= 0).map((img) => img.getAttribute('src'));
            return {
              hasController: Boolean(window.__arkController),
              hasDesktopApi: Boolean(window.arkDesktop && window.arkDesktop.isElectron),
              hasStage: Boolean(document.getElementById('battle-stage')),
              hasKeyGuide: Boolean(document.getElementById('key-guide-bar')),
              brokenImgs: brokenImgs
            };
          }())
        `);
        clearTimeout(timer);
        if (
          consoleErrors.length > 0 ||
          !probe.hasController ||
          !probe.hasDesktopApi ||
          !probe.hasStage ||
          !probe.hasKeyGuide ||
          probe.brokenImgs.length > 0
        ) {
          console.error('ELECTRON_SMOKE_FAIL', JSON.stringify({ consoleErrors, probe }));
          app.exit(1);
          return;
        }
        console.log('ELECTRON_SMOKE_OK', JSON.stringify(probe));
        app.exit(0);
      } catch (err) {
        clearTimeout(timer);
        console.error('ELECTRON_SMOKE_EXCEPTION', err);
        app.exit(1);
      }
    });
  }

  win.loadFile(path.join(__dirname, '..', 'prototype', 'index.html'));
  return win;
}

ipcMain.handle('ark:toggle-fullscreen', () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return false;
  }
  const next = !mainWindow.isFullScreen();
  mainWindow.setFullScreen(next);
  return next;
});

app.whenReady().then(() => {
  mainWindow = createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
