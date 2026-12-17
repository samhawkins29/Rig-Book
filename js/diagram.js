/*
  diagram.js - turns one rig from rigs.json into an SVG drawing.

  How it works:
    1. Walk the rig's parts from top (rod end) to bottom.
    2. Ask symbols.js for each part's drawing and stack them, leaving a small
       gap between parts for the connection marker (the knot or crimp).
    3. Dropper branches (rig.parts[i].branch) are drawn off to the right of
       their dropper loop.
    4. Remember where each part landed (its y range), so the rig card can
       zoom the view onto just one part.

  The same drawing is used everywhere:
    - Overview: the whole rig, every part bright, with numbers.
    - Rig card: the view is cropped to one part; the others are dimmed.
*/

(function () {
  'use strict';

  const MAIN_X = 0;       // x offset of the main line's symbol box (line at x = 50)
  const BRANCH_X = 100;   // x offset of a branch's symbol box (its line at x = 150)
  const GAP = 24;         // vertical space for a connection marker between parts
  const LEFT = -46;       // room on the left for the part numbers
  const MAIN_RIGHT = 104; // right edge of the main line's drawing
  const BRANCH_RIGHT = 194; // right edge when a dropper branch is drawn

  // Escape text before putting it inside SVG/HTML (prevents broken markup).
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // A connection marker: a short line with a diamond in the middle.
  function connectionMarker(x, y, cls) {
    const cx = x + 50, cy = y + GAP / 2;
    return `<g class="${cls}">
      <line class="c-knot" x1="${cx}" y1="${y}" x2="${cx}" y2="${y + GAP}"/>
      <path class="c-knot solid" d="M${cx} ${cy - 6} L${cx + 6} ${cy} L${cx} ${cy + 6} L${cx - 6} ${cy} Z"/>
    </g>`;
  }

  // A numbered circle on the left, used in the overview.
  function numberTag(y, text, cls) {
    return `<g class="${cls}">
      <circle class="c-num nofill" cx="${LEFT + 20}" cy="${y}" r="17"/>
      <text class="num-text" x="${LEFT + 20}" y="${y + 8}" text-anchor="middle">${esc(text)}</text>
    </g>`;
  }

  /*
    Draw a rig.
      rig      - one rig object from rigs.json
      options  - { focus: index of the main part to highlight, or -1 for all;
                   numbers: true to show the numbered tags }
    Returns { svg: string, parts: [{ top, bottom }] } where top/bottom are the
    y range used by each main part (branch included).
  */
  function drawRig(rig, options) {
    const focus = options && typeof options.focus === 'number' ? options.focus : -1;
    const showNumbers = !!(options && options.numbers);
    const parts = rig.parts || [];
    let y = 0;
    let body = '';
    const ranges = [];

    parts.forEach((part, i) => {
      // Is this part the one in focus? Everything else is dimmed in the rig card.
      const lit = focus === -1 || focus === i;
      const cls = lit ? 'lit' : 'ghost';

      // Connection marker above this part (joins it to the part above).
      if (i > 0) {
        body += connectionMarker(MAIN_X, y, focus === -1 || focus === i ? 'lit' : 'ghost');
        y += GAP;
      }

      const top = y;
      const sym = RigSymbols.draw(part.type, { count: part.count, isLast: i === parts.length - 1 });
      body += `<g class="${cls}" transform="translate(${MAIN_X} ${y})">${sym.svg}</g>`;
      if (showNumbers) body += numberTag(y + sym.height / 2, String(i + 1), cls);

      let bottom = y + sym.height;

      // Dropper branch: a short arm out to the right, then its parts hanging down.
      if (part.branch && sym.branchAt && Array.isArray(part.branch.parts)) {
        const ay = y + sym.branchAt.y;
        body += `<line class="c-mono thick ${cls}" x1="${MAIN_X + sym.branchAt.x}" y1="${ay}"
                   x2="${BRANCH_X + 50}" y2="${ay}"/>`;
        let by = ay;
        part.branch.parts.forEach((bp, j) => {
          // Small marker for the connection onto the loop / previous branch part.
          body += connectionMarker(BRANCH_X, by, cls);
          by += GAP;
          const bsym = RigSymbols.draw(bp.type, {
            count: bp.count, isLast: j === part.branch.parts.length - 1 });
          body += `<g class="${cls}" transform="translate(${BRANCH_X} ${by})">${bsym.svg}</g>`;
          if (showNumbers) {
            const letter = String.fromCharCode(97 + j); // a, b, c...
            body += `<text class="num-text small ${cls}" x="${BRANCH_X + 92}"
                       y="${by + bsym.height / 2 + 8}" text-anchor="middle">${i + 1}${letter}</text>`;
          }
          by += bsym.height;
        });
        bottom = Math.max(bottom, by);
      }

      ranges.push({ top: top, bottom: bottom });
      y = bottom;
    });

    const hasBranch = parts.some((p) => p.branch && p.branch.parts && p.branch.parts.length);
    return { svg: body, height: y, parts: ranges, right: hasBranch ? BRANCH_RIGHT : MAIN_RIGHT };
  }

  // Whole rig, ready to put on the page. Used by the overview.
  function overviewSvg(rig) {
    const d = drawRig(rig, { focus: -1, numbers: true });
    const pad = 10;
    return `<svg class="rig-svg overview-svg" viewBox="${LEFT} ${-pad} ${d.right - LEFT} ${d.height + pad * 2}"
                 role="img" aria-label="Diagram of ${esc(rig.name)}">${d.svg}</svg>`;
  }

  // One part in focus, with a peek at the parts above and below.
  // Used by the rig card (one section per screen).
  function sectionSvg(rig, index) {
    const d = drawRig(rig, { focus: index, numbers: false });
    const r = d.parts[index] || { top: 0, bottom: 0 };
    const peek = 46; // how much of the neighbours to show
    const top = r.top - peek;
    const height = (r.bottom - r.top) + peek * 2;
    return `<svg class="rig-svg section-svg" viewBox="-4 ${top} ${d.right + 4} ${height}"
                 role="img" aria-label="Part ${index + 1} of ${esc(rig.name)}">${d.svg}</svg>`;
  }

  // A single symbol on its own, for the test page.
  function symbolSvg(type, opts) {
    const s = RigSymbols.draw(type, opts || {});
    const pad = 8;
    return `<svg class="rig-svg symbol-svg" viewBox="-20 ${-pad} 140 ${s.height + pad * 2}"
                 role="img" aria-label="${esc(RigSymbols.typeName(type))} symbol">
              <g class="lit">${s.svg}</g></svg>`;
  }

  window.RigDiagram = { overviewSvg, sectionSvg, symbolSvg, esc };
})();
