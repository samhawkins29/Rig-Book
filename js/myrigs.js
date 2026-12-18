/*
  myrigs.js - rigs you add or change yourself, saved on this device.

  There is no server, so your rigs live in the browser's localStorage (a
  small key/value store that survives closing the app and works offline).
  They use exactly the same format as data/rigs.json, so a rig you export
  can be pasted straight into that file later.

  Two parts in this file:
    RigStore   - load, save, delete, merge, export and import (no screens).
                 Think of it as a tiny repository class.
    RigEditor  - the screens: "My rigs" (#/my) and the rig form (#/edit/<id>).

  HOW YOUR RIGS MIX WITH THE BUILT-IN ONES
    - A rig you create gets origin "user" and an id starting with "my-".
    - If you edit a built-in rig (for example to fill in a missing size), the
      whole edited rig is saved under the SAME id. When the app starts, your
      copy replaces the built-in one. "Restore original" deletes your copy.

  GLASSES
    The form uses ordinary inputs and buttons, so it works with spatial
    navigation, but typing on the glasses is slow. It is built phone-first.
    Note: each device (phone, iPad, glasses) has its own storage. Use Export
    and Import to move rigs between them.
*/

(function () {
  'use strict';

  /* ================================================================== */
  /* RigStore: saving and loading                                       */
  /* ================================================================== */

  const KEY = 'rigbook.myrigs';   // localStorage key; value is { version, rigs: [...] }

  // Read the saved rigs. Returns [] if nothing is saved or storage is blocked.
  function readAll() {
    try {
      const data = JSON.parse(localStorage.getItem(KEY) || '{}');
      return Array.isArray(data.rigs) ? data.rigs : [];
    } catch (e) {
      return [];
    }
  }

  // Write the whole list back. Throws if the browser refuses (storage full
  // or blocked), so the caller can show a message instead of losing data silently.
  function writeAll(list) {
    localStorage.setItem(KEY, JSON.stringify({ version: 1, rigs: list }));
  }

  let builtInIds = [];   // ids from data/rigs.json, set by merge()

  const RigStore = {
    all: readAll,

    get(id) {
      return readAll().find((r) => r.id === id) || null;
    },

    // Add a rig, or replace the saved rig with the same id.
    save(rig) {
      const list = readAll().filter((r) => r.id !== rig.id);
      list.push(rig);
      writeAll(list);
    },

    remove(id) {
      writeAll(readAll().filter((r) => r.id !== id));
    },

    // Built-in rigs with your edits applied, followed by the rigs you created.
    merge(builtIn) {
      builtInIds = builtIn.map((r) => r.id);
      const saved = readAll();
      const merged = builtIn.map((r) => saved.find((s) => s.id === r.id) || r);
      saved.filter((s) => !builtInIds.includes(s.id)).forEach((s) => merged.push(s));
      return merged;
    },

    // True when this is a built-in rig that you changed on this device.
    isEdited(id) {
      return builtInIds.includes(id) && !!RigStore.get(id);
    },

    // True when this rig was created on a device (not in data/rigs.json).
    isUserRig(id) {
      return !builtInIds.includes(id) && !!RigStore.get(id);
    },

    // A new id from the rig name: "Tuna chunk rig" -> "my-tuna-chunk-rig".
    newId(name, takenIds) {
      const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'rig';
      let id = 'my-' + slug, n = 2;
      while (takenIds.includes(id)) id = 'my-' + slug + '-' + n++;
      return id;
    },

    // Text for a backup file, in the same shape as data/rigs.json.
    exportText() {
      return JSON.stringify({ version: 1, rigs: readAll() }, null, 2);
    },

    // Read a backup file. Accepts { rigs: [...] }, a plain [...] list, or one rig.
    // Rigs with the same id as a saved one replace it. Returns counts for a message.
    importText(text) {
      const data = JSON.parse(text);   // throws on a bad file; caller shows the error
      const incoming = Array.isArray(data) ? data : (Array.isArray(data.rigs) ? data.rigs : [data]);
      const list = readAll();
      const result = { added: 0, replaced: 0, skipped: 0 };
      incoming.forEach((r) => {
        // Only accept things that look like a rig.
        if (!r || typeof r.id !== 'string' || !r.name || !Array.isArray(r.parts)) { result.skipped++; return; }
        if (!Array.isArray(r.connections)) r.connections = [];
        const i = list.findIndex((x) => x.id === r.id);
        if (i >= 0) { list[i] = r; result.replaced++; } else { list.push(r); result.added++; }
      });
      writeAll(list);
      return result;
    }
  };

  /* ================================================================== */
  /* RigEditor: the screens                                             */
  /* ================================================================== */

  /*
    ctx is passed in by app.js so this file can use its helpers:
      app, titleEl      - where to draw
      esc               - escape text for HTML
      categories        - [{id, label}] rig types
      rigs()            - the current merged list of rigs
      findRig(id)       - one rig by id
      refresh()         - re-merge saved rigs into the app after a change
      replaceRoute(h)   - go to a screen without adding history
      goBack()          - same as the Back button
      checkRig(rig)     - list of data problems
  */
  let ctx = null;

  // The rig being edited. Kept in memory (not saved) until you press Save,
  // so an accidental Back does not throw away what you typed.
  let draft = null;        // a deep copy of the rig
  let draftFor = null;     // the route id it belongs to ("new" or a rig id)
  let dirty = false;       // true once anything was changed

  let message = '';        // one-time note on the My rigs screen (after import etc.)
  let armed = null;        // id of a "tap again to confirm" button (no pop-up dialogs on the glasses)

  const clone = (o) => JSON.parse(JSON.stringify(o));

  function blankPart() {
    return { type: 'mono', label: '', size: null, length: '', notes: '' };
  }
  function blankConnection() {
    return { type: null, name: null, notes: '' };
  }

  /* ---------------- My rigs screen (#/my) ---------------- */

  function renderMy() {
    const esc = ctx.esc;
    ctx.titleEl.textContent = 'My rigs';
    const saved = RigStore.all();
    let list = '';
    if (saved.length) {
      list = '<ul class="rig-list">';
      saved.forEach((r) => {
        const tag = RigStore.isEdited(r.id) ? 'Changed built-in rig' : 'Added by you';
        list += `<li><a class="rig-link" href="#/rig/${encodeURIComponent(r.id)}">
                   <span class="rig-name">${esc(r.name)}</span>
                   <span class="rig-sub">${tag}</span></a></li>`;
      });
      list += '</ul>';
    } else {
      list = '<p class="status">No rigs yet. Add one, or open any rig and choose "Edit" to fill in sizes.</p>';
    }

    ctx.app.innerHTML = `
      <div class="my">
        <nav class="actions">
          <a class="btn primary" id="add-rig" href="#/edit/new">+ Add a rig</a>
        </nav>
        ${message ? `<p class="saved-msg" role="status">${esc(message)}</p>` : ''}
        ${list}
        <h2>Back up or move rigs</h2>
        <p class="status">Your rigs are saved on this device only. Export a backup now and then,
          and use Import to copy them to your other phone, iPad or glasses.</p>
        <div class="actions">
          <button type="button" class="btn" id="export-btn" ${saved.length ? '' : 'disabled'}>Export</button>
          <label class="btn file-btn">Import
            <input type="file" id="import-file" accept=".json,application/json">
          </label>
        </div>
      </div>`;
    message = '';

    document.getElementById('export-btn').addEventListener('click', exportRigs);
    document.getElementById('import-file').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      file.text().then((text) => {
        const r = RigStore.importText(text);
        message = `Imported: ${r.added} new, ${r.replaced} replaced` + (r.skipped ? `, ${r.skipped} skipped (not a rig)` : '') + '.';
      }).catch((err) => {
        message = 'Could not import that file: ' + err.message;
      }).then(() => {
        ctx.refresh();
        renderMy();
        document.getElementById('add-rig').focus();
      });
    });
    return 'add-rig';
  }

  // Save the backup file. On phones that support it, open the share sheet
  // (so you can send it to email, Drive, Messages); otherwise download it.
  function exportRigs() {
    const text = RigStore.exportText();
    const name = 'rigbook-my-rigs.json';
    const file = typeof File === 'function' ? new File([text], name, { type: 'application/json' }) : null;
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: 'Rig Book rigs' }).catch(() => { /* cancelled */ });
      return;
    }
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------------- Rig form (#/edit/<id>) ---------------- */

  // Called by the router. rig is null for a new rig.
  function renderEdit(routeId, rig) {
    // Start a fresh draft unless we already have unsaved changes for this rig.
    if (draftFor !== routeId || !draft) {
      draft = rig ? clone(rig) : {
        id: null, name: '', category: 'trolling', origin: 'user', targets: [], summary: '',
        parts: [blankPart()], connections: [], sources: [], verified: ''
      };
      draftFor = routeId;
      dirty = false;
      normalize(draft.parts, draft, false);
    }
    armed = null;
    drawForm();
    // No automatic focus: focusing a text box would pop up the phone keyboard.
    return null;
  }

  // Make sure every connection the form shows exists as an object
  // (the main line needs one fewer than its parts; a branch needs one per part).
  function normalize(parts, owner, isBranch) {
    const want = isBranch ? parts.length : Math.max(parts.length - 1, 0);
    owner.connections = (owner.connections || []).slice(0, want).map((c) => c || blankConnection());
    while (owner.connections.length < want) owner.connections.push(blankConnection());
    if (!isBranch) parts.forEach((p) => { if (p.branch) normalize(p.branch.parts || (p.branch.parts = []), p.branch, true); });
  }

  // Draw the form from the draft. Called again after Add/Remove/Move.
  function drawForm(focusId) {
    const esc = ctx.esc;
    const isNew = draftFor === 'new';
    ctx.titleEl.textContent = isNew ? 'New rig' : 'Edit: ' + (draft.name || 'rig');

    const catOptions = ctx.categories.map((c) =>
      `<option value="${c.id}"${draft.category === c.id ? ' selected' : ''}>${esc(c.label)}</option>`).join('');

    // Knot names as suggestions, so "How to tie" links match.
    const knotNames = (window.RigKnots ? RigKnots.all() : []).map((k) => `<option value="${esc(k.name)}">`).join('');

    let extra = '';
    if (!isNew && RigStore.isEdited(draft.id)) {
      extra = button('restore-btn', armed === 'restore-btn' ? 'Tap again to restore the original' : 'Restore original rig', 'danger');
    } else if (!isNew && RigStore.isUserRig(draft.id)) {
      extra = button('delete-btn', armed === 'delete-btn' ? 'Tap again to delete this rig' : 'Delete this rig', 'danger');
    }

    ctx.app.innerHTML = `
      <form class="rig-form" id="rig-form" novalidate>
        ${dirty && !focusId ? '<p class="saved-msg">You have unsaved changes from before.</p>' : ''}
        <p class="status">Leave a size blank if you don't know it; it shows as "Not set".</p>
        ${textInput('f-name', 'name', 'Rig name', draft.name, { required: true })}
        <label class="f-row"><span class="f-label">Type</span>
          <select id="f-category" data-path="category">${catOptions}</select></label>
        ${textInput('f-targets', 'targets', 'Fish (separate with commas)', (draft.targets || []).join(', '))}
        <label class="f-row"><span class="f-label">Summary</span>
          <textarea id="f-summary" data-path="summary" rows="2">${esc(draft.summary || '')}</textarea></label>

        <h2>Parts, top to bottom</h2>
        ${partList('parts', draft.parts, draft.connections, false)}
        <datalist id="knot-names">${knotNames}</datalist>

        <p class="form-error" id="form-error" role="alert"></p>
        <div class="form-actions">
          <button type="submit" class="btn primary" id="save-btn">Save</button>
          <button type="button" class="btn" id="cancel-btn">Cancel</button>
        </div>
        ${extra ? `<div class="form-actions">${extra}</div>` : ''}
      </form>`;

    wireForm();
    if (focusId) {
      const el = document.getElementById(focusId);
      if (el) el.focus();
    }
  }

  function button(id, text, cls, data) {
    const attrs = Object.entries(data || {}).map(([k, v]) => ` data-${k}="${v}"`).join('');
    return `<button type="button" class="btn ${cls || ''}" id="${id}"${attrs}>${text}</button>`;
  }

  function textInput(id, path, label, value, opts) {
    const o = opts || {};
    return `<label class="f-row"><span class="f-label">${label}</span>
      <input type="text" id="${id}" data-path="${path}" value="${ctx.esc(value == null ? '' : value)}"
        ${o.placeholder ? `placeholder="${o.placeholder}"` : ''} ${o.list ? `list="${o.list}"` : ''}
        ${o.required ? 'required' : ''} autocomplete="off" enterkeyhint="next"></label>`;
  }

  /*
    One list of parts with the connection fields between them.
    path      - where the list lives in the draft: "parts" or "parts.3.branch.parts"
    isBranch  - main line: connection i sits BETWEEN part i and part i+1.
                branch:    connection j sits ABOVE branch part j (it joins it
                           to the loop or the branch part above).
  */
  function partList(path, parts, conns, isBranch) {
    const esc = ctx.esc;
    const connPath = path.replace(/parts$/, 'connections');
    const key = path.replace(/\./g, '-');     // safe for element ids
    let html = `<div class="part-editor${isBranch ? ' branch-editor' : ''}">`;
    html += button(`add-${key}-0`, '+ Add part here', 'add-btn', { act: 'add', list: path, i: 0 });

    parts.forEach((p, i) => {
      const pp = `${path}.${i}`;
      const pid = pp.replace(/\./g, '-');
      if (isBranch) html += connFields(`${connPath}.${i}`, conns[i], 'Joined above with');

      const typeOptions = RigSymbols.types.map((t) =>
        `<option value="${t}"${p.type === t ? ' selected' : ''}>${esc(RigSymbols.typeName(t))}</option>`).join('');
      html += `
        <fieldset class="part-box">
          <legend>${isBranch ? 'Branch part' : 'Part'} ${i + 1}</legend>
          <label class="f-row"><span class="f-label">Kind of part</span>
            <select id="${pid}-type" data-path="${pp}.type">${typeOptions}</select></label>
          ${textInput(pid + '-label', pp + '.label', 'Name', p.label, { placeholder: esc(RigSymbols.typeName(p.type)) })}
          ${textInput(pid + '-size', pp + '.size', 'Size', p.size, { placeholder: 'Not set' })}
          ${textInput(pid + '-length', pp + '.length', 'Length', p.length)}
          <label class="f-row"><span class="f-label">How many</span>
            <input type="number" id="${pid}-count" data-path="${pp}.count" min="1" max="20" inputmode="numeric" value="${p.count || 1}"></label>
          <label class="f-row"><span class="f-label">Notes</span>
            <textarea id="${pid}-notes" data-path="${pp}.notes" rows="1">${esc(p.notes || '')}</textarea></label>
          <div class="part-tools">
            ${button(pid + '-up', '&#8593; Up', '', { act: 'up', list: path, i })}
            ${button(pid + '-down', '&#8595; Down', '', { act: 'down', list: path, i })}
            ${button(pid + '-remove', 'Remove', 'danger', { act: 'remove', list: path, i })}
          </div>
          ${!isBranch && RigSymbols.canBranch(p.type) ? branchFields(pp, p) : ''}
        </fieldset>`;

      if (!isBranch && i < parts.length - 1) html += connFields(`${connPath}.${i}`, conns[i], 'Joined to the next part with');
      html += button(`add-${key}-${i + 1}`, '+ Add part here', 'add-btn', { act: 'add', list: path, i: i + 1 });
    });
    return html + '</div>';
  }

  // Knot or crimp fields for one connection.
  function connFields(path, c, label) {
    const id = path.replace(/\./g, '-');
    const conn = c || {};
    return `<div class="conn-box">
      ${textInput(id + '-name', path + '.name', label + ' (knot or crimp)', conn.name, { list: 'knot-names', placeholder: 'Not set' })}
      ${textInput(id + '-size', path + '.size', 'Crimp sleeve size (if crimped)', conn.size)}
    </div>`;
  }

  // A dropper loop or three-way swivel can hold a branch (hook leg, sinker leg).
  function branchFields(pp, p) {
    const pid = pp.replace(/\./g, '-');
    if (!p.branch) {
      return button(pid + '-addbranch', '+ Add a branch off this part', 'add-btn', { act: 'addbranch', list: pp });
    }
    return `<div class="branch-box"><p class="f-label">Branch hanging off this part</p>
      ${partList(pp + '.branch.parts', p.branch.parts || [], p.branch.connections || [], true)}</div>`;
  }

  // Follow a path like "parts.3.branch.parts" to the object or array in the draft.
  function getAt(path) {
    return path.split('.').reduce((o, k) => (o == null ? o : o[k]), draft);
  }

  // Store what was typed. Blank text means "Not set" (null) for sizes and knots,
  // but a value that was "" (does not apply) stays "".
  function setAt(path, raw) {
    const keys = path.split('.');
    const field = keys.pop();
    const obj = keys.length ? getAt(keys.join('.')) : draft;
    if (!obj) return;
    const text = String(raw).trim();
    if (field === 'targets') {
      obj.targets = text ? text.split(',').map((s) => s.trim()).filter(Boolean) : [];
    } else if (field === 'count') {
      const n = parseInt(text, 10);
      if (n > 1) obj.count = n; else delete obj.count;
    } else if (text === '') {
      if (obj[field] === '' || obj[field] === null) { /* keep "n/a" or "Not set" as it was */ }
      else obj[field] = (field === 'size' || field === 'name') ? null : '';
    } else {
      obj[field] = text;
    }
    // A size you typed is your own, not one matched from a sizing chart.
    if (field === 'size') delete obj.sizeFrom;
    // Loops tied in the line (bimini, dropper) have no size: "" means "does not apply".
    if (field === 'type' && RigSymbols.isTied(text) && obj.size === null) obj.size = '';
  }

  // Add / remove / move a part. Keeps the connection list the right length.
  function changeList(act, listPath, i) {
    if (act === 'addbranch') {
      getAt(listPath).branch = { parts: [blankPart()], connections: [blankConnection()] };
      return listPath.replace(/\./g, '-') + '-branch-parts-0-type';
    }
    const parts = getAt(listPath);
    const conns = getAt(listPath.replace(/parts$/, 'connections'));
    const isBranch = listPath !== 'parts';
    const pid = (k) => `${listPath}.${k}`.replace(/\./g, '-');

    if (act === 'add') {
      parts.splice(i, 0, blankPart());
      if (isBranch) conns.splice(i, 0, blankConnection());
      else if (parts.length > 1) conns.splice(Math.min(i, conns.length), 0, blankConnection());
      return pid(i) + '-type';
    }
    if (act === 'remove') {
      parts.splice(i, 1);
      if (isBranch) conns.splice(i, 1);
      else if (conns.length) conns.splice(i < conns.length ? i : i - 1, 1);
      // A branch with nothing left is removed.
      if (isBranch && !parts.length) {
        const owner = getAt(listPath.replace(/\.branch\.parts$/, ''));
        delete owner.branch;
        return listPath.replace(/\.branch\.parts$/, '').replace(/\./g, '-') + '-type';
      }
      return parts.length ? pid(Math.min(i, parts.length - 1)) + '-type' : `add-${listPath.replace(/\./g, '-')}-0`;
    }
    // Move up / down: swap the parts; the knots stay where they are.
    const j = act === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= parts.length) return pid(i) + '-' + act;
    [parts[i], parts[j]] = [parts[j], parts[i]];
    return pid(j) + '-' + act;
  }

  function wireForm() {
    const form = document.getElementById('rig-form');

    // Every input writes straight into the draft (no Save needed to keep typing).
    form.addEventListener('input', (e) => {
      const path = e.target.dataset && e.target.dataset.path;
      if (!path) return;
      setAt(path, e.target.value);
      dirty = true;
    });
    // Changing a part's kind redraws, so the Branch button appears or goes.
    form.addEventListener('change', (e) => {
      if (e.target.tagName === 'SELECT' && /\.type$/.test(e.target.dataset.path || '')) drawForm(e.target.id);
    });

    // Add / Remove / Up / Down buttons.
    form.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const focusId = changeList(b.dataset.act, b.dataset.list, parseInt(b.dataset.i, 10) || 0);
      dirty = true;
      drawForm(focusId);
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      save();
    });
    document.getElementById('cancel-btn').addEventListener('click', () => {
      draft = null; draftFor = null; dirty = false;
      ctx.goBack();
    });

    // Restore / delete use "tap twice" instead of a pop-up dialog.
    ['restore-btn', 'delete-btn'].forEach((id) => {
      const b = document.getElementById(id);
      if (!b) return;
      b.addEventListener('click', () => {
        if (armed !== id) { armed = id; drawForm(id); return; }
        const wasUserRig = id === 'delete-btn';
        RigStore.remove(draft.id);
        draft = null; draftFor = null; dirty = false; armed = null;
        ctx.refresh();
        if (wasUserRig) { message = 'Rig deleted.'; ctx.replaceRoute('#/my'); }
        else ctx.goBack();
      });
    });
  }

  function save() {
    const err = document.getElementById('form-error');
    const rig = clone(draft);
    rig.name = (rig.name || '').trim();
    if (!rig.name) { err.textContent = 'Give the rig a name.'; document.getElementById('f-name').focus(); return; }
    if (!rig.parts.length) { err.textContent = 'Add at least one part.'; return; }
    const problems = ctx.checkRig(rig);
    if (problems.length) { err.textContent = problems.join(' '); return; }

    const isNew = draftFor === 'new';
    if (isNew) {
      rig.id = RigStore.newId(rig.name, ctx.rigs().map((r) => r.id));
      rig.origin = 'user';
    }
    try {
      RigStore.save(rig);
    } catch (e) {
      err.textContent = 'Could not save on this device (' + e.message + '). Try Export to keep a copy.';
      return;
    }
    // Ask the browser to keep our storage even when space runs low (no prompt on most browsers).
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

    draft = null; draftFor = null; dirty = false;
    ctx.refresh();
    // New rig: replace the form with the new rig's overview (Back goes to My rigs).
    // Edited rig: go back to the overview you came from, now showing your changes.
    if (isNew) ctx.replaceRoute('#/rig/' + encodeURIComponent(rig.id));
    else ctx.goBack();
  }

  window.RigStore = RigStore;
  window.RigEditor = {
    init(c) { ctx = c; },
    renderMy,
    renderEdit
  };
})();
