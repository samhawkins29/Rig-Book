/*
  app.js - the app itself: loads the rigs, picks a screen from the address,
  and draws that screen.

  SCREENS (the part of the address after #):
    #/                     Home: all rigs grouped by type
    #/rig/<id>             Overview: whole rig small, with a parts list
    #/rig/<id>/step/<n>    Rig card: section n of the rig (1 = top)
    #/rig/<id>/parts       Parts list: what to pull from the tackle bag
    #/symbols              Test page showing every part symbol
    #/rig/<id>/pics/<n>    Picture gallery: diagram, 3D view, tackle layout,
                           knot steps and photos, one per screen
    #/knots                All knot and crimp guides
    #/knot/<id>/step/<n>   Knot guide: step n of how to tie it (see knots.js)
    #/knot/<id>/sizes      Sleeve or swivel size chart for that knot
    #/my                   My rigs: rigs you added or changed, export/import
    #/edit/<id>            Form to edit a rig (fill in sizes); #/edit/new adds one
                           (see myrigs.js)

  NAVIGATION AND BACK
    - Moving between screens uses ordinary links (<a href="#/...">). The
      browser adds a history entry, so Back (on the glasses, phone or iPad)
      returns to the previous screen with no special code.
    - Next / Previous on the rig card REPLACE the current history entry
      instead of adding one. The glasses only keep 5 history entries, and
      Back should leave the rig card, not step back through every section.
    - We store a "depth" number in each history entry so the on-screen Back
      button knows whether there is an earlier Rig Book screen to go back to.

  FOCUS
    The glasses move focus between real buttons and links by themselves
    (spatial navigation). We never manage focus manually; after drawing a
    screen we only call .focus() once on the most useful control, such as
    Next on the rig card, so a single tap keeps moving forward.
*/

(function () {
  'use strict';

  const esc = RigDiagram.esc;          // escape text before putting it in HTML
  const app = document.getElementById('app');
  const titleEl = document.getElementById('screen-title');
  const backBtn = document.getElementById('back-button');

  // Rig types in the order shown on Home.
  // Labels for the research "tier" field.
  const TIERS = { popular: 'Popular', advanced: 'Advanced', captain: "Captain's rig" };

  const CATEGORIES = [
    { id: 'trolling', label: 'Trolling' },
    { id: 'bottom', label: 'Bottom' },
    { id: 'jigging', label: 'Jigging' },
    { id: 'deepdrop', label: 'Deep drop' },
    { id: 'inshore', label: 'Inshore' }
  ];

  let builtInRigs = [];     // rigs from data/rigs.json, as downloaded
  let rigs = [];            // what the app shows: built-in rigs with your edits, plus your own rigs
  let depth = 0;            // how many Rig Book screens are behind this one
  let lastRigId = null;     // so Home can put focus back on the rig you came from
  let focusAfterRender = null; // id of the control to focus after the next draw
  let knotReturnHash = null; // rig screen that opened a knot guide (refocus its button on Back)
  let knotReturnId = null;   // id of the "How to tie" button that was used on that screen
  let lastKnotId = null;     // so the knot list can put focus back on the knot you came from

  /* ------------------------------------------------------------------ */
  /* Small helpers                                                       */
  /* ------------------------------------------------------------------ */

  // Show a value from the JSON. null means "unknown" -> "Not set".
  // An empty string means "does not apply" -> nothing is shown.
  function val(v) {
    if (v === null || v === undefined) return '<span class="notset">Not set</span>';
    return esc(v);
  }

  // One "Name: value" line, skipped when the value does not apply ("").
  function field(name, v) {
    if (v === '') return '';
    return `<div class="field"><span class="field-name">${name}</span> ${val(v)}</div>`;
  }

  function connectionText(c) {
    if (!c) return '<span class="notset">Not set</span>';
    return val(c.name);
  }

  // A "How to tie" link for a connection, or '' if no guide fits it.
  // It is an ordinary link, so Back returns to this exact rig screen.
  function knotLink(c, upper, lower, id) {
    const k = RigKnots.forConnection(c, upper, lower);
    if (!k) return '';
    return `<a class="btn knot-btn"${id ? ` id="${id}"` : ''} href="#/knot/${encodeURIComponent(k.id)}/step/1">How to tie: ${esc(k.name)}</a>`;
  }

  // A tap-to-open "Why?" note for a part. <details> is a native control, so
  // the glasses can focus it and Enter opens it with no extra code.
  function whyHtml(part) {
    if (!part || !part.why) return '';
    const src = part.whySource ? ` <a class="small-link" href="${esc(part.whySource)}" target="_blank" rel="noopener">Source</a>` : '';
    return `<details class="why"><summary>Why?</summary><p>${esc(part.why)}${src}</p></details>`;
  }

  // "My rigs": Samuel's starter rigs and any rig added on this device.
  function isMine(r) {
    return r.origin === 'samuel' || r.origin === 'user';
  }

  // Merge the rigs saved on this device into the list (after a save or import).
  function refreshRigs() {
    rigs = RigStore.merge(builtInRigs);
  }

  // How many part sizes are still "Not set" in a rig (loops tied in the line don't count).
  function missingSizes(rig) {
    let n = 0;
    const count = (p) => { if (p.size === null && !RigSymbols.isTied(p.type)) n++; };
    (rig.parts || []).forEach((p) => {
      count(p);
      if (p.branch) (p.branch.parts || []).forEach(count);
    });
    return n;
  }

  function findRig(id) {
    return rigs.find((r) => r.id === id);
  }

  // Small marker for sizes filled in from a sizing chart (not the rig's own source).
  function matched(p) {
    return p && p.sizeFrom === 'chart' ? ' <span class="matched" title="Matched from a sizing chart">matched</span>' : '';
  }

  // Who a rig comes from, in a few words: "Capt. Billy Wells, Mexican Gulf Fishing Co."
  function creditLine(rig) {
    if (rig.origin === 'samuel') return "Samuel's own setup";
    if (rig.origin === 'user') return 'Your own rig';
    const who = [rig.captain, rig.boat].filter(Boolean).join(', ');
    if (who) return who;
    const s = (rig.sources || [])[0];
    return s ? (s.title || '').split(':')[0] : 'Researched';
  }

  // Short label for a part: "Shock leader, 200 lb".
  function shortLabel(p) {
    const name = p.label || RigSymbols.typeName(p.type);
    const count = p.count > 1 ? ` &times;${p.count}` : '';
    const size = p.size ? `, ${esc(p.size)}${matched(p)}` : (p.size === null ? ', <span class="notset">size not set</span>' : '');
    const length = p.length ? `, ${esc(p.length)}` : '';
    return `${esc(name)}${count}${size}${length}`;
  }

  // Check a rig's data and return a list of problems (shown on the overview).
  function checkRig(rig) {
    const problems = [];
    const parts = rig.parts || [];
    const conns = rig.connections || [];
    if (conns.length !== Math.max(parts.length - 1, 0)) {
      problems.push(`Expected ${parts.length - 1} connections, found ${conns.length}.`);
    }
    if (!parts.length) problems.push('This rig has no parts.');
    parts.forEach((p, i) => {
      if (!RigSymbols.types.includes(p.type)) problems.push(`Part ${i + 1} has unknown type "${p.type}".`);
      if (p.branch === true) {
        problems.push(`Part ${i + 1} uses the old "branch": true flag; put it inside a branch object instead.`);
      } else if (p.branch) {
        if (!RigSymbols.canBranch(p.type)) {
          problems.push(`Part ${i + 1} (${p.type}) cannot hold a branch; use a dropper-loop or three-way-swivel.`);
        }
        if ((p.branch.connections || []).length !== (p.branch.parts || []).length) {
          problems.push(`Part ${i + 1} branch needs one connection per branch part.`);
        }
        (p.branch.parts || []).forEach((bp, j) => {
          if (!RigSymbols.types.includes(bp.type)) problems.push(`Part ${i + 1} branch item ${j + 1} has unknown type "${bp.type}".`);
        });
      }
    });
    return problems;
  }

  /* ------------------------------------------------------------------ */
  /* Navigation                                                          */
  /* ------------------------------------------------------------------ */

  // Go to a screen WITHOUT adding a history entry (used by Next/Previous).
  function replaceRoute(hash) {
    history.replaceState({ depth: depth }, '', hash);
    render();
  }

  // Called whenever the address changes (a link was followed or Back was used).
  function onHashChange() {
    if (history.state && typeof history.state.depth === 'number') {
      depth = history.state.depth;        // Back/Forward: entry already has a depth
    } else {
      depth = depth + 1;                  // new entry from a link
      history.replaceState({ depth: depth }, '');
    }
    render();
  }

  // The on-screen Back button does the same as the system Back.
  // If this is the first screen we opened (for example a bookmarked rig),
  // there is nothing to go back to, so go to Home instead.
  backBtn.addEventListener('click', () => {
    if (depth > 0) history.back();
    else replaceRoute('#/');
  });

  /* ------------------------------------------------------------------ */
  /* Screens                                                             */
  /* ------------------------------------------------------------------ */

  /*
    SORTING ON HOME
    One "Sort" button cycles through four ways to group the rigs. A single
    tap on the glasses changes it, and the choice is remembered.
  */
  const SORTS = [
    { id: 'type', label: 'Type' },
    { id: 'captain', label: 'Captain' },
    { id: 'level', label: 'Level' },
    { id: 'fish', label: 'Fish' },
    { id: 'area', label: 'Area' },
    { id: 'style', label: 'Style' }
  ];

  // Labels for the "regions" and "styles" tags in rigs.json (shown in this order).
  const REGIONS = [
    ['gulf', 'Gulf'], ['florida-keys', 'Florida Keys'], ['south-atlantic', 'South Atlantic'],
    ['mid-atlantic', 'Mid-Atlantic'], ['northeast', 'Northeast'], ['pacific', 'Pacific'],
    ['bahamas-caribbean', 'Bahamas/Caribbean']
  ];
  const STYLES = [
    ['trolling', 'Trolling'], ['live-bait', 'Live bait'], ['dead-bait', 'Dead bait'], ['kite', 'Kite'],
    ['drifting', 'Drifting'], ['chunking', 'Chunking'], ['bottom', 'Bottom'], ['jigging', 'Jigging'],
    ['casting', 'Casting'], ['deep-drop', 'Deep drop'], ['surf', 'Surf'], ['pier-bridge', 'Pier and bridge'],
    ['sight-fishing', 'Sight fishing']
  ];

  function getSort() {
    try { return localStorage.getItem('rigbook.sort') || 'type'; } catch (e) { return 'type'; }
  }
  function setSort(id) {
    try { localStorage.setItem('rigbook.sort', id); } catch (e) { /* storage can fail; ignore */ }
  }

  // Returns [{ label, rigs: [...] }] for the chosen sort.
  function groupRigs(sortId) {
    const groups = [];
    const add = (label, r) => {
      let g = groups.find((x) => x.label === label);
      if (!g) { g = { label, rigs: [] }; groups.push(g); }
      g.rigs.push(r);
    };
    if (sortId === 'type') {
      CATEGORIES.forEach((cat) => rigs.filter((r) => r.category === cat.id).forEach((r) => add(cat.label, r)));
    } else if (sortId === 'captain') {
      rigs.filter(isMine).forEach((r) => add('My rigs', r));
      rigs.filter((r) => !isMine(r) && r.captain)
        .sort((a, b) => a.captain.localeCompare(b.captain))
        .forEach((r) => add(r.captain, r));
      rigs.filter((r) => !isMine(r) && !r.captain).forEach((r) => add('Other sources', r));
    } else if (sortId === 'level') {
      rigs.filter(isMine).forEach((r) => add('My rigs', r));
      ['popular', 'advanced', 'captain'].forEach((t) =>
        rigs.filter((r) => !isMine(r) && r.tier === t).forEach((r) => add(TIERS[t], r)));
      rigs.filter((r) => !isMine(r) && !TIERS[r.tier]).forEach((r) => add('Other', r));
    } else if (sortId === 'area' || sortId === 'style') {
      // A rig appears under EACH of its regions (or styles).
      const field = sortId === 'area' ? 'regions' : 'styles';
      const labels = sortId === 'area' ? REGIONS : STYLES;
      rigs.filter(isMine).forEach((r) => add('My rigs', r));
      labels.forEach(([id, label]) =>
        rigs.filter((r) => !isMine(r) && (r[field] || []).includes(id)).forEach((r) => add(label, r)));
      const known = labels.map((x) => x[0]);
      rigs.filter((r) => !isMine(r) && !(r[field] || []).some((t) => known.includes(t)))
        .forEach((r) => add('Other', r));
    } else {
      // Fish: grouped by the first target species, A to Z.
      const fish = (r) => {
        const f = (r.targets || [])[0] || 'Other';
        return f.charAt(0).toUpperCase() + f.slice(1).toLowerCase();   // "wahoo" and "Wahoo" group together
      };
      rigs.slice().sort((a, b) => fish(a).localeCompare(fish(b))).forEach((r) => add(fish(r), r));
    }
    return groups;
  }

  function renderHome() {
    titleEl.textContent = 'Rig Book';
    const sortId = getSort();
    const sort = SORTS.find((s) => s.id === sortId) || SORTS[0];
    let html = `<div class="sort-row">
                  <button type="button" class="btn" id="sort-btn">Sort: ${sort.label}</button>
                  <a class="btn" id="knots-top" href="#/knots">Knots</a>
                  <a class="btn" id="my-top" href="#/my">My rigs</a>
                </div>`;
    const shown = new Set();   // a rig can appear in several groups; only the first gets an id
    groupRigs(sort.id).forEach((group) => {
      const list = group.rigs;
      html += `<section class="group"><h2>${esc(group.label)}</h2><ul class="rig-list">`;
      list.forEach((r) => {
        // One short line under the name: who it is from and the fish.
        const from = isMine(r) ? 'My rig' : RigStore.isEdited(r.id) ? 'Changed by you' : (r.captain || TIERS[r.tier] || '');
        const targets = [from, (r.targets || []).join(', ')].filter(Boolean).join(' · ');
        const idAttr = shown.has(r.id) ? '' : ` id="rig-${esc(r.id)}"`;
        shown.add(r.id);
        html += `<li><a class="rig-link"${idAttr} href="#/rig/${encodeURIComponent(r.id)}">
                   <span class="rig-name">${esc(r.name)}</span>
                   ${targets ? `<span class="rig-sub">${esc(targets)}</span>` : ''}
                 </a></li>`;
      });
      html += '</ul></section>';
    });
    html += `<footer class="home-foot">
               <a class="small-link" href="#/symbols">Part symbols</a>
               <p class="status" id="offline-status"></p>
             </footer>`;
    app.innerHTML = html;
    updateOfflineStatus();
    document.getElementById('sort-btn').addEventListener('click', () => {
      const next = SORTS[(SORTS.indexOf(sort) + 1) % SORTS.length];
      setSort(next.id);
      lastRigId = null;
      focusAfterRender = 'sort-btn';   // stay on the button so you can tap again
      render();
    });
    // Put focus back on the rig you just left, so Back feels natural.
    if (lastRigId && !focusAfterRender) focusAfterRender = 'rig-' + lastRigId;
  }

  function renderOverview(rig) {
    lastRigId = rig.id;
    titleEl.textContent = rig.name;
    const problems = checkRig(rig);
    const missing = missingSizes(rig);

    let list = '<ol class="part-list">';
    rig.parts.forEach((p, i) => {
      list += `<li><span class="pnum">${i + 1}</span><span>${shortLabel(p)}</span>`;
      if (p.branch && p.branch.parts) {
        list += '<ul class="branch-list">';
        p.branch.parts.forEach((bp, j) => {
          list += `<li><span class="pnum">${i + 1}${String.fromCharCode(97 + j)}</span><span>${shortLabel(bp)}</span></li>`;
        });
        list += '</ul>';
      }
      list += '</li>';
    });
    list += '</ol>';

    const base = `#/rig/${encodeURIComponent(rig.id)}`;
    app.innerHTML = `
      <div class="overview">
        <div class="overview-art">${RigDiagram.overviewSvg(rig)}</div>
        <div class="overview-info">
          <p class="credit-line">From: ${esc(creditLine(rig))}</p>
          ${rig.summary ? `<p class="summary">${esc(rig.summary)}</p>` : ''}
          <nav class="actions">
            <a class="btn primary" id="start-btn" href="${base}/step/1">Step through</a>
            <a class="btn" id="pics-btn" href="${base}/pics/1">Pictures</a>
            <a class="btn" id="parts-btn" href="${base}/parts">Parts list</a>
            <a class="btn" id="edit-btn" href="#/edit/${encodeURIComponent(rig.id)}">${missing ? `Fill in sizes (${missing})` : 'Edit rig'}</a>
          </nav>
          ${list}
        </div>
      </div>
      ${problems.length ? `<div class="warning"><strong>Data problem:</strong> ${problems.map(esc).join(' ')}</div>` : ''}
      ${sourcesHtml(rig)}`;
    focusAfterRender = 'start-btn';
  }

  // Where a rig came from: Samuel's own spec, or research with links.
  function sourcesHtml(rig) {
    // Changes you made on this device are noted first.
    const yours = RigStore.isEdited(rig.id) ? '<p class="origin">You changed this rig on this device. Edit it to restore the original.</p>' : '';
    if (rig.origin === 'samuel') {
      return yours + '<p class="origin">Rig from Samuel\'s own setup.</p>';
    }
    if (rig.origin === 'user') {
      return '<p class="origin">Rig you added. It is saved on this device; use My rigs &gt; Export to back it up.</p>';
    }
    let html = yours + '<section class="sources">';
    if (rig.notes) html += `<p>${esc(rig.notes)}</p>`;
    // Where sources disagreed or a value is uncertain.
    if (rig.checks && rig.checks.length) {
      html += '<h2>Double-check</h2><ul class="checks">';
      rig.checks.forEach((c) => { html += `<li>${esc(c.issue || '')}</li>`; });
      html += '</ul>';
    }
    html += '<h2>Sources</h2>';
    if (rig.verified) html += `<p>${esc(rig.verified)}</p>`;
    if (rig.sources && rig.sources.length) {
      html += '<ul>';
      rig.sources.forEach((s) => {
        html += `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title || s.url)}</a></li>`;
      });
      html += '</ul>';
    }
    return html + '</section>';
  }

  function renderStep(rig, n) {
    lastRigId = rig.id;
    if (!rig.parts || !rig.parts.length) { renderOverview(rig); return; }
    const total = rig.parts.length;
    const i = Math.min(Math.max(n, 1), total) - 1;   // clamp to a real section
    const p = rig.parts[i];
    titleEl.textContent = rig.name;

    // How this part joins the part above it.
    let joinHtml;
    if (i === 0) {
      joinHtml = '<div class="field"><span class="field-name">Top of rig</span> from the reel</div>';
    } else {
      const c = rig.connections[i - 1];
      joinHtml = `<div class="field join"><span class="field-name">Joined above with</span> ${connectionText(c)}</div>`;
      // Crimp sleeves carry their own size (sometimes matched from a chart).
      if (c && c.size) joinHtml += `<div class="field"><span class="field-name">Sleeve</span> ${esc(c.size)}${matched(c)}</div>`;
      joinHtml += knotLink(c, rig.parts[i - 1], p, 'knot-btn');
      if (c && c.notes) joinHtml += `<p class="note">${esc(c.notes)}</p>`;
    }

    // Dropper branch details.
    let branchHtml = '';
    if (p.branch && p.branch.parts) {
      branchHtml = '<div class="branch"><div class="field-name">Branch</div><ul>';
      p.branch.parts.forEach((bp, j) => {
        const c = (p.branch.connections || [])[j];
        const prev = j === 0 ? p : p.branch.parts[j - 1];
        branchHtml += `<li>${shortLabel(bp)}
                       <span class="via">with ${connectionText(c)}</span>
                       ${whyHtml(bp)}
                       ${knotLink(c, prev, bp, 'knot-btn-' + j)}</li>`;   // own id, so Back can refocus it
      });
      branchHtml += '</ul></div>';
    }

    const base = `#/rig/${encodeURIComponent(rig.id)}/step/`;
    const isFirst = i === 0;
    const isLast = i === total - 1;

    app.innerHTML = `
      <div class="step">
        <div class="step-art">${RigDiagram.sectionSvg(rig, i)}</div>
        <div class="step-info">
          <p class="counter">Part ${i + 1} of ${total}</p>
          <h2 class="part-name">${esc(p.label || RigSymbols.typeName(p.type))}${p.count > 1 ? ` &times;${p.count}` : ''}</h2>
          ${p.label && p.label !== RigSymbols.typeName(p.type) ? `<p class="part-type">${esc(RigSymbols.typeName(p.type))}</p>` : ''}
          ${p.size ? `<div class="field"><span class="field-name">Size</span> ${esc(p.size)}${matched(p)}</div>` : field('Size', p.size)}
          ${field('Length', p.length)}
          ${whyHtml(p)}
          ${joinHtml}
          ${p.notes ? `<p class="note">${esc(p.notes)}</p>` : ''}
          ${branchHtml}
        </div>
        <nav class="step-nav">
          <button type="button" class="btn" id="prev-btn" ${isFirst ? 'disabled' : ''}>&#8593; Previous</button>
          <button type="button" class="btn primary" id="next-btn">${isLast ? 'Done' : 'Next &#8595;'}</button>
        </nav>
      </div>`;

    // Previous / Next replace the history entry (see notes at the top).
    document.getElementById('prev-btn').addEventListener('click', () => {
      if (isFirst) return;
      focusAfterRender = 'prev-btn';
      replaceRoute(base + i);           // i is the 1-based number of the previous part
    });
    document.getElementById('next-btn').addEventListener('click', () => {
      if (isLast) { backBtn.click(); return; }   // Done: back to the overview
      focusAfterRender = 'next-btn';
      replaceRoute(base + (i + 2));
    });

    // A disabled button can't take focus (on part 1), so fall back to Next.
    if (!focusAfterRender || (focusAfterRender === 'prev-btn' && isFirst)) focusAfterRender = 'next-btn';
    // Coming Back from a knot guide: put focus on the button that opened it.
    // (Branch buttons have their own ids, so the one you actually used gets focus.)
    if (knotReturnHash === location.hash && document.getElementById(knotReturnId)) focusAfterRender = knotReturnId;
    knotReturnHash = null;
    app.querySelectorAll('.knot-btn').forEach((a) => a.addEventListener('click', () => {
      knotReturnHash = location.hash;
      knotReturnId = a.id;
    }));
  }

  function renderParts(rig) {
    lastRigId = rig.id;
    titleEl.textContent = rig.name + ' parts';

    // Everything you pull from the bag: every part except loops tied in the line.
    const items = [];
    rig.parts.forEach((p) => {
      if (!RigSymbols.isTied(p.type)) items.push(p);
      if (p.branch && p.branch.parts) {
        p.branch.parts.forEach((bp) => { if (!RigSymbols.isTied(bp.type)) items.push(bp); });
      }
    });

    // Every knot and crimp, listed once each.
    // Each entry remembers the knot guide that fits it (or null).
    const knots = [];
    const addKnot = (c, upper, lower) => {
      if (!c) return;
      const name = c.name === null || c.name === undefined ? null : c.name;
      if (name === '' ) return;
      if (!knots.some((k) => k.name === name)) knots.push({ name, guide: RigKnots.forConnection(c, upper, lower) });
    };
    (rig.connections || []).forEach((c, i) => addKnot(c, rig.parts[i], rig.parts[i + 1]));
    rig.parts.forEach((p) => {
      if (!p.branch) return;
      (p.branch.connections || []).forEach((c, j) => addKnot(c, j === 0 ? p : p.branch.parts[j - 1], p.branch.parts[j]));
    });

    let html = '<ul class="bag-list">';
    items.forEach((p, k) => {
      const details = [];
      if (p.size !== '') details.push(val(p.size));
      if (p.length) details.push(esc(p.length));
      html += `<li><label class="check">
                 <input type="checkbox"${k === 0 ? ' id="first-check-input"' : ''}>
                 <span><strong>${esc(p.label || RigSymbols.typeName(p.type))}${p.count > 1 ? ` &times;${p.count}` : ''}</strong>
                 <span class="bag-detail">${details.join(' &middot; ')}</span></span>
               </label></li>`;
    });
    html += '</ul>';

    if (knots.length) {
      html += '<h2>Knots and crimps</h2><ul class="knot-list">';
      knots.forEach((k) => {
        html += `<li>${val(k.name)}${k.guide ? ` <a class="small-link" href="#/knot/${encodeURIComponent(k.guide.id)}/step/1">How to tie</a>` : ''}</li>`;
      });
      html += '</ul>';
    }

    app.innerHTML = `<div class="parts">${html}</div>`;
    // Focus the first checkbox so you can tick items off right away.
    if (items.length) focusAfterRender = 'first-check-input';
  }

  // Test page: every part symbol with its name.
  function renderSymbols() {
    titleEl.textContent = 'Part symbols';
    let html = '<ul class="symbol-grid">';
    RigSymbols.types.forEach((t) => {
      html += `<li>${RigDiagram.symbolSvg(t, { count: 1, isLast: false })}<span>${esc(RigSymbols.typeName(t))}</span></li>`;
    });
    // A few variations worth seeing.
    html += `<li>${RigDiagram.symbolSvg('sinker', { isLast: true })}<span>Sinker (end of line)</span></li>`;
    html += `<li>${RigDiagram.symbolSvg('assist-hook', { count: 2 })}<span>Twin assist hooks</span></li>`;
    html += '</ul>';
    app.innerHTML = html;
  }

  /* ---------------- Knot guides (data in data/knots.json) ---------------- */

  // All knots, grouped by what they join.
  function renderKnotList() {
    titleEl.textContent = 'Knot guides';
    let html = '';
    RigKnots.kinds().forEach((kind) => {
      const list = RigKnots.all().filter((k) => k.kind === kind.id);
      if (!list.length) return;
      html += `<section class="group"><h2>${esc(kind.label)}</h2><ul class="rig-list">`;
      list.forEach((k) => {
        html += `<li><a class="rig-link" id="knot-${esc(k.id)}" href="#/knot/${encodeURIComponent(k.id)}/step/1">
                   <span class="rig-name">${esc(k.name)}</span>
                   <span class="rig-sub">${esc(k.use || '')}</span></a></li>`;
      });
      html += '</ul></section>';
    });
    app.innerHTML = html || '<p class="status">Knot guides not loaded. Connect once to download them.</p>';
    // Coming Back from a guide: focus that knot again (like Home does for rigs).
    const first = RigKnots.all()[0];
    if (lastKnotId && document.getElementById('knot-' + lastKnotId)) focusAfterRender = 'knot-' + lastKnotId;
    else if (first) focusAfterRender = 'knot-' + first.id;
  }

  // One step of one knot. Next/Previous replace the history entry (like the
  // rig card), so Back leaves the guide and returns to the rig screen.
  function renderKnotStep(knot, n) {
    const total = knot.steps.length;
    const i = Math.min(Math.max(n, 1), total) - 1;
    const isFirst = i === 0, isLast = i === total - 1;
    lastKnotId = knot.id;
    titleEl.textContent = knot.name;
    const credit = (knot.sources || []).map((s) => s.title.split(':')[0]).join(', ');
    const sources = (knot.sources || []).map((s) =>
      `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`).join('');

    app.innerHTML = `
      <div class="step knot-step">
        <div class="step-art">${RigKnots.stepSvg(knot, i)}</div>
        <div class="step-info">
          <p class="counter">Step ${i + 1} of ${total}</p>
          <p class="knot-text">${esc(knot.steps[i].text)}</p>
          ${isLast && knot.note ? `<p class="note">${esc(knot.note)}</p>` : ''}
          ${isFirst ? '<p class="knot-legend"><span class="lg-a">main line</span> <span class="lg-b">tag or leader</span></p>' : ''}
          ${RigKnots.hasSizes(knot) ? `<a class="btn knot-btn" id="sizes-btn" href="#/knot/${encodeURIComponent(knot.id)}/sizes">${esc(knot.sizes.label || 'Sizes')}</a>` : ''}
          <p class="knot-credit">From: ${esc(credit)}</p>
        </div>
        <nav class="step-nav">
          <button type="button" class="btn" id="prev-btn" ${isFirst ? 'disabled' : ''}>&#8592; Previous</button>
          <button type="button" class="btn primary" id="next-btn">${isLast ? 'Done' : 'Next &#8594;'}</button>
        </nav>
      </div>
      <section class="sources"><h2>Sources</h2><ul>${sources}</ul></section>`;

    const base = `#/knot/${encodeURIComponent(knot.id)}/step/`;
    document.getElementById('prev-btn').addEventListener('click', () => {
      if (isFirst) return;
      focusAfterRender = 'prev-btn';
      replaceRoute(base + i);
    });
    document.getElementById('next-btn').addEventListener('click', () => {
      if (isLast) { backBtn.click(); return; }   // Done: back to where you came from
      focusAfterRender = 'next-btn';
      replaceRoute(base + (i + 2));
    });
    if (!focusAfterRender || (focusAfterRender === 'prev-btn' && isFirst)) focusAfterRender = 'next-btn';
  }

  /* ---------------- Picture gallery ---------------- */

  /*
    Build the list of pictures for one rig. Each picture is
    { title, text, credit, html } where html is an <svg> or <img>.
    Everything except photos is drawn from the rig data, so it works offline.
  */
  function rigPictures(rig) {
    const credit = creditLine(rig);
    const pics = [
      { title: 'Rig diagram', text: 'The whole rig, top to bottom.', credit, html: RigDiagram.overviewSvg(rig) }
    ];
    if (window.RigRender3D) {
      pics.push({ title: '3D view', text: 'How the rig hangs in the water.', credit: credit + ' (drawn by Rig Book)', html: RigRender3D.hanging(rig) });
      pics.push({ title: 'Tackle laid out', text: 'Everything to pull from the bag.', credit: credit + ' (drawn by Rig Book)', html: RigRender3D.flatLay(rig) });
    }
    // Photos (need a connection the first time; then cached).
    (rig.photos || []).forEach((ph) => {
      pics.push({
        title: 'Photo',
        text: ph.caption || '',
        credit: [ph.credit, ph.license].filter(Boolean).join(', '),
        link: ph.page,
        // If the small copy fails, try the full-size original once, then show a note.
        html: `<img class="pic-photo" src="${esc(ph.src)}" alt="${esc(ph.caption || 'Photo')}"
                    data-fallback="${esc(ph.original || '')}"
                    onerror="if (this.dataset.fallback) { this.src = this.dataset.fallback; this.dataset.fallback = ''; }
                             else this.replaceWith(Object.assign(document.createElement('p'),{className:'status',textContent:'Photo needs a connection the first time.'}))">`
      });
    });
    // Every knot used in this rig, one picture per step.
    const seen = [];
    const addKnot = (c, upper, lower) => {
      const k = window.RigKnots && RigKnots.forConnection(c, upper, lower);
      if (!k || seen.includes(k.id)) return;
      seen.push(k.id);
      const from = (k.sources || []).map((s) => s.title.split(':')[0]).join(', ');
      k.steps.forEach((st, i) => {
        pics.push({ title: `${k.name}, step ${i + 1} of ${k.steps.length}`, text: st.text, credit: from, html: RigKnots.stepSvg(k, i) });
      });
    };
    (rig.connections || []).forEach((c, i) => addKnot(c, rig.parts[i], rig.parts[i + 1]));
    rig.parts.forEach((p) => {
      if (!p.branch || !p.branch.connections) return;
      p.branch.connections.forEach((c, j) => addKnot(c, j === 0 ? p : p.branch.parts[j - 1], p.branch.parts[j]));
    });
    return pics;
  }

  // One picture per screen. Next/Previous replace the history entry, like the rig card.
  function renderPictures(rig, n) {
    lastRigId = rig.id;
    const pics = rigPictures(rig);
    const total = pics.length;
    const i = Math.min(Math.max(n, 1), total) - 1;
    const pic = pics[i];
    const isFirst = i === 0, isLast = i === total - 1;
    titleEl.textContent = rig.name;

    app.innerHTML = `
      <div class="gallery">
        <div class="pic-art">${pic.html}</div>
        <div class="pic-caption">
          <span class="counter">${i + 1} / ${total}</span>
          <strong>${esc(pic.title)}</strong>
          ${pic.text ? `<span class="pic-text">${esc(pic.text)}</span>` : ''}
          <span class="pic-credit">Source: ${pic.link ? `<a href="${esc(pic.link)}" target="_blank" rel="noopener">${esc(pic.credit)}</a>` : esc(pic.credit)}</span>
        </div>
        <nav class="step-nav">
          <button type="button" class="btn" id="prev-btn" ${isFirst ? 'disabled' : ''}>&#8592; Previous</button>
          <button type="button" class="btn primary" id="next-btn">${isLast ? 'Done' : 'Next &#8594;'}</button>
        </nav>
      </div>`;

    const base = `#/rig/${encodeURIComponent(rig.id)}/pics/`;
    document.getElementById('prev-btn').addEventListener('click', () => {
      if (isFirst) return;
      focusAfterRender = 'prev-btn';
      replaceRoute(base + i);
    });
    document.getElementById('next-btn').addEventListener('click', () => {
      if (isLast) { backBtn.click(); return; }
      focusAfterRender = 'next-btn';
      replaceRoute(base + (i + 2));
    });
    if (!focusAfterRender || (focusAfterRender === 'prev-btn' && isFirst)) focusAfterRender = 'next-btn';
  }

  // Sleeve or swivel size chart for a knot (a separate screen; Back returns to the step).
  function renderKnotSizes(knot) {
    titleEl.textContent = knot.name + ': ' + (knot.sizes.label || 'Sizes').toLowerCase();
    app.innerHTML = `<div class="sizes">${RigKnots.sizesHtml(knot)}</div>`;
    focusAfterRender = 'first-size';
  }

  function renderNotFound() {
    titleEl.textContent = 'Not found';
    app.innerHTML = '<p>That screen does not exist.</p><p><a class="btn" id="home-link" href="#/">Home</a></p>';
    focusAfterRender = 'home-link';
  }

  /* ------------------------------------------------------------------ */
  /* Router: read the address and call the matching screen               */
  /* ------------------------------------------------------------------ */

  function render() {
    let parts;
    try {
      parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
    } catch (e) {
      parts = ['not-found'];   // a garbled address: show "Not found" instead of crashing
    }
    const route = parts[0] || '';

    if (route === '') renderHome();
    else if (route === 'symbols') renderSymbols();
    else if (route === 'knots') renderKnotList();
    else if (route === 'my') focusAfterRender = RigEditor.renderMy();
    else if (route === 'edit' && parts[1] === 'new') focusAfterRender = RigEditor.renderEdit('new', null);
    else if (route === 'edit' && findRig(parts[1])) focusAfterRender = RigEditor.renderEdit(parts[1], findRig(parts[1]));
    else if (route === 'knot' && RigKnots.get(parts[1]) && parts[2] === 'sizes' && RigKnots.hasSizes(RigKnots.get(parts[1]))) renderKnotSizes(RigKnots.get(parts[1]));
    else if (route === 'knot' && RigKnots.get(parts[1])) renderKnotStep(RigKnots.get(parts[1]), parseInt(parts[3], 10) || 1);
    else if (route === 'rig' && findRig(parts[1])) {
      const rig = findRig(parts[1]);
      if (parts[2] === 'step') renderStep(rig, parseInt(parts[3], 10) || 1);
      else if (parts[2] === 'parts') renderParts(rig);
      else if (parts[2] === 'pics') renderPictures(rig, parseInt(parts[3], 10) || 1);
      else renderOverview(rig);
    } else renderNotFound();

    backBtn.hidden = route === '';
    document.title = titleEl.textContent === 'Rig Book' ? 'Rig Book' : titleEl.textContent + ' - Rig Book';

    // Focus one useful control (or the top of the screen) after drawing.
    const target = focusAfterRender && document.getElementById(focusAfterRender);
    focusAfterRender = null;
    // Start each screen at the top so the part name is always visible,
    // even if the focused button is further down a long screen.
    window.scrollTo(0, 0);
    // On Home and the knot list, scroll to the item you came back from instead.
    if (target) target.focus({ preventScroll: route !== '' && route !== 'knots' });
  }

  /* ------------------------------------------------------------------ */
  /* Offline support                                                     */
  /* ------------------------------------------------------------------ */

  function updateOfflineStatus() {
    const el = document.getElementById('offline-status');
    if (!el) return;
    if (!('serviceWorker' in navigator)) { el.textContent = 'Offline mode not supported here.'; return; }
    el.textContent = navigator.serviceWorker.controller ? 'Saved for offline use.' : 'Saving for offline use…';
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    // Relative path, so it works under /rigbook/ on GitHub Pages too.
    navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready)
      .then(updateOfflineStatus)
      .catch((err) => console.warn('Service worker not registered:', err));
    // When a new version of the app takes over, reload once so the new files are used.
    // (Skipped on the very first install, when there was no old version.)
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !reloaded) { reloaded = true; location.reload(); }
      else updateOfflineStatus();
    });
  }

  /* ------------------------------------------------------------------ */
  /* Start-up                                                            */
  /* ------------------------------------------------------------------ */

  async function start() {
    // Mark the first screen as depth 0 (nothing of ours behind it).
    // After a reload the browser keeps our saved depth, so reuse it.
    if (history.state && typeof history.state.depth === 'number') depth = history.state.depth;
    else history.replaceState({ depth: 0 }, '');
    const knotsLoaded = RigKnots.load();   // knot guides download alongside the rigs
    try {
      const res = await fetch('data/rigs.json');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      builtInRigs = data.rigs || [];
      refreshRigs();   // add the rigs saved on this device (myrigs.js)
    } catch (err) {
      app.innerHTML = `<p class="warning">Could not load the rigs (${esc(err.message)}). Connect once to download them.</p>`;
      return;
    }
    await knotsLoaded;
    // Give the form screens (myrigs.js) the helpers they need.
    RigEditor.init({
      app, titleEl, esc,
      categories: CATEGORIES,
      rigs: () => rigs,
      findRig,
      checkRig,
      refresh: refreshRigs,
      replaceRoute,
      goBack: () => backBtn.click()
    });
    window.addEventListener('hashchange', onHashChange);
    render();
    registerServiceWorker();
  }

  start();
})();
