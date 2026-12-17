/*
  app.js - the app itself: loads the rigs, picks a screen from the address,
  and draws that screen.

  SCREENS (the part of the address after #):
    #/                     Home: all rigs grouped by type
    #/rig/<id>             Overview: whole rig small, with a parts list
    #/rig/<id>/step/<n>    Rig card: section n of the rig (1 = top)
    #/rig/<id>/parts       Parts list: what to pull from the tackle bag
    #/symbols              Test page showing every part symbol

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

  let rigs = [];            // all rigs from data/rigs.json
  let depth = 0;            // how many Rig Book screens are behind this one
  let lastRigId = null;     // so Home can put focus back on the rig you came from
  let focusAfterRender = null; // id of the control to focus after the next draw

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

  function findRig(id) {
    return rigs.find((r) => r.id === id);
  }

  // Short label for a part: "Shock leader, 200 lb".
  function shortLabel(p) {
    const name = p.label || RigSymbols.typeName(p.type);
    const count = p.count > 1 ? ` &times;${p.count}` : '';
    const size = p.size ? `, ${esc(p.size)}` : (p.size === null ? ', <span class="notset">size not set</span>' : '');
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

  function renderHome() {
    titleEl.textContent = 'Rig Book';
    let html = '';
    CATEGORIES.forEach((cat) => {
      const list = rigs.filter((r) => r.category === cat.id);
      if (!list.length) return;
      html += `<section class="group"><h2>${cat.label}</h2><ul class="rig-list">`;
      list.forEach((r) => {
        const tag = r.origin === 'samuel' ? 'My rig' : (TIERS[r.tier] || '');
        const targets = [tag, (r.targets || []).join(', ')].filter(Boolean).join(' · ');
        html += `<li><a class="rig-link" id="rig-${esc(r.id)}" href="#/rig/${encodeURIComponent(r.id)}">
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
    // Put focus back on the rig you just left, so Back feels natural.
    if (lastRigId) focusAfterRender = 'rig-' + lastRigId;
  }

  function renderOverview(rig) {
    lastRigId = rig.id;
    titleEl.textContent = rig.name;
    const problems = checkRig(rig);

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
          ${rig.summary ? `<p class="summary">${esc(rig.summary)}</p>` : ''}
          <nav class="actions">
            <a class="btn primary" id="start-btn" href="${base}/step/1">Step through</a>
            <a class="btn" id="parts-btn" href="${base}/parts">Parts list</a>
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
    if (rig.origin === 'samuel') {
      return '<p class="origin">Rig from Samuel\'s own setup.</p>';
    }
    let html = '<section class="sources">';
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
      if (c && c.notes) joinHtml += `<p class="note">${esc(c.notes)}</p>`;
    }

    // Dropper branch details.
    let branchHtml = '';
    if (p.branch && p.branch.parts) {
      branchHtml = '<div class="branch"><div class="field-name">Branch</div><ul>';
      p.branch.parts.forEach((bp, j) => {
        const c = (p.branch.connections || [])[j];
        branchHtml += `<li>${shortLabel(bp)}
                       <span class="via">with ${connectionText(c)}</span></li>`;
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
          ${field('Size', p.size)}
          ${field('Length', p.length)}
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
    const knots = [];
    const addKnot = (c) => {
      if (!c) return;
      const name = c.name === null || c.name === undefined ? null : c.name;
      if (name === '' ) return;
      if (!knots.some((k) => k === name)) knots.push(name);
    };
    (rig.connections || []).forEach(addKnot);
    rig.parts.forEach((p) => { if (p.branch) (p.branch.connections || []).forEach(addKnot); });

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
      knots.forEach((k) => { html += `<li>${val(k)}</li>`; });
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
    else if (route === 'rig' && findRig(parts[1])) {
      const rig = findRig(parts[1]);
      if (parts[2] === 'step') renderStep(rig, parseInt(parts[3], 10) || 1);
      else if (parts[2] === 'parts') renderParts(rig);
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
    // On Home, scroll to the rig you came back from instead.
    if (target) target.focus({ preventScroll: route !== '' });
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
    try {
      const res = await fetch('data/rigs.json');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      rigs = data.rigs || [];
    } catch (err) {
      app.innerHTML = `<p class="warning">Could not load the rigs (${esc(err.message)}). Connect once to download them.</p>`;
      return;
    }
    window.addEventListener('hashchange', onHashChange);
    render();
    registerServiceWorker();
  }

  start();
})();
