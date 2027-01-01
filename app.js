(() => {
  'use strict';

  const SERVER = 'http://localhost:4747/';
  const CATEGORIES = { meaty: 'Meaty', light: 'Light', fish: 'Fish', dough: 'Pasta & dough', sweet: 'Sweet', side: 'Sides' };
  const ICONS = { meaty: '🥩', light: '🥗', fish: '🐟', dough: '🍝', sweet: '🥞', side: '🥔', '': '💡' };
  const HEALTH = ['Very healthy', 'Healthy', 'Okay', 'Not so healthy', 'Unhealthy']; // stored as 1 to 5, green to red
  const LEVELS = { any: ['Any strength', 1, 10], low: ['1–3', 1, 3], mid: ['4–6', 4, 6], high: ['7–10', 7, 10] };

  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const lines = s => s.split('\n').map(l => l.trim()).filter(Boolean);
  const fold = s => s.toLowerCase().replace(/đ/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- data ---------- */

  const text = v => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
  function clean(d) {
    if (!d || typeof d !== 'object' || !text(d.name).trim()) return null;
    const strength = Math.round(Number(d.strength));
    const health = Math.round(Number(d.health));
    return {
      id: text(d.id) || newId(),
      name: text(d.name).trim(),
      category: Object.hasOwn(CATEGORIES, d.category) ? d.category : '',
      store: d.store === true,
      strength: strength >= 1 && strength <= 10 ? strength : null,
      health: health >= 1 && health <= 5 ? health : null,
      time: text(d.time), cost: text(d.cost),
      ingredients: text(d.ingredients), steps: text(d.steps), note: text(d.note),
      pairs: Array.isArray(d.pairs) ? d.pairs.filter(p => typeof p === 'string') : []
    };
  }

  const cleanAll = list => list.map(clean).filter(Boolean);

  let dishes = [];
  const state = { q: '', cat: '', level: 'any', picked: null };
  const byId = id => dishes.find(d => d.id === id);

  /* ---------- saving, see store.js ---------- */

  // The browser keeps a copy with the last synced version, so the list opens at once and
  // changes made offline are sent later. The JSON file stays the real one.
  const store = window.STORE;
  const COPY = `cookbook.copy.${store.name}`;
  let base = [], tag = '', dirty = false, saving = false, saveTimer, failures = 0;

  const snapshot = list => JSON.parse(JSON.stringify(list));
  function keepCopy() {
    try { localStorage.setItem(COPY, JSON.stringify({ base, tag, dirty: dirty || saving, dishes })); } catch { /* the file still gets it */ }
  }
  function readCopy() {
    try {
      const c = JSON.parse(localStorage.getItem(COPY));
      return c && { base: cleanAll(c.base), dishes: cleanAll(c.dishes), tag: text(c.tag), dirty: c.dirty === true };
    } catch { return null; }
  }

  // Dish by dish: what changed here wins, everything else follows the file.
  function merge(from, mine, theirs) {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const old = new Map(from.map(d => [d.id, d])), here = new Map(mine.map(d => [d.id, d])), there = new Set(theirs.map(d => d.id));
    const kept = theirs.flatMap(t => {
      const m = here.get(t.id), o = old.get(t.id);
      if (!m) return o && same(o, t) ? [] : [t]; // deleted here, unless it was edited there
      return [o && same(m, o) ? t : m];
    });
    const added = mine.filter(m => !there.has(m.id) && !(old.has(m.id) && same(m, old.get(m.id))));
    return [...added, ...kept];
  }

  function status() {
    $('#status').textContent = dirty || saving ? (failures ? `Not saved to ${store.place} yet` : 'Saving…') : `Saved to ${store.place}`;
  }

  function save() {
    dirty = true;
    keepCopy();
    status();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, store.delay);
  }

  async function flush() {
    clearTimeout(saveTimer);
    if (!dirty || saving) return;
    const sent = snapshot(dishes);
    saving = true;
    dirty = false;
    let wait = store.delay;
    try {
      tag = await store.write(sent, tag);
      base = sent;
      failures = 0;
    } catch (err) {
      dirty = true;
      if (err.code === 'conflict') {
        wait = 0;
        await pull().catch(() => { wait = 3000; });
      } else {
        if (!failures++) {
          if (err.code === 'auth') toast(err.message, 'Fix', () => askToken(err.message));
          else toast(`Not saved to ${store.place} yet. Your changes are kept on this device and sent later.`);
        }
        wait = Math.min(60000, 3000 * 2 ** failures);
      }
    }
    saving = false;
    keepCopy();
    status();
    if (dirty) saveTimer = setTimeout(flush, wait);
  }

  // Takes over whatever the file holds now and puts unsaved changes on top.
  async function pull(read = store.read()) {
    const now = await read;
    if (now.tag === tag && !dirty) return;
    const theirs = cleanAll(now.list || []);
    dishes = dirty ? merge(base, dishes, theirs) : theirs;
    base = snapshot(theirs);
    tag = now.tag;
    keepCopy();
    if (route().view === 'edit' && shown()) renderList(); else refresh(); // don't reset a form in use
  }

  // Pairing is stored on one side and read from both.
  const pairsOf = d => dishes.filter(o => o.id !== d.id && (d.pairs.includes(o.id) || o.pairs.includes(d.id)));
  function setPair(a, b, on) {
    a.pairs = a.pairs.filter(id => id !== b.id);
    b.pairs = b.pairs.filter(id => id !== a.id);
    if (on) a.pairs.push(b.id);
  }

  function inFilters(d) {
    const [, min, max] = LEVELS[state.level];
    return (!state.cat || d.category === state.cat) &&
      (state.level === 'any' || (d.strength !== null && d.strength >= min && d.strength <= max));
  }
  const visible = () => dishes.filter(d => inFilters(d) && fold(d.name).includes(fold(state.q.trim())));
  // Sides are not a meal, so they are only picked when that filter is on.
  const pickable = () => dishes.filter(d => inFilters(d) && (state.cat === 'side' || d.category !== 'side'));

  /* ---------- shared bits ---------- */

  const nameTag = (d, tag = 'span', cls = 'name') => `<${tag} class="${cls}">${esc(d.name)}</${tag}>`;
  const icon = d => `<span class="ico" aria-hidden="true">${ICONS[d.category]}</span>`;
  const health = d => (d.health ? `<span class="hp">${HEALTH[d.health - 1]}</span>` : '');
  const facts = d => [CATEGORIES[d.category], d.store && 'Supermarket', d.time, d.cost].filter(Boolean);
  const link = (d, mode = 'dish') => `#/${mode}/${encodeURIComponent(d.id)}`;

  let toastTimer;
  function toast(msg, label, action) {
    const el = $('#toast');
    el.innerHTML = `<span>${esc(msg)}</span>${label ? `<button type="button">${esc(label)}</button>` : ''}`;
    el.hidden = false;
    if (label) $('button', el).onclick = () => { el.hidden = true; action(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 6000);
  }

  /* ---------- list ---------- */

  function renderFilters() {
    const chip = (group, value, label, on) =>
      `<button type="button" class="chip" data-${group}="${value}" aria-pressed="${on}">${esc(label)}</button>`;
    $('#filters').innerHTML =
      `<div class="chips" role="group" aria-label="Category">${[['', 'All'], ...Object.entries(CATEGORIES)].map(([k, l]) => chip('cat', k, l, state.cat === k)).join('')}</div>
       <div class="chips" role="group" aria-label="Strength">${Object.entries(LEVELS).map(([k, [l]]) => chip('level', k, l, state.level === k)).join('')}</div>`;
  }

  function renderList() {
    const found = visible();
    const q = state.q.trim();
    const exact = dishes.some(d => fold(d.name) === fold(q));
    const current = shown()?.id;
    $('#list').innerHTML =
      (q && !exact ? `<button type="button" class="add" id="add">Add “${esc(q)}”</button>` : '') +
      (found.length
        ? `<ul class="dishes">${found.map(d => `<li><a href="${link(d)}" data-h="${d.health || ''}"${d.id === current ? ' aria-current="true"' : ''}>
            ${icon(d)}<span class="txt">${nameTag(d)}<span class="facts">${esc(facts(d).join(' · ') || 'Just an idea')}</span></span>
            <span class="marks">${health(d)}${d.strength ? `<span class="str" style="--s:${d.strength}">Strength <b>${d.strength}</b></span>` : ''}</span></a></li>`).join('')}</ul>`
        : q && !exact ? '' : `<p class="none">${dishes.length ? 'Nothing fits these filters.' : 'No dishes yet. Type one above.'}</p>`);
    renderPicker();
  }

  function addDish() {
    const d = clean({ name: state.q });
    if (!d) return;
    dishes.unshift(d);
    save();
    Object.assign(state, { q: '', cat: '', level: 'any' });
    $('#q').value = '';
    renderFilters();
    refresh();
    toast(`Added ${d.name}`, 'Add details', () => { location.hash = link(d, 'edit'); });
  }

  /* ---------- right pane: dish, edit ---------- */

  function route() {
    const [, view = '', id = ''] = location.hash.split('/');
    let key = id;
    try { key = decodeURIComponent(id); } catch { /* malformed link */ }
    return { view, id: key };
  }

  const back = (href = '#/', label = 'All dishes') => `<a class="back" href="${href}">${label}</a>`;

  /* ---------- random picker: one bar, uses the current filters ---------- */

  let spin;
  function renderPicker() {
    clearInterval(spin);
    const pool = pickable();
    const d = pool.find(x => x.id === state.picked);
    const roll = `<button type="button" class="btn primary" id="roll"${pool.length ? '' : ' disabled'}>${d ? 'Again' : 'Pick for me'}</button>`;
    $('#picker').innerHTML = (d
      ? `<a class="picked" href="${link(d)}" data-h="${d.health || ''}">${icon(d)}<span class="name">${esc(d.name)}</span></a>`
      : `<span class="hint">${pool.length ? `No idea? ${pool.length} to pick from` : 'Nothing fits the filters'}</span>`) + roll;
  }

  function roll() {
    const pool = pickable();
    const options = pool.length > 1 ? pool.filter(d => d.id !== state.picked) : pool;
    if (!options.length) return;
    const final = options[Math.floor(Math.random() * options.length)];
    state.picked = final.id;
    renderPicker();
    $('#roll').focus({ preventScroll: true });
    if (reduced.matches || pool.length < 3) return;
    const name = $('#picker .name');
    let n = 0;
    spin = setInterval(() => {
      const done = ++n > 7;
      name.textContent = (done ? final : pool[Math.floor(Math.random() * pool.length)]).name;
      if (done) clearInterval(spin);
    }, 70);
  }

  function viewDish(d) {
    const ing = lines(d.ingredients), steps = lines(d.steps), sides = pairsOf(d);
    const stat = (l, v) => (v ? `<div><dt>${l}</dt><dd>${esc(v)}</dd></div>` : '');
    return `<article data-h="${d.health || ''}">${back()}
      ${icon(d)}${nameTag(d, 'h2', 'title')}
      <p class="facts">${esc([CATEGORIES[d.category], d.store && 'Supermarket'].filter(Boolean).join(' · '))}</p>
      <dl class="stats">${stat('Time', d.time)}${stat('Cost', d.cost)}${stat('Strength', d.strength && `${d.strength}/10`)}</dl>
      ${health(d)}
      ${d.note ? `<p class="note">${esc(d.note)}</p>` : ''}
      ${ing.length ? `<h3>Ingredients</h3><ul class="ing">${ing.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}
      ${steps.length ? `<h3>How to make it</h3><ol class="steps">${steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
      ${sides.length ? `<h3>Goes with</h3><ul class="links">${sides.map(s => `<li><a href="${link(s)}">${esc(s.name)}</a></li>`).join('')}</ul>` : ''}
      ${!ing.length && !steps.length && !d.note ? '<p class="none">Only a name so far.</p>' : ''}
      <div class="actions"><a class="btn" href="${link(d, 'edit')}">${ing.length || steps.length ? 'Edit' : 'Add details'}</a></div></article>`;
  }

  function pairEditor(d) {
    const on = pairsOf(d);
    const rest = dishes.filter(o => o.id !== d.id && !on.includes(o)).sort((a, b) => a.name.localeCompare(b.name));
    return `${on.length ? `<div class="chips wrap">${on.map(o => `<button type="button" class="chip" data-unpair="${esc(o.id)}" aria-label="Remove ${esc(o.name)}">${esc(o.name)} ×</button>`).join('')}</div>` : ''}
      <select id="pair" aria-label="Goes with"><option value="">Add a pairing</option>${rest.map(o => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('')}</select>`;
  }

  function viewEdit(d) {
    const field = (name, label, ph = '') => `<label class="field"><span>${label}</span><input name="${name}" value="${esc(d[name])}" placeholder="${ph}"></label>`;
    const area = (name, label, rows) => `<label class="field"><span>${label}</span><textarea name="${name}" rows="${rows}">${esc(d[name])}</textarea></label>`;
    return `<form class="edit" id="edit" autocomplete="off">${back(link(d), 'Back to dish')}
      <h2 class="sr">Edit ${esc(d.name)}</h2>
      ${field('name', 'Name')}
      <fieldset class="field"><legend>Category</legend><div class="chips wrap">${Object.entries(CATEGORIES).map(([k, l]) =>
        `<label class="chip"><input type="radio" name="category" value="${k}"${d.category === k ? ' checked' : ''}>${esc(l)}</label>`).join('')}</div></fieldset>
      <fieldset class="field"><legend>Strength (10 is the heaviest)</legend><div class="scale">${Array.from({ length: 10 }, (_, i) => i + 1).map(n =>
        `<label><input type="radio" name="strength" value="${n}" aria-label="${n}"${d.strength === n ? ' checked' : ''}>${n}</label>`).join('')}</div></fieldset>
      <fieldset class="field"><legend>Health</legend><div class="chips wrap">${HEALTH.map((l, i) =>
        `<label class="chip hc" data-h="${i + 1}"><input type="radio" name="health" value="${i + 1}"${d.health === i + 1 ? ' checked' : ''}>${l}</label>`).join('')}</div></fieldset>
      <label class="check"><input type="checkbox" name="store"${d.store ? ' checked' : ''}> Ready-made from the supermarket</label>
      <div class="two">${field('time', 'Time', '30 min')}${field('cost', 'Cost', '5 €')}</div>
      ${area('ingredients', 'Ingredients, one per line', 6)}
      ${area('steps', 'How to make it, one step per line', 6)}
      ${area('note', 'Note', 2)}
      <div class="field"><span>Goes with</span><div id="pairs">${pairEditor(d)}</div></div>
      <div class="actions"><a class="btn primary" href="${link(d)}">Done</a><button type="button" class="btn danger" data-act="delete">Delete</button></div>
      <p class="facts">Changes save as you type.</p></form>`;
  }

  const pane = $('#pane');
  // With no dish open, the wide layout previews the first one in the list.
  function shown() {
    const { view, id } = route();
    return ((view === 'dish' || view === 'edit') && byId(id)) || null;
  }
  function renderPane() {
    const open = shown();
    const d = open || visible()[0];
    $('#app').classList.toggle('open', Boolean(open));
    pane.innerHTML = !d ? '' : open && route().view === 'edit' ? viewEdit(d) : viewDish(d);
  }
  const refresh = () => { renderList(); renderPane(); };

  /* ---------- events ---------- */

  $('#q').addEventListener('input', e => { state.q = e.target.value; renderList(); });
  $('#find').addEventListener('submit', e => {
    e.preventDefault();
    if (!state.q.trim()) return;
    const q = fold(state.q.trim());
    const match = dishes.find(d => fold(d.name) === q);
    // Enter never adds while there are matches, so a search can't create a dish by accident.
    if (match) location.hash = link(match);
    else if (!dishes.some(d => fold(d.name).includes(q))) addDish();
  });
  $('#list').addEventListener('click', e => { if (e.target.closest('#add')) addDish(); });
  $('#filters').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const group = 'cat' in b.dataset ? 'cat' : 'level';
    state[group] = b.dataset[group];
    renderFilters();
    $(`#filters [data-${group}="${state[group]}"]`).focus({ preventScroll: true });
    renderList();
    if (!shown()) renderPane();
  });
  $('#picker').addEventListener('click', e => { if (e.target.closest('#roll')) roll(); });

  function editInput(e) {
    const d = byId(route().id);
    const { name, value, checked } = e.target;
    if (!d || !name) return;
    if (name === 'store') d.store = checked;
    else if (name === 'strength' || name === 'health') d[name] = Number(value);
    else if (name === 'name') { if (value.trim()) d.name = value.trim(); }
    else d[name] = value;
    save();
    renderList();
  }
  pane.addEventListener('input', editInput);
  pane.addEventListener('submit', e => { e.preventDefault(); location.hash = link(byId(route().id)); });
  pane.addEventListener('change', e => { if (e.target.id === 'pair' && e.target.value) changePair(e.target.value, true); });
  pane.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.act === 'delete') removeDish(byId(route().id));
    if (b.dataset.unpair) changePair(b.dataset.unpair, false);
  });

  function changePair(otherId, on) {
    const d = byId(route().id), other = byId(otherId);
    if (!d || !other) return;
    setPair(d, other, on);
    save();
    $('#pairs').innerHTML = pairEditor(d);
    $('#pair').focus();
  }

  function removeDish(d) {
    const at = dishes.indexOf(d);
    dishes.splice(at, 1);
    save();
    location.hash = '#/';
    toast(`Deleted ${d.name}`, 'Undo', () => { dishes.splice(at, 0, d); save(); refresh(); });
  }

  let listScroll = 0;
  addEventListener('hashchange', e => {
    const wasList = /^(#\/?)?$/.test(new URL(e.oldURL).hash);
    if (wasList) listScroll = scrollY;
    refresh();
    const { view } = route();
    scrollTo(0, view ? 0 : listScroll);
    const heading = view && $('h2', pane);
    if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
  });
  const sync = () => {
    if (!tag || saving) return;
    if (dirty) flush(); else pull().catch(err => { if (err.code !== 'offline') toast(err.message); });
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); else sync(); });
  addEventListener('focus', sync);
  addEventListener('online', sync);
  addEventListener('hashchange', flush);

  $('#export').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(dishes, null, 2)], { type: 'application/json' }));
    a.download = `cookbook-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#import').addEventListener('click', () => $('#file').click());
  $('#file').addEventListener('change', async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const incoming = JSON.parse(await file.text()).map(clean).filter(Boolean);
      const before = dishes;
      const merged = new Map(dishes.map(d => [d.id, d]));
      incoming.forEach(d => merged.set(d.id, d)); // same id: the backup wins
      dishes = [...merged.values()];
      save();
      refresh();
      toast(`Imported ${incoming.length} dishes`, 'Undo', () => { dishes = before; save(); refresh(); });
    } catch {
      toast('That file is not a cookbook backup.');
    }
  });

  /* ---------- temporary: try the looks, remove once one is chosen ---------- */
  const LOOKS = { cards: 'Soft cards', tiles: 'Color tiles', game: 'Game inventory' };
  function setLook(look) {
    document.documentElement.dataset.look = look;
    localStorage.setItem('cookbook.look', look);
    $('#looks').innerHTML = Object.entries(LOOKS).map(([k, l]) => `<button type="button" data-look-pick="${k}" aria-pressed="${k === look}">${l}</button>`).join('');
  }
  $('#looks').addEventListener('click', e => { const k = e.target.dataset.lookPick; if (k) setLook(k); });
  const wanted = new URLSearchParams(location.search).get('look') || localStorage.getItem('cookbook.look');
  setLook(Object.hasOwn(LOOKS, wanted) ? wanted : 'cards');

  /* ---------- start ---------- */

  const notice = html => { $('#app').outerHTML = `<main class="notice" id="app">${html}</main>`; };

  function startFromDisk() {
    notice('<h1 class="title">Start the cookbook</h1><p>Run <code>npm start</code> in the cookbook folder. This page then opens the app.</p>');
    const wait = () => fetch(SERVER, { mode: 'no-cors' }).then(() => { location.href = SERVER; }, () => setTimeout(wait, 1500));
    wait();
  }

  function askToken(why = '') {
    clearTimeout(saveTimer);
    notice(`<h1 class="title">Connect this device</h1>
      ${why ? `<p>${esc(why)}</p>` : ''}
      <ol class="steps"><li><span><a href="${esc(store.tokenPage)}" target="_blank" rel="noopener">Create a token on GitHub</a>. Under Repository access, choose Only select repositories and pick <b>${esc(store.name)}</b>.</span></li>
      <li><span>Paste it here. It stays in this browser and is sent only to GitHub.</span></li></ol>
      <form id="connect"><label class="field"><span>Token</span><input type="password" name="token" autocomplete="off" required></label>
      <p id="wrong" role="alert"></p><button class="btn primary">Connect</button></form>`);
    $('#connect').addEventListener('submit', async e => {
      e.preventDefault();
      const button = $('#connect button');
      button.disabled = true;
      try {
        await store.connect(e.target.token.value.trim());
        location.reload();
      } catch (err) {
        $('#wrong').textContent = err.message;
        button.disabled = false;
      }
    });
  }

  async function start() {
    if (store.name === 'local' && location.protocol === 'file:') return startFromDisk();
    if (store.hasToken && !store.hasToken()) return askToken();
    $('#token').hidden = !store.hasToken;
    $('#token').addEventListener('click', () => askToken());
    renderFilters();
    const copy = readCopy();
    if (copy) {
      ({ base, dishes, tag, dirty } = copy);
      refresh();
    }
    try {
      const first = await store.read();
      if (!first.list) { // no file yet
        tag = first.tag;
        if (!copy) dishes = cleanAll(window.SEED);
        refresh();
        save();
      } else {
        await pull(first);
        if (!copy) refresh();
      }
    } catch (err) {
      if (err.code === 'auth') return askToken(err.message);
      if (!copy || err.code === 'bad') return notice(`<h1 class="title">Dishes did not load</h1><p>${esc(store.name === 'local' && err.code === 'offline' ? 'The server is not running. Run npm start and reload.' : err.message)}</p>`);
      failures = 1;
      toast('No connection. Showing the copy on this device.');
    }
    status();
    if (dirty) save();
  }
  start();
  // Offline copy of the app itself, for the hosted version only.
  if (window.REPO && location.protocol === 'https:') navigator.serviceWorker?.register('sw.js');
})();
