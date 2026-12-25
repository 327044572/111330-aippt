(async () => {
  'use strict';

  const { $, h, clear } = Kit;

  const state = {
    step: 'generate', // 'generate' | 'editor'
    themes: [],
    layouts: [],
    protocols: [],
    presets: [],
    profiles: [],
    activeProfileId: '',
    streamEnabled: true,
    recentDecks: [],
    deck: null,
    activeSlideIndex: 0,
    presentIndex: 0,
    activeRequestId: '',
    saveTimer: null
  };

  function getTheme(id) {
    return state.themes.find((t) => t.id === id) || state.themes[0];
  }

  function getActiveProfile() {
    return state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0] || {
      id: 'default', name: 'DeepSeek', protocol: 'openai-chat', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', apiKey: '', temperature: 0.65, maxTokens: 4096
    };
  }

  function currentSlide() {
    if (!state.deck || !Array.isArray(state.deck.slides) || !state.deck.slides.length) return null;
    if (state.activeSlideIndex >= state.deck.slides.length) state.activeSlideIndex = state.deck.slides.length - 1;
    if (state.activeSlideIndex < 0) state.activeSlideIndex = 0;
    return state.deck.slides[state.activeSlideIndex];
  }

  function scheduleSaveDeck() {
    if (!state.deck) return;
    if (state.saveTimer) clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(async () => {
      try {
        const r = await Kit.invoke('deck:save', { deck: state.deck });
        if (r && r.recentDecks) {
          state.recentDecks = r.recentDecks;
          renderRecentDecks();
        }
      } catch (_) { /* silent background save */ }
    }, 700);
  }

  // ---------------- Step Switch ----------------

  function setStep(step) {
    state.step = step;
    $('#tabGenerate').classList.toggle('active', step === 'generate');
    $('#tabEditor').classList.toggle('active', step === 'editor');
    $('#viewGenerate').classList.toggle('hidden', step !== 'generate');
    $('#viewEditor').classList.toggle('hidden', step !== 'editor');
    if (step === 'editor') renderEditorAll();
  }

  // ---------------- Account Interop ----------------

  async function refreshMember() {
    const badge = $('#memberBadge');
    try {
      const s = await Kit.invoke('me');
      if (!s || !s.loggedIn) {
        badge.textContent = '客户端未登录';
        badge.title = '请在客户端主窗口登录以同步会员状态';
        return;
      }
      const plan = s.membership && s.membership.active ? (s.membership.planName || '会员') : '普通用户';
      badge.textContent = `${(s.user && s.user.displayName) || '已登录'} · ${plan}${s.offline ? ' (离线)' : ''}`;
    } catch (_) {
      badge.textContent = '本地模式';
    }
  }

  function refreshActiveModelBadge() {
    const prof = getActiveProfile();
    $('#activeModelLabel').textContent = `${prof.name} · ${prof.model}`;
  }

  // ---------------- Theme Selectors ----------------

  function renderGenerateThemes() {
    const grid = $('#genThemeGrid');
    clear(grid);
    const curId = (state.deck && state.deck.themeId) || 'business-navy';
    const curTheme = getTheme(curId);
    $('#selectedThemeLabel').textContent = curTheme ? curTheme.name : curId;

    state.themes.forEach((t) => {
      const btn = h('button', {
        class: `theme-card-btn ${t.id === curId ? 'active' : ''}`,
        onClick: () => {
          if (state.deck) {
            state.deck.themeId = t.id;
            scheduleSaveDeck();
          }
          renderGenerateThemes();
          if (state.step === 'editor') renderEditorAll();
        }
      },
      h('span', { class: 'theme-swatch' },
        h('i', { style: { background: `#${t.coverBg}` } }),
        h('i', { style: { background: `#${t.primary}` } }),
        h('i', { style: { background: `#${t.accent}` } })
      ),
      h('span', { class: 'theme-card-name', text: t.name }));
      grid.append(btn);
    });
  }

  function renderEditorThemeStrip() {
    const strip = $('#editorThemeStrip');
    clear(strip);
    const curId = state.deck ? state.deck.themeId : 'business-navy';
    state.themes.forEach((t) => {
      const btn = h('button', {
        class: `theme-dot-btn ${t.id === curId ? 'active' : ''}`,
        title: `${t.name} (${t.category})`,
        onClick: () => {
          state.deck.themeId = t.id;
          scheduleSaveDeck();
          renderEditorAll();
          renderGenerateThemes();
        }
      },
      h('span', { class: 'theme-dot-chip', style: { background: `linear-gradient(135deg,#${t.primary},#${t.accent})` } }),
      t.name);
      strip.append(btn);
    });
  }

  function renderRecentDecks() {
    const list = $('#recentDecksList');
    clear(list);
    $('#recentCount').textContent = `${state.recentDecks.length} 个`;
    if (!state.recentDecks.length) {
      list.append(h('div', { class: 'muted-small', text: '暂无保存记录，生成或编辑后将自动保存。' }));
      return;
    }
    state.recentDecks.forEach((item) => {
      const row = h('div', { class: 'recent-item' },
        h('div', {
          class: 'recent-item-info',
          onClick: async () => {
            try {
              const r = await Kit.invoke('deck:load', { id: item.id });
              loadDeckIntoEditor(r.deck);
            } catch (e) { Kit.handleError(e); }
          }
        },
        h('div', { class: 'recent-item-title', text: item.title }),
        h('div', { class: 'recent-item-sub', text: `${item.slideCount} 页 · ${Kit.formatTime(item.updatedAt)}` })),
        h('button', {
          class: 'btn btn-xs btn-danger-ghost',
          text: '删',
          onClick: async (e) => {
            e.stopPropagation();
            if (!(await Kit.confirm(`确定删除项目「${item.title}」吗？`))) return;
            const r = await Kit.invoke('deck:delete', { id: item.id });
            state.recentDecks = r.recentDecks || [];
            renderRecentDecks();
          }
        })
      );
      list.append(row);
    });
  }

  // ---------------- Editable Slide Canvas Renderer ----------------

  function editableText(tag, text, cls, styleObj, onCommit) {
    const el = h(tag, { class: `${cls} editable`, style: styleObj, contenteditable: 'true', spellcheck: 'false' }, text || '');
    el.addEventListener('blur', () => {
      const next = el.textContent.trim();
      onCommit(next);
      renderThumbnails();
      scheduleSaveDeck();
    });
    return el;
  }

  function renderSlideInto(container, slide, theme, slideIndex, totalSlides, deck, readOnly = false) {
    clear(container);
    const layout = slide.layout || 'cards';
    const isHero = layout === 'cover' || layout === 'closing';
    container.style.background = isHero ? `#${theme.coverBg}` : `#${theme.bg}`;
    container.style.color = isHero ? `#${theme.coverText}` : `#${theme.text}`;
    container.style.fontFamily = `"${theme.bodyFont || 'Microsoft YaHei'}", "PingFang SC", sans-serif`;

    const mk = (tag, text, cls, styleObj, onCommit) => {
      if (readOnly) return h(tag, { class: cls, style: styleObj }, text || '');
      return editableText(tag, text, cls, styleObj, onCommit);
    };

    const accentFg = theme.dark ? '#0B1120' : '#FFFFFF';

    if (layout === 'cover') {
      const left = h('div', { class: 'sc-cover-main' },
        mk('span', slide.tag || 'PRESENTATION', 'sc-pill', { background: `#${theme.primary}`, color: '#fff' }, (v) => { slide.tag = v; }),
        mk('div', slide.title, 'sc-cover-title', { fontFamily: theme.titleFont }, (v) => { slide.title = v; }),
        mk('div', slide.subtitle || deck.subtitle || '点击编辑副标题', 'sc-cover-sub', {}, (v) => { slide.subtitle = v; }),
        h('div', { class: 'sc-cover-meta', text: `${deck.author}   |   ${deck.date}` })
      );
      const wrap = h('div', { class: 'sc-cover' },
        h('div', { class: 'sc-cover-panel', style: { background: `#${theme.primary}` } }),
        h('div', { class: 'sc-cover-vbar', style: { background: `#${theme.accent}` } }),
        left
      );
      if (slide.image && slide.image.dataUri) {
        wrap.append(h('div', { class: 'sc-cover-img' }, h('img', { src: slide.image.dataUri, alt: 'cover' })));
      }
      container.append(wrap);
      return;
    }

    if (layout === 'closing') {
      container.append(
        h('div', { class: 'sc-top-bar', style: { background: `#${theme.accent}` } }),
        h('div', { class: 'sc-closing' },
          mk('span', slide.tag || 'THANK YOU', 'sc-pill', { background: `#${theme.primary}`, color: '#fff', alignSelf: 'center' }, (v) => { slide.tag = v; }),
          mk('div', slide.title || '感谢聆听 · 欢迎交流', 'sc-closing-title', { fontFamily: theme.titleFont }, (v) => { slide.title = v; }),
          mk('div', slide.subtitle || `${deck.title} · ${deck.author}`, 'sc-closing-sub', {}, (v) => { slide.subtitle = v; })
        )
      );
      return;
    }

    // Standard inner slide
    const header = h('div', { class: 'sc-header', style: { borderBottomColor: `#${theme.border}` } },
      mk('span', slide.tag || String(slideIndex + 1).padStart(2, '0'), 'sc-tag', {
        background: `#${theme.surfaceAlt}`, color: `#${theme.primary}`, borderColor: `#${theme.border}`
      }, (v) => { slide.tag = v; }),
      mk('div', slide.title, 'sc-title', { fontFamily: theme.titleFont }, (v) => { slide.title = v; }),
      mk('div', slide.subtitle || (readOnly ? '' : '点击输入本页副标题或核心结论'), 'sc-sub', { color: `#${theme.muted}` }, (v) => { slide.subtitle = v; })
    );

    const body = h('div', { class: 'sc-body' });

    if (layout === 'toc') {
      if (!Array.isArray(slide.bullets) || !slide.bullets.length) slide.bullets = ['核心背景', '解决方案', '实施路径', '收益展望'];
      const grid = h('div', { class: 'sc-toc-grid' });
      slide.bullets.slice(0, 6).forEach((item, i) => {
        grid.append(h('div', { class: 'sc-toc-item', style: { background: `#${theme.surface}`, borderColor: `#${theme.border}` } },
          h('span', { class: 'sc-toc-num', style: { background: `#${i % 2 === 0 ? theme.primary : theme.accent}`, color: accentFg }, text: String(i + 1).padStart(2, '0') }),
          mk('div', item, 'sc-toc-txt', {}, (v) => { slide.bullets[i] = v; })
        ));
      });
      body.append(grid);
    } else if (layout === 'compare') {
      const cmp = slide.compare || (slide.compare = { leftTitle: '现状 / 方案 A', leftItems: ['要点 1'], rightTitle: '升级 / 方案 B', rightItems: ['要点 1'] });
      const buildCol = (titleKey, itemsKey, headBg) => {
        const list = h('div', { class: 'sc-cmp-list' });
        (cmp[itemsKey] || []).forEach((it, i) => {
          list.append(mk('div', it, '', {}, (v) => { cmp[itemsKey][i] = v; }));
        });
        return h('div', { class: 'sc-cmp-col', style: { background: `#${theme.surface}`, borderColor: `#${theme.border}` } },
          mk('div', cmp[titleKey], 'sc-cmp-head', { background: `#${headBg}`, color: accentFg }, (v) => { cmp[titleKey] = v; }),
          list
        );
      };
      body.append(h('div', { class: 'sc-compare' },
        buildCol('leftTitle', 'leftItems', theme.muted),
        h('div', { class: 'sc-vs', style: { background: `#${theme.accent}`, color: accentFg }, text: 'VS' }),
        buildCol('rightTitle', 'rightItems', theme.primary)
      ));
    } else if (layout === 'kpi') {
      if (!Array.isArray(slide.kpis) || !slide.kpis.length) slide.kpis = [{ value: '98%', label: '达成率', delta: '+12%' }];
      const grid = h('div', { class: 'sc-kpi-grid' });
      slide.kpis.slice(0, 4).forEach((k, i) => {
        const col = i % 2 === 0 ? theme.primary : theme.accent;
        grid.append(h('div', { class: 'sc-kpi-card', style: { background: `#${theme.surface}`, borderColor: `#${theme.border}` } },
          h('div', { class: 'sc-kpi-bar', style: { background: `#${col}` } }),
          mk('div', k.value, 'sc-kpi-val', { color: `#${col}` }, (v) => { k.value = v; }),
          mk('div', k.label, 'sc-kpi-lbl', {}, (v) => { k.label = v; }),
          mk('div', k.delta || '', 'sc-kpi-delta', { background: `#${theme.surfaceAlt}`, color: `#${theme.primary}` }, (v) => { k.delta = v; })
        ));
      });
      body.append(grid);
      const takeaways = (slide.bullets && slide.bullets.length) ? slide.bullets : ['点击编辑关键业务洞察结论'];
      slide.bullets = takeaways;
      const bar = h('div', { class: 'sc-insight-bar', style: { background: `#${theme.surfaceAlt}`, borderColor: `#${theme.border}` } });
      takeaways.slice(0, 2).forEach((b, i) => {
        bar.append(mk('div', b, '', {}, (v) => { slide.bullets[i] = v; }));
      });
      body.append(bar);
    } else if (layout === 'timeline') {
      if (!Array.isArray(slide.timeline) || !slide.timeline.length) {
        slide.timeline = [{ time: 'STEP 01', title: '阶段一', desc: '里程碑说明' }];
      }
      const grid = h('div', { class: 'sc-tl-grid' });
      slide.timeline.slice(0, 5).forEach((st, i) => {
        const col = i % 2 === 0 ? theme.primary : theme.accent;
        grid.append(h('div', { class: 'sc-tl-step' },
          mk('div', st.time, 'sc-tl-time', { background: `#${theme.surfaceAlt}`, color: `#${col}`, borderColor: `#${col}` }, (v) => { st.time = v; }),
          h('div', { class: 'sc-tl-node', style: { background: `#${col}`, color: accentFg }, text: String(i + 1) }),
          h('div', { class: 'sc-tl-card', style: { background: `#${theme.surface}`, borderColor: `#${theme.border}` } },
            mk('div', st.title, 'sc-tl-card-t', {}, (v) => { st.title = v; }),
            mk('div', st.desc, 'sc-tl-card-d', { color: `#${theme.muted}` }, (v) => { st.desc = v; })
          )
        ));
      });
      body.append(h('div', { class: 'sc-tl-wrap' },
        h('div', { class: 'sc-tl-axis', style: { background: `#${theme.primary}` } }),
        grid
      ));
    } else if (layout === 'table') {
      const tbl = slide.table || (slide.table = { headers: ['维度', '方案 A', '方案 B'], rows: [['效率', '中', '高']] });
      const tableEl = h('table', { class: 'sc-table' },
        h('thead', null, h('tr', { style: { background: `#${theme.primary}`, color: accentFg } },
          tbl.headers.map((hd, ci) => h('th', null, mk('div', hd, '', {}, (v) => { tbl.headers[ci] = v; })))
        )),
        h('tbody', null, tbl.rows.map((row, ri) => h('tr', { style: { background: `#${ri % 2 === 0 ? theme.surface : theme.surfaceAlt}` } },
          row.map((cell, ci) => h('td', null, mk('div', cell, '', {}, (v) => { tbl.rows[ri][ci] = v; })))
        )))
      );
      const wrap = h('div', { class: 'sc-table-wrap' }, tableEl);
      if (slide.image && slide.image.dataUri) {
        wrap.append(h('div', { class: 'sc-side-img' }, h('img', { src: slide.image.dataUri, alt: 'slide' })));
      }
      body.append(wrap);
    } else {
      // 'cards'
      if (!Array.isArray(slide.cards) || !slide.cards.length) {
        slide.cards = [{ badge: '01', title: '核心要点', body: '点击编辑说明' }];
      }
      const hasImg = !!(slide.image && slide.image.dataUri);
      const grid = h('div', { class: 'sc-cards-grid' });
      slide.cards.slice(0, hasImg ? 3 : 4).forEach((c, i) => {
        const col = i % 2 === 0 ? theme.primary : theme.accent;
        grid.append(h('div', { class: 'sc-card', style: { background: `#${theme.surface}`, borderColor: `#${theme.border}` } },
          mk('span', c.badge || String(i + 1).padStart(2, '0'), 'sc-card-badge', { background: `#${col}`, color: accentFg }, (v) => { c.badge = v; }),
          mk('div', c.title, 'sc-card-title', {}, (v) => { c.title = v; }),
          mk('div', c.body, 'sc-card-body', { color: `#${theme.muted}` }, (v) => { c.body = v; })
        ));
      });
      const wrap = h('div', { class: `sc-cards-wrap ${hasImg ? 'has-img' : ''}` }, grid);
      if (hasImg) {
        wrap.append(h('div', { class: 'sc-side-img' }, h('img', { src: slide.image.dataUri, alt: 'slide' })));
      }
      body.append(wrap);

      if (!hasImg && slide.bullets && slide.bullets.length) {
        const bar = h('div', { class: 'sc-insight-bar', style: { background: `#${theme.surfaceAlt}`, borderColor: `#${theme.border}` } });
        slide.bullets.slice(0, 2).forEach((b, i) => {
          bar.append(mk('div', b, '', {}, (v) => { slide.bullets[i] = v; }));
        });
        body.append(bar);
      }
    }

    container.append(
      h('div', { class: 'sc-top-bar', style: { background: `#${theme.primary}` } }),
      h('div', { class: 'sc-inner' }, header, body),
      h('div', { class: 'sc-footer', style: { color: `#${theme.muted}` } },
        h('span', { text: `${deck.title} · ${deck.author}` }),
        h('span', { style: { color: `#${theme.primary}`, fontWeight: '700' }, text: `${String(slideIndex + 1).padStart(2, '0')} / ${String(totalSlides).padStart(2, '0')}` })
      )
    );
  }

  // ---------------- Editor Panels Renderers ----------------

  function renderThumbnails() {
    const list = $('#thumbList');
    clear(list);
    if (!state.deck) return;
    const theme = getTheme(state.deck.themeId);
    $('#slideCountBadge').textContent = String(state.deck.slides.length);

    state.deck.slides.forEach((s, idx) => {
      const isHero = s.layout === 'cover' || s.layout === 'closing';
      const layoutInfo = state.layouts.find((l) => l.id === s.layout);
      const item = h('div', {
        class: `thumb-item ${idx === state.activeSlideIndex ? 'active' : ''}`,
        onClick: () => {
          state.activeSlideIndex = idx;
          renderEditorAll();
        }
      },
      h('div', {
        class: 'thumb-preview',
        style: {
          background: isHero ? `#${theme.coverBg}` : `#${theme.bg}`,
          color: isHero ? `#${theme.coverText}` : `#${theme.text}`
        }
      },
      h('div', { class: 'thumb-bar', style: { background: `#${theme.primary}` } }),
      h('div', { class: 'thumb-title-txt', text: s.title || `第 ${idx + 1} 页` }),
      h('div', { class: 'thumb-meta-row' },
        h('span', { text: `#${idx + 1}` }),
        h('span', { text: layoutInfo ? layoutInfo.name : s.layout })
      )));
      list.append(item);
    });
  }

  function renderInspector() {
    const slide = currentSlide();
    if (!slide) return;

    // Layout picker
    const lg = $('#layoutGrid');
    clear(lg);
    state.layouts.forEach((l) => {
      lg.append(h('button', {
        class: `layout-btn ${slide.layout === l.id ? 'active' : ''}`,
        title: l.desc,
        text: l.name,
        onClick: () => {
          slide.layout = l.id;
          scheduleSaveDeck();
          renderEditorAll();
        }
      }));
    });

    // Dynamic structure controls for current layout
    const sc = $('#structureControls');
    clear(sc);
    const addBtn = (label, fn) => sc.append(h('button', {
      class: 'btn btn-xs btn-subtle',
      text: label,
      onClick: () => { fn(); scheduleSaveDeck(); renderEditorAll(); }
    }));

    if (slide.layout === 'cards') {
      addBtn('+ 添加卡片', () => {
        if (!Array.isArray(slide.cards)) slide.cards = [];
        if (slide.cards.length >= 4) return Kit.toast('最多 4 张卡片', 'warn');
        const n = slide.cards.length + 1;
        slide.cards.push({ badge: String(n).padStart(2, '0'), title: `新要点 ${n}`, body: '点击画布编辑详细内容' });
      });
      addBtn('- 移除末卡', () => {
        if (slide.cards && slide.cards.length > 1) slide.cards.pop();
      });
      addBtn('+ 底部洞察条', () => {
        if (!Array.isArray(slide.bullets)) slide.bullets = [];
        slide.bullets.push('新增底部核心洞察要点');
      });
    } else if (slide.layout === 'toc') {
      addBtn('+ 添加目录项', () => {
        if (!Array.isArray(slide.bullets)) slide.bullets = [];
        if (slide.bullets.length >= 6) return Kit.toast('目录最多 6 项', 'warn');
        slide.bullets.push(`新章节 ${slide.bullets.length + 1}`);
      });
      addBtn('- 移除末项', () => { if (slide.bullets && slide.bullets.length > 1) slide.bullets.pop(); });
    } else if (slide.layout === 'compare') {
      addBtn('+ 左栏条目', () => { slide.compare.leftItems.push('新增左栏对比点'); });
      addBtn('+ 右栏条目', () => { slide.compare.rightItems.push('新增右栏对比点'); });
    } else if (slide.layout === 'kpi') {
      addBtn('+ 添加指标卡', () => {
        if (!Array.isArray(slide.kpis)) slide.kpis = [];
        if (slide.kpis.length >= 4) return Kit.toast('最多 4 个 KPI 卡片', 'warn');
        slide.kpis.push({ value: '99%', label: '新核心指标', delta: '+10% 增长' });
      });
      addBtn('- 移除末项', () => { if (slide.kpis && slide.kpis.length > 1) slide.kpis.pop(); });
    } else if (slide.layout === 'timeline') {
      addBtn('+ 添加节点', () => {
        if (!Array.isArray(slide.timeline)) slide.timeline = [];
        if (slide.timeline.length >= 5) return Kit.toast('时间轴最多 5 节点', 'warn');
        const n = slide.timeline.length + 1;
        slide.timeline.push({ time: `STEP 0${n}`, title: `阶段 ${n}`, desc: '点击编辑交付说明' });
      });
      addBtn('- 移除节点', () => { if (slide.timeline && slide.timeline.length > 1) slide.timeline.pop(); });
    } else if (slide.layout === 'table') {
      addBtn('+ 添加行', () => {
        slide.table.rows.push(slide.table.headers.map((_, i) => (i === 0 ? '新维度' : '数据')));
      });
      addBtn('+ 添加列', () => {
        if (slide.table.headers.length >= 6) return Kit.toast('最多 6 列', 'warn');
        slide.table.headers.push(`列 ${slide.table.headers.length + 1}`);
        slide.table.rows.forEach((r) => r.push('—'));
      });
      addBtn('- 删除末行', () => { if (slide.table.rows.length > 1) slide.table.rows.pop(); });
    } else {
      sc.append(h('span', { class: 'muted-small', text: '直接点击画布上的标题和副标题编辑' }));
    }

    // Image inspector
    const hasImg = !!(slide.image && slide.image.dataUri);
    $('#btnRemoveImage').classList.toggle('hidden', !hasImg);
    $('#imgPreviewBox').classList.toggle('hidden', !hasImg);
    if (hasImg) {
      $('#imgPreviewEl').src = slide.image.dataUri;
      $('#imgNameLabel').textContent = slide.image.name || '已嵌入图片';
    }

    // Speaker notes & Deck meta
    $('#notesInput').value = slide.notes || '';
    $('#deckTitleInput').value = state.deck.title || '';
    $('#deckAuthorInput').value = state.deck.author || '';
    $('#deckDateInput').value = state.deck.date || '';
  }

  function renderEditorAll() {
    if (!state.deck) return;
    renderThumbnails();
    renderEditorThemeStrip();
    const slide = currentSlide();
    if (slide) {
      renderSlideInto(
        $('#liveSlideCanvas'),
        slide,
        getTheme(state.deck.themeId),
        state.activeSlideIndex,
        state.deck.slides.length,
        state.deck,
        false
      );
    }
    renderInspector();
  }

  function loadDeckIntoEditor(deck) {
    state.deck = deck;
    state.activeSlideIndex = 0;
    $('#deckTitleInput').value = deck.title || '';
    $('#slideCountBadge').textContent = String(deck.slides.length);
    renderGenerateThemes();
    setStep('editor');
  }

  // ---------------- AI Config Modal ----------------

  let modalDraftProfile = null;

  function openAiModal() {
    const active = getActiveProfile();
    modalDraftProfile = JSON.parse(JSON.stringify(active));
    renderAiModal();
    $('#aiTestResult').classList.add('hidden');
    $('#aiModalMask').classList.remove('hidden');
  }

  function renderAiModal() {
    const pList = $('#presetList');
    clear(pList);
    state.presets.forEach((pr) => {
      pList.append(h('button', {
        class: `preset-btn ${modalDraftProfile.presetId === pr.id ? 'active' : ''}`,
        onClick: () => {
          const existing = state.profiles.find((x) => x.presetId === pr.id);
          if (existing) {
            modalDraftProfile = JSON.parse(JSON.stringify(existing));
          } else {
            modalDraftProfile = {
              id: `prof_${pr.id}_${Date.now().toString(36)}`,
              presetId: pr.id,
              name: pr.name,
              protocol: pr.protocol,
              baseUrl: pr.baseUrl,
              apiKey: '',
              model: pr.model,
              temperature: 0.65,
              maxTokens: 4096,
              extraHeaders: pr.extraHeaders || {}
            };
          }
          renderAiModal();
        }
      },
      pr.name,
      h('span', { class: 'preset-proto', text: `${pr.protocol} · ${pr.model}` })));
    });

    const protoSel = $('#profProtocol');
    clear(protoSel);
    state.protocols.forEach((p) => {
      protoSel.append(h('option', { value: p.id, text: p.label }));
    });

    $('#profName').value = modalDraftProfile.name || '';
    protoSel.value = modalDraftProfile.protocol || 'openai-chat';
    $('#profBaseUrl').value = modalDraftProfile.baseUrl || '';
    $('#profApiKey').value = modalDraftProfile.apiKey || '';
    $('#profModel').value = modalDraftProfile.model || '';
    $('#profTemp').value = modalDraftProfile.temperature !== undefined ? modalDraftProfile.temperature : 0.65;
    $('#profMaxTokens').value = modalDraftProfile.maxTokens || 4096;
    $('#profStream').checked = state.streamEnabled !== false;

    const dl = $('#modelHintsDatalist');
    clear(dl);
    const matchedPreset = state.presets.find((x) => x.id === modalDraftProfile.presetId);
    const hints = (matchedPreset && matchedPreset.modelsHint) || [];
    hints.forEach((m) => dl.append(h('option', { value: m })));
  }

  function readDraftFromForm() {
    modalDraftProfile.name = $('#profName').value.trim() || '自定义模型';
    modalDraftProfile.protocol = $('#profProtocol').value;
    modalDraftProfile.baseUrl = $('#profBaseUrl').value.trim();
    modalDraftProfile.apiKey = $('#profApiKey').value.trim();
    modalDraftProfile.model = $('#profModel').value.trim();
    modalDraftProfile.temperature = Number($('#profTemp').value) || 0.65;
    modalDraftProfile.maxTokens = Number($('#profMaxTokens').value) || 4096;
    return modalDraftProfile;
  }

  // ---------------- Fullscreen Presentation Preview ----------------

  function renderPresentSlide() {
    if (!state.deck || !state.deck.slides.length) return;
    state.presentIndex = Math.max(0, Math.min(state.deck.slides.length - 1, state.presentIndex));
    const slide = state.deck.slides[state.presentIndex];
    renderSlideInto(
      $('#presentCanvas'),
      slide,
      getTheme(state.deck.themeId),
      state.presentIndex,
      state.deck.slides.length,
      state.deck,
      true
    );
    $('#presCounter').textContent = `${state.presentIndex + 1} / ${state.deck.slides.length}`;
    $('#presentNotes').textContent = slide.notes || '（本页暂无演讲备注）';
  }

  function openPresentation() {
    if (!state.deck || !state.deck.slides.length) return Kit.toast('请先生成或打开一份演示文稿', 'warn');
    state.presentIndex = state.activeSlideIndex;
    $('#presentOverlay').classList.remove('hidden');
    renderPresentSlide();
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  }

  function closePresentation() {
    $('#presentOverlay').classList.add('hidden');
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
  }

  // ---------------- Event Wiring ----------------

  function bindEvents() {
    $('#tabGenerate').addEventListener('click', () => setStep('generate'));
    $('#tabEditor').addEventListener('click', () => setStep('editor'));

    $('#deckTitleInput').addEventListener('input', (e) => {
      if (!state.deck) return;
      state.deck.title = e.target.value;
      scheduleSaveDeck();
    });
    $('#deckAuthorInput').addEventListener('input', (e) => {
      if (!state.deck) return;
      state.deck.author = e.target.value;
      renderEditorAll();
      scheduleSaveDeck();
    });
    $('#deckDateInput').addEventListener('input', (e) => {
      if (!state.deck) return;
      state.deck.date = e.target.value;
      renderEditorAll();
      scheduleSaveDeck();
    });
    $('#notesInput').addEventListener('input', (e) => {
      const s = currentSlide();
      if (!s) return;
      s.notes = e.target.value;
      scheduleSaveDeck();
    });

    // Step 1: Import & Demo MD
    $('#btnImportFile').addEventListener('click', async () => {
      try {
        const res = await Kit.invoke('deck:importFile');
        if (res.canceled) return;
        $('#sourceInput').value = res.text || '';
        if (!$('#topicInput').value.trim() && res.titleGuess) {
          $('#topicInput').value = res.titleGuess;
        }
        Kit.toast(`已导入 ${res.fileName}（${(res.text || '').length} 字）`, 'ok');
      } catch (e) { Kit.handleError(e); }
    });

    $('#btnFillMdDemo').addEventListener('click', () => {
      $('#topicInput').value = 'Q4 智能客服升级与降本增效复盘';
      $('#sourceInput').value = [
        '# Q4 智能客服升级与降本增效复盘',
        '以大模型知识库与工单自动化驱动客户体验跃迁',
        '',
        '## 核心成果数据',
        '- 94.2% 一次解决率提升',
        '- 62% 人工工单坐席成本下降',
        '- 1.8秒 平均首次响应时长',
        '- 4.9分 客户满意度评分',
        '',
        '## 升级前后核心对比',
        '- 传统关键词机器人理解率低，频繁转人工',
        '- 知识库更新滞后，运营维护成本高',
        '- 多轮上下文推理，复杂售后问题自动闭环',
        '- 文档上传即生效，秒级同步全渠道话术',
        '',
        '## 四阶段实施里程碑',
        '- Q1：梳理 1200 篇核心 FAQ 与售后 SOP',
        '- Q2：接入多协议大模型与私有知识库检索',
        '- Q3：打通订单/物流系统实现自动查单退换',
        '- Q4：全渠道上线并持续监控满意度指标',
        '',
        '## 渠道效率对比矩阵',
        '| 渠道 | 升级前响应 | 升级后响应 | 自动解决率 |',
        '| --- | --- | --- | --- |',
        '| 网页在线客服 | 45秒 | 1.5秒 | 89% |',
        '| 微信小程序 | 60秒 | 1.8秒 | 92% |',
        '| 售后工单中心 | 4小时 | 8分钟 | 84% |'
      ].join('\n');
      Kit.toast('已填入示例 Markdown，可直接点「免 Key 离线直转」或「AI 流式生成」', 'ok');
    });

    // Step 1: AI Streaming Generate
    $('#btnAiGenerate').addEventListener('click', async () => {
      const topic = $('#topicInput').value.trim();
      const sourceText = $('#sourceInput').value.trim();
      if (!topic && !sourceText) return Kit.toast('请先输入 PPT 主题或粘贴大纲文本', 'warn');

      const reqId = `gen_${Date.now().toString(36)}`;
      state.activeRequestId = reqId;
      $('#btnAiGenerate').disabled = true;
      $('#btnCancelGen').classList.remove('hidden');
      $('#streamBox').classList.remove('hidden');
      $('#streamPreview').textContent = '';
      $('#streamCounter').textContent = '0 字符';
      $('#streamStatusText').textContent = `正在使用 ${getActiveProfile().name} (${getActiveProfile().model}) 流式生成演示大纲…`;

      try {
        const res = await Kit.invoke('ai:generateOutline', {
          requestId: reqId,
          profileId: state.activeProfileId,
          topic,
          sourceText,
          slideCount: Number($('#slideCountSelect').value) || 8,
          tone: $('#toneSelect').value,
          audience: $('#audienceSelect').value,
          language: $('#langSelect').value,
          themeId: (state.deck && state.deck.themeId) || 'business-navy',
          stream: state.streamEnabled
        });
        state.recentDecks = res.recentDecks || state.recentDecks;
        renderRecentDecks();
        Kit.toast(`已成功生成 ${res.deck.slides.length} 页可编辑 PPT！`, 'ok');
        loadDeckIntoEditor(res.deck);
      } catch (err) {
        Kit.handleError(err);
      } finally {
        state.activeRequestId = '';
        $('#btnAiGenerate').disabled = false;
        $('#btnCancelGen').classList.add('hidden');
      }
    });

    $('#btnCancelGen').addEventListener('click', async () => {
      if (state.activeRequestId) {
        await Kit.invoke('ai:cancel', { requestId: state.activeRequestId }).catch(() => {});
      }
    });

    Kit.on('ai-stream', (ev) => {
      if (!ev || ev.requestId !== state.activeRequestId) return;
      const pre = $('#streamPreview');
      pre.textContent += ev.chunk || '';
      pre.scrollTop = pre.scrollHeight;
      $('#streamCounter').textContent = `${ev.length || pre.textContent.length} 字符`;
    });

    // Step 1: Offline Markdown -> Deck
    $('#btnOfflineConvert').addEventListener('click', () => Kit.busy($('#btnOfflineConvert'), async () => {
      const topic = $('#topicInput').value.trim();
      const sourceText = $('#sourceInput').value.trim();
      if (!topic && !sourceText) return Kit.toast('请先输入主题或粘贴 Markdown 大纲', 'warn');
      const res = await Kit.invoke('deck:fromMarkdown', {
        topic,
        sourceText,
        themeId: (state.deck && state.deck.themeId) || 'business-navy'
      });
      state.recentDecks = res.recentDecks || state.recentDecks;
      renderRecentDecks();
      Kit.toast(`免 Key 离线转换完成：共 ${res.deck.slides.length} 页`, 'ok');
      loadDeckIntoEditor(res.deck);
    }));

    $('#btnLoadSample').addEventListener('click', () => Kit.busy($('#btnLoadSample'), async () => {
      const res = await Kit.invoke('deck:createSample', {
        title: $('#topicInput').value.trim() || undefined,
        themeId: (state.deck && state.deck.themeId) || 'business-navy'
      });
      state.recentDecks = res.recentDecks || state.recentDecks;
      renderRecentDecks();
      loadDeckIntoEditor(res.deck);
    }));

    // Step 2: Slide CRUD & Reorder
    $('#btnAddSlide').addEventListener('click', () => {
      if (!state.deck) return;
      const idx = state.activeSlideIndex + 1;
      state.deck.slides.splice(idx, 0, {
        id: `slide_${Date.now().toString(36)}`,
        layout: 'cards',
        tag: `${String(idx + 1).padStart(2, '0')} / NEW`,
        title: '新增幻灯片标题',
        subtitle: '点击画布即可直接修改内容，右侧可切换 8 种版式',
        cards: [
          { badge: '01', title: '核心观点一', body: '简明扼要阐述第一个关键结论。' },
          { badge: '02', title: '核心观点二', body: '用事实或案例支撑核心论点。' },
          { badge: '03', title: '核心观点三', body: '给出明确的下一步行动建议。' }
        ],
        bullets: ['可点击右侧 AI 润色自动扩展内容'],
        compare: { leftTitle: '方案 A', leftItems: ['优势点 1', '优势点 2'], rightTitle: '方案 B', rightItems: ['优势点 1', '优势点 2'] },
        kpis: [{ value: '95%', label: '达成率', delta: '+15%' }, { value: '3.2x', label: '效率提升', delta: '自动化' }, { value: '40%', label: '成本节约', delta: '持续优化' }],
        timeline: [{ time: 'Q1', title: '规划', desc: '确定目标' }, { time: 'Q2', title: '试点', desc: '小步验证' }, { time: 'Q3', title: '推广', desc: '全面落地' }],
        table: { headers: ['维度', '现状', '目标'], rows: [['效率', '低', '高'], ['成本', '高', '低']] },
        notes: ''
      });
      state.activeSlideIndex = idx;
      scheduleSaveDeck();
      renderEditorAll();
    });

    $('#btnSlideUp').addEventListener('click', () => {
      if (!state.deck || state.activeSlideIndex <= 0) return;
      const arr = state.deck.slides;
      const i = state.activeSlideIndex;
      [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
      state.activeSlideIndex = i - 1;
      scheduleSaveDeck();
      renderEditorAll();
    });

    $('#btnSlideDown').addEventListener('click', () => {
      if (!state.deck || state.activeSlideIndex >= state.deck.slides.length - 1) return;
      const arr = state.deck.slides;
      const i = state.activeSlideIndex;
      [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]];
      state.activeSlideIndex = i + 1;
      scheduleSaveDeck();
      renderEditorAll();
    });

    $('#btnSlideDup').addEventListener('click', () => {
      const s = currentSlide();
      if (!s) return;
      const copy = JSON.parse(JSON.stringify(s));
      copy.id = `slide_${Date.now().toString(36)}`;
      copy.title = `${copy.title} (副本)`;
      state.deck.slides.splice(state.activeSlideIndex + 1, 0, copy);
      state.activeSlideIndex += 1;
      scheduleSaveDeck();
      renderEditorAll();
    });

    $('#btnSlideDel').addEventListener('click', () => {
      if (!state.deck || state.deck.slides.length <= 1) return Kit.toast('演示文稿至少保留 1 页', 'warn');
      state.deck.slides.splice(state.activeSlideIndex, 1);
      state.activeSlideIndex = Math.max(0, state.activeSlideIndex - 1);
      scheduleSaveDeck();
      renderEditorAll();
    });

    // Image picker
    $('#btnPickImage').addEventListener('click', async () => {
      const s = currentSlide();
      if (!s) return;
      try {
        const res = await Kit.invoke('slide:pickImage');
        if (res.canceled) return;
        s.image = res.image;
        scheduleSaveDeck();
        renderEditorAll();
        Kit.toast(`已嵌入图片：${res.image.name}`, 'ok');
      } catch (e) { Kit.handleError(e); }
    });

    $('#btnRemoveImage').addEventListener('click', () => {
      const s = currentSlide();
      if (!s) return;
      s.image = null;
      scheduleSaveDeck();
      renderEditorAll();
    });

    // AI Speaker Notes & Single-Slide Polish
    $('#btnAiNotes').addEventListener('click', () => Kit.busy($('#btnAiNotes'), async () => {
      const s = currentSlide();
      if (!s) return;
      const res = await Kit.invoke('ai:generateNotes', {
        profileId: state.activeProfileId,
        slide: s,
        deckContext: { title: state.deck.title }
      });
      s.notes = res.notes || '';
      $('#notesInput').value = s.notes;
      scheduleSaveDeck();
      Kit.toast('已生成本页演讲备注', 'ok');
    }));

    document.querySelectorAll('.chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('#polishInstruction').value = btn.dataset.inst || '';
      });
    });

    $('#btnAiPolish').addEventListener('click', () => Kit.busy($('#btnAiPolish'), async () => {
      const s = currentSlide();
      if (!s) return;
      const inst = $('#polishInstruction').value.trim() || '优化文案表达，使其更专业、精炼、有说服力';
      const res = await Kit.invoke('ai:polishSlide', {
        profileId: state.activeProfileId,
        slide: s,
        slideIndex: state.activeSlideIndex,
        totalSlides: state.deck.slides.length,
        instruction: inst
      });
      state.deck.slides[state.activeSlideIndex] = res.slide;
      scheduleSaveDeck();
      renderEditorAll();
      Kit.toast('单页 AI 润色完成', 'ok');
    }));

    // Export Actions
    $('#btnExportPptx').addEventListener('click', () => Kit.busy($('#btnExportPptx'), async () => {
      if (!state.deck) return;
      const r = await Kit.invoke('export:pptx', { deck: state.deck });
      if (r.canceled) return;
      Kit.toast(`导出成功 (${Kit.formatBytes(r.bytes)})：${r.filePath}`, 'ok', 4200);
      await Kit.invoke('shell:reveal', { filePath: r.filePath }).catch(() => {});
    }));

    $('#btnExportHtml').addEventListener('click', () => Kit.busy($('#btnExportHtml'), async () => {
      if (!state.deck) return;
      const r = await Kit.invoke('export:html', { deck: state.deck });
      if (r.canceled) return;
      Kit.toast(`HTML 演示文稿已导出 (${Kit.formatBytes(r.bytes)})`, 'ok', 3500);
      await Kit.invoke('shell:reveal', { filePath: r.filePath }).catch(() => {});
    }));

    $('#btnExportMd').addEventListener('click', () => Kit.busy($('#btnExportMd'), async () => {
      if (!state.deck) return;
      const r = await Kit.invoke('export:markdown', { deck: state.deck });
      if (r.canceled) return;
      Kit.toast(`Markdown 大纲已导出 (${Kit.formatBytes(r.bytes)})`, 'ok', 3500);
    }));

    // AI Config Modal Events
    $('#btnAiConfig').addEventListener('click', openAiModal);
    $('#btnCloseAiModal').addEventListener('click', () => $('#aiModalMask').classList.add('hidden'));
    $('#btnCancelAiModal').addEventListener('click', () => $('#aiModalMask').classList.add('hidden'));

    $('#btnFetchModels').addEventListener('click', () => Kit.busy($('#btnFetchModels'), async () => {
      const prof = readDraftFromForm();
      const res = await Kit.invoke('ai:fetchModels', { profile: prof });
      const dl = $('#modelHintsDatalist');
      clear(dl);
      (res.models || []).forEach((m) => dl.append(h('option', { value: m })));
      if (res.models && res.models.length && !$('#profModel').value.trim()) {
        $('#profModel').value = res.models[0];
      }
      Kit.toast(`成功拉取 ${(res.models || []).length} 个可用模型`, 'ok');
    }));

    $('#btnTestConn').addEventListener('click', () => Kit.busy($('#btnTestConn'), async () => {
      const prof = readDraftFromForm();
      const box = $('#aiTestResult');
      box.className = 'test-result';
      box.classList.remove('hidden');
      box.textContent = '正在测试连接…';
      try {
        const res = await Kit.invoke('ai:testConnection', { profile: prof });
        box.classList.add('ok');
        box.textContent = `连接成功 (${res.latencyMs}ms · ${res.protocol})，模型回复：${res.reply || 'OK'}`;
      } catch (err) {
        box.classList.add('err');
        box.textContent = err.message || String(err);
      }
    }));

    $('#btnSaveAiModal').addEventListener('click', () => Kit.busy($('#btnSaveAiModal'), async () => {
      const prof = readDraftFromForm();
      const idx = state.profiles.findIndex((p) => p.id === prof.id);
      if (idx >= 0) state.profiles[idx] = prof;
      else state.profiles.push(prof);
      state.activeProfileId = prof.id;
      state.streamEnabled = $('#profStream').checked;

      await Kit.invoke('ai:saveProfiles', {
        profiles: state.profiles,
        activeProfileId: state.activeProfileId,
        streamEnabled: state.streamEnabled
      });
      refreshActiveModelBadge();
      $('#aiModalMask').classList.add('hidden');
      Kit.toast(`已切换至 ${prof.name} (${prof.model})`, 'ok');
    }));

    // Fullscreen Presentation Events
    $('#btnPresent').addEventListener('click', openPresentation);
    $('#btnPresExit').addEventListener('click', closePresentation);
    $('#btnPresPrev').addEventListener('click', () => { state.presentIndex -= 1; renderPresentSlide(); });
    $('#btnPresNext').addEventListener('click', () => { state.presentIndex += 1; renderPresentSlide(); });
    $('#btnPresNotes').addEventListener('click', () => $('#presentNotes').classList.toggle('hidden'));

    document.addEventListener('keydown', (e) => {
      if ($('#presentOverlay').classList.contains('hidden')) {
        if (e.key === 'F5') { e.preventDefault(); openPresentation(); }
        return;
      }
      if (e.key === 'Escape') closePresentation();
      else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') { state.presentIndex += 1; renderPresentSlide(); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { state.presentIndex -= 1; renderPresentSlide(); }
      else if (e.key === 'n' || e.key === 'N') $('#presentNotes').classList.toggle('hidden');
    });
  }

  // ---------------- Boot ----------------

  await Kit.init();
  const boot = await Kit.invoke('bootstrap');
  state.themes = boot.themes || [];
  state.layouts = boot.layouts || [];
  state.protocols = boot.protocols || [];
  state.presets = boot.presets || [];
  state.profiles = boot.profiles || [];
  state.activeProfileId = boot.activeProfileId || (state.profiles[0] && state.profiles[0].id) || '';
  state.streamEnabled = !(boot.settings && boot.settings.streamEnabled === false);
  state.recentDecks = boot.recentDecks || [];
  state.deck = boot.currentDeck;

  $('#deckTitleInput').value = (state.deck && state.deck.title) || '';
  $('#slideCountBadge').textContent = String((state.deck && state.deck.slides && state.deck.slides.length) || 0);

  bindEvents();
  refreshActiveModelBadge();
  renderGenerateThemes();
  renderRecentDecks();
  Kit.on('license', () => refreshMember());
  await refreshMember();

  window.__appReady = true;
})();
