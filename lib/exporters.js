'use strict';

/**
 * Exporters & Document Importers for com.111330.aippt:
 *  - exportHtmlDeck(deck)      Self-contained interactive 16:9 HTML5 presentation deck
 *                              (keyboard arrow navigation, slide overview, fullscreen, speaker notes toggle)
 *  - exportMarkdownDeck(deck)  Clean Markdown deck outline + notes
 *  - extractTextFromFile(path) Zero-dependency importer for .md, .txt, .docx (ZIP word/document.xml),
 *                              and basic text extraction from .pdf
 */

const fs = require('fs');
const path = require('path');
const { getTheme, normalizeDeck } = require('./themes');
const { readZipEntries } = require('./pptx-builder');

function htmlEscape(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderHtmlSlide(slide, theme, idx, total, deck) {
  const layout = slide.layout || 'cards';
  const isHero = layout === 'cover' || layout === 'closing';
  const bg = isHero ? `#${theme.coverBg}` : `#${theme.bg}`;
  const fg = isHero ? `#${theme.coverText}` : `#${theme.text}`;
  const pageBadge = `${String(idx + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;

  if (layout === 'cover') {
    const imgHtml = slide.image && slide.image.dataUri
      ? `<div class="cover-img"><img src="${htmlEscape(slide.image.dataUri)}" alt="cover"/></div>`
      : '';
    return `
      <section class="slide slide-cover" data-index="${idx}" style="background:${bg};color:${fg}">
        <div class="cover-deco"></div>
        <div class="cover-accent-bar" style="background:#${theme.accent}"></div>
        <div class="cover-body ${imgHtml ? 'has-img' : ''}">
          <div class="cover-left">
            <div class="pill" style="background:#${theme.primary};color:#fff">${htmlEscape(slide.tag || 'PRESENTATION')}</div>
            <h1>${htmlEscape(slide.title)}</h1>
            <p class="subtitle">${htmlEscape(slide.subtitle || deck.subtitle || '')}</p>
            <div class="cover-meta">${htmlEscape(deck.author)}  ·  ${htmlEscape(deck.date)}</div>
          </div>
          ${imgHtml}
        </div>
      </section>`;
  }

  if (layout === 'closing') {
    const extra = slide.bullets && slide.bullets.length
      ? `<div class="closing-extra">${slide.bullets.map(htmlEscape).join(' · ')}</div>`
      : '';
    return `
      <section class="slide slide-closing" data-index="${idx}" style="background:${bg};color:${fg}">
        <div class="top-bar" style="background:#${theme.accent}"></div>
        <div class="closing-wrap">
          <div class="pill" style="background:#${theme.primary};color:#fff">${htmlEscape(slide.tag || 'THANK YOU')}</div>
          <h1>${htmlEscape(slide.title || '感谢聆听')}</h1>
          <p class="subtitle">${htmlEscape(slide.subtitle || `${deck.title} · ${deck.author}`)}</p>
          ${extra}
        </div>
      </section>`;
  }

  let bodyHtml = '';
  if (layout === 'toc') {
    const items = (slide.bullets && slide.bullets.length) ? slide.bullets.slice(0, 6) : ['章节一', '章节二', '章节三'];
    bodyHtml = `<div class="toc-grid">${items.map((item, i) => `
      <div class="toc-item" style="background:#${theme.surface};border-color:#${theme.border}">
        <span class="toc-num" style="background:#${i % 2 === 0 ? theme.primary : theme.accent};color:${theme.dark ? '#0B1120' : '#fff'}">${String(i + 1).padStart(2, '0')}</span>
        <span class="toc-label">${htmlEscape(item)}</span>
      </div>`).join('')}</div>`;
  } else if (layout === 'compare') {
    const cmp = slide.compare || { leftTitle: '方案 A', leftItems: [], rightTitle: '方案 B', rightItems: [] };
    bodyHtml = `<div class="compare-grid">
      <div class="cmp-col" style="background:#${theme.surface};border-color:#${theme.border}">
        <div class="cmp-head" style="background:#${theme.muted};color:${theme.dark ? '#0B1120' : '#fff'}">${htmlEscape(cmp.leftTitle)}</div>
        <ul>${(cmp.leftItems || []).map((it) => `<li>${htmlEscape(it)}</li>`).join('')}</ul>
      </div>
      <div class="vs-badge" style="background:#${theme.accent};color:${theme.dark ? '#0B1120' : '#fff'}">VS</div>
      <div class="cmp-col" style="background:#${theme.surface};border-color:#${theme.border}">
        <div class="cmp-head" style="background:#${theme.primary};color:${theme.dark ? '#0B1120' : '#fff'}">${htmlEscape(cmp.rightTitle)}</div>
        <ul>${(cmp.rightItems || []).map((it) => `<li>${htmlEscape(it)}</li>`).join('')}</ul>
      </div>
    </div>`;
  } else if (layout === 'kpi') {
    const kpis = (slide.kpis && slide.kpis.length) ? slide.kpis.slice(0, 4) : [];
    const notes = (slide.bullets && slide.bullets.length)
      ? `<div class="insight-bar" style="background:#${theme.surfaceAlt};border-color:#${theme.border}"><ul>${slide.bullets.slice(0, 3).map((b) => `<li>${htmlEscape(b)}</li>`).join('')}</ul></div>`
      : '';
    bodyHtml = `<div class="kpi-grid">${kpis.map((k, i) => `
      <div class="kpi-card" style="background:#${theme.surface};border-color:#${theme.border}">
        <div class="kpi-bar" style="background:#${i % 2 === 0 ? theme.primary : theme.accent}"></div>
        <div class="kpi-val" style="color:#${i % 2 === 0 ? theme.primary : theme.accent}">${htmlEscape(k.value)}</div>
        <div class="kpi-label">${htmlEscape(k.label)}</div>
        ${k.delta ? `<div class="kpi-delta" style="background:#${theme.surfaceAlt};color:#${theme.primary}">${htmlEscape(k.delta)}</div>` : ''}
      </div>`).join('')}</div>${notes}`;
  } else if (layout === 'timeline') {
    const steps = (slide.timeline && slide.timeline.length) ? slide.timeline.slice(0, 5) : [];
    bodyHtml = `<div class="timeline-wrap">
      <div class="timeline-axis" style="background:#${theme.primary}"></div>
      <div class="timeline-grid">${steps.map((st, i) => `
        <div class="tl-step">
          <div class="tl-time" style="background:#${theme.surfaceAlt};color:#${i % 2 === 0 ? theme.primary : theme.accent};border-color:#${i % 2 === 0 ? theme.primary : theme.accent}">${htmlEscape(st.time)}</div>
          <div class="tl-node" style="background:#${i % 2 === 0 ? theme.primary : theme.accent};color:${theme.dark ? '#0B1120' : '#fff'}">${i + 1}</div>
          <div class="tl-card" style="background:#${theme.surface};border-color:#${theme.border}">
            <h3>${htmlEscape(st.title)}</h3>
            <p style="color:#${theme.muted}">${htmlEscape(st.desc)}</p>
          </div>
        </div>`).join('')}</div>
    </div>`;
  } else if (layout === 'table') {
    const tbl = slide.table || { headers: [], rows: [] };
    const img = slide.image && slide.image.dataUri
      ? `<div class="side-img"><img src="${htmlEscape(slide.image.dataUri)}" alt="visual"/></div>`
      : '';
    bodyHtml = `<div class="table-layout ${img ? 'has-img' : ''}">
      <table class="deck-table" style="border-color:#${theme.border}">
        <thead><tr style="background:#${theme.primary};color:${theme.dark ? '#0B1120' : '#fff'}">${(tbl.headers || []).map((h) => `<th>${htmlEscape(h)}</th>`).join('')}</tr></thead>
        <tbody>${(tbl.rows || []).map((r, ri) => `<tr style="background:#${ri % 2 === 0 ? theme.surface : theme.surfaceAlt}">${r.map((c) => `<td>${htmlEscape(c)}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
      ${img}
    </div>`;
  } else {
    const cards = (slide.cards && slide.cards.length) ? slide.cards.slice(0, 4) : [];
    const img = slide.image && slide.image.dataUri
      ? `<div class="side-img"><img src="${htmlEscape(slide.image.dataUri)}" alt="visual"/></div>`
      : '';
    const bottom = !img && slide.bullets && slide.bullets.length
      ? `<div class="insight-bar" style="background:#${theme.surfaceAlt};border-color:#${theme.border}"><ul>${slide.bullets.slice(0, 2).map((b) => `<li>${htmlEscape(b)}</li>`).join('')}</ul></div>`
      : '';
    bodyHtml = `<div class="cards-wrap ${img ? 'has-img' : ''}">
      <div class="cards-grid">${cards.map((c, i) => `
        <div class="info-card" style="background:#${theme.surface};border-color:#${theme.border}">
          <span class="card-badge" style="background:#${i % 2 === 0 ? theme.primary : theme.accent};color:${theme.dark ? '#0B1120' : '#fff'}">${htmlEscape(c.badge || String(i + 1).padStart(2, '0'))}</span>
          <h3>${htmlEscape(c.title)}</h3>
          <p style="color:#${theme.muted}">${htmlEscape(c.body)}</p>
        </div>`).join('')}</div>
      ${img}
    </div>${bottom}`;
  }

  return `
    <section class="slide slide-content" data-index="${idx}" style="background:${bg};color:${fg}">
      <div class="top-bar" style="background:#${theme.primary}"></div>
      <div class="slide-header" style="border-bottom-color:#${theme.border}">
        ${slide.tag ? `<span class="tag-pill" style="background:#${theme.surfaceAlt};color:#${theme.primary};border-color:#${theme.border}">${htmlEscape(slide.tag)}</span>` : ''}
        <h2>${htmlEscape(slide.title)}</h2>
        ${slide.subtitle ? `<p class="slide-sub" style="color:#${theme.muted}">${htmlEscape(slide.subtitle)}</p>` : ''}
      </div>
      <div class="slide-body">${bodyHtml}</div>
      <div class="slide-footer" style="color:#${theme.muted}">
        <span>${htmlEscape(deck.title)} · ${htmlEscape(deck.author)}</span>
        <span style="color:#${theme.primary};font-weight:700">${pageBadge}</span>
      </div>
    </section>`;
}

function exportHtmlDeck(rawDeck) {
  const deck = normalizeDeck(rawDeck);
  const theme = getTheme(deck.themeId);
  const slidesHtml = deck.slides.map((s, i) => renderHtmlSlide(s, theme, i, deck.slides.length, deck)).join('\n');
  const notesJson = JSON.stringify(deck.slides.map((s) => s.notes || '')).replace(/<\/script/gi, '<\\/script');

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${htmlEscape(deck.title)}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    html,body{height:100%;background:#090d16;color:#f8fafc;font-family:"Microsoft YaHei","PingFang SC",system-ui,sans-serif;overflow:hidden}
    .stage{width:100vw;height:100vh;display:flex;align-items:center;justify-content:center;padding:24px 24px 68px}
    .viewport{position:relative;width:min(94vw, calc((100vh - 96px) * 16 / 9));aspect-ratio:16/9;border-radius:14px;overflow:hidden;box-shadow:0 24px 70px rgba(0,0,0,.55)}
    .slide{position:absolute;inset:0;display:none;flex-direction:column;padding:38px 52px 44px;overflow:hidden}
    .slide.active{display:flex}
    .top-bar{position:absolute;top:0;left:0;right:0;height:6px}
    .pill,.tag-pill{display:inline-flex;align-items:center;padding:5px 14px;border-radius:999px;font-size:12px;font-weight:700;letter-spacing:.04em}
    .tag-pill{border:1px solid transparent;margin-bottom:8px}
    .slide-cover{justify-content:center;padding:64px 72px}
    .cover-deco{position:absolute;right:0;top:0;bottom:0;width:30%;background:rgba(255,255,255,.06)}
    .cover-accent-bar{position:absolute;left:52px;top:24%;bottom:24%;width:7px;border-radius:4px}
    .cover-body{position:relative;z-index:2;display:flex;align-items:center;gap:36px;padding-left:24px}
    .cover-left{flex:1}
    .slide-cover h1{font-size:clamp(28px,3.6vw,48px);line-height:1.18;margin:18px 0 16px}
    .slide-cover .subtitle{font-size:clamp(14px,1.5vw,20px);opacity:.88;line-height:1.5;max-width:740px}
    .cover-meta{margin-top:42px;font-size:14px;opacity:.75}
    .cover-img{width:34%;max-height:360px;display:flex;align-items:center;justify-content:center}
    .cover-img img,.side-img img{max-width:100%;max-height:100%;border-radius:12px;object-fit:contain;box-shadow:0 12px 30px rgba(0,0,0,.25)}
    .slide-closing{justify-content:center;align-items:center;text-align:center}
    .slide-closing h1{font-size:clamp(30px,4vw,52px);margin:20px 0 14px}
    .slide-closing .subtitle{font-size:18px;opacity:.85}
    .closing-extra{margin-top:26px;font-size:14px;opacity:.75}
    .slide-header{padding-bottom:14px;border-bottom:1px solid transparent;margin-bottom:20px}
    .slide-header h2{font-size:clamp(20px,2.3vw,30px);line-height:1.25}
    .slide-sub{font-size:14px;margin-top:6px}
    .slide-body{flex:1;display:flex;flex-direction:column;gap:14px;min-height:0}
    .slide-footer{position:absolute;left:52px;right:52px;bottom:14px;display:flex;justify-content:space-between;font-size:12px}
    .toc-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:16px;flex:1;align-content:center}
    .toc-item{display:flex;align-items:center;gap:16px;padding:18px 20px;border-radius:12px;border:1px solid transparent}
    .toc-num{width:44px;height:40px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:18px;flex:none}
    .toc-label{font-size:17px;font-weight:700}
    .compare-grid{position:relative;display:grid;grid-template-columns:1fr 1fr;gap:28px;flex:1}
    .cmp-col{border:1px solid transparent;border-radius:14px;padding:18px 22px;display:flex;flex-direction:column;gap:14px}
    .cmp-head{padding:12px 16px;border-radius:10px;font-size:17px;font-weight:700}
    .cmp-col ul,.insight-bar ul{list-style:none;display:flex;flex-direction:column;gap:10px;font-size:15px;line-height:1.5}
    .cmp-col li::before,.insight-bar li::before{content:"▪ ";font-weight:700}
    .vs-badge{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:48px;height:48px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;box-shadow:0 8px 20px rgba(0,0,0,.2)}
    .kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:16px;flex:1}
    .kpi-card{border:1px solid transparent;border-radius:14px;padding:22px;display:flex;flex-direction:column;justify-content:center;gap:10px}
    .kpi-bar{width:40px;height:5px;border-radius:3px}
    .kpi-val{font-size:clamp(26px,3.2vw,42px);font-weight:800;line-height:1.1}
    .kpi-label{font-size:15px;font-weight:700}
    .kpi-delta{display:inline-flex;align-self:flex-start;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700}
    .insight-bar{border:1px solid transparent;border-radius:12px;padding:14px 20px}
    .timeline-wrap{position:relative;flex:1;display:flex;flex-direction:column;justify-content:center}
    .timeline-axis{position:absolute;left:8%;right:8%;top:78px;height:4px;border-radius:2px}
    .timeline-grid{position:relative;z-index:2;display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:16px}
    .tl-step{display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center}
    .tl-time{padding:5px 14px;border-radius:999px;border:1px solid transparent;font-size:12px;font-weight:700}
    .tl-node{width:38px;height:38px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px}
    .tl-card{width:100%;flex:1;border:1px solid transparent;border-radius:12px;padding:18px 14px}
    .tl-card h3{font-size:16px;margin-bottom:8px}
    .tl-card p{font-size:13px;line-height:1.5}
    .table-layout,.cards-wrap{display:flex;gap:20px;flex:1;min-height:0}
    .deck-table{flex:1;width:100%;border-collapse:collapse;border-radius:10px;overflow:hidden;border:1px solid transparent;font-size:14px}
    .deck-table th,.deck-table td{padding:12px 14px;text-align:left;border:1px solid rgba(148,163,184,.25)}
    .cards-grid{flex:1;display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:16px}
    .cards-wrap.has-img .cards-grid{grid-template-columns:1fr}
    .side-img{width:32%;display:flex;align-items:center;justify-content:center}
    .info-card{border:1px solid transparent;border-radius:14px;padding:20px;display:flex;flex-direction:column;gap:10px}
    .card-badge{width:40px;height:30px;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;font-weight:800;font-size:13px}
    .info-card h3{font-size:18px}
    .info-card p{font-size:14px;line-height:1.55}
    .controls{position:fixed;bottom:14px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;background:rgba(15,23,42,.88);border:1px solid rgba(148,163,184,.25);padding:8px 14px;border-radius:999px;backdrop-filter:blur(10px);z-index:20}
    .controls button{background:#1e293b;color:#f8fafc;border:1px solid rgba(148,163,184,.25);padding:6px 12px;border-radius:999px;cursor:pointer;font-size:12px}
    .controls button:hover{background:#334155}
    .notes-panel{position:fixed;right:20px;bottom:72px;width:360px;max-height:180px;overflow:auto;background:rgba(15,23,42,.95);border:1px solid rgba(148,163,184,.3);border-radius:12px;padding:12px 14px;font-size:13px;line-height:1.55;display:none;z-index:20}
    .notes-panel.open{display:block}
  </style>
</head>
<body>
  <div class="stage">
    <div class="viewport">${slidesHtml}</div>
  </div>
  <div id="notesPanel" class="notes-panel"></div>
  <div class="controls">
    <button id="prevBtn">← 上一页</button>
    <span id="counter" style="font-size:12px;min-width:64px;text-align:center">1 / ${deck.slides.length}</span>
    <button id="nextBtn">下一页 →</button>
    <button id="notesBtn">演讲备注</button>
    <button id="fsBtn">全屏放映</button>
  </div>
  <script>
    const notes = ${notesJson};
    const slides = Array.from(document.querySelectorAll('.slide'));
    let cur = 0;
    const counter = document.getElementById('counter');
    const notesPanel = document.getElementById('notesPanel');
    function show(i){
      cur = Math.max(0, Math.min(slides.length - 1, i));
      slides.forEach((s, idx) => s.classList.toggle('active', idx === cur));
      counter.textContent = (cur + 1) + ' / ' + slides.length;
      notesPanel.textContent = notes[cur] || '（本页暂无演讲备注）';
    }
    document.getElementById('prevBtn').onclick = () => show(cur - 1);
    document.getElementById('nextBtn').onclick = () => show(cur + 1);
    document.getElementById('notesBtn').onclick = () => notesPanel.classList.toggle('open');
    document.getElementById('fsBtn').onclick = () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
      else document.exitFullscreen().catch(() => {});
    };
    document.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') show(cur + 1);
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') show(cur - 1);
      if (e.key === 'n' || e.key === 'N') notesPanel.classList.toggle('open');
    });
    show(0);
  </script>
</body>
</html>`;
}

function exportMarkdownDeck(rawDeck) {
  const deck = normalizeDeck(rawDeck);
  const lines = [
    `# ${deck.title}`,
    deck.subtitle ? `\n> ${deck.subtitle}` : '',
    `\n- 主题配色：\`${deck.themeId}\``,
    `- 汇报人：${deck.author}`,
    `- 日期：${deck.date}`,
    `- 总页数：${deck.slides.length} 页`,
    ''
  ];

  deck.slides.forEach((s, i) => {
    lines.push(`---`);
    lines.push(`## 第 ${i + 1} 页 · [${s.layout}] ${s.title}`);
    if (s.subtitle) lines.push(`\n*${s.subtitle}*`);
    lines.push('');

    if (s.layout === 'cards' && s.cards && s.cards.length) {
      s.cards.forEach((c) => lines.push(`- **${c.title}**：${c.body}`));
    }
    if (s.layout === 'compare' && s.compare) {
      lines.push(`### ${s.compare.leftTitle}`);
      (s.compare.leftItems || []).forEach((it) => lines.push(`- ${it}`));
      lines.push(`### ${s.compare.rightTitle}`);
      (s.compare.rightItems || []).forEach((it) => lines.push(`- ${it}`));
    }
    if (s.layout === 'kpi' && s.kpis && s.kpis.length) {
      s.kpis.forEach((k) => lines.push(`- **${k.value}** — ${k.label}${k.delta ? ` (${k.delta})` : ''}`));
    }
    if (s.layout === 'timeline' && s.timeline && s.timeline.length) {
      s.timeline.forEach((t) => lines.push(`- **${t.time} · ${t.title}**：${t.desc}`));
    }
    if (s.layout === 'table' && s.table && s.table.headers && s.table.headers.length) {
      lines.push(`| ${s.table.headers.join(' | ')} |`);
      lines.push(`| ${s.table.headers.map(() => '---').join(' | ')} |`);
      (s.table.rows || []).forEach((r) => lines.push(`| ${r.join(' | ')} |`));
    }
    if (s.bullets && s.bullets.length && s.layout !== 'compare') {
      lines.push('');
      s.bullets.forEach((b) => lines.push(`- ${b}`));
    }
    if (s.notes) {
      lines.push('');
      lines.push(`> 演讲备注：${s.notes}`);
    }
    lines.push('');
  });

  return lines.join('\n');
}

function extractTextFromFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const buf = fs.readFileSync(filePath);

  if (ext === '.docx') {
    const entries = readZipEntries(buf);
    const docXml = entries.get('word/document.xml');
    if (!docXml) throw new Error('无效的 DOCX 文件（缺少 word/document.xml）');
    const xml = docXml.toString('utf8');
    const paras = xml.split(/<\/w:p>/i).map((chunk) => {
      const texts = [];
      const re = /<w:t[^>]*>([\s\S]*?)<\/w:t>/gi;
      let m;
      while ((m = re.exec(chunk)) !== null) {
        texts.push(m[1]
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'"));
      }
      return texts.join('').trim();
    }).filter(Boolean);
    return paras.join('\n\n');
  }

  if (ext === '.pdf') {
    // Lightweight pure-Node PDF literal text extractor for uncompressed/simple text streams
    const latin = buf.toString('latin1');
    const chunks = [];
    const tjRe = /\(([^()\\]{2,240})\)\s*Tj/g;
    let m;
    while ((m = tjRe.exec(latin)) !== null) {
      const cleaned = m[1].replace(/[^\x20-\x7E\u4E00-\u9FFF]/g, ' ').trim();
      if (cleaned.length >= 2) chunks.push(cleaned);
    }
    if (!chunks.length) {
      throw new Error('该 PDF 为扫描件或压缩字体流，建议先复制正文或转为 Markdown / DOCX 后导入');
    }
    return chunks.join('\n');
  }

  return buf.toString('utf8').replace(/^\uFEFF/, '');
}

module.exports = {
  htmlEscape,
  exportHtmlDeck,
  exportMarkdownDeck,
  extractTextFromFile
};
