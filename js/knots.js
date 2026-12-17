/*
  knots.js - knot and crimp guides.

  The knots live in data/knots.json. Each knot has numbered steps, and each
  step has a short sentence ("text") plus a list of drawing pieces ("art").
  This file turns those pieces into an SVG, the same way diagram.js turns a
  rig into an SVG. Nothing is a picture file, so it all works offline.

  ART PIECES (all in a 200 x 200 box, rod end at the top)
    { k: "line",   c, d }             a strand of line. d is an SVG path.
    { k: "coil",   c, x, y1, y2, n, w } n wraps around the line at x
    { k: "spiral", c, x, y1, y2, n, w } n loose open turns
    { k: "twist",  x, y1, y2, n, w, c1, c2 } two strands twisted together
    { k: "knot",   c, x, y, r }       a knot shown as a small ring
    { k: "eye",    x, y, r }          hook eye, ring or swivel eye
    { k: "hook",   x, y }             a hook hanging from an eye at x,y
    { k: "sleeve", x, y, w, h }       crimp sleeve (centered on x,y)
    { k: "press",  x, y }             where the crimper squeezes
    { k: "blob",   x, y }             melted tag end
    { k: "bobbin", x, y }             PR bobbin tool
    { k: "sinker", x, y }             a sinker
    { k: "arrow",  d }                which way to move or pull
    { k: "text",   x, y, t }          a short label such as "5x"
  Colors (c): "a" = main line (cyan), "b" = tag or leader (yellow), "w" = wire.

  SIZE CHARTS
    A knot with "sizes": { "table": "crimps" | "swivels", "lines": [...] }
    gets a button to a chart from data/sizing.json (made by the rig research,
    every row has a source link).

  MATCHING A RIG CONNECTION TO A KNOT
    1. If the connection in rigs.json has "knot": "<id>", use that knot.
    2. Otherwise look for each knot's "match" words in the connection name
       (lower case). The word found EARLIEST in the name wins, so
       "FG knot (or PR knot)" opens the FG knot.
    3. "Tied in line" next to a dropper-loop part opens the dropper loop,
       unless that part is a rigging-floss loop.
    4. Connections of type "clip" (snaps, split rings) never get a guide.
*/

(function () {
  'use strict';

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let knots = [];
  let kinds = [];
  let sizing = null;   // data/sizing.json: sleeve and swivel charts by line test

  // Download data/knots.json once. The app keeps working if it fails;
  // rig connections just won't show a "How to tie" button.
  async function load() {
    try {
      const res = await fetch('data/knots.json');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      knots = data.knots || [];
      kinds = data.kinds || [];
    } catch (err) {
      console.warn('Knot guides not loaded:', err);
    }
    // The size charts are optional: without them the "sizes" button is hidden.
    try {
      const res = await fetch('data/sizing.json');
      if (res.ok) sizing = await res.json();
    } catch (err) {
      console.warn('Size charts not loaded:', err);
    }
  }

  /* ---------------- size charts ---------------- */

  // Does this knot have a size chart we can show? (knot.sizes in knots.json)
  function hasSizes(knot) {
    return !!(knot && knot.sizes && sizing && sizing[knot.sizes.table]);
  }

  // HTML for a knot's size chart: a few rules of thumb, then one fold-out
  // list per brand ("Momoi: 60-90 lb -> 1.1 mm"). <details> is a real
  // control, so the glasses can open and close each brand with a tap.
  function sizesHtml(knot) {
    if (!hasSizes(knot)) return '';
    const cfg = knot.sizes;
    const isCrimp = cfg.table === 'crimps';
    let rows = sizing[cfg.table];
    if (cfg.lines) rows = rows.filter((r) => cfg.lines.includes(r.line));

    // Group rows by brand (and line or swivel type), keeping the file's order.
    const groups = [];
    rows.forEach((r) => {
      const name = isCrimp ? `${r.brand} (${r.line === 'cable' ? 'cable' : 'mono / fluoro'})` : `${r.brand}: ${r.type}`;
      let g = groups.find((x) => x.name === name);
      if (!g) { g = { name, rows: [], sources: [] }; groups.push(g); }
      g.rows.push(r);
      if (r.source && !g.sources.includes(r.source)) g.sources.push(r.source);
    });

    const word = isCrimp ? 'sleeve' : 'swivel';
    const rules = (sizing.rules || []).filter((r) => r.rule.toLowerCase().includes(word)).slice(0, 3);

    let html = `<p class="knot-text">Match the ${word} to your ${isCrimp ? 'leader' : 'line'} test. Pick a brand:</p>`;
    groups.forEach((g, i) => {
      html += `<details class="size-group"><summary${i === 0 ? ' id="first-size"' : ''}>${esc(g.name)}</summary><table class="size-table">
        <tr><th>${isCrimp ? 'Leader' : 'Rated'}</th><th>${isCrimp ? 'Sleeve' : 'Size'}</th></tr>`;
      g.rows.forEach((r) => {
        html += isCrimp
          ? `<tr><td>${esc(r.lbRange)}</td><td>${esc(r.sleeve)}</td></tr>`
          : `<tr><td>${esc(r.lbTest)}</td><td>${esc(r.swivelSize)}</td></tr>`;
      });
      html += '</table>';
      html += g.sources.map((u) => `<a class="small-link" href="${esc(u)}" target="_blank" rel="noopener">Source</a>`).join(' ');
      html += '</details>';
    });
    // Rules of thumb go last, so the charts are the first thing you reach.
    if (rules.length) {
      html += '<h2>Tips</h2><ul class="size-rules">' + rules.map((r) => `<li>${esc(r.rule)}</li>`).join('') + '</ul>';
    }
    return html;
  }

  function get(id) { return knots.find((k) => k.id === id) || null; }

  // Which knot guide fits this connection? upper/lower are the parts it joins.
  function forConnection(conn, upper, lower) {
    if (!conn) return null;
    if (conn.knot) return get(conn.knot);
    if (conn.type === 'clip') return null;   // snaps, split rings, rubber bands: nothing to tie
    const name = (conn.name || '').toLowerCase();
    if (!name) return null;

    let best = null, bestPos = Infinity;
    knots.forEach((k) => {
      (k.match || []).forEach((m) => {
        const pos = name.indexOf(m);
        if (pos >= 0 && pos < bestPos) { best = k; bestPos = pos; }
      });
    });
    if (best) return best;

    if (name === 'tied in line') {
      const loop = [upper, lower].find((p) => p && p.type === 'dropper-loop');
      const text = loop ? ((loop.label || '') + ' ' + (loop.notes || '')).toLowerCase() : '';
      if (loop && !text.includes('floss')) return get('dropper-loop');
    }
    return null;
  }

  /* ---------------- drawing ---------------- */

  const COLOR = { a: 'k-a', b: 'k-b', w: 'k-w' };
  const cls = (c) => COLOR[c] || 'k-a';

  // Lines get a black outline underneath so crossings read as over/under.
  function strand(c, d) {
    return `<path class="k-under" d="${d}"/><path class="${cls(c)}" d="${d}"/>`;
  }

  function coil(p) {
    // Each wrap is a slanted stroke across the line: the front of the turn.
    const n = p.n, step = (p.y2 - p.y1) / n, w = p.w || 14;
    let d = '';
    for (let i = 0; i < n; i++) {
      const y = p.y1 + i * step;
      d += `M${p.x - w} ${y + step * 0.1} L${p.x + w} ${y + step * 0.9} `;
    }
    return strand(p.c, d);
  }

  function spiral(p) {
    // A loose spiral: a zig-zag with open gaps.
    const n = p.n, step = (p.y2 - p.y1) / n, w = p.w || 14;
    let d = `M${p.x} ${p.y1}`;
    for (let i = 0; i < n; i++) {
      const y = p.y1 + i * step;
      d += ` Q${p.x + w * 1.4} ${y + step * 0.25} ${p.x} ${y + step * 0.5}`;
      d += ` Q${p.x - w * 1.4} ${y + step * 0.75} ${p.x} ${y + step}`;
    }
    return strand(p.c, d);
  }

  function twist(p) {
    // Two sine waves half a turn apart. Each crossing is one twist.
    const n = p.n, len = p.y2 - p.y1, w = p.w || 8, pts = 6 * n;
    let d1 = '', d2 = '';
    for (let i = 0; i <= pts; i++) {
      const y = p.y1 + (len * i) / pts;
      const s = Math.sin((Math.PI * n * i) / pts) * w;
      d1 += (i ? ' L' : 'M') + (p.x + s).toFixed(1) + ' ' + y.toFixed(1);
      d2 += (i ? ' L' : 'M') + (p.x - s).toFixed(1) + ' ' + y.toFixed(1);
    }
    return strand(p.c1, d1) + strand(p.c2, d2);
  }

  function hook(x, y) {
    // Shank down from the eye, round bend, point back up.
    return `<path class="k-hook" d="M${x} ${y + 8} V${y + 70} C${x} ${y + 100} ${x + 40} ${y + 100} ${x + 40} ${y + 70} V${y + 56} L${x + 32} ${y + 64}"/>`;
  }

  function piece(p) {
    switch (p.k) {
      case 'line': return strand(p.c, p.d);
      case 'coil': return coil(p);
      case 'spiral': return spiral(p);
      case 'twist': return twist(p);
      case 'knot': return `<circle class="k-under" cx="${p.x}" cy="${p.y}" r="${p.r}"/><circle class="${cls(p.c)}" cx="${p.x}" cy="${p.y}" r="${p.r}"/>`;
      case 'eye': return `<circle class="k-metal" cx="${p.x}" cy="${p.y}" r="${p.r || 9}"/>`;
      case 'hook': return hook(p.x, p.y);
      case 'sleeve': {
        const w = p.w || 22, h = p.h || 40;
        return `<rect class="k-metal k-fill" x="${p.x - w / 2}" y="${p.y - h / 2}" width="${w}" height="${h}" rx="4"/>`;
      }
      case 'press': return `<path class="k-arrow-solid" d="M${p.x - 32} ${p.y} l10 -6 v12 z M${p.x + 32} ${p.y} l-10 -6 v12 z"/>` +
                            `<path class="k-arrow" d="M${p.x - 40} ${p.y} H${p.x - 20} M${p.x + 40} ${p.y} H${p.x + 20}"/>`;
      case 'blob': return `<circle class="${cls('a')} k-solid" cx="${p.x}" cy="${p.y}" r="5"/>`;
      case 'bobbin': return `<rect class="k-metal" x="${p.x - 12}" y="${p.y - 20}" width="24" height="40" rx="6"/><path class="k-b" d="M${p.x - 12} ${p.y - 8} H${p.x + 12} M${p.x - 12} ${p.y} H${p.x + 12} M${p.x - 12} ${p.y + 8} H${p.x + 12}"/>`;
      case 'sinker': return `<path class="k-metal k-fill" d="M${p.x} ${p.y - 18} C${p.x + 16} ${p.y - 4} ${p.x + 16} ${p.y + 22} ${p.x} ${p.y + 22} C${p.x - 16} ${p.y + 22} ${p.x - 16} ${p.y - 4} ${p.x} ${p.y - 18} Z"/>`;
      case 'arrow': return `<path class="k-arrow" marker-end="url(#k-head)" d="${p.d}"/>`;
      case 'text': return `<text class="k-text" x="${p.x}" y="${p.y}" text-anchor="middle">${esc(p.t)}</text>`;
      default: return '';
    }
  }

  // The SVG for one step (i is 0-based).
  function stepSvg(knot, i) {
    const step = knot.steps[i];
    const body = (step.art || []).map(piece).join('');
    return `<svg class="knot-svg" viewBox="0 0 200 200" role="img" aria-label="${esc(knot.name)}, step ${i + 1}">
      <defs><marker id="k-head" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
        <path d="M0 0 L10 5 L0 10 z" class="k-arrow-solid"/></marker></defs>
      ${body}</svg>`;
  }

  window.RigKnots = {
    load,
    get,
    all: () => knots,
    kinds: () => kinds,
    forConnection,
    stepSvg,
    hasSizes,
    sizesHtml
  };
})();
