/* Ganassi — Fontegara PWA
   Recherche par critères (reprise de recherche.php), notation Verovio,
   écoute WebAudio des séquences, fiches détail avec appariements ganassi.net.
   Vanilla JS, sans dépendance. */
'use strict';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const LABELS = {
  direction: { asc: 'ascendant', desc: 'descendant', unisson: 'unisson' },
  type: { motto: 'motto', atto: 'atto', cadenza: 'cadence', exempli: 'exempli', None: 'non typé' },
  regola: {
    'Regola 1': 'Règle 1', 'Regola 2': 'Règle 2', 'Regola 3': 'Règle 3',
    'Regola 4': 'Règle 4', 'Cadenze': 'Cadences', 'Exemplii': 'Exemplii',
  },
};
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const PAGE = 150;

let DATA = null;
let BY_ID = new Map();
let results = [];
let shown = 0;
let filters = null;
let deferredPrompt = null;
const audio = { ctx: null, oscs: [], timer: null, key: null };

/* ---------- utilitaires ---------- */

function midiToName(m) {
  if (m == null) return '—';
  return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
}
function typeKey(t) { return t == null ? 'None' : t; }
function labelType(t) { return LABELS.type[typeKey(t)] || String(t); }
function labelRegola(r) { return LABELS.regola[r] || String(r); }
function labelDirection(d) { return LABELS.direction[d] || String(d); }
function labelMouvement(m) {
  if (m == null) return '—';
  const l = DATA.meta.criteria.mouvement_labels[String(m)];
  return l || m + 'e';
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/* ---------- moteur audio (synthègue WebAudio, timbre "flûte" simple) ---------- */

function ensureCtx() {
  if (!audio.ctx) audio.ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (audio.ctx.state === 'suspended') audio.ctx.resume();
  return audio.ctx;
}

function stopAudio() {
  audio.oscs.forEach((o) => { try { o.stop(); } catch (e) { /* déjà stoppé */ } });
  audio.oscs = [];
  if (audio.timer) { clearTimeout(audio.timer); audio.timer = null; }
  audio.key = null;
  updatePlayButtons();
}

function playNotes(notes, bpm, key) {
  const wasSame = audio.key === key;
  stopAudio();
  if (wasSame) return; // toggle : clic sur lecture en cours -> arrêt
  const ctx = ensureCtx();
  const master = ctx.createGain();
  master.gain.value = 0.45;
  master.connect(ctx.destination);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1600;
  lp.connect(master);

  const spb = 60 / bpm;
  let endT = ctx.currentTime;
  for (const [midi, onset, dur] of notes) {
    const t0 = ctx.currentTime + 0.06 + onset * spb;
    const t1 = t0 + Math.max(0.06, dur * spb * 0.9);
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.9, t0 + 0.02);
    g.gain.setValueAtTime(0.9, Math.max(t0 + 0.02, t1 - 0.05));
    g.gain.exponentialRampToValueAtTime(0.0001, t1);
    osc.connect(g);
    g.connect(lp);
    osc.start(t0);
    osc.stop(t1 + 0.03);
    audio.oscs.push(osc);
    endT = Math.max(endT, t1);
  }
  audio.key = key;
  updatePlayButtons();
  audio.timer = setTimeout(() => {
    audio.key = null;
    updatePlayButtons();
  }, Math.max(0, (endT - ctx.currentTime) * 1000) + 250);
}

function updatePlayButtons() {
  $$('[data-play]').forEach((btn) => {
    const playing = btn.dataset.play === audio.key;
    btn.classList.toggle('playing', playing);
    const glyph = btn.querySelector('.glyph');
    if (glyph) glyph.textContent = playing ? '■' : '▶';
    if (btn.classList.contains('play-big')) {
      btn.textContent = playing ? '■ Stop' : '▶ Lire';
    }
  });
}

function currentTempo() {
  const el = $('#tempo');
  return el ? parseInt(el.value, 10) : 80;
}

function playExample(id) {
  const e = BY_ID.get(id);
  if (!e) return;
  // `play` = timing de lecture propre (MIDI site ou corpus nettoyé) ; `notes` en repli
  const seq = (e.play && e.play.length) ? e.play : e.notes;
  if (!seq || !seq.length) return;
  playNotes(seq, currentTempo(), 'ex-' + id);
}

/* ---------- filtres ---------- */

function defaultFilters() {
  const c = DATA.meta.criteria;
  return {
    regolas: new Set(c.regolas),
    types: new Set(c.types),
    directions: new Set(c.directions),
    mouvements: new Set([1, 2, 3, 4, 5, 6, 7, 8]), // 8 = « 8e et plus »
    ambMin: 1,
    ambMax: Math.max(...c.ambitus, 1),
    nbMin: c.nb_min,
    nbMax: c.nb_max,
    depart: '',
    gfn: '',
  };
}

function buildFiltersUI() {
  const c = DATA.meta.criteria;
  const host = $('#filter-groups');
  host.innerHTML = '';

  const groups = [
    { key: 'regolas', label: 'Corpus', items: c.regolas.map((r) => ({ v: r, l: labelRegola(r) })) },
    { key: 'types', label: 'Type', items: c.types.map((t) => ({ v: t, l: LABELS.type[t] || t })) },
    { key: 'directions', label: 'Direction', items: c.directions.map((d) => ({ v: d, l: labelDirection(d) })) },
    {
      key: 'mouvements', label: 'Mouvement du modèle',
      items: [
        ...[1, 2, 3, 4, 5, 6, 7].map((m) => ({ v: m, l: labelMouvement(m) })),
        { v: 8, l: '8e et plus' },
      ],
    },
  ];

  for (const g of groups) {
    const div = document.createElement('div');
    div.className = 'filter-group';
    div.innerHTML = `<div class="group-label">${esc(g.label)}</div>`;
    const chips = document.createElement('div');
    chips.className = 'chips';
    for (const item of g.items) {
      const lab = document.createElement('label');
      lab.className = 'chip';
      const checked = filters[g.key].has(item.v);
      lab.innerHTML =
        `<input type="checkbox" data-group="${g.key}" value="${esc(item.v)}"${checked ? ' checked' : ''}>` +
        `<span>${esc(item.l)}</span>`;
      chips.appendChild(lab);
    }
    div.appendChild(chips);
    host.appendChild(div);
  }

  // raffinements
  $('#f-amb-min').value = filters.ambMin;
  $('#f-amb-max').value = filters.ambMax;
  $('#f-nb-min').value = filters.nbMin;
  $('#f-nb-max').value = filters.nbMax;
  const dep = $('#f-depart');
  dep.innerHTML = '<option value="">toutes</option>';
  for (const d of c.debuts) {
    const opt = document.createElement('option');
    opt.value = d;
    opt.textContent = d;
    dep.appendChild(opt);
  }
}

function applyFilters() {
  const f = filters;
  results = DATA.examples.filter((e) => {
    if (!f.regolas.has(e.regola)) return false;
    if (!f.types.has(typeKey(e.type))) return false;
    if (!f.directions.has(e.direction)) return false;
    const mv = e.mouvement;
    if (mv != null) {
      const ok = mv <= 7 ? f.mouvements.has(mv) : f.mouvements.has(8);
      if (!ok) return false;
    }
    if (e.ambitus != null && (e.ambitus < f.ambMin || e.ambitus > f.ambMax)) return false;
    if (e.nb != null && (e.nb < f.nbMin || e.nb > f.nbMax)) return false;
    if (f.depart && e.debut !== f.depart) return false;
    if (f.gfn !== '' && String(e.gfn) !== f.gfn) return false;
    return true;
  });
  sortResults();
  shown = 0;
  renderResults();
}

function sortResults() {
  const s = $('#sort').value;
  const cmps = {
    'id-asc': (a, b) => a.id - b.id,
    'id-desc': (a, b) => b.id - a.id,
    'nb-asc': (a, b) => (a.nb || 0) - (b.nb || 0),
    'nb-desc': (a, b) => (b.nb || 0) - (a.nb || 0),
    'gfn-asc': (a, b) => (a.gfn == null ? 1e9 : a.gfn) - (b.gfn == null ? 1e9 : b.gfn),
  };
  results.sort(cmps[s] || cmps['id-asc']);
}

/* ---------- rendu des résultats ---------- */

function resultItemHTML(e) {
  const gfn = e.gfn != null ? ' · GFN ' + e.gfn : '';
  const site = e.site ? ' <span class="site-dot" title="Apparié à ganassi.net (MIDI disponible)">●</span>' : '';
  return (
    `<button class="play" data-play="ex-${e.id}" aria-label="Écouter l'exemple ${e.id}"><span class="glyph">▶</span></button>` +
    `<div class="result-main">` +
    `<div class="result-title">#${e.id} · ${esc(labelType(e.type))} · ${esc(labelRegola(e.regola))}${site}</div>` +
    `<div class="result-meta">${esc(labelMouvement(e.mouvement))} ${esc(labelDirection(e.direction))}` +
    ` · ambitus ${e.ambitus ?? '—'} · ${e.nb ?? '?'} notes${esc(gfn)}</div>` +
    `</div>`
  );
}

function renderResults() {
  const list = $('#results');
  const slice = results.slice(0, shown + PAGE);
  list.innerHTML = slice.map((e) => `<li class="result" data-id="${e.id}">${resultItemHTML(e)}</li>`).join('');
  shown = slice.length;
  $('#result-count').textContent =
    results.length === 0 ? '0 exemple'
      : `${results.length} exemple${results.length > 1 ? 's' : ''} — ${shown} affiché${shown > 1 ? 's' : ''}`;
  $('#results-empty').hidden = results.length !== 0;
  $('#btn-more').hidden = shown >= results.length;
  updatePlayButtons();
}

/* ---------- vue détail ---------- */

function detailHTML(e) {
  const badges = [
    `<span class="badge type-${esc(typeKey(e.type))}">${esc(labelType(e.type))}</span>`,
    `<span class="badge">${esc(labelRegola(e.regola))}</span>`,
    e.gfn != null ? `<span class="badge">GFN ${e.gfn}</span>` : '',
    e.c_id ? `<span class="badge">${esc(e.c_id)}</span>` : '',
  ].join('');

  const notation = e.notation
    ? `<div class="notation"><img src="${esc(e.notation)}" alt="Notation de l'exemple ${e.id}" loading="lazy"></div>`
    : `<div class="notation"><p class="no-notation">Notation non disponible pour cet exemple.</p></div>`;

  const motto = e.motto_id != null && BY_ID.has(e.motto_id) ? (() => {
    const m = BY_ID.get(e.motto_id);
    const mNotation = m.notation
      ? `<div class="notation"><img src="${esc(m.notation)}" alt="Notation du motto ${m.id}" loading="lazy"></div>`
      : '';
    return (
      `<div class="card motto-card">` +
      `<h3>Modèle — motto #${m.id}</h3>` +
      mNotation +
      `<p>${esc(m.debut)} → ${esc(m.fin)} · ${esc(labelMouvement(m.mouvement))} ` +
      `${esc(labelDirection(m.direction))} · ${m.nb ?? '?'} notes</p>` +
      `<div class="actions">` +
      `<button class="btn" data-play="ex-${m.id}"><span class="glyph">▶</span> Écouter le motto</button>` +
      `<a class="btn btn-ghost" href="#/exemple/${m.id}">Voir la fiche du motto →</a>` +
      `</div></div>`
    );
  })() : '';

  const site = e.site ? (() => {
    const s = e.site;
    const midiName = 'ganassi-r' + s.regle + '-n' + String(s.numero).padStart(4, '0') + '.mid';
    return (
      `<div class="card site-card">` +
      `<h3>ganassi.net</h3>` +
      `<p>Règle ${s.regle}, n°${s.numero} · appariement <code>${esc(s.match_level)}</code>` +
      (s.appended != null ? ` · note de résolution ${esc(midiToName(s.appended))}` : '') +
      (s.nb_site != null ? ` · ${s.nb_site} notes (site)` : '') + `</p>` +
      `<div class="actions">` +
      `<button class="btn" data-play="ex-${e.id}"><span class="glyph">▶</span> Écouter</button>` +
      `<a class="btn btn-gold" href="${esc(s.midi)}" download="${esc(midiName)}">Télécharger le MIDI</a>` +
      (s.corresp_id ? `<a class="btn btn-ghost" href="https://ganassi.net/corresp.php?id=${s.corresp_id}" target="_blank" rel="noopener">Correspondance ↗</a>` : '') +
      (s.patron_id ? `<a class="btn btn-ghost" href="https://ganassi.net/patron.php?id=${s.patron_id}" target="_blank" rel="noopener">Patron ↗</a>` : '') +
      `</div></div>`
    );
  })() : '';

  return (
    `<button class="btn btn-ghost back" id="btn-back">← Retour</button>` +
    `<h2 class="detail-title">Exemple #${e.id}</h2>` +
    `<div class="badges">${badges}</div>` +
    motto +
    notation +
    `<div class="player">` +
    `<button class="play-big" data-play="ex-${e.id}">▶ Lire</button>` +
    `<label>Tempo <input type="range" id="tempo" min="60" max="160" value="80" step="5"> <span id="tempo-val">80</span> BPM</label>` +
    `</div>` +
    `<dl class="data">` +
    `<div><dt>Départ → fin</dt><dd>${esc(e.debut)} → ${esc(e.fin)}</dd></div>` +
    `<div><dt>Mouvement</dt><dd>${esc(labelMouvement(e.mouvement))} · ${esc(labelDirection(e.direction))}</dd></div>` +
    `<div><dt>Ambitus</dt><dd>${e.ambitus ?? '—'} (${esc(e.min)} → ${esc(e.max)})</dd></div>` +
    `<div><dt>Notes</dt><dd>${e.nb ?? '?'}</dd></div>` +
    `<div><dt>Source</dt><dd>${esc(e.source)}<br>mesure ${esc(e.measure)}</dd></div>` +
    `</dl>` +
    site
  );
}

function renderDetail(id) {
  const e = BY_ID.get(id);
  const view = $('#view-detail');
  if (!e) {
    location.hash = '';
    return;
  }
  stopAudio();
  view.innerHTML = detailHTML(e);
  $('#view-search').hidden = true;
  view.hidden = false;
  window.scrollTo(0, 0);

  $('#btn-back').addEventListener('click', () => { location.hash = ''; });
  const tempo = $('#tempo');
  if (tempo) {
    tempo.addEventListener('input', () => { $('#tempo-val').textContent = tempo.value; });
  }
}

function showSearch() {
  $('#view-detail').hidden = true;
  $('#view-detail').innerHTML = '';
  $('#view-search').hidden = false;
  stopAudio();
}

function route() {
  const m = location.hash.match(/^#\/exemple\/(\d+)$/);
  if (m) renderDetail(parseInt(m[1], 10));
  else showSearch();
}

/* ---------- événements globaux ---------- */

function bindGlobal() {
  // filtres : chips
  $('#filters').addEventListener('change', (ev) => {
    const t = ev.target;
    if (!t.dataset || !t.dataset.group) return;
    const set = filters[t.dataset.group];
    const val = t.dataset.group === 'mouvements' ? parseInt(t.value, 10) : t.value;
    if (t.checked) set.add(val); else set.delete(val);
    applyFilters();
  });
  $('#filters').addEventListener('input', (ev) => {
    const t = ev.target;
    if (!t.id) return;
    switch (t.id) {
      case 'f-amb-min': filters.ambMin = parseInt(t.value, 10) || 1; break;
      case 'f-amb-max': filters.ambMax = parseInt(t.value, 10) || 99; break;
      case 'f-nb-min': filters.nbMin = parseInt(t.value, 10) || 1; break;
      case 'f-nb-max': filters.nbMax = parseInt(t.value, 10) || 999; break;
      case 'f-depart': filters.depart = t.value; break;
      case 'f-gfn': filters.gfn = t.value.trim(); break;
      default: return;
    }
    applyFilters();
  });
  $('#btn-reset').addEventListener('click', () => {
    filters = defaultFilters();
    buildFiltersUI();
    applyFilters();
  });
  $('#sort').addEventListener('change', () => { sortResults(); shown = 0; renderResults(); });
  $('#btn-more').addEventListener('click', () => renderResults());

  // résultats : delegation (clic ligne -> détail ; bouton play -> écoute)
  $('#results').addEventListener('click', (ev) => {
    const playBtn = ev.target.closest('[data-play]');
    if (playBtn) {
      ev.stopPropagation();
      const id = parseInt(playBtn.dataset.play.slice(3), 10);
      playExample(id);
      return;
    }
    const li = ev.target.closest('.result');
    if (li) location.hash = '#/exemple/' + li.dataset.id;
  });

  // détail : delegation (play + retour)
  $('#view-detail').addEventListener('click', (ev) => {
    const playBtn = ev.target.closest('[data-play]');
    if (playBtn) {
      const id = parseInt(playBtn.dataset.play.slice(3), 10);
      playExample(id);
    }
  });

  window.addEventListener('hashchange', route);

  // installation PWA
  window.addEventListener('beforeinstallprompt', (ev) => {
    ev.preventDefault();
    deferredPrompt = ev;
    $('#btn-install').hidden = false;
  });
  $('#btn-install').addEventListener('click', async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    try { await deferredPrompt.userChoice; } catch (e) { /* ignoré */ }
    deferredPrompt = null;
    $('#btn-install').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('#btn-install').hidden = true; });

  // état hors ligne
  const updateOnline = () => { $('#offline-badge').hidden = navigator.onLine; };
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);
  updateOnline();
}

/* ---------- init ---------- */

async function init() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('SW :', err));
  }
  const resp = await fetch('data/dataset.json');
  if (!resp.ok) throw new Error('dataset.json introuvable (' + resp.status + ')');
  DATA = await resp.json();
  BY_ID = new Map(DATA.examples.map((e) => [e.id, e]));
  filters = defaultFilters();
  buildFiltersUI();
  bindGlobal();
  applyFilters();
  route();
}

init().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML('afterbegin',
    `<p style="background:#9b2226;color:#fff;padding:10px;margin:0">Erreur de chargement : ${esc(err.message)}</p>`);
});
