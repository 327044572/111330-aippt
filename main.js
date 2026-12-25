'use strict';

/**
 * Main Process Entry for com.111330.aippt (AI一键生成可编辑PPT演示工坊).
 */

const fs = require('fs');
const path = require('path');
const { dialog, shell } = require('electron');
const { createApp } = require('./kit/main/app');
const util = require('./kit/main/util');
const ai = require('./lib/ai-protocols');
const themes = require('./lib/themes');
const pptxBuilder = require('./lib/pptx-builder');
const exporters = require('./lib/exporters');

const DEFAULT_SETTINGS = {
  activeProfileId: 'prof_deepseek_default',
  profiles: [
    ai.createProfileFromPreset('deepseek', { id: 'prof_deepseek_default' }),
    ai.createProfileFromPreset('openai', { id: 'prof_openai_default' }),
    ai.createProfileFromPreset('claude', { id: 'prof_claude_default' }),
    ai.createProfileFromPreset('gemini', { id: 'prof_gemini_default' }),
    ai.createProfileFromPreset('ollama', { id: 'prof_ollama_default' })
  ],
  defaultThemeId: 'business-navy',
  defaultSlideCount: 8,
  defaultTone: '专业商务',
  defaultAudience: '管理层与客户',
  defaultLanguage: '中文',
  streamEnabled: true
};

let app = null;
const activeControllers = new Map();

function decksDir() {
  const dir = path.join(app.dataDir, 'decks');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function deckFilePath(deckId) {
  const safe = String(deckId || 'current').replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(decksDir(), `${safe}.json`);
}

function loadSavedDecks() {
  const dir = decksDir();
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  const list = [];
  for (const f of files) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (raw && raw.id) {
        list.push({
          id: raw.id,
          title: raw.title || '未命名演示文稿',
          themeId: raw.themeId || 'business-navy',
          slideCount: Array.isArray(raw.slides) ? raw.slides.length : 0,
          updatedAt: raw.updatedAt || 0
        });
      }
    } catch (_) { /* skip corrupted */ }
  }
  return list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

function getProfileById(profileId) {
  const profiles = app.settings.get('profiles') || DEFAULT_SETTINGS.profiles;
  const targetId = profileId || app.settings.get('activeProfileId');
  const found = Array.isArray(profiles) ? profiles.find((p) => p && p.id === targetId) : null;
  return found || (Array.isArray(profiles) && profiles[0]) || DEFAULT_SETTINGS.profiles[0];
}

function defaultExportDir() {
  return path.join(app.downloadDir(), 'AI演示工坊');
}

module.exports = createApp({
  title: 'AI一键生成可编辑PPT演示工坊',
  page: 'ui/index.html',
  width: 1360,
  height: 860,
  minWidth: 1080,
  minHeight: 700,
  settings: DEFAULT_SETTINGS,

  setup(kitApp) {
    app = kitApp;

    app.onDispose(() => {
      for (const ctrl of activeControllers.values()) {
        try { ctrl.abort(); } catch (_) { /* ignore */ }
      }
      activeControllers.clear();
    });

    // 1. Account / membership interop (read-only via ctx.host.license)
    app.handle('me', async () => {
      try {
        if (!app.ctx.host || !app.ctx.host.supports('membership:read')) {
          return { loggedIn: false };
        }
        return app.ctx.host.license.session();
      } catch (e) {
        return { loggedIn: false };
      }
    });

    if (app.ctx.host && app.ctx.host.supports('membership:read') && app.ctx.host.supports('events:subscribe')) {
      const off = app.ctx.host.on('license:changed', (ev) => app.emit('license', ev));
      app.onDispose(off);
    }

    // 2. Bootstrap metadata (themes, layouts, protocols, presets, saved profiles & recent decks)
    app.handle('bootstrap', async () => {
      const profiles = app.settings.get('profiles') || DEFAULT_SETTINGS.profiles;
      const activeProfileId = app.settings.get('activeProfileId') || (profiles[0] && profiles[0].id);
      const recentDecks = loadSavedDecks();
      let currentDeck = null;
      if (recentDecks.length > 0) {
        try {
          currentDeck = themes.normalizeDeck(
            JSON.parse(fs.readFileSync(deckFilePath(recentDecks[0].id), 'utf8'))
          );
        } catch (_) { /* fallback to sample */ }
      }
      if (!currentDeck) {
        currentDeck = themes.createSampleDeck();
      }
      return {
        themes: themes.SLIDE_THEMES,
        layouts: themes.SLIDE_LAYOUTS,
        protocols: ai.PROTOCOLS,
        presets: ai.AI_PRESETS,
        profiles,
        activeProfileId,
        settings: {
          defaultThemeId: app.settings.get('defaultThemeId') || 'business-navy',
          defaultSlideCount: app.settings.get('defaultSlideCount') || 8,
          defaultTone: app.settings.get('defaultTone') || '专业商务',
          defaultAudience: app.settings.get('defaultAudience') || '管理层与客户',
          defaultLanguage: app.settings.get('defaultLanguage') || '中文',
          streamEnabled: app.settings.get('streamEnabled') !== false
        },
        recentDecks,
        currentDeck
      };
    });

    // 3. AI Profile Management
    app.handle('ai:saveProfiles', async (payload) => {
      const p = payload && typeof payload === 'object' ? payload : {};
      const profiles = Array.isArray(p.profiles) && p.profiles.length ? p.profiles : DEFAULT_SETTINGS.profiles;
      const activeProfileId = p.activeProfileId || (profiles[0] && profiles[0].id);
      app.settings.set('profiles', profiles);
      app.settings.set('activeProfileId', activeProfileId);
      if (p.streamEnabled !== undefined) app.settings.set('streamEnabled', !!p.streamEnabled);
      return { profiles, activeProfileId };
    });

    app.handle('ai:fetchModels', async (payload) => {
      const profile = (payload && payload.profile) || getProfileById(payload && payload.profileId);
      try {
        const models = await ai.fetchModels(profile);
        return { models };
      } catch (err) {
        throw util.userError(`拉取模型列表失败：${err.message}`);
      }
    });

    app.handle('ai:testConnection', async (payload) => {
      const profile = (payload && payload.profile) || getProfileById(payload && payload.profileId);
      try {
        return await ai.testConnection(profile);
      } catch (err) {
        throw util.userError(`连接测试失败：${err.message}`);
      }
    });

    // 4. AI Generation Workflows (Outline Streaming, Speaker Notes, Single-Slide Polish)
    app.handle('ai:cancel', async (payload) => {
      const reqId = String((payload && payload.requestId) || '');
      const ctrl = activeControllers.get(reqId);
      if (ctrl) {
        ctrl.abort();
        activeControllers.delete(reqId);
      }
      return { ok: true };
    });

    app.handle('ai:generateOutline', async (payload) => {
      const p = payload && typeof payload === 'object' ? payload : {};
      const profile = p.profile || getProfileById(p.profileId);
      const reqId = String(p.requestId || `gen_${Date.now().toString(36)}`);
      const themeId = p.themeId || app.settings.get('defaultThemeId') || 'business-navy';
      const stream = p.stream !== undefined ? !!p.stream : (app.settings.get('streamEnabled') !== false);

      const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)/i.test(String(profile.baseUrl || '')) || profile.protocol === 'ollama';
      if (!isLocal && !String(profile.apiKey || '').trim()) {
        throw util.userError('请先点击右上角「AI 模型配置」填写对应 API Key，或切换到本地 Ollama / 使用「离线大纲直转」模式');
      }

      const ctrl = new AbortController();
      activeControllers.set(reqId, ctrl);
      app.ctx.log && app.ctx.log('info', 'ai:generateOutline', ai.sanitizeProfileForLog(profile));

      try {
        const res = await ai.generateOutline(profile, {
          topic: p.topic,
          sourceText: p.sourceText,
          slideCount: p.slideCount,
          tone: p.tone,
          audience: p.audience,
          language: p.language,
          includeNotes: p.includeNotes !== false
        }, {
          stream,
          signal: ctrl.signal,
          onChunk(chunk, meta) {
            app.emit('ai-stream', {
              requestId: reqId,
              chunk,
              length: meta.fullText ? meta.fullText.length : 0,
              protocol: meta.protocol
            });
          }
        });

        const deck = themes.normalizeDeck(res.outline, {
          title: p.topic || 'AI 生成演示文稿',
          themeId
        });
        fs.writeFileSync(deckFilePath(deck.id), JSON.stringify(deck, null, 2), 'utf8');
        return { deck, protocol: res.protocol, recentDecks: loadSavedDecks() };
      } catch (err) {
        if (err && err.code === 'ABORTED') throw err;
        throw util.userError(`AI 生成大纲失败：${err.message}`);
      } finally {
        activeControllers.delete(reqId);
      }
    });

    app.handle('ai:generateNotes', async (payload) => {
      const p = payload && typeof payload === 'object' ? payload : {};
      const profile = p.profile || getProfileById(p.profileId);
      const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)/i.test(String(profile.baseUrl || '')) || profile.protocol === 'ollama';
      if (!isLocal && !String(profile.apiKey || '').trim()) {
        throw util.userError('请先在「AI 模型配置」中填写 API Key 或切换本地 Ollama');
      }
      try {
        return await ai.generateSpeakerNotes(profile, p.slide, p.deckContext || {});
      } catch (err) {
        throw util.userError(`生成演讲备注失败：${err.message}`);
      }
    });

    app.handle('ai:polishSlide', async (payload) => {
      const p = payload && typeof payload === 'object' ? payload : {};
      const profile = p.profile || getProfileById(p.profileId);
      const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)/i.test(String(profile.baseUrl || '')) || profile.protocol === 'ollama';
      if (!isLocal && !String(profile.apiKey || '').trim()) {
        throw util.userError('请先在「AI 模型配置」中填写 API Key 或切换本地 Ollama');
      }
      try {
        const res = await ai.polishSlide(profile, p.slide, p.instruction);
        const normalized = themes.normalizeSlide(
          Object.assign({}, p.slide, res.slide, { id: p.slide.id, image: p.slide.image || null }),
          p.slideIndex || 0,
          p.totalSlides || 1
        );
        return { slide: normalized, protocol: res.protocol };
      } catch (err) {
        throw util.userError(`AI 润色单页失败：${err.message}`);
      }
    });

    // 5. Offline Markdown / Document -> Deck conversion & File Import
    app.handle('deck:fromMarkdown', async (payload) => {
      const p = payload && typeof payload === 'object' ? payload : {};
      const deck = themes.parseMarkdownToDeck(p.sourceText || p.topic || '', {
        title: p.topic || '',
        themeId: p.themeId || 'business-navy',
        author: p.author || 'AI PPT 演示工坊'
      });
      fs.writeFileSync(deckFilePath(deck.id), JSON.stringify(deck, null, 2), 'utf8');
      return { deck, recentDecks: loadSavedDecks() };
    });

    app.handle('deck:importFile', async () => {
      const [file] = await app.pickFiles({
        title: '导入 Markdown / 文本 / Word / PDF 文档',
        multi: false,
        filters: [
          { name: '支持文档 (.md, .txt, .docx, .pdf)', extensions: ['md', 'markdown', 'txt', 'docx', 'pdf'] },
          { name: '所有文件', extensions: ['*'] }
        ]
      });
      if (!file) return { canceled: true };
      try {
        const text = exporters.extractTextFromFile(file);
        return {
          canceled: false,
          fileName: path.basename(file),
          titleGuess: path.basename(file, path.extname(file)),
          text
        };
      } catch (err) {
        throw util.userError(`导入文档失败：${err.message}`);
      }
    });

    app.handle('slide:pickImage', async () => {
      const [file] = await app.pickFiles({
        title: '选择要嵌入幻灯片的图片 (PNG / JPEG)',
        multi: false,
        filters: [
          { name: '图片文件', extensions: ['png', 'jpg', 'jpeg'] }
        ]
      });
      if (!file) return { canceled: true };
      const stat = fs.statSync(file);
      if (stat.size > 10 * 1024 * 1024) {
        throw util.userError('单张图片不能超过 10MB');
      }
      const ext = path.extname(file).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : 'image/jpeg';
      const b64 = fs.readFileSync(file).toString('base64');
      return {
        canceled: false,
        image: {
          name: path.basename(file),
          dataUri: `data:${mime};base64,${b64}`
        }
      };
    });

    // 6. Deck Persistence (Save / Load / Delete / Sample)
    app.handle('deck:save', async (payload) => {
      const deck = themes.normalizeDeck(payload && payload.deck);
      deck.updatedAt = Date.now();
      fs.writeFileSync(deckFilePath(deck.id), JSON.stringify(deck, null, 2), 'utf8');
      return { deck, recentDecks: loadSavedDecks() };
    });

    app.handle('deck:load', async (payload) => {
      const id = String((payload && payload.id) || '');
      const fp = deckFilePath(id);
      if (!fs.existsSync(fp)) throw util.userError('找不到该演示文稿项目');
      const deck = themes.normalizeDeck(JSON.parse(fs.readFileSync(fp, 'utf8')));
      return { deck };
    });

    app.handle('deck:delete', async (payload) => {
      const id = String((payload && payload.id) || '');
      const fp = deckFilePath(id);
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
      return { recentDecks: loadSavedDecks() };
    });

    app.handle('deck:createSample', async (payload) => {
      const p = payload && typeof payload === 'object' ? payload : {};
      const deck = themes.createSampleDeck(p.title || undefined, p.themeId || 'business-navy');
      fs.writeFileSync(deckFilePath(deck.id), JSON.stringify(deck, null, 2), 'utf8');
      return { deck, recentDecks: loadSavedDecks() };
    });

    // 7. Native Export (.pptx / Standalone HTML / Markdown)
    app.handle('export:pptx', async (payload) => {
      const deck = themes.normalizeDeck(payload && payload.deck);
      const safeName = util.sanitizeFilename(deck.title || 'AI演示文稿') || 'AI演示文稿';
      const defaultDir = defaultExportDir();
      fs.mkdirSync(defaultDir, { recursive: true });
      const defaultPath = path.join(defaultDir, `${safeName}.pptx`);

      let savePath = defaultPath;
      if (!(payload && payload.quickSave)) {
        const res = await dialog.showSaveDialog(app.win || undefined, {
          title: '导出原生可编辑 PowerPoint (.pptx)',
          defaultPath,
          filters: [{ name: 'PowerPoint 演示文稿 (*.pptx)', extensions: ['pptx'] }]
        });
        if (!res || res.canceled || !res.filePath) return { canceled: true };
        savePath = res.filePath;
      }

      const info = pptxBuilder.writePptxFile(deck, savePath);
      return { canceled: false, filePath: info.filePath, bytes: info.bytes };
    });

    app.handle('export:html', async (payload) => {
      const deck = themes.normalizeDeck(payload && payload.deck);
      const safeName = util.sanitizeFilename(deck.title || 'AI演示文稿') || 'AI演示文稿';
      const defaultDir = defaultExportDir();
      fs.mkdirSync(defaultDir, { recursive: true });
      const defaultPath = path.join(defaultDir, `${safeName}.html`);

      const res = await dialog.showSaveDialog(app.win || undefined, {
        title: '导出独立可放映 HTML 演示文稿',
        defaultPath,
        filters: [{ name: 'HTML 演示文稿 (*.html)', extensions: ['html'] }]
      });
      if (!res || res.canceled || !res.filePath) return { canceled: true };

      const html = exporters.exportHtmlDeck(deck);
      fs.writeFileSync(res.filePath, html, 'utf8');
      return { canceled: false, filePath: res.filePath, bytes: Buffer.byteLength(html, 'utf8') };
    });

    app.handle('export:markdown', async (payload) => {
      const deck = themes.normalizeDeck(payload && payload.deck);
      const safeName = util.sanitizeFilename(deck.title || 'AI演示文稿') || 'AI演示文稿';
      const defaultDir = defaultExportDir();
      fs.mkdirSync(defaultDir, { recursive: true });
      const defaultPath = path.join(defaultDir, `${safeName}.md`);

      const res = await dialog.showSaveDialog(app.win || undefined, {
        title: '导出 Markdown 演示大纲',
        defaultPath,
        filters: [{ name: 'Markdown 文件 (*.md)', extensions: ['md'] }]
      });
      if (!res || res.canceled || !res.filePath) return { canceled: true };

      const md = exporters.exportMarkdownDeck(deck);
      fs.writeFileSync(res.filePath, md, 'utf8');
      return { canceled: false, filePath: res.filePath, bytes: Buffer.byteLength(md, 'utf8') };
    });

    app.handle('shell:reveal', async (payload) => {
      const fp = String((payload && payload.filePath) || '');
      if (fp && fs.existsSync(fp)) {
        shell.showItemInFolder(fp);
        return { ok: true };
      }
      return { ok: false };
    });
  }
});
