'use strict';

/**
 * Pure-Node Zero-Dependency Native Editable `.pptx` (OOXML PresentationML) Builder.
 *
 * Generates 100% standards-compliant `.pptx` archives that open cleanly in Microsoft PowerPoint,
 * WPS Office, LibreOffice Impress, and Apple Keynote with full native editability:
 *  - 16:9 widescreen slides (13.333 in × 7.5 in = 12192000 × 6858000 EMU)
 *  - Dynamic Theme (ppt/theme/theme1.xml) + SlideMaster + SlideLayout + NotesMaster
 *  - All 8 rich layouts: cover, toc, compare, cards, kpi, timeline, table, closing
 *  - Native editable shapes, rounded cards, accent bars, connector lines, bullet lists,
 *    native <a:tbl> tables, KPI metric cards, embedded PNG/JPEG images (aspect-ratio preserved),
 *    and ppt/notesSlides/ speaker notes!
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { getTheme, normalizeDeck } = require('./themes');

const EMU_PER_INCH = 914400;
const SLIDE_W = 12192000; // 13.333 in (16:9)
const SLIDE_H = 6858000;  // 7.5 in
const NOTES_W = 6858000;  // 7.5 in
const NOTES_H = 9144000;  // 10.0 in

const inToEmu = (inches) => Math.round(inches * EMU_PER_INCH);

// ---------------- XML Utilities ----------------

function xmlEscape(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function cleanHex(hex, fallback = '1D4ED8') {
  const s = String(hex || '').replace(/^#/, '').trim().toUpperCase();
  return /^[0-9A-F]{6}$/.test(s) ? s : fallback;
}

// ---------------- Pure-Node ZIP Builder & Reader ----------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  return { dosDate, dosTime };
}

function buildZip(entries) {
  const { dosDate, dosTime } = dosDateTime();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const name = String(entry.name || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBuf = Buffer.from(name, 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data || ''), 'utf8');
    const crc = crc32(raw);

    let method = 8;
    let compressed = zlib.deflateRawSync(raw, { level: 6 });
    if (compressed.length >= raw.length) {
      method = 0;
      compressed = raw;
    }

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + compressed.length;
  }

  const centralSize = centralParts.reduce((sum, b) => sum + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function readZipEntries(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.length < 22) throw new Error('无效的 ZIP/PPTX 文件（长度不足）');
  let eocd = -1;
  const minPos = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('无效的 ZIP/PPTX 文件（缺少 EOCD）');
  const total = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);

  const map = new Map();
  let pos = cdOffset;
  const end = cdOffset + cdSize;
  for (let i = 0; i < total && pos + 46 <= end; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');

    const lNameLen = buf.readUInt16LE(localOffset + 26);
    const lExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const compBuf = buf.subarray(dataStart, dataStart + compSize);
    const data = method === 8 ? zlib.inflateRawSync(compBuf) : Buffer.from(compBuf);
    map.set(name, data);

    pos += 46 + nameLen + extraLen + commentLen;
  }
  return map;
}

// ---------------- Embedded Image Parsing ----------------

function decodeImageDataUri(imageObj) {
  if (!imageObj || typeof imageObj !== 'object' || !imageObj.dataUri) return null;
  const m = String(imageObj.dataUri).match(/^data:(image\/(?:png|jpeg|jpg));base64,(.+)$/is);
  if (!m) return null;
  const mime = m[1].toLowerCase();
  const ext = mime.includes('png') ? 'png' : 'jpeg';
  const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (buf.length < 16) return null;
  const dims = probeImageDimensions(buf, ext);
  return { ext, mime: ext === 'png' ? 'image/png' : 'image/jpeg', buffer: buf, width: dims.width, height: dims.height };
}

function probeImageDimensions(buf, ext) {
  try {
    if (ext === 'png' && buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) {
      return { width: buf.readUInt32BE(16) || 800, height: buf.readUInt32BE(20) || 600 };
    }
    if (ext === 'jpeg' && buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i++; continue; }
        const marker = buf[i + 1];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
          const h = buf.readUInt16BE(i + 5);
          const w = buf.readUInt16BE(i + 7);
          if (w > 0 && h > 0) return { width: w, height: h };
          break;
        }
        const segLen = buf.readUInt16BE(i + 2);
        if (segLen < 2) break;
        i += 2 + segLen;
      }
    }
  } catch (_) { /* ignore */ }
  return { width: 800, height: 600 };
}

function fitRect(boxX, boxY, boxW, boxH, imgW, imgH) {
  const ratio = (imgW || 16) / (imgH || 9);
  const boxRatio = boxW / boxH;
  let w = boxW;
  let h = boxH;
  if (ratio > boxRatio) {
    h = Math.round(boxW / ratio);
  } else {
    w = Math.round(boxH * ratio);
  }
  return {
    x: boxX + Math.round((boxW - w) / 2),
    y: boxY + Math.round((boxH - h) / 2),
    w,
    h
  };
}

// ---------------- OOXML Shape & Text Primitives ----------------

function fontXml(fontName) {
  const f = xmlEscape(fontName || 'Microsoft YaHei');
  return `<a:latin typeface="${f}"/><a:ea typeface="${f}"/><a:cs typeface="${f}"/>`;
}

function solidFillXml(hex, alphaPct) {
  if (!hex || hex === 'none') return '<a:noFill/>';
  const alpha = alphaPct !== undefined && alphaPct < 100
    ? `<a:alpha val="${Math.round(alphaPct * 1000)}"/>`
    : '';
  return `<a:solidFill><a:srgbClr val="${cleanHex(hex)}">${alpha}</a:srgbClr></a:solidFill>`;
}

function lineXml(hex, widthPt = 1, alphaPct) {
  if (!hex || hex === 'none') return '<a:ln><a:noFill/></a:ln>';
  const w = Math.round((widthPt || 1) * 12700);
  return `<a:ln w="${w}">${solidFillXml(hex, alphaPct)}</a:ln>`;
}

function paragraphXml(text, opts = {}) {
  const algn = opts.align || 'l';
  const sz = Math.round((opts.fontSize || 16) * 100);
  const bold = opts.bold ? ' b="1"' : ' b="0"';
  const italic = opts.italic ? ' i="1"' : '';
  const color = cleanHex(opts.color || '0F172A');
  const font = opts.font || 'Microsoft YaHei';
  const spaceAfter = opts.spaceAfter !== undefined ? `<a:spcAft><a:spcPts val="${Math.round(opts.spaceAfter * 100)}"/></a:spcAft>` : '';
  const spaceBefore = opts.spaceBefore !== undefined ? `<a:spcBef><a:spcPts val="${Math.round(opts.spaceBefore * 100)}"/></a:spcBef>` : '';
  const lineSpc = opts.lineSpacing ? `<a:lnSpc><a:spcPct val="${Math.round(opts.lineSpacing * 1000)}"/></a:lnSpc>` : '';
  const bullet = opts.bullet
    ? `<a:buClr><a:srgbClr val="${cleanHex(opts.bulletColor || color)}"/></a:buClr><a:buChar char="${xmlEscape(opts.bullet)}"/>`
    : '<a:buNone/>';
  const marL = opts.bullet ? ` marL="240000" indent="-240000"` : '';

  const lines = String(text === null || text === undefined ? '' : text).split(/\r?\n/);
  return lines.map((line) => [
    `<a:p>`,
    `<a:pPr algn="${algn}"${marL}>${lineSpc}${spaceBefore}${spaceAfter}${bullet}</a:pPr>`,
    line
      ? `<a:r><a:rPr lang="zh-CN" altLang="en-US" sz="${sz}"${bold}${italic} dirty="0"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill>${fontXml(font)}</a:rPr><a:t>${xmlEscape(line)}</a:t></a:r>`
      : `<a:endParaRPr lang="zh-CN" altLang="en-US" sz="${sz}" dirty="0"/>`,
    `</a:p>`
  ].join('')).join('');
}

function makeShapeXml(id, opts) {
  const x = Math.round(opts.x);
  const y = Math.round(opts.y);
  const w = Math.max(1, Math.round(opts.w));
  const h = Math.max(1, Math.round(opts.h));
  const geom = opts.geom || 'rect';
  const avLst = geom === 'roundRect'
    ? `<a:avLst><a:gd name="adj" fmla="val ${opts.radius !== undefined ? opts.radius : 8000}"/></a:avLst>`
    : '<a:avLst/>';
  const name = xmlEscape(opts.name || `Shape ${id}`);
  const fill = solidFillXml(opts.fill || 'none', opts.fillAlpha);
  const border = lineXml(opts.stroke || 'none', opts.strokeWidth || 1, opts.strokeAlpha);
  const anchor = opts.valign || 't'; // t | ctr | b
  const lIns = opts.padX !== undefined ? opts.padX : inToEmu(0.14);
  const tIns = opts.padY !== undefined ? opts.padY : inToEmu(0.1);
  const paragraphs = Array.isArray(opts.paragraphs) && opts.paragraphs.length
    ? opts.paragraphs.join('')
    : (opts.text !== undefined
      ? paragraphXml(opts.text, opts)
      : '<a:p><a:endParaRPr lang="zh-CN" sz="1200"/></a:p>');

  return [
    `<p:sp>`,
    `<p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr${opts.txBox ? ' txBox="1"' : ''}/><p:nvPr/></p:nvSpPr>`,
    `<p:spPr>`,
    `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`,
    `<a:prstGeom prst="${geom}">${avLst}</a:prstGeom>`,
    fill,
    border,
    `</p:spPr>`,
    `<p:txBody>`,
    `<a:bodyPr wrap="square" lIns="${lIns}" tIns="${tIns}" rIns="${lIns}" bIns="${tIns}" anchor="${anchor}"/>`,
    `<a:lstStyle/>`,
    paragraphs,
    `</p:txBody>`,
    `</p:sp>`
  ].join('');
}

function makePictureXml(id, rId, x, y, w, h, name = 'Image') {
  return [
    `<p:pic>`,
    `<p:nvPicPr>`,
    `<p:cNvPr id="${id}" name="${xmlEscape(name)}"/>`,
    `<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr>`,
    `<p:nvPr/>`,
    `</p:nvPicPr>`,
    `<p:blipFill>`,
    `<a:blip r:embed="${rId}"/>`,
    `<a:stretch><a:fillRect/></a:stretch>`,
    `</p:blipFill>`,
    `<p:spPr>`,
    `<a:xfrm><a:off x="${Math.round(x)}" y="${Math.round(y)}"/><a:ext cx="${Math.max(1, Math.round(w))}" cy="${Math.max(1, Math.round(h))}"/></a:xfrm>`,
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`,
    `</p:spPr>`,
    `</p:pic>`
  ].join('');
}

function makeTableXml(id, opts) {
  const { x, y, w, h, headers, rows, theme } = opts;
  const colCount = Math.max(1, headers.length);
  const colW = Math.floor(w / colCount);
  const allRows = [headers, ...rows];
  const rowCount = allRows.length;
  const headerH = Math.min(inToEmu(0.68), Math.floor(h / Math.max(2, rowCount)));
  const bodyRowH = Math.max(inToEmu(0.45), Math.floor((h - headerH) / Math.max(1, rows.length)));

  const gridCols = Array.from({ length: colCount }, () => `<a:gridCol w="${colW}"/>`).join('');
  const borderColor = cleanHex(theme.border);

  const cellBorder = (tag) => `<a:${tag} w="9525" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:srgbClr val="${borderColor}"/></a:solidFill></a:${tag}>`;

  const rowsXml = allRows.map((cells, rIdx) => {
    const isHeader = rIdx === 0;
    const rowH = isHeader ? headerH : bodyRowH;
    const fillHex = isHeader
      ? cleanHex(theme.primary)
      : (rIdx % 2 === 1 ? cleanHex(theme.surface) : cleanHex(theme.surfaceAlt));
    const textHex = isHeader
      ? (theme.dark ? '0B1120' : 'FFFFFF')
      : cleanHex(theme.text);

    const cellsXml = Array.from({ length: colCount }, (_, cIdx) => {
      const val = cells[cIdx] !== undefined ? String(cells[cIdx]) : '';
      return [
        `<a:tc>`,
        `<a:txBody>`,
        `<a:bodyPr/>`,
        `<a:lstStyle/>`,
        paragraphXml(val, {
          align: cIdx === 0 ? 'l' : 'ctr',
          fontSize: isHeader ? 14 : 13,
          bold: isHeader || cIdx === 0,
          color: textHex,
          font: isHeader ? theme.titleFont : theme.bodyFont
        }),
        `</a:txBody>`,
        `<a:tcPr marL="120000" marR="120000" marT="75000" marB="75000" anchor="ctr">`,
        cellBorder('lnL'), cellBorder('lnR'), cellBorder('lnT'), cellBorder('lnB'),
        solidFillXml(fillHex),
        `</a:tcPr>`,
        `</a:tc>`
      ].join('');
    }).join('');

    return `<a:tr h="${rowH}">${cellsXml}</a:tr>`;
  }).join('');

  return [
    `<p:graphicFrame>`,
    `<p:nvGraphicFramePr>`,
    `<p:cNvPr id="${id}" name="DataTable ${id}"/>`,
    `<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr>`,
    `<p:nvPr/>`,
    `</p:nvGraphicFramePr>`,
    `<p:xfrm><a:off x="${Math.round(x)}" y="${Math.round(y)}"/><a:ext cx="${Math.round(w)}" cy="${Math.round(h)}"/></p:xfrm>`,
    `<a:graphic>`,
    `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">`,
    `<a:tbl>`,
    `<a:tblPr firstRow="1" bandRow="1"/>`,
    `<a:tblGrid>${gridCols}</a:tblGrid>`,
    rowsXml,
    `</a:tbl>`,
    `</a:graphicData>`,
    `</a:graphic>`,
    `</p:graphicFrame>`
  ].join('');
}

// ---------------- 8 Layout Renderers ----------------

function renderHeaderAndFooter(shapes, nextId, slide, theme, slideIndex, totalSlides, deck) {
  // Top thin accent bar
  shapes.push(makeShapeXml(nextId(), {
    name: 'Top Accent Strip',
    x: 0, y: 0, w: SLIDE_W, h: inToEmu(0.08),
    fill: theme.primary
  }));

  // Tag pill
  if (slide.tag) {
    shapes.push(makeShapeXml(nextId(), {
      name: 'Section Tag',
      x: inToEmu(0.65), y: inToEmu(0.36), w: inToEmu(2.8), h: inToEmu(0.34),
      geom: 'roundRect', radius: 40000,
      fill: theme.surfaceAlt,
      stroke: theme.border,
      strokeWidth: 0.75,
      text: slide.tag,
      fontSize: 11, bold: true, color: theme.primary,
      font: theme.bodyFont, align: 'l', valign: 'ctr',
      padX: inToEmu(0.14), padY: inToEmu(0.02)
    }));
  }

  // Main slide title
  shapes.push(makeShapeXml(nextId(), {
    name: 'Slide Title',
    txBox: true,
    x: inToEmu(0.65), y: inToEmu(0.76), w: inToEmu(11.8), h: inToEmu(0.68),
    text: slide.title,
    fontSize: 28, bold: true, color: theme.text,
    font: theme.titleFont, align: 'l', valign: 'ctr',
    padX: 0, padY: 0
  }));

  // Subtitle
  if (slide.subtitle) {
    shapes.push(makeShapeXml(nextId(), {
      name: 'Slide Subtitle',
      txBox: true,
      x: inToEmu(0.65), y: inToEmu(1.44), w: inToEmu(11.8), h: inToEmu(0.42),
      text: slide.subtitle,
      fontSize: 14, color: theme.muted,
      font: theme.bodyFont, align: 'l', valign: 't',
      padX: 0, padY: 0
    }));
  }

  // Divider line
  shapes.push(makeShapeXml(nextId(), {
    name: 'Header Divider',
    x: inToEmu(0.65), y: inToEmu(1.94), w: inToEmu(12.03), h: inToEmu(0.02),
    fill: theme.border
  }));

  // Footer
  shapes.push(makeShapeXml(nextId(), {
    name: 'Footer Deck Title',
    txBox: true,
    x: inToEmu(0.65), y: inToEmu(7.04), w: inToEmu(9.0), h: inToEmu(0.32),
    text: `${deck.title}  ·  ${deck.author}`,
    fontSize: 10, color: theme.muted,
    font: theme.bodyFont, align: 'l', valign: 'ctr',
    padX: 0, padY: 0
  }));

  shapes.push(makeShapeXml(nextId(), {
    name: 'Page Number',
    txBox: true,
    x: inToEmu(11.2), y: inToEmu(7.04), w: inToEmu(1.48), h: inToEmu(0.32),
    text: `${String(slideIndex + 1).padStart(2, '0')} / ${String(totalSlides).padStart(2, '0')}`,
    fontSize: 10, bold: true, color: theme.primary,
    font: theme.bodyFont, align: 'r', valign: 'ctr',
    padX: 0, padY: 0
  }));
}

function buildSlideContentXml(slide, theme, slideIndex, totalSlides, deck, imageMeta) {
  let idCounter = 2;
  const nextId = () => idCounter++;
  const shapes = [];
  const layout = slide.layout || 'cards';

  const isDarkHero = layout === 'cover' || layout === 'closing';
  const bgColor = isDarkHero ? cleanHex(theme.coverBg) : cleanHex(theme.bg);

  if (layout === 'cover') {
    // Decorative geometric blocks on right side
    shapes.push(makeShapeXml(nextId(), {
      name: 'Cover Accent Panel',
      x: inToEmu(9.4), y: 0, w: inToEmu(3.933), h: SLIDE_H,
      fill: theme.primary, fillAlpha: 22
    }));
    shapes.push(makeShapeXml(nextId(), {
      name: 'Cover Circle Accent',
      geom: 'ellipse',
      x: inToEmu(9.8), y: inToEmu(1.1), w: inToEmu(3.1), h: inToEmu(3.1),
      fill: theme.accent, fillAlpha: 28
    }));
    shapes.push(makeShapeXml(nextId(), {
      name: 'Cover Vertical Bar',
      x: inToEmu(0.85), y: inToEmu(1.65), w: inToEmu(0.11), h: inToEmu(3.6),
      fill: theme.accent
    }));

    // Tag badge
    shapes.push(makeShapeXml(nextId(), {
      name: 'Cover Badge',
      geom: 'roundRect', radius: 45000,
      x: inToEmu(1.2), y: inToEmu(1.65), w: inToEmu(3.4), h: inToEmu(0.42),
      fill: theme.primary,
      text: slide.tag || 'PRESENTATION',
      fontSize: 12, bold: true, color: 'FFFFFF',
      font: theme.bodyFont, align: 'ctr', valign: 'ctr'
    }));

    // Main Title
    const titleW = imageMeta ? inToEmu(6.9) : inToEmu(8.2);
    shapes.push(makeShapeXml(nextId(), {
      name: 'Cover Title',
      txBox: true,
      x: inToEmu(1.2), y: inToEmu(2.25), w: titleW, h: inToEmu(2.0),
      text: slide.title,
      fontSize: 42, bold: true, color: theme.coverText,
      font: theme.titleFont, align: 'l', valign: 'ctr', lineSpacing: 118,
      padX: 0, padY: 0
    }));

    // Subtitle
    shapes.push(makeShapeXml(nextId(), {
      name: 'Cover Subtitle',
      txBox: true,
      x: inToEmu(1.2), y: inToEmu(4.35), w: titleW, h: inToEmu(1.0),
      text: slide.subtitle || deck.subtitle || '智能生成 · 100% 原生可编辑演示文稿',
      fontSize: 18, color: theme.coverText,
      font: theme.bodyFont, align: 'l', valign: 't', lineSpacing: 130,
      padX: 0, padY: 0
    }));

    // Author & Date bar
    shapes.push(makeShapeXml(nextId(), {
      name: 'Cover Meta',
      txBox: true,
      x: inToEmu(1.2), y: inToEmu(6.25), w: inToEmu(8.0), h: inToEmu(0.45),
      text: `${deck.author}    |    ${deck.date}`,
      fontSize: 13, color: theme.coverText,
      font: theme.bodyFont, align: 'l', valign: 'ctr',
      padX: 0, padY: 0
    }));

    if (imageMeta) {
      const box = fitRect(inToEmu(8.4), inToEmu(1.5), inToEmu(4.3), inToEmu(4.5), imageMeta.width, imageMeta.height);
      shapes.push(makePictureXml(nextId(), imageMeta.rId, box.x, box.y, box.w, box.h, 'Cover Image'));
    }
  } else if (layout === 'closing') {
    shapes.push(makeShapeXml(nextId(), {
      name: 'Closing Top Bar',
      x: 0, y: 0, w: SLIDE_W, h: inToEmu(0.14),
      fill: theme.accent
    }));
    shapes.push(makeShapeXml(nextId(), {
      name: 'Closing Glow Left',
      geom: 'ellipse',
      x: inToEmu(-1.2), y: inToEmu(4.4), w: inToEmu(4.2), h: inToEmu(4.2),
      fill: theme.primary, fillAlpha: 22
    }));
    shapes.push(makeShapeXml(nextId(), {
      name: 'Closing Glow Right',
      geom: 'ellipse',
      x: inToEmu(10.5), y: inToEmu(-0.8), w: inToEmu(3.8), h: inToEmu(3.8),
      fill: theme.accent, fillAlpha: 22
    }));

    shapes.push(makeShapeXml(nextId(), {
      name: 'Closing Tag',
      geom: 'roundRect', radius: 45000,
      x: inToEmu(5.16), y: inToEmu(2.05), w: inToEmu(3.0), h: inToEmu(0.42),
      fill: theme.primary,
      text: slide.tag || 'THANK YOU',
      fontSize: 12, bold: true, color: 'FFFFFF',
      font: theme.bodyFont, align: 'ctr', valign: 'ctr'
    }));

    shapes.push(makeShapeXml(nextId(), {
      name: 'Closing Title',
      txBox: true,
      x: inToEmu(1.2), y: inToEmu(2.7), w: inToEmu(10.93), h: inToEmu(1.4),
      text: slide.title || '感谢聆听 · 欢迎交流',
      fontSize: 44, bold: true, color: theme.coverText,
      font: theme.titleFont, align: 'ctr', valign: 'ctr'
    }));

    shapes.push(makeShapeXml(nextId(), {
      name: 'Closing Subtitle',
      txBox: true,
      x: inToEmu(1.6), y: inToEmu(4.25), w: inToEmu(10.13), h: inToEmu(0.85),
      text: slide.subtitle || `${deck.title}  ·  ${deck.author}`,
      fontSize: 18, color: theme.coverText,
      font: theme.bodyFont, align: 'ctr', valign: 'ctr'
    }));

    if (slide.bullets && slide.bullets.length) {
      shapes.push(makeShapeXml(nextId(), {
        name: 'Closing Footer Info',
        txBox: true,
        x: inToEmu(2.0), y: inToEmu(5.45), w: inToEmu(9.33), h: inToEmu(0.9),
        text: slide.bullets.join('   ·   '),
        fontSize: 13, color: theme.coverText,
        font: theme.bodyFont, align: 'ctr', valign: 'ctr'
      }));
    }
  } else {
    renderHeaderAndFooter(shapes, nextId, slide, theme, slideIndex, totalSlides, deck);

    if (layout === 'toc') {
      const items = (slide.bullets && slide.bullets.length)
        ? slide.bullets.slice(0, 6)
        : ['行业背景与核心挑战', '产品架构与解决方案', '关键成效与数据验证', '未来规划与合作展望'];
      const cols = items.length <= 3 ? 1 : 2;
      const rows = Math.ceil(items.length / cols);
      const startX = inToEmu(0.65);
      const startY = inToEmu(2.22);
      const gapX = inToEmu(0.45);
      const gapY = inToEmu(0.32);
      const totalW = inToEmu(12.03);
      const cardW = cols === 1 ? totalW : Math.floor((totalW - gapX) / 2);
      const cardH = Math.min(inToEmu(1.28), Math.floor((inToEmu(4.45) - gapY * (rows - 1)) / rows));

      items.forEach((item, i) => {
        const col = cols === 1 ? 0 : Math.floor(i / rows);
        const row = cols === 1 ? i : (i % rows);
        const cx = startX + col * (cardW + gapX);
        const cy = startY + row * (cardH + gapY);

        shapes.push(makeShapeXml(nextId(), {
          name: `TOC Card ${i + 1}`,
          geom: 'roundRect', radius: 10000,
          x: cx, y: cy, w: cardW, h: cardH,
          fill: theme.surface, stroke: theme.border, strokeWidth: 1
        }));
        shapes.push(makeShapeXml(nextId(), {
          name: `TOC Num ${i + 1}`,
          geom: 'roundRect', radius: 18000,
          x: cx + inToEmu(0.22), y: cy + Math.floor((cardH - inToEmu(0.62)) / 2),
          w: inToEmu(0.72), h: inToEmu(0.62),
          fill: i % 2 === 0 ? theme.primary : theme.accent,
          text: String(i + 1).padStart(2, '0'),
          fontSize: 18, bold: true, color: theme.dark ? '0B1120' : 'FFFFFF',
          font: theme.titleFont, align: 'ctr', valign: 'ctr'
        }));
        shapes.push(makeShapeXml(nextId(), {
          name: `TOC Text ${i + 1}`,
          txBox: true,
          x: cx + inToEmu(1.12), y: cy + inToEmu(0.12),
          w: cardW - inToEmu(1.32), h: cardH - inToEmu(0.24),
          text: item,
          fontSize: 17, bold: true, color: theme.text,
          font: theme.bodyFont, align: 'l', valign: 'ctr'
        }));
      });
    } else if (layout === 'compare') {
      const cmp = slide.compare || { leftTitle: '方案 A', leftItems: [], rightTitle: '方案 B', rightItems: [] };
      const colW = inToEmu(5.78);
      const colH = inToEmu(4.55);
      const leftX = inToEmu(0.65);
      const rightX = inToEmu(6.9);
      const topY = inToEmu(2.2);

      const renderCol = (cx, title, items, accentColor, label) => {
        shapes.push(makeShapeXml(nextId(), {
          name: `${label} Panel`,
          geom: 'roundRect', radius: 8000,
          x: cx, y: topY, w: colW, h: colH,
          fill: theme.surface, stroke: theme.border, strokeWidth: 1
        }));
        shapes.push(makeShapeXml(nextId(), {
          name: `${label} Header`,
          geom: 'roundRect', radius: 8000,
          x: cx + inToEmu(0.22), y: topY + inToEmu(0.22), w: colW - inToEmu(0.44), h: inToEmu(0.62),
          fill: accentColor,
          text: title,
          fontSize: 17, bold: true, color: theme.dark ? '0B1120' : 'FFFFFF',
          font: theme.titleFont, align: 'l', valign: 'ctr',
          padX: inToEmu(0.2), padY: inToEmu(0.04)
        }));

        const paras = (items.length ? items : ['点击编辑对比条目']).map((it) => paragraphXml(it, {
          fontSize: 15, color: theme.text, font: theme.bodyFont,
          bullet: '▪', bulletColor: accentColor, spaceAfter: 12, lineSpacing: 130
        }));
        shapes.push(makeShapeXml(nextId(), {
          name: `${label} Bullets`,
          txBox: true,
          x: cx + inToEmu(0.26), y: topY + inToEmu(1.02), w: colW - inToEmu(0.52), h: colH - inToEmu(1.22),
          paragraphs: paras, valign: 't', padX: inToEmu(0.06), padY: inToEmu(0.06)
        }));
      };

      renderCol(leftX, cmp.leftTitle, cmp.leftItems || [], theme.muted, 'Left');
      renderCol(rightX, cmp.rightTitle, cmp.rightItems || [], theme.primary, 'Right');

      // VS badge in center
      shapes.push(makeShapeXml(nextId(), {
        name: 'VS Badge',
        geom: 'ellipse',
        x: inToEmu(6.32), y: inToEmu(4.02), w: inToEmu(0.7), h: inToEmu(0.7),
        fill: theme.accent,
        text: 'VS',
        fontSize: 15, bold: true, color: theme.dark ? '0B1120' : 'FFFFFF',
        font: theme.titleFont, align: 'ctr', valign: 'ctr',
        padX: 0, padY: 0
      }));
    } else if (layout === 'kpi') {
      const kpis = (slide.kpis && slide.kpis.length) ? slide.kpis.slice(0, 4) : [
        { value: '98%', label: '核心指标', delta: '+12%' }
      ];
      const count = kpis.length;
      const gap = inToEmu(0.28);
      const totalW = inToEmu(12.03);
      const cardW = Math.floor((totalW - gap * (count - 1)) / count);
      const cardY = inToEmu(2.26);
      const cardH = inToEmu(2.65);

      kpis.forEach((k, idx) => {
        const cx = inToEmu(0.65) + idx * (cardW + gap);
        const accentHex = idx % 2 === 0 ? theme.primary : theme.accent;

        shapes.push(makeShapeXml(nextId(), {
          name: `KPI Card ${idx + 1}`,
          geom: 'roundRect', radius: 10000,
          x: cx, y: cardY, w: cardW, h: cardH,
          fill: theme.surface, stroke: theme.border, strokeWidth: 1
        }));
        shapes.push(makeShapeXml(nextId(), {
          name: `KPI Bar ${idx + 1}`,
          x: cx + inToEmu(0.24), y: cardY + inToEmu(0.22), w: inToEmu(0.55), h: inToEmu(0.08),
          fill: accentHex
        }));
        shapes.push(makeShapeXml(nextId(), {
          name: `KPI Value ${idx + 1}`,
          txBox: true,
          x: cx + inToEmu(0.2), y: cardY + inToEmu(0.45), w: cardW - inToEmu(0.4), h: inToEmu(0.95),
          text: k.value,
          fontSize: count >= 4 ? 34 : 40, bold: true, color: accentHex,
          font: theme.titleFont, align: 'l', valign: 'ctr', padX: 0, padY: 0
        }));
        shapes.push(makeShapeXml(nextId(), {
          name: `KPI Label ${idx + 1}`,
          txBox: true,
          x: cx + inToEmu(0.2), y: cardY + inToEmu(1.45), w: cardW - inToEmu(0.4), h: inToEmu(0.52),
          text: k.label,
          fontSize: 15, bold: true, color: theme.text,
          font: theme.bodyFont, align: 'l', valign: 'ctr', padX: 0, padY: 0
        }));
        if (k.delta) {
          shapes.push(makeShapeXml(nextId(), {
            name: `KPI Delta ${idx + 1}`,
            geom: 'roundRect', radius: 40000,
            x: cx + inToEmu(0.2), y: cardY + inToEmu(2.05), w: Math.min(cardW - inToEmu(0.4), inToEmu(2.0)), h: inToEmu(0.36),
            fill: theme.surfaceAlt,
            text: k.delta,
            fontSize: 11, bold: true, color: theme.primary,
            font: theme.bodyFont, align: 'l', valign: 'ctr', padX: inToEmu(0.12), padY: 0
          }));
        }
      });

      // Bottom takeaways panel
      const takeaways = (slide.bullets && slide.bullets.length)
        ? slide.bullets
        : ['以上指标反映了阶段性执行成果与核心业务增长趋势'];
      shapes.push(makeShapeXml(nextId(), {
        name: 'KPI Insights Box',
        geom: 'roundRect', radius: 8000,
        x: inToEmu(0.65), y: inToEmu(5.18), w: inToEmu(12.03), h: inToEmu(1.58),
        fill: theme.surfaceAlt, stroke: theme.border, strokeWidth: 1,
        paragraphs: takeaways.slice(0, 3).map((b) => paragraphXml(b, {
          fontSize: 14, color: theme.text, font: theme.bodyFont,
          bullet: '●', bulletColor: theme.primary, spaceAfter: 8, lineSpacing: 125
        })),
        valign: 'ctr', padX: inToEmu(0.28), padY: inToEmu(0.14)
      }));
    } else if (layout === 'timeline') {
      const steps = (slide.timeline && slide.timeline.length) ? slide.timeline.slice(0, 5) : [
        { time: '阶段 1', title: '规划启动', desc: '明确目标与核心指标' }
      ];
      const count = steps.length;
      const totalW = inToEmu(12.03);
      const startX = inToEmu(0.65);
      const gap = inToEmu(0.26);
      const colW = Math.floor((totalW - gap * (count - 1)) / count);
      const axisY = inToEmu(3.15);

      // Horizontal axis connector line
      shapes.push(makeShapeXml(nextId(), {
        name: 'Timeline Axis',
        x: startX + Math.floor(colW / 2), y: axisY,
        w: Math.max(inToEmu(1), totalW - colW), h: inToEmu(0.06),
        fill: theme.primary
      }));

      steps.forEach((st, idx) => {
        const cx = startX + idx * (colW + gap);
        const nodeColor = idx % 2 === 0 ? theme.primary : theme.accent;

        // Time pill above axis
        shapes.push(makeShapeXml(nextId(), {
          name: `Step Time ${idx + 1}`,
          geom: 'roundRect', radius: 40000,
          x: cx + Math.floor((colW - inToEmu(1.65)) / 2), y: inToEmu(2.26),
          w: inToEmu(1.65), h: inToEmu(0.42),
          fill: theme.surfaceAlt, stroke: nodeColor, strokeWidth: 1,
          text: st.time,
          fontSize: 12, bold: true, color: nodeColor,
          font: theme.bodyFont, align: 'ctr', valign: 'ctr'
        }));

        // Milestone circle node on axis
        shapes.push(makeShapeXml(nextId(), {
          name: `Step Node ${idx + 1}`,
          geom: 'ellipse',
          x: cx + Math.floor((colW - inToEmu(0.56)) / 2), y: axisY - inToEmu(0.25),
          w: inToEmu(0.56), h: inToEmu(0.56),
          fill: nodeColor,
          text: String(idx + 1),
          fontSize: 15, bold: true, color: theme.dark ? '0B1120' : 'FFFFFF',
          font: theme.titleFont, align: 'ctr', valign: 'ctr', padX: 0, padY: 0
        }));

        // Step detail card below axis
        shapes.push(makeShapeXml(nextId(), {
          name: `Step Card ${idx + 1}`,
          geom: 'roundRect', radius: 10000,
          x: cx, y: inToEmu(3.75), w: colW, h: inToEmu(2.9),
          fill: theme.surface, stroke: theme.border, strokeWidth: 1,
          paragraphs: [
            paragraphXml(st.title, {
              fontSize: 16, bold: true, color: theme.text, font: theme.titleFont,
              align: 'ctr', spaceAfter: 10
            }),
            paragraphXml(st.desc, {
              fontSize: 13, color: theme.muted, font: theme.bodyFont,
              align: 'ctr', lineSpacing: 135
            })
          ],
          valign: 't', padX: inToEmu(0.18), padY: inToEmu(0.24)
        }));
      });
    } else if (layout === 'table') {
      const tbl = slide.table || { headers: ['维度', '说明'], rows: [['条目', '内容']] };
      const tblW = imageMeta ? inToEmu(8.1) : inToEmu(12.03);
      shapes.push(makeTableXml(nextId(), {
        x: inToEmu(0.65), y: inToEmu(2.24),
        w: tblW, h: inToEmu(4.45),
        headers: tbl.headers,
        rows: tbl.rows,
        theme
      }));

      if (imageMeta) {
        const box = fitRect(inToEmu(8.98), inToEmu(2.24), inToEmu(3.7), inToEmu(4.45), imageMeta.width, imageMeta.height);
        shapes.push(makePictureXml(nextId(), imageMeta.rId, box.x, box.y, box.w, box.h, 'Slide Image'));
      }
    } else {
      // Default: 'cards' (3-card highlights + optional embedded image + bottom insights)
      const cards = (slide.cards && slide.cards.length) ? slide.cards.slice(0, 4) : [
        { badge: '01', title: '核心要点', body: '请编辑卡片内容' }
      ];
      const hasImage = !!imageMeta;
      const areaW = hasImage ? inToEmu(7.8) : inToEmu(12.03);
      const hasBottomStrip = !hasImage && slide.bullets && slide.bullets.length > 0;
      const cardY = inToEmu(2.22);
      const cardH = hasBottomStrip ? inToEmu(3.25) : inToEmu(4.45);

      if (hasImage) {
        // Stack cards vertically on left, image on right
        const gapY = inToEmu(0.2);
        const stackCount = Math.min(3, cards.length);
        const itemH = Math.floor((cardH - gapY * (stackCount - 1)) / stackCount);
        cards.slice(0, stackCount).forEach((card, i) => {
          const cy = cardY + i * (itemH + gapY);
          const accent = i % 2 === 0 ? theme.primary : theme.accent;
          shapes.push(makeShapeXml(nextId(), {
            name: `Card ${i + 1}`,
            geom: 'roundRect', radius: 10000,
            x: inToEmu(0.65), y: cy, w: areaW, h: itemH,
            fill: theme.surface, stroke: theme.border, strokeWidth: 1
          }));
          shapes.push(makeShapeXml(nextId(), {
            name: `Card Stripe ${i + 1}`,
            x: inToEmu(0.65), y: cy + inToEmu(0.18), w: inToEmu(0.08), h: itemH - inToEmu(0.36),
            fill: accent
          }));
          shapes.push(makeShapeXml(nextId(), {
            name: `Card Text ${i + 1}`,
            txBox: true,
            x: inToEmu(0.92), y: cy + inToEmu(0.12), w: areaW - inToEmu(0.45), h: itemH - inToEmu(0.24),
            paragraphs: [
              paragraphXml(`${card.badge ? card.badge + '  ' : ''}${card.title}`, {
                fontSize: 16, bold: true, color: theme.text, font: theme.titleFont, spaceAfter: 6
              }),
              paragraphXml(card.body, {
                fontSize: 13, color: theme.muted, font: theme.bodyFont, lineSpacing: 130
              })
            ],
            valign: 'ctr', padX: 0, padY: 0
          }));
        });

        const box = fitRect(inToEmu(8.72), cardY, inToEmu(3.96), cardH, imageMeta.width, imageMeta.height);
        shapes.push(makePictureXml(nextId(), imageMeta.rId, box.x, box.y, box.w, box.h, 'Slide Visual'));
      } else {
        // Horizontal multi-column cards
        const count = cards.length;
        const gap = inToEmu(0.3);
        const colW = Math.floor((areaW - gap * (count - 1)) / count);

        cards.forEach((card, i) => {
          const cx = inToEmu(0.65) + i * (colW + gap);
          const accent = i % 2 === 0 ? theme.primary : theme.accent;

          shapes.push(makeShapeXml(nextId(), {
            name: `Card ${i + 1}`,
            geom: 'roundRect', radius: 10000,
            x: cx, y: cardY, w: colW, h: cardH,
            fill: theme.surface, stroke: theme.border, strokeWidth: 1
          }));
          shapes.push(makeShapeXml(nextId(), {
            name: `Card Accent Top ${i + 1}`,
            x: cx + inToEmu(0.22), y: cardY + inToEmu(0.22), w: inToEmu(0.62), h: inToEmu(0.42),
            geom: 'roundRect', radius: 18000,
            fill: accent,
            text: card.badge || String(i + 1).padStart(2, '0'),
            fontSize: 14, bold: true, color: theme.dark ? '0B1120' : 'FFFFFF',
            font: theme.titleFont, align: 'ctr', valign: 'ctr'
          }));
          shapes.push(makeShapeXml(nextId(), {
            name: `Card Title ${i + 1}`,
            txBox: true,
            x: cx + inToEmu(0.22), y: cardY + inToEmu(0.8), w: colW - inToEmu(0.44), h: inToEmu(0.62),
            text: card.title,
            fontSize: 18, bold: true, color: theme.text,
            font: theme.titleFont, align: 'l', valign: 't', padX: 0, padY: 0
          }));
          shapes.push(makeShapeXml(nextId(), {
            name: `Card Body ${i + 1}`,
            txBox: true,
            x: cx + inToEmu(0.22), y: cardY + inToEmu(1.48), w: colW - inToEmu(0.44), h: cardH - inToEmu(1.68),
            text: card.body,
            fontSize: 14, color: theme.muted,
            font: theme.bodyFont, align: 'l', valign: 't', lineSpacing: 138, padX: 0, padY: 0
          }));
        });

        if (hasBottomStrip) {
          shapes.push(makeShapeXml(nextId(), {
            name: 'Key Takeaway Strip',
            geom: 'roundRect', radius: 8000,
            x: inToEmu(0.65), y: inToEmu(5.7), w: inToEmu(12.03), h: inToEmu(1.06),
            fill: theme.surfaceAlt, stroke: theme.border, strokeWidth: 1,
            paragraphs: slide.bullets.slice(0, 2).map((b) => paragraphXml(b, {
              fontSize: 13, color: theme.text, font: theme.bodyFont,
              bullet: '▸', bulletColor: theme.primary, spaceAfter: 4
            })),
            valign: 'ctr', padX: inToEmu(0.24), padY: inToEmu(0.1)
          }));
        }
      }
    }
  }

  return [
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
    `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">`,
    `<p:cSld>`,
    `<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${bgColor}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>`,
    `<p:spTree>`,
    `<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>`,
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`,
    shapes.join(''),
    `</p:spTree>`,
    `</p:cSld>`,
    `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>`,
    `</p:sld>`
  ].join('');
}

// ---------------- Standard OOXML Boilerplate Parts ----------------

function buildThemeXml(theme) {
  const dk1 = cleanHex(theme.dark ? 'F8FAFC' : theme.text);
  const lt1 = cleanHex(theme.dark ? theme.bg : 'FFFFFF');
  const dk2 = cleanHex(theme.muted);
  const lt2 = cleanHex(theme.surfaceAlt);
  const accent1 = cleanHex(theme.primary);
  const accent2 = cleanHex(theme.accent);
  const titleFont = xmlEscape(theme.titleFont || 'Microsoft YaHei');
  const bodyFont = xmlEscape(theme.bodyFont || 'Microsoft YaHei');

  return [
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
    `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${xmlEscape(theme.name)}">`,
    `<a:themeElements>`,
    `<a:clrScheme name="${xmlEscape(theme.id)}">`,
    `<a:dk1><a:srgbClr val="${dk1}"/></a:dk1>`,
    `<a:lt1><a:srgbClr val="${lt1}"/></a:lt1>`,
    `<a:dk2><a:srgbClr val="${dk2}"/></a:dk2>`,
    `<a:lt2><a:srgbClr val="${lt2}"/></a:lt2>`,
    `<a:accent1><a:srgbClr val="${accent1}"/></a:accent1>`,
    `<a:accent2><a:srgbClr val="${accent2}"/></a:accent2>`,
    `<a:accent3><a:srgbClr val="10B981"/></a:accent3>`,
    `<a:accent4><a:srgbClr val="F59E0B"/></a:accent4>`,
    `<a:accent5><a:srgbClr val="8B5CF6"/></a:accent5>`,
    `<a:accent6><a:srgbClr val="EC4899"/></a:accent6>`,
    `<a:hlink><a:srgbClr val="${accent1}"/></a:hlink>`,
    `<a:folHlink><a:srgbClr val="${accent2}"/></a:folHlink>`,
    `</a:clrScheme>`,
    `<a:fontScheme name="${xmlEscape(theme.id)}">`,
    `<a:majorFont><a:latin typeface="${titleFont}"/><a:ea typeface="${titleFont}"/><a:cs typeface="${titleFont}"/></a:majorFont>`,
    `<a:minorFont><a:latin typeface="${bodyFont}"/><a:ea typeface="${bodyFont}"/><a:cs typeface="${bodyFont}"/></a:minorFont>`,
    `</a:fontScheme>`,
    `<a:fmtScheme name="Office">`,
    `<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>`,
    `<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="28575"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>`,
    `<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>`,
    `<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>`,
    `</a:fmtScheme>`,
    `</a:themeElements>`,
    `<a:objectDefaults/>`,
    `<a:extraClrSchemeLst/>`,
    `</a:theme>`
  ].join('');
}

function buildSlideMasterXml() {
  return [
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
    `<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">`,
    `<p:cSld>`,
    `<p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>`,
    `<p:spTree>`,
    `<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>`,
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`,
    `</p:spTree>`,
    `</p:cSld>`,
    `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>`,
    `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>`,
    `<p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles>`,
    `</p:sldMaster>`
  ].join('');
}

function buildSlideLayoutXml() {
  return [
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
    `<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">`,
    `<p:cSld name="Blank">`,
    `<p:spTree>`,
    `<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>`,
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`,
    `</p:spTree>`,
    `</p:cSld>`,
    `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>`,
    `</p:sldLayout>`
  ].join('');
}

function buildNotesMasterXml() {
  return [
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
    `<p:notesMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">`,
    `<p:cSld>`,
    `<p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg>`,
    `<p:spTree>`,
    `<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>`,
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`,
    `</p:spTree>`,
    `</p:cSld>`,
    `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>`,
    `<p:notesStyle/>`,
    `</p:notesMaster>`
  ].join('');
}

function buildNotesSlideXml(notesText, slideNum) {
  const paras = paragraphXml(notesText || '', {
    fontSize: 12, color: '1F2937', font: 'Microsoft YaHei', align: 'l'
  });

  return [
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
    `<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">`,
    `<p:cSld>`,
    `<p:spTree>`,
    `<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>`,
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`,
    `<p:sp>`,
    `<p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr>`,
    `<p:spPr><a:xfrm><a:off x="685800" y="685800"/><a:ext cx="5486400" cy="3086100"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>`,
    `</p:sp>`,
    `<p:sp>`,
    `<p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>`,
    `<p:spPr><a:xfrm><a:off x="685800" y="4050000"/><a:ext cx="5486400" cy="4350000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>`,
    `<p:txBody><a:bodyPr/><a:lstStyle/>${paras}</p:txBody>`,
    `</p:sp>`,
    `<p:sp>`,
    `<p:nvSpPr><p:cNvPr id="4" name="Slide Number Placeholder 3"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldNum" idx="10"/></p:nvPr></p:nvSpPr>`,
    `<p:spPr/>`,
    `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:fld id="{A1B2C3D4-0000-4000-8000-000000000001}" type="slidenum"><a:rPr lang="zh-CN"/><a:t>${slideNum}</a:t></a:fld></a:p></p:txBody>`,
    `</p:sp>`,
    `</p:spTree>`,
    `</p:cSld>`,
    `<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>`,
    `</p:notes>`
  ].join('');
}

function buildCorePropsXml(deck) {
  const iso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  return [
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
    `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`,
    `<dc:title>${xmlEscape(deck.title)}</dc:title>`,
    `<dc:subject>${xmlEscape(deck.subtitle || '')}</dc:subject>`,
    `<dc:creator>${xmlEscape(deck.author || 'AI PPT 演示工坊')}</dc:creator>`,
    `<cp:lastModifiedBy>${xmlEscape(deck.author || 'AI PPT 演示工坊')}</cp:lastModifiedBy>`,
    `<dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created>`,
    `<dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified>`,
    `</cp:coreProperties>`
  ].join('');
}

function buildAppPropsXml(deck) {
  return [
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
    `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">`,
    `<Application>AI PPT Studio (111330.com)</Application>`,
    `<PresentationFormat>On-screen Show (16:9)</PresentationFormat>`,
    `<Slides>${deck.slides.length}</Slides>`,
    `<Notes>${deck.slides.length}</Notes>`,
    `<HiddenSlides>0</HiddenSlides>`,
    `<ScaleCrop>false</ScaleCrop>`,
    `<LinksUpToDate>false</LinksUpToDate>`,
    `<SharedDoc>false</SharedDoc>`,
    `<HyperlinksChanged>false</HyperlinksChanged>`,
    `<AppVersion>16.0000</AppVersion>`,
    `</Properties>`
  ].join('');
}

// ---------------- Main PPTX Buffer Generator ----------------

function buildPptxBuffer(rawDeck) {
  const deck = normalizeDeck(rawDeck);
  const theme = getTheme(deck.themeId);
  const entries = [];
  const overrides = [
    { part: '/ppt/presentation.xml', ct: 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml' },
    { part: '/ppt/presProps.xml', ct: 'application/vnd.openxmlformats-officedocument.presentationml.presProps+xml' },
    { part: '/ppt/viewProps.xml', ct: 'application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml' },
    { part: '/ppt/tableStyles.xml', ct: 'application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml' },
    { part: '/ppt/theme/theme1.xml', ct: 'application/vnd.openxmlformats-officedocument.theme+xml' },
    { part: '/ppt/slideMasters/slideMaster1.xml', ct: 'application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml' },
    { part: '/ppt/slideLayouts/slideLayout1.xml', ct: 'application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml' },
    { part: '/ppt/notesMasters/notesMaster1.xml', ct: 'application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml' },
    { part: '/docProps/core.xml', ct: 'application/vnd.openxmlformats-package.core-properties+xml' },
    { part: '/docProps/app.xml', ct: 'application/vnd.openxmlformats-officedocument.extended-properties+xml' }
  ];

  const mediaTypesUsed = new Set();
  let mediaCounter = 0;

  // Package root rels
  entries.push({
    name: '_rels/.rels',
    data: [
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`,
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>`,
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>`,
      `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>`,
      `</Relationships>`
    ].join('')
  });

  // docProps
  entries.push({ name: 'docProps/core.xml', data: buildCorePropsXml(deck) });
  entries.push({ name: 'docProps/app.xml', data: buildAppPropsXml(deck) });

  // Theme, Masters, Layout, Props
  entries.push({ name: 'ppt/theme/theme1.xml', data: buildThemeXml(theme) });
  entries.push({ name: 'ppt/slideMasters/slideMaster1.xml', data: buildSlideMasterXml() });
  entries.push({
    name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    data: [
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`,
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`,
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>`,
      `</Relationships>`
    ].join('')
  });
  entries.push({ name: 'ppt/slideLayouts/slideLayout1.xml', data: buildSlideLayoutXml() });
  entries.push({
    name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    data: [
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`,
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>`,
      `</Relationships>`
    ].join('')
  });
  entries.push({ name: 'ppt/notesMasters/notesMaster1.xml', data: buildNotesMasterXml() });
  entries.push({
    name: 'ppt/notesMasters/_rels/notesMaster1.xml.rels',
    data: [
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`,
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>`,
      `</Relationships>`
    ].join('')
  });

  entries.push({
    name: 'ppt/presProps.xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentationPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>`
  });
  entries.push({
    name: 'ppt/viewProps.xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:viewPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:slideViewPr><p:cSldViewPr><p:cViewPr varScale="1"><p:scale><a:sx n="100" d="100"/><a:sy n="100" d="100"/></p:scale><p:origin x="0" y="0"/></p:cViewPr></p:cSldViewPr></p:slideViewPr></p:viewPr>`
  });
  entries.push({
    name: 'ppt/tableStyles.xml',
    data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`
  });

  // Slides + Notes + Embedded Media
  const presSlideIds = [];
  const presSlideRels = [];

  deck.slides.forEach((slide, idx) => {
    const slideNum = idx + 1;
    const presRelId = `rId${10 + idx}`;
    presSlideIds.push(`<p:sldId id="${256 + idx}" r:id="${presRelId}"/>`);
    presSlideRels.push(
      `<Relationship Id="${presRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${slideNum}.xml"/>`
    );

    const slideRels = [
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`,
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${slideNum}.xml"/>`
    ];

    let imageMeta = null;
    const decodedImg = decodeImageDataUri(slide.image);
    if (decodedImg) {
      mediaCounter += 1;
      const mediaFilename = `image${mediaCounter}.${decodedImg.ext}`;
      mediaTypesUsed.add(decodedImg.ext);
      entries.push({ name: `ppt/media/${mediaFilename}`, data: decodedImg.buffer });
      slideRels.push(
        `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${mediaFilename}"/>`
      );
      imageMeta = { rId: 'rId3', width: decodedImg.width, height: decodedImg.height };
    }

    const slideXml = buildSlideContentXml(slide, theme, idx, deck.slides.length, deck, imageMeta);
    entries.push({ name: `ppt/slides/slide${slideNum}.xml`, data: slideXml });
    entries.push({
      name: `ppt/slides/_rels/slide${slideNum}.xml.rels`,
      data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${slideRels.join('')}</Relationships>`
    });
    overrides.push({
      part: `/ppt/slides/slide${slideNum}.xml`,
      ct: 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml'
    });

    // Notes slide
    const notesXml = buildNotesSlideXml(slide.notes || '', slideNum);
    entries.push({ name: `ppt/notesSlides/notesSlide${slideNum}.xml`, data: notesXml });
    entries.push({
      name: `ppt/notesSlides/_rels/notesSlide${slideNum}.xml.rels`,
      data: [
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`,
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="../notesMasters/notesMaster1.xml"/>`,
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide${slideNum}.xml"/>`,
        `</Relationships>`
      ].join('')
    });
    overrides.push({
      part: `/ppt/notesSlides/notesSlide${slideNum}.xml`,
      ct: 'application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml'
    });
  });

  // ppt/presentation.xml & rels
  entries.push({
    name: 'ppt/presentation.xml',
    data: [
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
      `<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1">`,
      `<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>`,
      `<p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst>`,
      `<p:sldIdLst>${presSlideIds.join('')}</p:sldIdLst>`,
      `<p:sldSz cx="${SLIDE_W}" cy="${SLIDE_H}"/>`,
      `<p:notesSz cx="${NOTES_W}" cy="${NOTES_H}"/>`,
      `<p:defaultTextStyle/>`,
      `</p:presentation>`
    ].join('')
  });

  entries.push({
    name: 'ppt/_rels/presentation.xml.rels',
    data: [
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`,
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>`,
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="notesMasters/notesMaster1.xml"/>`,
      `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps" Target="presProps.xml"/>`,
      `<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps" Target="viewProps.xml"/>`,
      `<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>`,
      `<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles" Target="tableStyles.xml"/>`,
      presSlideRels.join(''),
      `</Relationships>`
    ].join('')
  });

  // [Content_Types].xml
  const defaults = [
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`,
    `<Default Extension="xml" ContentType="application/xml"/>`
  ];
  if (mediaTypesUsed.has('png')) defaults.push(`<Default Extension="png" ContentType="image/png"/>`);
  if (mediaTypesUsed.has('jpeg')) defaults.push(`<Default Extension="jpeg" ContentType="image/jpeg"/>`);

  const contentTypesXml = [
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`,
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`,
    defaults.join(''),
    overrides.map((o) => `<Override PartName="${o.part}" ContentType="${o.ct}"/>`).join(''),
    `</Types>`
  ].join('');
  entries.unshift({ name: '[Content_Types].xml', data: contentTypesXml });

  return buildZip(entries);
}

function writePptxFile(deck, outputPath) {
  const buf = buildPptxBuffer(deck);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, buf);
  return { filePath: outputPath, bytes: buf.length };
}

module.exports = {
  SLIDE_W,
  SLIDE_H,
  xmlEscape,
  buildZip,
  readZipEntries,
  decodeImageDataUri,
  probeImageDimensions,
  buildPptxBuffer,
  writePptxFile
};
