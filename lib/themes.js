'use strict';

/**
 * 16 Gorgeous Built-in Slide Themes & 8 Rich Slide Layouts for com.111330.aippt.
 * Also includes Slide Deck normalization, AI outline JSON parsing, and offline Markdown-to-Deck converter.
 */

const SLIDE_LAYOUTS = [
  { id: 'cover', name: '封面页', desc: '大气主标题 + 副标题 + 汇报人/日期徽章 + 视觉装饰图形' },
  { id: 'toc', name: '目录导航', desc: '编号章节网格列表，清晰呈现整场演讲脉络' },
  { id: 'compare', name: '双栏对比', desc: '左右双卡片并排对比（现状 vs 目标、优势 vs 挑战）' },
  { id: 'cards', name: '三卡片要点', desc: '顶部标题 + 3 列图标卡片 + 底部洞察总结条' },
  { id: 'kpi', name: '数据 KPI 看板', desc: '大字号核心指标卡片 + 增幅徽章 + 关键业务要点' },
  { id: 'timeline', name: '时间轴路线', desc: '横向 4 阶段里程碑节点、连线与交付说明' },
  { id: 'table', name: '原生表格页', desc: '100% 原生 PowerPoint 可编辑斑马纹数据表格' },
  { id: 'closing', name: '致谢封底', desc: '沉浸式收尾标语 + 联系方式 / Q&A 引导' }
];

const LAYOUT_ID_SET = new Set(SLIDE_LAYOUTS.map((l) => l.id));

/**
 * 16 curated presentation themes (all colors are 6-char hex WITHOUT '#', ready for OOXML & CSS).
 */
const SLIDE_THEMES = [
  {
    id: 'business-navy',
    name: '商务深蓝',
    category: '商务',
    dark: false,
    bg: 'F4F7FB',
    coverBg: '0F2547',
    coverText: 'FFFFFF',
    surface: 'FFFFFF',
    surfaceAlt: 'E8EFF8',
    primary: '1D4ED8',
    accent: '0EA5E9',
    text: '0F172A',
    muted: '475569',
    border: 'CBD5E1',
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei'
  },
  {
    id: 'tech-midnight',
    name: '科技暗夜',
    category: '科技',
    dark: true,
    bg: '0B1120',
    coverBg: '060B17',
    coverText: 'F8FAFC',
    surface: '131C31',
    surfaceAlt: '1E293B',
    primary: '38BDF8',
    accent: '818CF8',
    text: 'F1F5F9',
    muted: '94A3B8',
    border: '273549',
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei'
  },
  {
    id: 'minimal-white',
    name: '极简留白',
    category: '极简',
    dark: false,
    bg: 'FFFFFF',
    coverBg: '18181B',
    coverText: 'FAFAFA',
    surface: 'F8FAFC',
    surfaceAlt: 'F1F5F9',
    primary: '18181B',
    accent: '3B82F6',
    text: '18181B',
    muted: '52525B',
    border: 'E4E4E7',
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei'
  },
  {
    id: 'apple-keynote',
    name: '苹果发布黑',
    category: '科技',
    dark: true,
    bg: '09090B',
    coverBg: '000000',
    coverText: 'FFFFFF',
    surface: '18181B',
    surfaceAlt: '27272A',
    primary: 'A855F7',
    accent: 'EC4899',
    text: 'FAFAFA',
    muted: 'A1A1AA',
    border: '3F3F46',
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei'
  },
  {
    id: 'guochao-cinnabar',
    name: '国潮朱砂',
    category: '创意',
    dark: false,
    bg: 'FBF7F0',
    coverBg: '7C1D1D',
    coverText: 'FEF3C7',
    surface: 'FFFFFF',
    surfaceAlt: 'F5EBD8',
    primary: 'B91C1C',
    accent: 'D97706',
    text: '291811',
    muted: '6B4F43',
    border: 'E7D5BE',
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei'
  },
  {
    id: 'fresh-mint',
    name: '清新薄荷',
    category: '清新',
    dark: false,
    bg: 'F0FDF9',
    coverBg: '065F46',
    coverText: 'ECFDF5',
    surface: 'FFFFFF',
    surfaceAlt: 'CCFBF1',
    primary: '0D9488',
    accent: '10B981',
    text: '0F2924',
    muted: '3F6E65',
    border: 'A7F3D0',
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei'
  },
  {
    id: 'academic-classic',
    name: '学术典雅',
    category: '学术',
    dark: false,
    bg: 'F8F9FA',
    coverBg: '1E3A5F',
    coverText: 'FFFFFF',
    surface: 'FFFFFF',
    surfaceAlt: 'EDF2F7',
    primary: '2B4C7E',
    accent: '8C2D19',
    text: '1A202C',
    muted: '4A5568',
    border: 'CBD5E0',
    titleFont: 'SimSun',
    bodyFont: 'Microsoft YaHei'
  },
  {
    id: 'finance-gold-black',
    name: '金融金黑',
    category: '商务',
    dark: true,
    bg: '111318',
    coverBg: '0A0C10',
    coverText: 'FDE68A',
    surface: '1B1F27',
    surfaceAlt: '252B36',
    primary: 'D4AF37',
    accent: 'F59E0B',
    text: 'F3F4F6',
    muted: '9CA3AF',
    border: '374151',
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei'
  },
  {
    id: 'xhs-warm-orange',
    name: '小红书暖橙',
    category: '创意',
    dark: false,
    bg: 'FFF8F3',
    coverBg: 'EA580C',
    coverText: 'FFFFFF',
    surface: 'FFFFFF',
    surfaceAlt: 'FFEDD5',
    primary: 'F97316',
    accent: 'EF4444',
    text: '2D1A12',
    muted: '7C5444',
    border: 'FED7AA',
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei'
  },
  {
    id: 'morandi-gray',
    name: '莫兰迪灰',
    category: '极简',
    dark: false,
    bg: 'F3F2EE',
    coverBg: '5C6268',
    coverText: 'F8F7F4',
    surface: 'FAF9F6',
    surfaceAlt: 'E6E3DC',
    primary: '6E7880',
    accent: 'A68A7B',
    text: '2F3337',
    muted: '646A70',
    border: 'D6D3CB',
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei'
  },
  {
    id: 'violet-aurora',
    name: '极光幻紫',
    category: '科技',
    dark: true,
    bg: '130F26',
    coverBg: '1E1248',
    coverText: 'FFFFFF',
    surface: '1E193A',
    surfaceAlt: '2A2352',
    primary: '8B5CF6',
    accent: '22D3EE',
    text: 'F5F3FF',
    muted: 'A5B4FC',
    border: '3B326B',
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei'
  },
  {
    id: 'forest-emerald',
    name: '松林墨绿',
    category: '商务',
    dark: true,
    bg: '0D1F1B',
    coverBg: '071512',
    coverText: 'ECFDF5',
    surface: '152E28',
    surfaceAlt: '1D3D35',
    primary: '34D399',
    accent: 'FBBF24',
    text: 'ECFDF5',
    muted: '93C5B6',
    border: '275247',
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei'
  },
  {
    id: 'sakura-blush',
    name: '樱花粉韵',
    category: '清新',
    dark: false,
    bg: 'FFF5F7',
    coverBg: 'BE185D',
    coverText: 'FFFFFF',
    surface: 'FFFFFF',
    surfaceAlt: 'FCE7F3',
    primary: 'DB2777',
    accent: 'F472B6',
    text: '3B1426',
    muted: '834B65',
    border: 'FBCFE8',
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei'
  },
  {
    id: 'ocean-azure',
    name: '蔚蓝海洋',
    category: '清新',
    dark: false,
    bg: 'F0F9FF',
    coverBg: '0369A1',
    coverText: 'FFFFFF',
    surface: 'FFFFFF',
    surfaceAlt: 'E0F2FE',
    primary: '0284C7',
    accent: '06B6D4',
    text: '0C2D48',
    muted: '466D8C',
    border: 'BAE6FD',
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei'
  },
  {
    id: 'espresso-editorial',
    name: '杂志摩卡',
    category: '创意',
    dark: false,
    bg: 'FAF6F1',
    coverBg: '3E2723',
    coverText: 'F5ECE4',
    surface: 'FFFFFF',
    surfaceAlt: 'EFE5D8',
    primary: '795548',
    accent: 'C2783C',
    text: '2B1B17',
    muted: '6D534A',
    border: 'DFCFC0',
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei'
  },
  {
    id: 'cyber-neon',
    name: '赛博霓虹',
    category: '科技',
    dark: true,
    bg: '0A0A14',
    coverBg: '05050B',
    coverText: '00F5D4',
    surface: '141428',
    surfaceAlt: '1F1F3D',
    primary: '00F5D4',
    accent: 'FF2E93',
    text: 'E2E8F0',
    muted: '94A3B8',
    border: '2E2E5C',
    titleFont: 'Microsoft YaHei',
    bodyFont: 'Microsoft YaHei'
  }
];

function getTheme(themeId) {
  return SLIDE_THEMES.find((t) => t.id === themeId) || SLIDE_THEMES[0];
}

function getLayout(layoutId) {
  return SLIDE_LAYOUTS.find((l) => l.id === layoutId) || SLIDE_LAYOUTS[3];
}

function genSlideId(idx) {
  return `slide_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeSlide(raw, idx = 0, total = 1) {
  const s = raw && typeof raw === 'object' ? raw : {};
  let layout = String(s.layout || '').trim().toLowerCase();
  if (!LAYOUT_ID_SET.has(layout)) {
    if (idx === 0) layout = 'cover';
    else if (idx === total - 1 && total > 2) layout = 'closing';
    else if (Array.isArray(s.kpis) && s.kpis.length) layout = 'kpi';
    else if (Array.isArray(s.timeline) && s.timeline.length) layout = 'timeline';
    else if (s.table && Array.isArray(s.table.headers) && s.table.headers.length) layout = 'table';
    else if (s.compare && (s.compare.leftTitle || s.compare.rightTitle)) layout = 'compare';
    else layout = 'cards';
  }

  const bullets = Array.isArray(s.bullets)
    ? s.bullets.map((b) => String(b || '').trim()).filter(Boolean).slice(0, 8)
    : [];

  let cards = Array.isArray(s.cards)
    ? s.cards.map((c, i) => ({
      badge: String((c && c.badge) || String(i + 1).padStart(2, '0')).trim(),
      title: String((c && c.title) || `要点 ${i + 1}`).trim(),
      body: String((c && (c.body || c.desc || c.content)) || '').trim()
    })).filter((c) => c.title || c.body).slice(0, 4)
    : [];

  if (layout === 'cards' && cards.length === 0) {
    const src = bullets.length ? bullets : ['清晰定位核心目标与业务痛点', '建立可量化落地的执行路径', '通过数据闭环持续迭代放大价值'];
    cards = src.slice(0, 3).map((line, i) => {
      const parts = line.split(/[：:]/);
      return {
        badge: String(i + 1).padStart(2, '0'),
        title: parts.length > 1 ? parts[0].trim() : `核心要点 ${i + 1}`,
        body: parts.length > 1 ? parts.slice(1).join('：').trim() : line
      };
    });
  }

  const rawCmp = s.compare && typeof s.compare === 'object' ? s.compare : {};
  const compare = {
    leftTitle: String(rawCmp.leftTitle || '现状痛点 / 方案 A').trim(),
    leftItems: Array.isArray(rawCmp.leftItems) && rawCmp.leftItems.length
      ? rawCmp.leftItems.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6)
      : (bullets.slice(0, 3).length ? bullets.slice(0, 3) : ['人工流程耗时高，响应速度慢', '信息孤岛严重，难以统一协同', '缺乏实时可视化决策依据']),
    rightTitle: String(rawCmp.rightTitle || '升级方案 / 方案 B').trim(),
    rightItems: Array.isArray(rawCmp.rightItems) && rawCmp.rightItems.length
      ? rawCmp.rightItems.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6)
      : (bullets.slice(3, 6).length ? bullets.slice(3, 6) : ['AI 自动化驱动，效率提升 5x', '全链路结构化沉淀与共享', '数据看板实时洞察核心指标'])
  };

  let kpis = Array.isArray(s.kpis)
    ? s.kpis.map((k) => ({
      value: String((k && k.value) || '--').trim(),
      label: String((k && k.label) || '核心指标').trim(),
      delta: String((k && k.delta) || '').trim()
    })).filter((k) => k.value || k.label).slice(0, 4)
    : [];
  if (layout === 'kpi' && kpis.length === 0) {
    kpis = [
      { value: '96.4%', label: '目标达成率', delta: '+14.2% 同比' },
      { value: '3.8x', label: '人效提升倍数', delta: '自动化提效' },
      { value: '42%', label: '综合成本下降', delta: '季度持续优化' }
    ];
  }

  let timeline = Array.isArray(s.timeline)
    ? s.timeline.map((t, i) => ({
      time: String((t && (t.time || t.phase)) || `阶段 ${i + 1}`).trim(),
      title: String((t && t.title) || `里程碑 ${i + 1}`).trim(),
      desc: String((t && (t.desc || t.body)) || '').trim()
    })).filter((t) => t.title || t.desc).slice(0, 5)
    : [];
  if (layout === 'timeline' && timeline.length === 0) {
    timeline = [
      { time: '阶段 01', title: '需求洞察', desc: '明确核心场景与成功指标' },
      { time: '阶段 02', title: '原型验证', desc: '快速构建 MVP 并收集反馈' },
      { time: '阶段 03', title: '规模落地', desc: '全团队推广与流程标准化' },
      { time: '阶段 04', title: '复盘增长', desc: '数据监测与持续迭代优化' }
    ];
  }

  const rawTbl = s.table && typeof s.table === 'object' ? s.table : {};
  const headers = Array.isArray(rawTbl.headers) && rawTbl.headers.length
    ? rawTbl.headers.map((h) => String(h || '').trim()).slice(0, 6)
    : ['评估维度', '传统方案', 'AI 赋能方案', '预期收益'];
  const rows = Array.isArray(rawTbl.rows) && rawTbl.rows.length
    ? rawTbl.rows.slice(0, 7).map((r) => {
      const arr = Array.isArray(r) ? r.map((c) => String(c || '').trim()) : [String(r || '')];
      while (arr.length < headers.length) arr.push('');
      return arr.slice(0, headers.length);
    })
    : [
      ['制作周期', '3-5 天', '10 分钟', '提速 90%+'],
      ['排版规范', '依赖个人经验', '16 套统一视觉主题', '品牌一致'],
      ['后续修改', '逐页微调繁琐', '原生可编辑 PPTX', '零返工']
    ];

  const image = s.image && typeof s.image === 'object' && s.image.dataUri
    ? {
      dataUri: String(s.image.dataUri),
      name: String(s.image.name || 'image.png'),
      caption: String(s.image.caption || '')
    }
    : null;

  return {
    id: String(s.id || genSlideId(idx)),
    layout,
    tag: String(s.tag || (layout === 'cover' ? 'PRESENTATION' : layout === 'closing' ? 'THANK YOU' : String(idx + 1).padStart(2, '0'))).trim(),
    title: String(s.title || (layout === 'cover' ? 'AI 演示文稿' : layout === 'closing' ? '感谢聆听 · 欢迎交流' : `第 ${idx + 1} 页`)).trim(),
    subtitle: String(s.subtitle || '').trim(),
    bullets,
    cards,
    compare,
    kpis,
    timeline,
    table: { headers, rows },
    image,
    notes: String(s.notes || '').trim()
  };
}

function normalizeDeck(raw, defaults = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const themeId = SLIDE_THEMES.some((t) => t.id === src.themeId)
    ? src.themeId
    : (SLIDE_THEMES.some((t) => t.id === defaults.themeId) ? defaults.themeId : SLIDE_THEMES[0].id);

  const rawSlides = Array.isArray(src.slides) ? src.slides : (Array.isArray(raw) ? raw : []);
  const slides = rawSlides.length
    ? rawSlides.map((s, i) => normalizeSlide(s, i, rawSlides.length))
    : createSampleDeck(defaults.title || 'AI 赋能高效演示工作流', themeId).slides;

  const firstCover = slides.find((s) => s.layout === 'cover') || slides[0];
  return {
    id: String(src.id || `deck_${Date.now().toString(36)}`),
    title: String(src.title || (firstCover && firstCover.title) || defaults.title || '未命名演示文稿').trim(),
    subtitle: String(src.subtitle || (firstCover && firstCover.subtitle) || '').trim(),
    author: String(src.author || defaults.author || 'AI PPT 演示工坊').trim(),
    date: String(src.date || new Date().toISOString().slice(0, 10)).trim(),
    themeId,
    updatedAt: Number(src.updatedAt) || Date.now(),
    slides
  };
}

/**
 * Offline / zero-API-key Markdown or raw text -> Structured Slide Deck converter.
 * Turns `# Title`, `## Section`, `- bullets`, Markdown tables, and paragraphs into rich multi-layout slides.
 */
function parseMarkdownToDeck(markdownText, options = {}) {
  const text = String(markdownText || '').replace(/\r\n/g, '\n').trim();
  const themeId = options.themeId || 'business-navy';
  const author = options.author || 'AI PPT 演示工坊';

  if (!text) {
    return createSampleDeck(options.title || 'AI 演示文稿', themeId);
  }

  const lines = text.split('\n');
  let deckTitle = String(options.title || '').trim();
  let deckSubtitle = '';
  const sections = [];
  let current = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const h1 = line.match(/^#\s+(.+)$/);
    if (h1 && !deckTitle) {
      deckTitle = h1[1].trim();
      continue;
    }
    const h2 = line.match(/^#{1,3}\s+(.+)$/);
    if (h2) {
      if (current) sections.push(current);
      current = { title: h2[1].trim(), bullets: [], tableLines: [], rawLines: [] };
      continue;
    }

    if (!current) {
      if (!deckTitle) {
        deckTitle = line.slice(0, 40);
      } else if (!deckSubtitle) {
        deckSubtitle = line.slice(0, 80);
      } else {
        current = { title: '核心内容', bullets: [], tableLines: [], rawLines: [] };
        current.rawLines.push(line);
      }
      continue;
    }

    if (/^\|.+\|$/.test(line)) {
      current.tableLines.push(line);
    } else if (/^[-*•]\s+|^\d+[.)、]\s+/.test(line)) {
      current.bullets.push(line.replace(/^[-*•]\s+|^\d+[.)、]\s+/, '').trim());
    } else {
      current.rawLines.push(line);
    }
  }
  if (current) sections.push(current);

  if (!deckTitle) deckTitle = '智能演示文稿';
  if (sections.length === 0) {
    return createSampleDeck(deckTitle, themeId, deckSubtitle);
  }

  const slides = [];
  slides.push({
    layout: 'cover',
    tag: 'PRESENTATION',
    title: deckTitle,
    subtitle: deckSubtitle || '基于结构化大纲自动生成的原生可编辑演示文稿',
    notes: `大家好，欢迎来到今天的分享，主题是《${deckTitle}》。`
  });

  if (sections.length >= 3) {
    slides.push({
      layout: 'toc',
      tag: 'AGENDA',
      title: '目录导航',
      subtitle: '本次汇报的核心议程与结构总览',
      bullets: sections.slice(0, 6).map((s) => s.title),
      notes: `今天的分享主要分为 ${Math.min(sections.length, 6)} 个部分，下面逐一展开。`
    });
  }

  const cycleLayouts = ['cards', 'compare', 'timeline'];
  let fallbackIdx = 0;
  sections.forEach((sec, idx) => {
    const items = sec.bullets.length ? sec.bullets : sec.rawLines;
    const tag = `${String(idx + 1).padStart(2, '0')} / SECTION`;

    // Detect Markdown table
    if (sec.tableLines.length >= 2) {
      const parsedRows = sec.tableLines
        .filter((l) => !/^\|[\s:|-]+\|$/.test(l))
        .map((l) => l.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
      if (parsedRows.length >= 2) {
        slides.push({
          layout: 'table',
          tag,
          title: sec.title,
          subtitle: sec.rawLines[0] || '关键指标与对比数据总览',
          table: { headers: parsedRows[0], rows: parsedRows.slice(1) },
          bullets: sec.bullets,
          notes: `这一页通过表格系统对比了「${sec.title}」的关键维度。`
        });
        return;
      }
    }

    // Detect timeline / roadmap by heading or step prefixes
    const timelineHit = /时间轴|路线|里程碑|推进|步骤|阶段|roadmap|timeline/i.test(sec.title)
      || items.filter((it) => /^(?:Q[1-4]|W\d+|STEP\s*\d+|阶段|第[一二三四五1-5][步阶段]|20\d{2})/i.test(it)).length >= 2;

    if (timelineHit && items.length >= 2) {
      slides.push({
        layout: 'timeline',
        tag,
        title: sec.title,
        subtitle: sec.rawLines[0] || '分阶段演进路线',
        timeline: items.slice(0, 5).map((it, i) => {
          const p = it.split(/[：:]/);
          return {
            time: p.length > 1 && p[0].trim().length <= 12 ? p[0].trim() : `STEP 0${i + 1}`,
            title: p.length > 1 && p[0].trim().length <= 12 ? (p.slice(1).join('：').trim().slice(0, 14) || `阶段 ${i + 1}`) : (p.length > 1 ? p[0].trim() : `阶段 ${i + 1}`),
            desc: p.length > 1 ? p.slice(1).join('：').trim() : it
          };
        }),
        bullets: items,
        notes: `这里展示了「${sec.title}」的推进节奏与关键里程碑。`
      });
      return;
    }

    // Detect KPI numbers
    const kpiMatches = items
      .map((line) => {
        const m = line.match(/([+-]?\d+(?:\.\d+)?(?:%|万|亿|x|X|倍|\+|K|M|秒|分)?)/);
        if (!m) return null;
        return { value: m[1], label: line.replace(m[1], '').replace(/^[:：\s-]+|[:：\s-]+$/g, '').slice(0, 18) || '核心指标', delta: '核心数据' };
      })
      .filter(Boolean);

    if (kpiMatches.length >= 3) {
      slides.push({
        layout: 'kpi',
        tag,
        title: sec.title,
        subtitle: sec.rawLines[0] || '关键量化指标一览',
        kpis: kpiMatches.slice(0, 4),
        bullets: items.slice(0, 4),
        notes: `来看「${sec.title}」的核心量化结果。`
      });
      return;
    }

    const compareHit = /对比|前后|优劣|比较|vs/i.test(sec.title);
    const pickedLayout = compareHit ? 'compare' : cycleLayouts[(fallbackIdx++) % cycleLayouts.length];
    if (pickedLayout === 'compare' && items.length >= 2) {
      const half = Math.ceil(items.length / 2);
      slides.push({
        layout: 'compare',
        tag,
        title: sec.title,
        subtitle: sec.rawLines[0] || '核心维度对比分析',
        compare: {
          leftTitle: '核心要点（上）',
          leftItems: items.slice(0, half),
          rightTitle: '进阶策略（下）',
          rightItems: items.slice(half)
        },
        bullets: items,
        notes: `在「${sec.title}」部分，我们从左右两个维度展开对比。`
      });
    } else if (pickedLayout === 'timeline' && items.length >= 2) {
      slides.push({
        layout: 'timeline',
        tag,
        title: sec.title,
        subtitle: sec.rawLines[0] || '分阶段演进路线',
        timeline: items.slice(0, 4).map((it, i) => {
          const p = it.split(/[：:]/);
          return {
            time: `STEP 0${i + 1}`,
            title: p.length > 1 ? p[0].trim() : `阶段 ${i + 1}`,
            desc: p.length > 1 ? p.slice(1).join('：').trim() : it
          };
        }),
        bullets: items,
        notes: `这里展示了「${sec.title}」的推进节奏与关键里程碑。`
      });
    } else {
      slides.push({
        layout: 'cards',
        tag,
        title: sec.title,
        subtitle: sec.rawLines[0] || '核心观点与落地拆解',
        bullets: items,
        cards: (items.length ? items : ['梳理业务目标', '优化执行路径', '持续追踪复盘']).slice(0, 3).map((it, i) => {
          const p = it.split(/[：:]/);
          return {
            badge: String(i + 1).padStart(2, '0'),
            title: p.length > 1 ? p[0].trim() : `核心要点 ${i + 1}`,
            body: p.length > 1 ? p.slice(1).join('：').trim() : it
          };
        }),
        notes: `关于「${sec.title}」，重点关注以上三个核心要点。`
      });
    }
  });

  slides.push({
    layout: 'closing',
    tag: 'THANK YOU',
    title: '感谢聆听 · 欢迎交流',
    subtitle: `${deckTitle}  |  ${author}`,
    notes: '以上就是今天的全部分享内容，欢迎大家提问与交流！'
  });

  return normalizeDeck({ title: deckTitle, subtitle: deckSubtitle, author, themeId, slides });
}

function createSampleDeck(title = '2026 企业级 AI 生产力跃迁方案', themeId = 'business-navy', subtitle = '') {
  return normalizeDeck({
    title,
    subtitle: subtitle || '从文档到 100% 原生可编辑演示文稿的智能工作流',
    author: 'AI PPT 演示工坊',
    themeId,
    slides: [
      {
        layout: 'cover',
        tag: '2026 ANNUAL BRIEFING',
        title,
        subtitle: subtitle || '从零散灵感与业务数据，一键生成专业级可编辑演示文稿',
        notes: `各位领导与同事大家好，今天我将向大家汇报《${title}》，带大家了解最新落地路径与预期收益。`
      },
      {
        layout: 'toc',
        tag: 'AGENDA',
        title: '汇报目录',
        subtitle: '围绕现状诊断、核心能力、数据成效、路线规划四个维度展开',
        bullets: ['行业趋势与业务痛点剖析', '三层核心能力架构设计', '试点项目关键 KPI 成效看板', '传统模式与 AI 赋能全面对比', '四阶段规模化落地路线图', '资源投入与方案评估矩阵'],
        notes: '整场汇报分为六大章节，预计耗时 15 分钟，重点聚焦可量化收益与落地节奏。'
      },
      {
        layout: 'cards',
        tag: '01 / 核心架构',
        title: '三大核心能力构建演示新范式',
        subtitle: '打通「内容提炼 → 视觉排版 → 原生交付」全链路',
        cards: [
          { badge: '01', title: '多源知识一键提炼', body: '支持主题词、Markdown 笔记与长文档自动拆解为结构化演示大纲与演讲备注。' },
          { badge: '02', title: '16 套视觉主题瞬切', body: '内置商务深蓝、苹果发布黑、国潮朱砂等主题与 8 大版式，保持品牌一致性。' },
          { badge: '03', title: '100% 原生可编辑导出', body: '直接输出标准 OOXML .pptx，PowerPoint 与 WPS 中所有文字、形状与表格均可二次编辑。' }
        ],
        bullets: ['告别从零排版的重复劳动', '所有视觉元素均遵循 16:9 黄金栅格规范'],
        notes: '我们的核心优势在于不仅能生成漂亮页面，而且导出的每一页都是 100% 原生可编辑的 PPTX 元素。'
      },
      {
        layout: 'kpi',
        tag: '02 / 试点成效',
        title: '试点团队核心效率指标显著跃升',
        subtitle: '基于 120 份真实业务汇报与售前方案的实测统计',
        kpis: [
          { value: '88%', label: '制作耗时降低', delta: '3天 → 20分钟' },
          { value: '4.6x', label: '方案产出吞吐', delta: '+360% 同比' },
          { value: '100%', label: 'WPS / PPT 兼容率', delta: '原生 OOXML' },
          { value: '96.5%', label: '团队满意度评分', delta: '4.8 / 5.0' }
        ],
        bullets: ['售前团队方案响应速度从次日达缩短至 1 小时内交付', '新员工也能稳定产出符合品牌规范的高水准汇报材料'],
        notes: '从试点数据看，PPT 制作平均耗时下降了 88%，且在 PowerPoint 和 WPS 中 100% 保持可编辑性。'
      },
      {
        layout: 'compare',
        tag: '03 / 模式对比',
        title: '传统手工排版 vs AI 智能工坊',
        subtitle: '从重复对齐像素转向聚焦业务思考与故事线打磨',
        compare: {
          leftTitle: '传统手工制作模式',
          leftItems: ['搜集素材与搭框架耗时 4-6 小时', '逐页寻找模板、对齐文本框极其琐碎', '换一套主题配色往往需要整套重做', '演讲备注经常来不及写导致临场忘词'],
          rightTitle: 'AI 演示工坊新范式',
          rightItems: ['输入主题或文档 30 秒流式生成完整大纲', '自动匹配 8 种专业版式与卡片/KPI/时间轴', '16 套精选视觉主题实时切换零返工', '一键 AI 生成口播备注与单页精修润色']
        },
        notes: '通过左右对比可以看到，AI 演示工坊将大家从繁琐的排版体力活中彻底解放出来。'
      },
      {
        layout: 'timeline',
        tag: '04 / 实施路线',
        title: '四阶段稳步推进企业级落地',
        subtitle: '以小步快跑、价值闭环的方式在 12 周内实现全员赋能',
        timeline: [
          { time: 'W1 - W2', title: '模板规范沉淀', desc: '梳理品牌色板与核心汇报场景母版' },
          { time: 'W3 - W5', title: '核心部门试点', desc: '售前、产品与运营团队率先跑通高频场景' },
          { time: 'W6 - W9', title: '知识库融合', desc: '接入内部文档与本地 Ollama / 私有模型' },
          { time: 'W10 - W12', title: '全员推广复盘', desc: '建立最佳实践库并量化人效提升 ROI' }
        ],
        notes: '我们建议分四个阶段在 12 周内完成落地，先在高频售前与产品部门验证价值，再全面推广。'
      },
      {
        layout: 'table',
        tag: '05 / 方案矩阵',
        title: '多引擎部署与安全选型对比表',
        subtitle: '灵活支持云端旗舰模型与本地私有化 Ollama，满足不同合规要求',
        table: {
          headers: ['部署模式', '代表引擎 / 协议', '数据隐私等级', '适用业务场景'],
          rows: [
            ['国内旗舰云 API', 'DeepSeek / 通义千问 / 豆包', '企业 API 协议保障', '日常汇报、营销方案、公开路演'],
            ['海外顶级云 API', 'OpenAI / Claude / Gemini', '国际合规加密通道', '英文出海提案、战略咨询报告'],
            ['本地私有化部署', 'Ollama / LM Studio', '100% 离线不出内网', '涉密财报、研发架构、政企交付'],
            ['零 Key 离线模式', '本地 Markdown 智能解析', '完全本地运行', '无网环境快速将笔记转 PPTX']
          ]
        },
        notes: '针对不同密级的汇报材料，团队可以一键切换云端旗舰模型或本地 Ollama 离线引擎。'
      },
      {
        layout: 'closing',
        tag: 'THANK YOU',
        title: '感谢聆听 · 欢迎交流',
        subtitle: 'AI一键生成可编辑PPT演示工坊  ·  111330.com',
        notes: '以上就是今天的全部汇报内容，欢迎各位提出宝贵意见，谢谢大家！'
      }
    ]
  });
}

module.exports = {
  SLIDE_LAYOUTS,
  SLIDE_THEMES,
  getTheme,
  getLayout,
  normalizeSlide,
  normalizeDeck,
  parseMarkdownToDeck,
  createSampleDeck
};
