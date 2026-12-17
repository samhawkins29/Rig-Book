/*
  render3d.js - "realistic" pictures of a rig, drawn with SVG gradients.

  Two pictures, both built from the same rig data as the flat diagrams:

    RigRender3D.hanging(rig)  - the whole rig hanging in the water, every part
                                shaded so it looks round / metallic, with the
                                line swaying slightly.
    RigRender3D.flatLay(rig)  - the tackle laid out in a neat grid, as if you
                                had pulled it all out of the bag, with a label
                                under each item.

  Both return a complete "<svg ...>...</svg>" string.

  Notes for a C# developer:
    - Everything lives inside one function wrapper "(function () { ... })()"
      so the helpers stay private, like private static methods.
    - Gradients and filters in SVG are referenced by id ("url(#id)"). Ids are
      global to the whole page, so every SVG we build gets its own prefix
      (r3d1-, r3d2-, ...) from a counter. Otherwise two pictures on the same
      page would fight over the same ids.
    - The display is additive (black = see-through). Shading therefore goes
      from a bright highlight to a DARK edge: dark parts simply disappear,
      which is what makes the objects look round on the glasses.
    - The root <svg> has class "render3d" only (not "rig-svg"), because
      css/app.css forces "fill: none" on everything inside .rig-svg, which
      would wipe out the gradients. Colors are set right here instead.
*/

(function () {
  'use strict';

  /* ---------- Colors (same palette as css/app.css :root) ---------- */
  const COLORS = {
    braid: '#ffd400', mono: '#4dfcff', fluoro: '#66ff99', wire: '#e6e6e6',
    metal: '#ffffff', lead: '#c9d3dc', bead: '#ff5c8a', hook: '#ff9e3d',
    cord: '#ffd9a0', jig: '#ff5cf0', lure: '#ff7b5c', light: '#fff36b',
    knot: '#ffffff', float: '#ff6b6b', 'lead-core': '#ffb347', muted: '#b8c4cc', dim: '#6f7c86'
  };

  const LINE_TYPES = ['braid', 'mono', 'fluoro', 'wire', 'lead-core'];
  const TIED_TYPES = ['bimini-loop', 'dropper-loop'];

  const TYPE_NAMES = {
    'braid': 'Braid', 'mono': 'Monofilament', 'fluoro': 'Fluorocarbon', 'wire': 'Wire',
    'swivel': 'Swivel', 'snap-swivel': 'Snap swivel', 'three-way-swivel': 'Three-way swivel',
    'crimp': 'Crimp', 'trolling-lead': 'Trolling lead', 'sinker': 'Sinker', 'bead': 'Bead',
    'dropper-loop': 'Dropper loop', 'hook': 'Hook', 'assist-hook': 'Assist hook',
    'jig': 'Jig', 'lure': 'Lure', 'light': 'Light', 'bimini-loop': 'Bimini loop',
    'lead-core': 'Lead-core line', 'float': 'Float', 'release-clip': 'Release clip'
  };

  // Counter for unique gradient ids (see notes at the top).
  let instanceCounter = 0;

  /* ---------- Small helpers ---------- */

  // Escape text before putting it inside SVG (prevents broken markup).
  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Round to 1 decimal so the SVG text stays short.
  function r1(n) { return Math.round(n * 10) / 10; }

  function isLine(type) { return LINE_TYPES.includes(type); }

  function typeName(type) { return TYPE_NAMES[type] || String(type || 'Part'); }

  // Repeat count clamped to a sensible range (data might say 0 or 50).
  function clampCount(count, max) {
    return Math.max(1, Math.min(Number(count) || 1, max));
  }

  // A tiny repeatable random number generator (same rig -> same picture).
  function makeRandom(seedText) {
    let seed = 0;
    for (const ch of String(seedText)) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
    return function () {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  /* ---------- Gradients and filters (one set per SVG) ---------- */

  // A linear gradient. stops = [[offset, color, opacity?], ...]
  function linear(id, x1, y1, x2, y2, stops) {
    return `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">` +
      stops.map((s) => `<stop offset="${s[0]}" stop-color="${s[1]}"${s[2] !== undefined ? ` stop-opacity="${s[2]}"` : ''}/>`).join('') +
      '</linearGradient>';
  }

  // A radial gradient with its bright spot (fx, fy) up and to the left,
  // which is what makes a circle read as a ball lit from above.
  function radial(id, fx, fy, stops) {
    return `<radialGradient id="${id}" cx="0.5" cy="0.5" r="0.6" fx="${fx}" fy="${fy}">` +
      stops.map((s) => `<stop offset="${s[0]}" stop-color="${s[1]}"${s[2] !== undefined ? ` stop-opacity="${s[2]}"` : ''}/>`).join('') +
      '</radialGradient>';
  }

  // All paint servers used by the drawings. P is this SVG's id prefix.
  function defs(P) {
    // "Cylinder" shading across the width: dark edge, bright stripe, dark edge.
    const cyl = (c, hi, dark) => [[0, dark], [0.28, hi], [0.5, c], [1, dark]];
    return `<defs>
      ${linear(P + 'barrel', 0, 0, 1, 0, cyl('#c8d0d8', '#ffffff', '#2a3036'))}
      ${radial(P + 'ball', 0.35, 0.3, [[0, '#ffffff'], [0.45, '#c8d0d8'], [1, '#262c32']])}
      ${radial(P + 'lead', 0.35, 0.3, [[0, '#f4f8fb'], [0.4, '#c9d3dc'], [1, '#22282e']])}
      ${linear(P + 'leadBody', 0, 0, 1, 0, cyl('#aab4bd', '#f4f8fb', '#1e2328'))}
      ${radial(P + 'bead', 0.35, 0.3, [[0, '#ffe3ec'], [0.3, '#ff5c8a'], [1, '#3a0a1a']])}
      ${linear(P + 'hook', 0, 0, 1, 1, [[0, '#ffe2bd'], [0.45, '#ff9e3d'], [1, '#7a3a00']])}
      ${linear(P + 'jig', 0, 0, 1, 1, [[0, '#ffe0fc'], [0.22, '#ff5cf0'], [0.5, '#7a1876'], [0.72, '#ff9cf6'], [1, '#2e082c']])}
      ${linear(P + 'lure', 0, 0, 1, 0, cyl('#ff7b5c', '#ffd8cc', '#4a1408'))}
      ${linear(P + 'float', 0, 0, 1, 0, cyl('#ff6b6b', '#ffe0e0', '#4a0a0a'))}
      ${radial(P + 'light', 0.4, 0.35, [[0, '#ffffff'], [0.4, '#fff36b'], [1, '#6a5c00']])}
      ${radial(P + 'halo', 0.5, 0.5, [[0, '#fff36b', 0.55], [0.5, '#fff36b', 0.18], [1, '#fff36b', 0]])}
      ${linear(P + 'cord', 0, 0, 1, 0, cyl('#ffd9a0', '#fff4e0', '#5a4020'))}
      ${linear(P + 'flange', 0, 0, 1, 0, [[0, '#1c2126'], [0.4, '#9aa4ad'], [0.6, '#dfe5ea'], [1, '#2a3036']])}
      ${radial(P + 'unknown', 0.35, 0.3, [[0, '#e8ecef'], [0.5, '#8a949c'], [1, '#22282e']])}
      ${LINE_TYPES.map((t) => linear(P + 'spool-' + t, 0, 0, 0, 1,
        [[0, '#000000'], [0.2, COLORS[t], 0.55], [0.38, '#ffffff', 0.9], [0.55, COLORS[t], 0.8], [1, '#000000']])).join('')}
      <filter id="${P}glow" x="-100%" y="-100%" width="300%" height="300%">
        <feGaussianBlur stdDeviation="4" result="b"/>
        <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
      <filter id="${P}soft" x="-50%" y="-10%" width="200%" height="120%">
        <feGaussianBlur stdDeviation="1.6"/>
      </filter>
    </defs>`;
  }

  /* ---------- Shared shapes ---------- */

  // A metal eye (ring) with a little white glint, centred at (x, y).
  function eye(P, x, y, r) {
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="#9aa4ad" stroke-width="2.6"/>
      <path d="M${r1(x - r * 0.7)} ${r1(y - r * 0.7)} A${r} ${r} 0 0 1 ${r1(x + r * 0.2)} ${r1(y - r)}"
        fill="none" stroke="#ffffff" stroke-width="1" opacity="0.9"/>`;
  }

  // A small straight bit of line, used where the line runs through a part
  // (egg sinker, bead, light). "line" is the line type around the part.
  function stub(y1, y2, line) {
    return `<line x1="0" y1="${y1}" x2="0" y2="${y2}" stroke="${COLORS[line] || COLORS.mono}" stroke-width="2"/>`;
  }

  // One hook with its eye at (dx, top). Shaded orange metal with a highlight.
  function hookShape(P, dx, top) {
    const x = dx, t = top;
    const d = `M${x} ${t + 9} L${x} ${t + 36} C${x} ${t + 52} ${x - 24} ${t + 52} ${x - 24} ${t + 36}
               L${x - 24} ${t + 27}`;
    return `<g>
      <circle cx="${x}" cy="${t + 4.5}" r="4.5" fill="none" stroke="url(#${P}hook)" stroke-width="2.6"/>
      <path d="${d}" fill="none" stroke="url(#${P}hook)" stroke-width="3.6" stroke-linecap="round"/>
      <path d="M${x - 24} ${t + 27} l-1 -4 l5 7" fill="none" stroke="#ff9e3d" stroke-width="2.4" stroke-linejoin="round"/>
      <path d="M${x - 1} ${t + 11} L${x - 1} ${t + 35}" stroke="#fff4e6" stroke-width="1" opacity="0.8"/>
      <path d="M${x - 4} ${t + 45} q-8 2 -16 -5" fill="none" stroke="#fff4e6" stroke-width="0.9" opacity="0.6"/>
    </g>`;
  }

  /* ---------- One drawing function per part type ----------
     Each works in its own local box: x = 0 is the line's centre, the line
     enters at y = 0 and leaves at y = h. Each returns
       { h, w, svg, branchAt? }
     where w is the full width (used by the flat lay to fit the cell) and
     branchAt {x, y} is where a branch hangs off (three-way swivel, dropper).
     opts = { P, count, isLast, line, flat }
       P     - gradient id prefix
       line  - type of the line around this part (for stubs), e.g. 'mono'
       flat  - true when drawn for the flat lay (no line through it)
  */
  const PARTS = {

    swivel(o) {
      const P = o.P;
      return { h: 46, w: 20, svg: `
        ${eye(P, 0, 6, 5)}
        <rect x="-7" y="12" width="14" height="22" rx="6" fill="url(#${P}barrel)"/>
        <line x1="-7" y1="23" x2="7" y2="23" stroke="#000" stroke-width="1" opacity="0.6"/>
        ${eye(P, 0, 40, 5)}` };
    },

    'snap-swivel'(o) {
      const P = o.P;
      return { h: 76, w: 26, svg: `
        ${eye(P, 0, 6, 5)}
        <rect x="-7" y="12" width="14" height="20" rx="6" fill="url(#${P}barrel)"/>
        ${eye(P, 0, 37, 4.5)}
        <path d="M0 42 L-9 50 L-9 66 Q0 78 9 66 L9 52 L1 47" fill="none" stroke="#aab4bd"
          stroke-width="2.8" stroke-linejoin="round"/>
        <path d="M-7.5 52 L-7.5 64" stroke="#ffffff" stroke-width="1" opacity="0.8"/>` };
    },

    'three-way-swivel'(o) {
      const P = o.P;
      return { h: 54, w: 46, branchAt: { x: 22, y: 27 }, svg: `
        ${eye(P, 0, 6, 5)}
        <circle cx="0" cy="27" r="10" fill="url(#${P}ball)"/>
        <circle cx="-3" cy="23.5" r="2.6" fill="#ffffff" opacity="0.9"/>
        <rect x="9" y="24" width="7" height="6" rx="2" fill="url(#${P}barrel)"/>
        ${eye(P, 21, 27, 5)}
        ${eye(P, 0, 48, 5)}` };
    },

    crimp(o) {
      const P = o.P;
      return { h: 32, w: 18, svg: `
        ${o.flat ? '' : stub(0, 32, o.line)}
        <rect x="-7" y="7" width="14" height="18" rx="2.5" fill="url(#${P}barrel)"/>
        <line x1="-7" y1="13" x2="7" y2="13" stroke="#000" stroke-width="1.6"/>
        <line x1="-7" y1="19" x2="7" y2="19" stroke="#000" stroke-width="1.6"/>` };
    },

    'trolling-lead'(o) {
      const P = o.P;
      return { h: 96, w: 34, svg: `
        ${eye(P, 0, 6, 5)}
        <path d="M0 12 C18 24 18 70 0 84 C-18 70 -18 24 0 12 Z" fill="url(#${P}leadBody)"/>
        <path d="M-6 26 C-9 40 -9 56 -6 68" fill="none" stroke="#ffffff" stroke-width="1.6" opacity="0.7"/>
        ${eye(P, 0, 90, 5)}` };
    },

    sinker(o) {
      const P = o.P;
      if (o.isLast) {
        // Bank sinker (teardrop) with a brass eye on top.
        return { h: 78, w: 38, svg: `
          ${eye(P, 0, 6, 5)}
          <path d="M0 12 C16 34 20 52 14 64 Q0 80 -14 64 C-20 52 -16 34 0 12 Z" fill="url(#${P}lead)"/>
          <path d="M-5 30 C-10 42 -11 52 -8 60" fill="none" stroke="#ffffff" stroke-width="1.4" opacity="0.6"/>` };
      }
      // Egg sinker with the line running through it (on the table: just the
      // egg, with the dark hole showing at each end).
      return { h: 58, w: 30, svg: `
        ${o.flat ? '' : stub(0, 58, o.line)}
        ${o.flat ? '<ellipse cx="0" cy="9" rx="2.5" ry="1.2" fill="#000"/>' : ''}
        <ellipse cx="0" cy="29" rx="13" ry="20" fill="url(#${P}lead)"/>
        <ellipse cx="-4" cy="21" rx="3" ry="6" fill="#ffffff" opacity="0.35"/>` };
    },

    // Popping cork / foam float: a shaded cone with a bead on top.
    float(o) {
      const P = o.P;
      return { h: 80, w: 30, svg: `
        ${o.flat ? '' : stub(0, 80, o.line)}
        <path d="M-13 14 L13 14 L7 54 L-7 54 Z" fill="url(#${P}float)"/>
        <path d="M-9 17 L-5 50" stroke="#ffffff" stroke-width="1.2" opacity="0.7"/>
        <rect x="-6" y="54" width="12" height="8" rx="2" fill="url(#${P}barrel)"/>
        <circle cx="0" cy="9" r="4.5" fill="url(#${P}bead)"/>` };
    },

    // Release clip: shaded metal pin clip.
    'release-clip'(o) {
      return { h: 64, w: 40, svg: `
        ${o.flat ? '' : stub(0, 64, o.line)}
        <path d="M0 10 L18 10 L18 24 Q18 32 10 32 L0 32 L0 46 L16 46" fill="none" stroke="#dfe5ea"
          stroke-width="3" stroke-linejoin="round"/>
        <path d="M1 12 L16 12" stroke="#ffffff" stroke-width="1" opacity="0.8"/>
        <circle cx="18" cy="10" r="3.2" fill="#ffffff"/>` };
    },

    bead(o) {
      const P = o.P;
      const n = clampCount(o.count, 4);
      const h = 12 + n * 18;
      let svg = o.flat ? '' : stub(0, h, o.line);
      for (let i = 0; i < n; i++) {
        const cy = 15 + i * 18;
        svg += `<circle cx="0" cy="${cy}" r="8" fill="url(#${P}bead)"/>
                <circle cx="-2.6" cy="${cy - 3}" r="1.8" fill="#ffffff" opacity="0.9"/>`;
      }
      return { h, w: 20, svg };
    },

    'dropper-loop'(o) {
      const c = COLORS[o.line] || COLORS.mono;
      return { h: 60, w: 40, branchAt: { x: 34, y: 30 }, svg: `
        <line x1="0" y1="0" x2="0" y2="60" stroke="${c}" stroke-width="2.2"/>
        <path d="M0 22 C12 12 34 18 34 30 C34 42 12 48 0 38" fill="none" stroke="${c}" stroke-width="2.4"/>
        <path d="M0 22 C12 12 34 18 34 30" fill="none" stroke="#ffffff" stroke-width="0.8" opacity="0.6"/>
        <circle cx="0" cy="30" r="3.2" fill="${c}"/>` };
    },

    hook(o) {
      const n = clampCount(o.count, 3);
      let svg = '';
      for (let i = 0; i < n; i++) svg += hookShape(o.P, (i - (n - 1) / 2) * 30, 0);
      // cx: the drawing's visual centre (the hook bends out to the left of its eye).
      return { h: 54, w: 30 * n + 10, cx: -12, svg };
    },

    'assist-hook'(o) {
      const P = o.P;
      const n = clampCount(o.count, 3);
      let svg = eye(P, 0, 5, 5);
      for (let i = 0; i < n; i++) {
        const dx = (i - (n - 1) / 2) * 30;
        // Cord: a thick shaded band with a darker twist pattern on top.
        svg += `<path d="M0 10 Q${dx} 18 ${dx} 30" fill="none" stroke="url(#${P}cord)" stroke-width="4" stroke-linecap="round"/>
                <path d="M0 10 Q${dx} 18 ${dx} 30" fill="none" stroke="#3a2a10" stroke-width="4" stroke-dasharray="1.5 3"/>`;
        svg += hookShape(P, dx, 28);
      }
      return { h: 84, w: 30 * n + 10, cx: -12, svg };
    },

    jig(o) {
      const P = o.P;
      return { h: 104, w: 32, svg: `
        ${eye(P, 0, 6, 5)}
        <path d="M0 12 C15 28 15 70 5 98 L-5 98 C-15 70 -15 28 0 12 Z" fill="url(#${P}jig)"/>
        <path d="M-3 22 C-8 40 -8 64 -3 84" fill="none" stroke="#ffffff" stroke-width="1.6" opacity="0.75"/>
        <path d="M2 40 l7 6 M1 54 l8 6 M1 68 l6 6" stroke="#ffffff" stroke-width="0.8" opacity="0.5"/>
        <circle cx="0" cy="27" r="3.4" fill="#000"/>
        <circle cx="0.8" cy="26" r="1" fill="#ffffff"/>` };
    },

    lure(o) {
      // A trolling lure: shaded bullet head with an eye, then a flowing skirt.
      const P = o.P;
      let skirt = '';
      const colors = ['#ff7b5c', '#ffb199', '#ff5c8a', '#ff7b5c', '#ffd400', '#ff7b5c', '#ffb199'];
      for (let i = 0; i < 7; i++) {
        const sx = -10 + i * 3.3;
        const ex = -16 + i * 5.3;
        skirt += `<path d="M${r1(sx)} 44 C${r1(sx - 2)} 66 ${r1(ex + 3)} 80 ${r1(ex)} 100" fill="none"
          stroke="${colors[i]}" stroke-width="2" stroke-linecap="round" opacity="${i % 2 ? 0.75 : 0.95}"/>`;
      }
      return { h: 102, w: 40, svg: `
        ${eye(P, 0, 5, 4)}
        ${skirt}
        <path d="M0 10 C14 12 15 30 12 46 L-12 46 C-15 30 -14 12 0 10 Z" fill="url(#${P}lure)"/>
        <path d="M-6 16 C-9 24 -9 34 -8 42" fill="none" stroke="#ffffff" stroke-width="1.4" opacity="0.75"/>
        <circle cx="6" cy="24" r="4" fill="#ffffff" opacity="0.95"/>
        <circle cx="6.8" cy="24.5" r="2.2" fill="#000"/>` };
    },

    light(o) {
      // Deep-drop LED: glowing capsule(s) stacked on the line, with a halo.
      const P = o.P;
      const n = clampCount(o.count, 3);
      const each = 50;
      const h = 12 + n * each;
      let svg = o.flat ? '' : stub(0, h, o.line);
      for (let i = 0; i < n; i++) {
        const top = 8 + i * each;
        svg += `<ellipse cx="0" cy="${top + 21}" rx="24" ry="30" fill="url(#${P}halo)"/>
          <g filter="url(#${P}glow)">
            <rect x="-8" y="${top}" width="16" height="42" rx="8" fill="url(#${P}light)"/>
          </g>
          <rect x="-8" y="${top + 4}" width="16" height="5" fill="#000" opacity="0.45"/>
          <rect x="-4" y="${top + 12}" width="3" height="22" rx="1.5" fill="#ffffff" opacity="0.85"/>`;
      }
      return { h, w: 50, svg };
    },

    'bimini-loop'(o) {
      const c = COLORS.braid;
      let twist = 'M0 0';
      for (let y = 0; y < 30; y += 5) twist += ` Q6 ${y + 1.25} 0 ${y + 2.5} Q-6 ${y + 3.75} 0 ${y + 5}`;
      return { h: 84, w: 28, svg: `
        <path d="${twist}" fill="none" stroke="${c}" stroke-width="2.4"/>
        <path d="M0 30 C-14 42 -10 70 0 84 M0 30 C14 42 10 70 0 84" fill="none" stroke="${c}" stroke-width="2.2"/>
        <path d="M-1 33 C-11 44 -8 66 -1 80" fill="none" stroke="#ffffff" stroke-width="0.7" opacity="0.5"/>` };
    }
  };

  // Unknown part types: a neutral shaded box with a "?" so a typo in the data
  // shows up as a visible placeholder instead of an error.
  function unknownPart(o) {
    return { h: 44, w: 30, svg: `
      ${o.flat ? '' : stub(0, 44, o.line)}
      <rect x="-12" y="8" width="24" height="28" rx="5" fill="url(#${o.P}unknown)"/>
      <text x="0" y="29" text-anchor="middle" font-size="18" font-weight="700" fill="#000">?</text>` };
  }

  function drawPart(type, opts) {
    const fn = PARTS[type];
    try {
      return fn ? fn(opts) : unknownPart(opts);
    } catch (e) {
      return unknownPart(opts);
    }
  }

  /* ---------- Lines (braid / mono / fluoro / wire) ----------
     A line is a list of points; it is drawn as a few layered strokes:
     a soft blurred glow underneath, the coloured core, and a thin white
     highlight on one side, which together make it look round. */
  function linePath(points) {
    return points.map((p, i) => (i ? 'L' : 'M') + r1(p[0]) + ' ' + r1(p[1])).join(' ');
  }

  function drawLine(P, type, points) {
    const d = linePath(points);
    const c = COLORS[type] || COLORS.mono;
    const hi = linePath(points.map((p) => [p[0] - 0.9, p[1]]));
    let core;
    if (type === 'braid') {
      // Woven look: the core with tiny dark gaps across it.
      core = `<path d="${d}" fill="none" stroke="${c}" stroke-width="3"/>
              <path d="${d}" fill="none" stroke="#000" stroke-width="3" stroke-dasharray="1.2 2.6" opacity="0.55"/>`;
    } else if (type === 'wire') {
      core = `<path d="${d}" fill="none" stroke="${c}" stroke-width="2.2"/>
              <path d="${d}" fill="none" stroke="#000" stroke-width="2.2" stroke-dasharray="0.8 3" opacity="0.5"/>`;
    } else if (type === 'lead-core') {
      // Lead core: thick line with color-change segments.
      core = `<path d="${d}" fill="none" stroke="${c}" stroke-width="3.4"/>
              <path d="${d}" fill="none" stroke="#ff5c8a" stroke-width="3.4" stroke-dasharray="10 10"/>`;
    } else if (type === 'fluoro') {
      core = `<path d="${d}" fill="none" stroke="${c}" stroke-width="2.4" opacity="0.85"/>`;
    } else {
      core = `<path d="${d}" fill="none" stroke="${c}" stroke-width="2.2"/>`;
    }
    return `<g>
      <path d="${d}" fill="none" stroke="${c}" stroke-width="7" opacity="0.28" filter="url(#${P}soft)"/>
      ${core}
      <path d="${hi}" fill="none" stroke="#ffffff" stroke-width="0.7" opacity="0.55"/>
    </g>`;
  }

  /* =====================================================================
     1. HANGING: the whole rig hanging in the water
     ===================================================================== */

  /*
    Layout plan (all in SVG units; the main line runs near x = 0):
      - Walk the parts top to bottom, keeping a running "y".
      - A line part becomes a gently curving segment of a set length.
      - Any other part is drawn by its PARTS function, placed on the curve
        and tilted to follow it.
      - A branch hangs off to the right of its three-way swivel or dropper,
        in its own column. The next main-line hardware waits until the
        branch has finished, so nothing overlaps (a line may run alongside).
      - Parts get slightly smaller further down, a gentle depth cue.
  */
  function hanging(rig) {
    rig = rig || {};
    const P = 'r3d' + (++instanceCounter) + '-';
    const parts = Array.isArray(rig.parts) ? rig.parts : [];
    const n = parts.length;

    // Shorter line segments on long rigs so the picture is not too tall.
    const LINE_LEN = n > 10 ? 44 : n > 7 ? 56 : 70;
    const BRANCH_OFFSET = 96; // how far right a branch column sits
    const GAP = 4;            // small gap between parts (the knot sits here)
    const BRANCH_CLEAR = 30;  // a branch part may start this far above the previous branch's end

    // The sway: x position of the main line at a given y.
    const sway = (amp, period, phase) => (y) => amp * Math.sin((y + phase) / period * Math.PI * 2);
    const mainX = sway(7, 520, 40);

    let lines = '';     // line strokes (drawn first, underneath)
    let hardware = '';  // shaded parts (drawn on top)
    let knots = '';     // little knot beads at the joins
    let tags = '';      // part numbers
    let minX = -66, maxX = 60;
    let y = 0;
    let lastLine = 'mono';   // line type above the current part
    let pendingBottom = 0;   // bottom of the latest branch (see plan above)

    // Sample a curve between y0 and y1 into points.
    function curvePoints(xFn, y0, y1, xOffset) {
      const pts = [];
      const steps = Math.max(2, Math.ceil((y1 - y0) / 6));
      for (let k = 0; k <= steps; k++) {
        const yy = y0 + (y1 - y0) * k / steps;
        pts.push([xOffset + xFn(yy), yy]);
      }
      return pts;
    }

    // Place one non-line part with its top at (x(y0), y0), tilted along the curve.
    // Returns its info plus the global transform helpers.
    function placePart(sym, xFn, xOffset, y0, scale) {
      const h = sym.h * scale;
      const xTop = xOffset + xFn(y0);
      const xBot = xOffset + xFn(y0 + h);
      // Tilt so the bottom of the part lands back on the curve.
      const angle = -Math.atan2(xBot - xTop, h) * 180 / Math.PI;
      const svg = `<g transform="translate(${r1(xTop)} ${r1(y0)}) rotate(${r1(angle)}) scale(${r1(scale * 100) / 100})">${sym.svg}</g>`;
      // Convert a local point to global coordinates (for the branch arm).
      const toGlobal = (lx, ly) => {
        const a = angle * Math.PI / 180;
        const sx = lx * scale, sy = ly * scale;
        return [xTop + sx * Math.cos(a) - sy * Math.sin(a), y0 + sx * Math.sin(a) + sy * Math.cos(a)];
      };
      return { svg, h, toGlobal };
    }

    function knot(x, yy) {
      return `<circle cx="${r1(x)}" cy="${r1(yy)}" r="2.6" fill="${COLORS.knot}" opacity="0.9"/>`;
    }

    // Part numbers are collected first and drawn at the end, once we know
    // how tall the picture is (so they can be sized to stay readable).
    const tagList = [];
    function tag(x, yy, text) {
      tagList.push({ x, y: yy, text });
      return '';
    }

    // Draw a branch hanging from (ax, ay), in a column to the right.
    function drawBranch(branch, mainIndex, ax, ay, parentLine) {
      const bparts = Array.isArray(branch.parts) ? branch.parts : [];
      if (!bparts.length) return ay;
      const colX = ax + BRANCH_OFFSET - 22;
      const bx = sway(4, 300, 120);
      const startY = ay + 22;
      // Arm from the attachment point out to the branch column.
      const armType = isLine(bparts[0].type) ? bparts[0].type : parentLine;
      const arm = [];
      for (let k = 0; k <= 10; k++) {
        const t = k / 10;
        // A soft curve: out sideways first, then down.
        const xx = ax + (colX + bx(startY) - ax) * Math.sin(t * Math.PI / 2);
        const yy = ay + (startY - ay) * (1 - Math.cos(t * Math.PI / 2));
        arm.push([xx, yy]);
      }
      lines += drawLine(P, armType, arm);
      knots += knot(ax, ay);

      let by = startY;
      let bLine = armType;
      bparts.forEach((bp, j) => {
        const label = (mainIndex + 1) + String.fromCharCode(97 + j); // 4a, 4b...
        if (j > 0) { knots += knot(colX + bx(by), by); by += GAP; }
        if (isLine(bp.type)) {
          const len = LINE_LEN * 0.8;
          lines += drawLine(P, bp.type, curvePoints(bx, by, by + len, colX));
          tags += tag(colX + 30, by + len / 2, label);
          by += len;
          bLine = bp.type;
        } else {
          const sym = drawPart(bp.type, { P, count: bp.count, isLast: j === bparts.length - 1, line: bLine });
          const placed = placePart(sym, bx, colX, by, 0.95);
          hardware += placed.svg;
          tags += tag(colX + Math.max(30, sym.w / 2 + 16), by + placed.h / 2, label);
          maxX = Math.max(maxX, colX + sym.w / 2 + 30);
          by += placed.h;
        }
      });
      maxX = Math.max(maxX, colX + 66); // room for the branch tags
      return by;
    }

    parts.forEach((part, i) => {
      const type = part && part.type;
      // Gentle depth cue: 100% size at the top, about 88% at the bottom.
      const scale = 1 - 0.12 * (n > 1 ? i / (n - 1) : 0);

      if (i > 0) {
        knots += knot(mainX(y), y);
        y += GAP;
      }

      if (isLine(type)) {
        // A line may run alongside a branch above it, so stretch it if needed.
        const len = Math.max(LINE_LEN, pendingBottom - BRANCH_CLEAR - y - GAP);
        lines += drawLine(P, type, curvePoints(mainX, y, y + len, 0));
        tags += tag(-42, y + len / 2, String(i + 1));
        y += len;
        lastLine = type;
        return;
      }

      // A part with its own branch must start low enough that its branch arm
      // passes under the previous branch. (Other hardware can sit beside a
      // branch: the branch hangs in its own column.)
      const hasBranch = part && part.branch && Array.isArray(part.branch.parts) && part.branch.parts.length;
      if (hasBranch && pendingBottom - BRANCH_CLEAR > y) y = pendingBottom - BRANCH_CLEAR;

      const sym = drawPart(type, { P, count: part.count, isLast: i === n - 1, line: lastLine });
      const placed = placePart(sym, mainX, 0, y, scale);
      hardware += placed.svg;
      tags += tag(-Math.max(42, sym.w / 2 + 18), y + placed.h / 2, String(i + 1));
      minX = Math.min(minX, -sym.w / 2 - 20);
      maxX = Math.max(maxX, sym.w / 2 + 20);

      // Branch: from the part's branch point, or its right side if it has none.
      if (hasBranch) {
        const at = sym.branchAt || { x: sym.w / 2, y: sym.h / 2 };
        const g = placed.toGlobal(at.x, at.y);
        pendingBottom = drawBranch(part.branch, i, g[0], g[1], lastLine) + 10;
      }
      y += placed.h;
    });

    if (!n) {
      hardware = `<text x="0" y="40" text-anchor="middle" font-size="18" fill="${COLORS.muted}">No parts</text>`;
      y = 60;
    }

    const bottom = Math.max(y, pendingBottom);
    const pad = 16;
    const vbX = minX - pad, vbY = -pad;
    const vbW = maxX - minX + pad * 2, vbH = bottom + pad * 2;

    // Tag size: about 14 units on a short rig, bigger on a tall one so it
    // still ends up roughly 10-12 px when the whole rig is shrunk to fit.
    const tagSize = Math.max(14, Math.min(28, 14 * vbH / 650));
    tags = tagList.map((t) => `<text x="${r1(t.x)}" y="${r1(t.y + tagSize * 0.35)}" text-anchor="middle"
      font-size="${r1(tagSize)}" font-family="system-ui, sans-serif" font-weight="700"
      fill="${COLORS.dim}">${esc(t.text)}</text>`).join('');

    // Faint drifting specks in the water: a sense of depth without any fill.
    const rand = makeRandom(rig.id || rig.name || 'rig');
    let specks = '';
    const speckCount = Math.min(60, Math.round(vbW * vbH / 7000));
    for (let k = 0; k < speckCount; k++) {
      const sx = vbX + rand() * vbW, sy = vbY + rand() * vbH;
      specks += `<circle cx="${r1(sx)}" cy="${r1(sy)}" r="${r1(0.6 + rand() * 1.1)}" fill="#4dfcff" opacity="${r1(0.1 + rand() * 0.25)}"/>`;
    }

    return `<svg class="render3d render3d-hanging" xmlns="http://www.w3.org/2000/svg"
      viewBox="${r1(vbX)} ${r1(vbY)} ${r1(vbW)} ${r1(vbH)}" preserveAspectRatio="xMidYMid meet"
      style="display:block;width:100%;height:100%" role="img"
      aria-label="${esc('Illustration of ' + (rig.name || 'rig') + ' hanging in the water')}">
      ${defs(P)}
      <g>${specks}</g>
      <g>${lines}</g>
      <g>${knots}</g>
      <g>${hardware}</g>
      <g>${tags}</g>
    </svg>`;
  }

  /* =====================================================================
     2. FLAT LAY: the tackle laid out on the table
     ===================================================================== */

  // Shorter text for the labels: drop "(...)" notes and "#2" style numbers.
  function tidy(text) {
    return String(text || '')
      .replace(/\([^)]*\)/g, '')
      .replace(/#\s*\d+/g, '')
      .replace(/\s+/g, ' ')
      .replace(/\s+([,;])/g, '$1')
      .replace(/[,;\s]+$/, '')
      .trim();
  }

  // Collect the items to pull from the bag: every part (and branch part)
  // except tied loops. Identical items (same type, label and size) are merged
  // and their counts added up, e.g. three identical circle hooks -> "x3".
  function bagItems(rig) {
    const items = [];
    const byKey = {};
    function add(part, isLast) {
      if (!part || TIED_TYPES.includes(part.type)) return;
      const label = tidy(part.label) || typeName(part.type);
      const size = tidy(part.size);
      const key = part.type + '|' + label.toLowerCase() + '|' + size.toLowerCase();
      const count = clampCount(part.count, 99);
      if (byKey[key]) {
        byKey[key].count += count;
      } else {
        byKey[key] = { type: part.type, label, size, count, partCount: part.count, isLast };
        items.push(byKey[key]);
      }
    }
    // isLast matters for sinkers: a sinker at the very end is a bank sinker,
    // one in the middle of the line is an egg sinker.
    const main = Array.isArray(rig.parts) ? rig.parts : [];
    main.forEach((p, i) => {
      add(p, i === main.length - 1);
      if (p && p.branch && Array.isArray(p.branch.parts)) {
        const b = p.branch.parts;
        b.forEach((bp, j) => add(bp, j === b.length - 1));
      }
    });
    return items;
  }

  // A spool of line (braid, mono, fluoro), seen from the side, centred at 0,0.
  function spool(P, type) {
    const c = COLORS[type] || COLORS.mono;
    let wraps = '';
    for (let x = -24; x <= 24; x += 4) {
      wraps += `<line x1="${x}" y1="-19" x2="${x + 3}" y2="19" stroke="#000" stroke-width="0.8" opacity="0.45"/>`;
    }
    return { w: 84, h: 64, svg: `
      <ellipse cx="-30" cy="0" rx="8" ry="28" fill="url(#${P}flange)" opacity="0.8"/>
      <rect x="-30" y="-20" width="60" height="40" fill="url(#${P}spool-${type})"/>
      ${wraps}
      <ellipse cx="30" cy="0" rx="8" ry="28" fill="url(#${P}flange)"/>
      <ellipse cx="30" cy="0" rx="3" ry="9" fill="#000"/>
      <path d="M-14 20 C-16 30 -30 30 -38 26" fill="none" stroke="${c}" stroke-width="2"/>` };
  }

  // A coil of wire: a few overlapping loops with a highlight.
  function coil(P) {
    let loops = '';
    for (let i = 0; i < 4; i++) {
      const dx = -12 + i * 8;
      loops += `<ellipse cx="${dx}" cy="0" rx="18" ry="24" fill="none" stroke="${COLORS.wire}" stroke-width="2" opacity="${0.55 + i * 0.12}"/>`;
    }
    return { w: 76, h: 60, svg: `
      ${loops}
      <path d="M-26 -10 A18 24 0 0 1 -14 -22" fill="none" stroke="#ffffff" stroke-width="1" opacity="0.9"/>
      <path d="M24 10 C34 20 36 26 32 32" fill="none" stroke="${COLORS.wire}" stroke-width="2"/>` };
  }

  // Break text into lines of at most "max" characters, at most "maxLines"
  // lines; an ellipsis marks anything cut off.
  function wrap(text, max, maxLines) {
    const words = String(text).split(' ');
    const out = [];
    let cur = '';
    for (const w of words) {
      const next = cur ? cur + ' ' + w : w;
      if (next.length <= max) { cur = next; continue; }
      if (cur) out.push(cur);
      cur = w.length > max ? w.slice(0, max - 1) + '\u2026' : w;
    }
    if (cur) out.push(cur);
    if (out.length > maxLines) {
      const kept = out.slice(0, maxLines);
      let last = kept[maxLines - 1];
      if (last.length > max - 1) last = last.slice(0, max - 1);
      kept[maxLines - 1] = last.replace(/[\s,;]+$/, '') + '\u2026';
      return kept;
    }
    return out;
  }

  function flatLay(rig) {
    rig = rig || {};
    const P = 'r3d' + (++instanceCounter) + '-';
    const items = bagItems(rig);
    const count = items.length;

    // Grid: the SVG is always 600 units wide, so on a 600 px screen one unit
    // is one pixel and the font sizes below are real pixel sizes.
    const W = 600;
    const cols = count <= 1 ? 1 : count <= 4 ? 2 : count <= 9 ? 3 : 4;
    const rows = Math.max(1, Math.ceil(count / cols));
    const cellW = W / cols;
    const cellH = Math.min(cellW * 1.05, 600 / rows);
    const H = rows * cellH;

    // Text sizes (px at 600 wide). Smaller grids get bigger text.
    const labelSize = cols >= 4 ? 16.5 : cols === 3 ? 19 : 22;
    const sizeSize = labelSize - 1;
    const charsPerLine = Math.floor((cellW - 10) / (labelSize * 0.54));
    // Every cell keeps the same room for text (2 label lines + 1 size line),
    // so all the objects are drawn the same size and line up neatly.
    const textH = 2 * (labelSize + 3) + (sizeSize + 3);

    let body = '';
    items.forEach((it, k) => {
      const col = k % cols, row = Math.floor(k / cols);
      const x0 = col * cellW, y0 = row * cellH;
      const cx = x0 + cellW / 2;

      // Text first, so we know how much room is left for the object.
      const showCount = !isLine(it.type) && it.count > 1;
      const labelLines = wrap(it.label + (showCount ? ' x' + it.count : ''), charsPerLine, 2);
      const sizeLines = it.size ? wrap(it.size, charsPerLine, 1) : [];

      // Object area: the top part of the cell.
      const objTop = y0 + 8;
      const objH = Math.max(30, cellH - textH - 20);
      const objW = cellW - 24;

      // Draw the object (spool / coil for lines, the shaded part otherwise).
      let sym;
      let centred; // true when the drawing is centred on 0,0 (spools)
      if (it.type === 'wire') { sym = coil(P); centred = true; }
      else if (isLine(it.type)) { sym = spool(P, it.type); centred = true; }
      else {
        // Draw multiples (twin hooks etc.) as the part itself does; beads and
        // lights show their count stacked.
        sym = drawPart(it.type, { P, count: it.partCount, isLast: it.isLast, line: 'mono', flat: true });
        centred = false;
      }
      const s = Math.min(objW / sym.w, objH / sym.h, 2.2);
      const oy = objTop + (objH - sym.h * s) / 2;
      const transform = centred
        ? `translate(${r1(cx)} ${r1(objTop + objH / 2)}) scale(${r1(s * 100) / 100})`
        : `translate(${r1(cx - (sym.cx || 0) * s)} ${r1(oy)}) scale(${r1(s * 100) / 100})`;
      body += `<g transform="${transform}">${sym.svg}</g>`;

      // Labels: name (white, bold) then size (grey).
      let ty = objTop + objH + 6 + labelSize;
      labelLines.forEach((line) => {
        body += `<text x="${r1(cx)}" y="${r1(ty)}" text-anchor="middle" font-size="${labelSize}"
          font-weight="700" fill="#ffffff">${esc(line)}</text>`;
        ty += labelSize + 3;
      });
      sizeLines.forEach((line) => {
        body += `<text x="${r1(cx)}" y="${r1(ty)}" text-anchor="middle" font-size="${sizeSize}"
          fill="${COLORS.muted}">${esc(line)}</text>`;
        ty += sizeSize + 3;
      });

      // A faint outline around each cell, like items placed on a mat.
      body += `<rect x="${r1(x0 + 4)}" y="${r1(y0 + 4)}" width="${r1(cellW - 8)}" height="${r1(cellH - 8)}"
        rx="10" fill="none" stroke="#2a2f33" stroke-width="1.5"/>`;
    });

    if (!count) {
      body = `<text x="300" y="60" text-anchor="middle" font-size="22" fill="${COLORS.muted}">Nothing to pull from the bag</text>`;
    }

    return `<svg class="render3d render3d-flatlay" xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 ${W} ${r1(count ? H : 100)}" preserveAspectRatio="xMidYMid meet"
      style="display:block;width:100%;height:100%" role="img"
      aria-label="${esc('Tackle for ' + (rig.name || 'rig') + ' laid out: ' + items.map((it) => it.label).join(', '))}"
      font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif">
      ${defs(P)}
      ${body}
    </svg>`;
  }

  // Make these available to the other scripts as window.RigRender3D.
  window.RigRender3D = { hanging, flatLay };
})();
