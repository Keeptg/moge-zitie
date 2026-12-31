import { PAPER, gridSegments, round2 } from './layout.js';

function esc(text) {
  return String(text)
    .split('&').join('&amp;')
    .split('<').join('&lt;')
    .split('>').join('&gt;')
    .split('"').join('&quot;');
}

function familyOf(state) {
  const f = String(state.fontFamily || '').replace(/[^a-zA-Z0-9_ ,-]/g, '');
  return f || 'serif';
}

function kaiFamilyOf(state) {
  const f = String(state.kaiFontFamily || '').replace(/[^a-zA-Z0-9_ ,-]/g, '');
  return f || familyOf(state);
}

function safeColor(value, fallback) {
  const text = String(value || '').toLowerCase();
  if (text.length !== 7 || text.charAt(0) !== '#') return fallback;
  for (const ch of text.slice(1)) {
    if ('0123456789abcdef'.indexOf(ch) < 0) return fallback;
  }
  return text;
}

function inkOf(state) {
  return safeColor(state.inkColor, '#d5533f');
}

function gridColorOf(state) {
  return safeColor(state.gridColor, '#c9524a');
}

function traceWidth(size) {
  return round2(Math.max(0.13, size * 0.023));
}

function refColorOf(state) {
  return safeColor(state.refColor, '#b5aea2');
}

function lineStyleOf(state, kind) {
  if (kind === 'frame') {
    return { color: safeColor(state.frameColor, '#b3402f'), width: Number(state.frameWidth) || 0.45 };
  }
  if (kind === 'aux') {
    return { color: safeColor(state.auxColor, '#dd9a90'), width: Number(state.auxWidth) || 0.16 };
  }
  const cellWidth = Number(state.cellWidth) || Number(state.lineWidth) || 0.22;
  return { color: gridColorOf(state), width: cellWidth };
}

export function pageSVG(page, state) {
  const out = [];
  const fam = familyOf(state);
  const kaiFam = kaiFamilyOf(state);
  const frameWidth = Number(state.frameWidth) || 0.45;
  const gcolor = gridColorOf(state);
  out.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 297" width="210mm" height="297mm" class="sheet-svg">');
  out.push('<rect x="0" y="0" width="210" height="297" fill="#ffffff"/>');

  if (page.title) {
    out.push(
      '<text x="' + page.title.x + '" y="' + round2(page.title.y) + '" font-family="' + fam +
      '" font-size="' + page.title.size + '" font-weight="600" fill="#201c17" text-anchor="middle" dominant-baseline="central">' +
      esc(page.title.text) + '</text>'
    );
  }
  if (page.titleRule) {
    const half = page.titleRule.half;
    out.push(
      '<line x1="' + round2(page.title.x - half) + '" y1="' + round2(page.titleRule.y) +
      '" x2="' + round2(page.title.x + half) + '" y2="' + round2(page.titleRule.y) +
      '" stroke="' + gcolor + '" stroke-width="' + round2(frameWidth * 1.2) + '" opacity="0.85"/>'
    );
  }
  if (page.name) {
    const n = page.name;
    const t = round2(n.y);
    out.push(
      '<text x="' + n.leftX + '" y="' + t + '" font-family="' + fam + '" font-size="' + n.size +
      '" fill="#4a443c" text-anchor="start" dominant-baseline="central">' + esc(n.leftLabel) + '</text>'
    );
    out.push(
      '<line x1="' + round2(n.leftX + n.size * 3) + '" y1="' + round2(t + n.size * 0.55) +
      '" x2="' + round2(n.leftX + n.lineLen) + '" y2="' + round2(t + n.size * 0.55) +
      '" stroke="#9b948a" stroke-width="0.18" opacity="0.75"/>'
    );
    out.push(
      '<text x="' + n.rightX + '" y="' + t + '" font-family="' + fam + '" font-size="' + n.size +
      '" fill="#4a443c" text-anchor="start" dominant-baseline="central">' + esc(n.rightLabel) + '</text>'
    );
    out.push(
      '<line x1="' + round2(n.rightX + n.size * 3) + '" y1="' + round2(t + n.size * 0.55) +
      '" x2="' + round2(n.rightX + n.lineLen) + '" y2="' + round2(t + n.size * 0.55) +
      '" stroke="#9b948a" stroke-width="0.18" opacity="0.75"/>'
    );
  }

  for (const seg of gridSegments(page)) {
    const style = lineStyleOf(state, seg.kind);
    let dash = '';
    if (seg.dash) {
      const d = round2(Math.max(0.9, style.width * 5.4));
      dash = ' stroke-dasharray="' + d + ' ' + d + '"';
    }
    out.push(
      '<line x1="' + round2(seg.x1) + '" y1="' + round2(seg.y1) +
      '" x2="' + round2(seg.x2) + '" y2="' + round2(seg.y2) +
      '" stroke="' + style.color + '" stroke-width="' + round2(style.width) + '"' + dash + '/>'
    );
  }

  for (const cell of page.cells) {
    const x = cell.x;
    const y = cell.y;
    const size = cell.size;
    const base = cell.middle ? ' dominant-baseline="central"' : '';
    if (cell.kind === 'blank') {
      if (!state.refShow) continue;
      if (cell.ghost) {
        out.push(
          '<text x="' + round2(x) + '" y="' + round2(y) + '" font-family="' + fam + '" font-size="' + round2(size) +
          '" text-anchor="middle"' + base + ' fill="' + refColorOf(state) + '" opacity="0.42">' + esc(cell.ch) + '</text>'
        );
        continue;
      }
      if (cell.ref) {
        out.push(
          '<text x="' + round2(cell.ref.x) + '" y="' + round2(cell.ref.y) + '" font-family="' + fam +
          '" font-size="' + round2(cell.ref.size) + '" text-anchor="middle" dominant-baseline="central" fill="' +
          refColorOf(state) + '">' + esc(cell.ch) + '</text>'
        );
      }
      continue;
    }
    const style = cell.kind === 'ink' ? 'solid' : (state.traceStyle || 'solid');
    const cellFam = cell.font === 'kai' ? kaiFam : fam;
    const anchor = 'middle';
    let paint = '';
    if (style === 'hollow') {
      paint = ' fill="none" stroke="' + inkOf(state) + '" stroke-width="' + traceWidth(size) + '"';
    } else if (style === 'soft') {
      paint = ' fill="' + inkOf(state) + '" opacity="0.42"';
    } else {
      paint = ' fill="' + inkOf(state) + '"';
    }
    out.push(
      '<text x="' + round2(x) + '" y="' + round2(y) + '" font-family="' + cellFam + '" font-size="' + round2(size) +
      '" text-anchor="' + anchor + '"' + base + paint + '>' + esc(cell.ch) + '</text>'
    );
  }

  if (page.pageNo) {
    const label = page.pageNo.plain
      ? esc(page.pageNo.text)
      : '- ' + esc(page.pageNo.text) + ' -';
    out.push(
      '<text x="' + page.pageNo.x + '" y="' + round2(page.pageNo.y) + '" font-family="' + (page.pageNo.font === 'kai' ? kaiFam : fam) +
      '" font-size="' + page.pageNo.size + '" fill="' + safeColor(page.pageNo.color, '#8c857b') +
      '" text-anchor="middle" dominant-baseline="central">' + label + '</text>'
    );
  }

  out.push('</svg>');
  return out.join('');
}

function primaryFamily(state) {
  const fam = familyOf(state);
  return fam.split(',')[0].trim();
}

function primaryKaiFamily(state) {
  const clean = String(state.kaiFontFamily || '').replace(/[^a-zA-Z0-9_ ,-]/g, '');
  return (clean || familyOf(state)).split(',')[0].trim();
}

export function drawPage(ctx, page, state, scale) {
  const frameWidth = Number(state.frameWidth) || 0.45;
  const gcolor = gridColorOf(state);
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAPER.width * scale, PAPER.height * scale);

  const fam = '"' + primaryFamily(state) + '", serif';
  const kaiFam = '"' + primaryKaiFamily(state) + '", "KaiTi", "STKaiti", serif';

  ctx.textAlign = 'center';
  if (page.title) {
    ctx.fillStyle = '#201c17';
    ctx.font = '600 ' + (page.title.size * scale) + 'px ' + fam;
    ctx.textBaseline = 'middle';
    ctx.fillText(page.title.text, page.title.x * scale, page.title.y * scale);
  }
  if (page.titleRule) {
    const half = page.titleRule.half;
    ctx.strokeStyle = gcolor;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = frameWidth * 1.2 * scale;
    ctx.beginPath();
    ctx.moveTo((page.title.x - half) * scale, page.titleRule.y * scale);
    ctx.lineTo((page.title.x + half) * scale, page.titleRule.y * scale);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  if (page.name) {
    const n = page.name;
    ctx.fillStyle = '#4a443c';
    ctx.font = (n.size * scale) + 'px ' + fam;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(n.leftLabel, n.leftX * scale, n.y * scale);
    ctx.fillText(n.rightLabel, n.rightX * scale, n.y * scale);
    ctx.strokeStyle = '#9b948a';
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 0.18 * scale;
    ctx.beginPath();
    ctx.moveTo((n.leftX + n.size * 3) * scale, (n.y + n.size * 0.55) * scale);
    ctx.lineTo((n.leftX + n.lineLen) * scale, (n.y + n.size * 0.55) * scale);
    ctx.moveTo((n.rightX + n.size * 3) * scale, (n.y + n.size * 0.55) * scale);
    ctx.lineTo((n.rightX + n.lineLen) * scale, (n.y + n.size * 0.55) * scale);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  const segs = gridSegments(page);
  for (const seg of segs) {
    const style = lineStyleOf(state, seg.kind);
    ctx.strokeStyle = style.color;
    ctx.lineWidth = style.width * scale;
    if (seg.dash) {
      const d = Math.max(0.9, style.width * 5.4) * scale;
      ctx.setLineDash([d, d]);
    } else {
      ctx.setLineDash([]);
    }
    ctx.beginPath();
    ctx.moveTo(seg.x1 * scale, seg.y1 * scale);
    ctx.lineTo(seg.x2 * scale, seg.y2 * scale);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  const style = state.traceStyle || 'solid';
  const ink = inkOf(state);
  const refInk = refColorOf(state);
  for (const cell of page.cells) {
    ctx.textAlign = 'center';
    ctx.textBaseline = cell.middle ? 'middle' : 'alphabetic';
    if (cell.kind === 'blank') {
      if (!state.refShow) continue;
      if (cell.ghost) {
        ctx.font = (cell.size * scale) + 'px ' + fam;
        ctx.fillStyle = refInk;
        ctx.globalAlpha = 0.42;
        ctx.fillText(cell.ch, cell.x * scale, cell.y * scale);
        ctx.globalAlpha = 1;
        continue;
      }
      if (cell.ref) {
        ctx.font = (cell.ref.size * scale) + 'px ' + fam;
        ctx.fillStyle = refInk;
        ctx.textBaseline = 'middle';
        ctx.fillText(cell.ch, cell.ref.x * scale, cell.ref.y * scale);
      }
      continue;
    }
    ctx.font = (cell.size * scale) + 'px ' + (cell.font === 'kai' ? kaiFam : fam);
    if (cell.kind === 'ink') {
      ctx.fillStyle = ink;
      ctx.globalAlpha = 1;
      ctx.fillText(cell.ch, cell.x * scale, cell.y * scale);
      continue;
    }
    if (style === 'hollow') {
      ctx.strokeStyle = ink;
      ctx.lineWidth = traceWidth(cell.size) * scale;
      ctx.strokeText(cell.ch, cell.x * scale, cell.y * scale);
    } else {
      ctx.fillStyle = ink;
      ctx.globalAlpha = style === 'soft' ? 0.42 : 1;
      ctx.fillText(cell.ch, cell.x * scale, cell.y * scale);
      ctx.globalAlpha = 1;
    }
  }

  if (page.pageNo) {
    ctx.fillStyle = page.pageNo.plain ? (page.pageNo.color || '#4b4742') : '#8c857b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = (page.pageNo.size * scale) + 'px ' + (page.pageNo.font === 'kai' ? kaiFam : fam);
    const label = page.pageNo.plain ? page.pageNo.text : '- ' + page.pageNo.text + ' -';
    ctx.fillText(label, page.pageNo.x * scale, page.pageNo.y * scale);
  }
  ctx.restore();
}
