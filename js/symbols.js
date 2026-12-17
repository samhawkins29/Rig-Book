/*
  symbols.js - one drawing function per part type.

  Every symbol is drawn in its own little coordinate box:
    - 100 units wide, with the line running down the middle at x = 50
    - the line enters at the top (y = 0) and leaves at the bottom (y = height)
  The diagram code (diagram.js) stacks these boxes top to bottom to draw a rig.

  Each function returns an object (like a small C# record):
    { height: number, svg: string, branchAt: {x, y} or null }
  "svg" is a string of SVG elements. "branchAt" is where a dropper's branch
  attaches (only the dropper loop has one).

  Colors are NOT set here. Each shape gets a CSS class such as "c-braid",
  and css/app.css decides the color. That keeps all colors in one place.
*/

(function () {
  'use strict';

  // A straight piece of line from y1 to y2 down the middle.
  function stem(y1, y2, cls) {
    return `<line class="${cls}" x1="50" y1="${y1}" x2="50" y2="${y2}"/>`;
  }

  // Small ring (an eye on a swivel, hook, lead, etc.).
  function ring(cx, cy, r, cls) {
    return `<circle class="${cls} nofill" cx="${cx}" cy="${cy}" r="${r}"/>`;
  }

  // Draw "count" copies of a shape side by side (twin hooks etc.).
  // drawOne(xOffset) must return an SVG string.
  function repeat(count, spacing, drawOne) {
    const n = Math.max(1, Math.min(count || 1, 3));
    let out = '';
    for (let i = 0; i < n; i++) {
      const offset = (i - (n - 1) / 2) * spacing;
      out += drawOne(offset);
    }
    return out;
  }

  // One hook shape with its eye at the top. dx shifts it sideways.
  function hookShape(dx, top, cls) {
    const x = 50 + dx;
    return `<g class="${cls}">
      <circle class="nofill" cx="${x}" cy="${top + 5}" r="5"/>
      <path class="nofill" d="M${x} ${top + 10} L${x} ${top + 38}
        A12 12 0 0 1 ${x - 24} ${top + 38} L${x - 24} ${top + 28} l7 6"/>
    </g>`;
  }

  /* ---------- The symbol table: part type -> drawing function ---------- */
  // Each function receives "opts": { count, isLast } from the rig data.
  const SYMBOLS = {

    // Braid: two strands woven around each other.
    braid() {
      const h = 90;
      let a = 'M50 0', b = 'M50 0';
      for (let y = 0; y < h; y += 18) {
        a += ` Q58 ${y + 4.5} 50 ${y + 9} Q42 ${y + 13.5} 50 ${y + 18}`;
        b += ` Q42 ${y + 4.5} 50 ${y + 9} Q58 ${y + 13.5} 50 ${y + 18}`;
      }
      return { height: h, branchAt: null,
        svg: `<path class="c-braid nofill" d="${a}"/><path class="c-braid nofill" d="${b}"/>` };
    },

    // Monofilament: a plain solid line.
    mono() {
      return { height: 90, branchAt: null, svg: stem(0, 90, 'c-mono thick') };
    },

    // Fluorocarbon: a solid line with small tick marks so it is not confused with mono.
    fluoro() {
      let ticks = '';
      for (let y = 15; y < 90; y += 20) {
        ticks += `<line class="c-fluoro" x1="44" y1="${y}" x2="56" y2="${y}"/>`;
      }
      return { height: 90, branchAt: null, svg: stem(0, 90, 'c-fluoro thick') + ticks };
    },

    // Wire: two thin parallel strands with a short twist at each end.
    wire() {
      return { height: 90, branchAt: null, svg: `
        <path class="c-wire nofill" d="M50 0 L46 8 L54 14 L46 20 L46 70 L54 76 L46 82 L50 90"/>
        <path class="c-wire nofill" d="M50 0 L54 8 L46 14 L54 20 L54 70 L46 76 L54 82 L50 90"/>` };
    },

    // Lead-core line: a solid line with colored segments (the colors change
    // every 10 yards on real lead core, so you can count how much is out).
    'lead-core'() {
      let segs = '';
      const cls = ['c-braid', 'c-bead', 'c-mono', 'c-fluoro'];
      for (let y = 0, k = 0; y < 90; y += 18, k++) {
        segs += `<line class="${cls[k % 4]} thick" x1="50" y1="${y}" x2="50" y2="${y + 18}"/>`;
      }
      return { height: 90, branchAt: null, svg: segs +
        '<line class="c-lead" x1="42" y1="45" x2="58" y2="45"/>' };
    },

    // Float: a popping cork / foam float with the line running through it.
    float() {
      return { height: 80, branchAt: null, svg: `
        ${stem(0, 80, 'c-mono')}
        <path class="c-float dim" d="M38 14 L62 14 L56 54 L44 54 Z"/>
        <rect class="c-float nofill" x="44" y="54" width="12" height="8" rx="2"/>
        <line class="c-metal" x1="50" y1="62" x2="50" y2="74"/>
        <circle class="c-bead solid" cx="50" cy="10" r="4"/>` };
    },

    // Release clip: a pin-style clip that lets go of the line on a strike
    // (outrigger or kite clip, rubber band or floss loop doing the same job).
    'release-clip'() {
      return { height: 64, branchAt: null, svg: `
        ${stem(0, 64, 'c-mono')}
        <path class="c-metal nofill" d="M50 10 L68 10 L68 24 Q68 32 60 32 L50 32"/>
        <path class="c-metal nofill" d="M50 32 L50 46 L66 46"/>
        <circle class="c-metal solid" cx="68" cy="10" r="3"/>
        <path class="c-knot nofill" d="M74 28 l8 -8 M74 36 l10 0"/>` };
    },

    // Barrel swivel: ring, barrel, ring.
    swivel() {
      return { height: 50, branchAt: null, svg: `
        ${ring(50, 7, 6, 'c-metal')}
        <rect class="c-metal nofill" x="43" y="14" width="14" height="22" rx="6"/>
        ${ring(50, 43, 6, 'c-metal')}` };
    },

    // Three-way swivel: rings at the top, bottom and right side.
    // A branch (usually a hook leader) hangs from the side ring.
    'three-way-swivel'() {
      return { height: 56, branchAt: { x: 72, y: 28 }, svg: `
        ${ring(50, 7, 6, 'c-metal')}
        <circle class="c-metal nofill" cx="50" cy="28" r="9"/>
        ${ring(50, 49, 6, 'c-metal')}
        <line class="c-metal" x1="59" y1="28" x2="66" y2="28"/>
        ${ring(72, 28, 6, 'c-metal')}` };
    },

    // Snap swivel: a swivel with a safety-pin snap underneath.
    'snap-swivel'() {
      return { height: 80, branchAt: null, svg: `
        ${ring(50, 7, 6, 'c-metal')}
        <rect class="c-metal nofill" x="43" y="14" width="14" height="20" rx="6"/>
        ${ring(50, 40, 5, 'c-metal')}
        <path class="c-metal nofill" d="M50 45 L42 52 L42 72 Q50 82 58 72 L58 56 L50 50"/>` };
    },

    // Crimp sleeve: a short solid sleeve squeezed around the line.
    crimp() {
      return { height: 36, branchAt: null, svg: `
        ${stem(0, 36, 'c-metal')}
        <rect class="c-metal solid" x="42" y="8" width="16" height="20" rx="2"/>
        <line class="c-black" x1="42" y1="14" x2="58" y2="14"/>
        <line class="c-black" x1="42" y1="22" x2="58" y2="22"/>` };
    },

    // Trolling lead: a torpedo-shaped weight with an eye at each end.
    'trolling-lead'() {
      return { height: 90, branchAt: null, svg: `
        ${ring(50, 7, 6, 'c-lead')}
        <path class="c-lead dim" d="M50 14 C66 26 66 64 50 76 C34 64 34 26 50 14 Z"/>
        ${ring(50, 83, 6, 'c-lead')}` };
    },

    // Sinker: a bank sinker (teardrop) at the end of a line,
    // or an egg sinker with the line running through when something hangs below it.
    sinker(opts) {
      if (opts.isLast) {
        return { height: 70, branchAt: null, svg: `
          ${ring(50, 6, 5, 'c-lead')}
          <path class="c-lead dim" d="M50 12 C64 34 68 50 62 60 Q50 72 38 60 C32 50 36 34 50 12 Z"/>` };
      }
      return { height: 60, branchAt: null, svg: `
        ${stem(0, 60, 'c-lead')}
        <ellipse class="c-lead dim" cx="50" cy="30" rx="13" ry="20"/>` };
    },

    // Bead: a small glowing ball with the line through it.
    bead(opts) {
      // Several beads stack one above the other on the line.
      const n = Math.max(1, Math.min(opts.count || 1, 4));
      const h = 12 + n * 18;
      let svg = stem(0, h, 'c-mono');
      for (let i = 0; i < n; i++) {
        svg += `<circle class="c-bead solid" cx="50" cy="${15 + i * 18}" r="8"/>`;
      }
      return { height: h, branchAt: null, svg };
    },

    // Dropper loop: a loop standing out to the side of the main line.
    // Its branch (usually a hook) hangs from the end of the loop.
    'dropper-loop'() {
      return { height: 60, branchAt: { x: 84, y: 30 }, svg: `
        ${stem(0, 60, 'c-mono thick')}
        <path class="c-mono thick nofill" d="M50 24 C62 14 84 20 84 30 C84 40 62 46 50 36"/>
        <path class="c-mono nofill" d="M47 26 l6 4 l-6 4"/>` };
    },

    // Hook: a J/circle hook outline. "count" draws twins or triples side by side.
    hook(opts) {
      return { height: 56, branchAt: null,
        svg: stem(0, 4, 'c-hook') + repeat(opts.count, 30, (dx) => hookShape(dx, 0, 'c-hook')) };
    },

    // Assist hook: hook(s) hanging from a short cord loop (dashed).
    'assist-hook'(opts) {
      const cords = repeat(opts.count, 30, (dx) =>
        `<path class="c-cord nofill" d="M50 6 Q${50 + dx} 14 ${50 + dx} 26"/>`);
      return { height: 82, branchAt: null, svg: `
        ${ring(50, 4, 4, 'c-metal')}
        ${cords}
        ${repeat(opts.count, 30, (dx) => hookShape(dx, 26, 'c-hook'))}` };
    },

    // Jig: a long slab of metal with an eye at the top.
    jig() {
      return { height: 96, branchAt: null, svg: `
        ${ring(50, 6, 5, 'c-jig')}
        <path class="c-jig dim" d="M50 12 C64 28 64 66 54 90 L46 90 C38 66 36 28 50 12 Z"/>
        <circle class="c-black solid" cx="50" cy="26" r="3"/>` };
    },

    // Lure: a plug body with a diving lip at the nose and a tail at the bottom.
    lure() {
      return { height: 100, branchAt: null, svg: `
        ${ring(50, 5, 4, 'c-lure')}
        <path class="c-lure nofill" d="M42 18 L50 9 L58 18"/>
        <path class="c-lure dim" d="M50 18 C66 30 64 70 50 84 C36 70 34 30 50 18 Z"/>
        <circle class="c-black solid" cx="50" cy="32" r="3.5"/>
        <path class="c-lure nofill" d="M50 84 L40 98 M50 84 L60 98"/>` };
    },

    // Light: a deep-drop LED capsule giving off light rays.
    light() {
      return { height: 70, branchAt: null, svg: `
        ${stem(0, 70, 'c-mono')}
        <rect class="c-light dim" x="42" y="14" width="16" height="42" rx="8"/>
        <path class="c-light nofill" d="M32 22 l-10 -6 M30 35 l-12 0 M32 48 l-10 6
                                        M68 22 l10 -6 M70 35 l12 0 M68 48 l10 6"/>` };
    },

    // Bimini loop: the twisted section, then a long doubled loop below it.
    'bimini-loop'() {
      let twist = 'M50 0';
      for (let y = 0; y < 30; y += 6) {
        twist += ` L44 ${y + 3} L56 ${y + 6}`;
      }
      return { height: 84, branchAt: null, svg: `
        <path class="c-braid nofill" d="${twist}"/>
        <path class="c-braid thick nofill" d="M50 30 C34 40 38 70 50 84 C62 70 66 40 50 30"/>` };
    }
  };

  // Friendly names for the test page and the parts list.
  const TYPE_NAMES = {
    'braid': 'Braid', 'mono': 'Monofilament', 'fluoro': 'Fluorocarbon', 'wire': 'Wire',
    'swivel': 'Swivel', 'snap-swivel': 'Snap swivel', 'three-way-swivel': 'Three-way swivel', 'crimp': 'Crimp',
    'trolling-lead': 'Trolling lead', 'sinker': 'Sinker', 'bead': 'Bead',
    'dropper-loop': 'Dropper loop', 'hook': 'Hook', 'assist-hook': 'Assist hook',
    'jig': 'Jig', 'lure': 'Lure', 'light': 'Light', 'bimini-loop': 'Bimini loop',
    'lead-core': 'Lead-core line', 'float': 'Float', 'release-clip': 'Release clip'
  };

  // Parts that are tied in the line, not pulled from the tackle bag.
  const TIED_TYPES = ['bimini-loop', 'dropper-loop'];

  // Draw a symbol. Unknown types get a simple "?" box so a typo in the JSON
  // shows up on screen instead of crashing the app.
  function draw(type, opts) {
    const fn = SYMBOLS[type];
    if (!fn) {
      return { height: 50, branchAt: null, svg: `
        ${stem(0, 50, 'c-mono')}
        <rect class="c-metal nofill" x="35" y="10" width="30" height="30"/>
        <text class="sym-q" x="50" y="33" text-anchor="middle">?</text>` };
    }
    return fn(opts || {});
  }

  // Make these available to the other scripts as window.RigSymbols
  // (a bit like a public static class in C#).
  window.RigSymbols = {
    draw: draw,
    types: Object.keys(SYMBOLS),
    typeName: (t) => TYPE_NAMES[t] || t,
    isTied: (t) => TIED_TYPES.includes(t),
    // True when a part type has a place to hang a branch from.
    canBranch: (t) => !!(SYMBOLS[t] && SYMBOLS[t]({}).branchAt)
  };
})();
