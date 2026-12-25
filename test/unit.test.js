'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const assert = require('assert');

const queue = [];
let passed = 0;
let failed = 0;

function test(name, fn) {
  queue.push({ name, fn });
}

function loadAipptWithMockElectron(mockDialogCalls) {
  const origLoad = Module._load;
  const handlers = new Map();
  const winListeners = new Map();
  const fakeWin = {
    isDestroyed: () => false,
    webContents: { send() {} },
    on(ev, cb) {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(cb);
    },
    loadFile: async () => {},
    show() {},
    focus() {},
    isMinimized: () => false,
    restore() {}
  };
  const mockElectron = {
    app: { getPath: () => os.tmpdir(), getVersion: () => '2.13.0' },
    ipcMain: {
      handle(channel, fn) { handlers.set(channel, fn); },
      removeHandler(channel) { handlers.delete(channel); }
    },
    dialog: {
      showSaveDialog: async (win, opts) => {
        mockDialogCalls.push({ win, opts });
        return { canceled: false, filePath: path.join(mockDialogCalls.outDir, path.basename(opts.defaultPath)) };
      },
      showOpenDialog: async () => ({ canceled: true, filePaths: [] })
    },
    shell: { showItemInFolder() {}, openPath: async () => '', openExternal: async () => {} },
    clipboard: { readText: async () => '', writeText: async () => {} },
    BrowserWindow: function MockBrowserWindow() { return fakeWin; }
  };

  const mainPath = path.resolve(__dirname, '../main.js');
  delete require.cache[mainPath];
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return mockElectron;
    return origLoad.apply(this, arguments);
  };
  try {
    const mod = require(mainPath);
    return { mod, handlers, fakeWin, winListeners };
  } finally {
    Module._load = origLoad;
  }
}

test('export:pptx, export:html, export:markdown pass app.win (never undefined app.window) to dialog.showSaveDialog', async () => {
  const mainSrc = fs.readFileSync(path.resolve(__dirname, '../main.js'), 'utf8');
  assert.ok(!/\bapp\.window\b/.test(mainSrc), 'main.js must not reference app.window');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aippt-test-'));
  const calls = [];
  calls.outDir = tmp;
  const { mod, handlers, fakeWin, winListeners } = loadAipptWithMockElectron(calls);
  const pluginId = 'com.111330.aippt';

  try {
    mod.activate({
      plugin: { id: pluginId, dir: path.resolve(__dirname, '..'), version: '1.0.1' },
      userData: tmp,
      getDownloadDir: () => tmp,
      handle() {},
      log() {}
    });

    const deck = {
      id: 'deck_test_1',
      title: 'Test Deck',
      themeId: 'business-navy',
      slides: [{ id: 's1', layout: 'cover', title: 'Hello', subtitle: 'World' }]
    };

    const r1 = await handlers.get(`${pluginId}:export:pptx`)(null, { deck });
    assert.strictEqual(r1.ok, true, r1.error);
    assert.strictEqual(r1.data.canceled, false);
    assert.ok(fs.existsSync(r1.data.filePath));
    assert.ok(r1.data.bytes > 0);

    const r2 = await handlers.get(`${pluginId}:export:html`)(null, { deck });
    assert.strictEqual(r2.ok, true, r2.error);
    assert.strictEqual(r2.data.canceled, false);
    assert.ok(fs.existsSync(r2.data.filePath));

    const r3 = await handlers.get(`${pluginId}:export:markdown`)(null, { deck });
    assert.strictEqual(r3.ok, true, r3.error);
    assert.strictEqual(r3.data.canceled, false);
    assert.ok(fs.existsSync(r3.data.filePath));

    assert.strictEqual(calls.length, 3);
    for (const c of calls) {
      assert.strictEqual(c.win, fakeWin, 'showSaveDialog must receive active app.win BrowserWindow');
    }

    // Verify graceful undefined fallback after main window closes (app.win === null)
    const closedHandlers = winListeners.get('closed') || [];
    assert.ok(closedHandlers.length >= 1);
    for (const fn of closedHandlers) fn();
    const r4 = await handlers.get(`${pluginId}:export:markdown`)(null, { deck });
    assert.strictEqual(r4.ok, true, r4.error);
    assert.strictEqual(calls[3].win, undefined);
  } finally {
    try { mod.deactivate(); } catch (_) {}
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

(async () => {
  console.log('=== com.111330.aippt 单元测试 ===\n');
  for (const t of queue) {
    try {
      await t.fn();
      passed++;
      console.log(`  [PASS] ${t.name}`);
    } catch (e) {
      failed++;
      console.log(`  [FAIL] ${t.name} -- ${(e && e.message) || e}`);
    }
  }
  console.log(`\n单元测试汇总: ${passed} 通过, ${failed} 失败`);
  process.exit(failed ? 1 : 0);
})();
