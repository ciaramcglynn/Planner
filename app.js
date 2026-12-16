/* Planner: a personal time tracker and week planner.
   All data lives in this browser (localStorage) and, if connected, in your Dropbox. */
(() => {
'use strict';

// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 86400000, HOUR = 3600000, MIN = 60000;
const PALETTE = ['#F034FD', '#FF9FFF', '#D43882', '#FF4D6D', '#FF8A3D', '#FFD23F', '#9BE15D', '#2A9388', '#22D3EE', '#062EF9', '#7B2FF7', '#3C4C6C', '#D7D7FF'];
const LIGHT = ['#FF9FFF', '#FFD23F', '#9BE15D', '#22D3EE', '#D7D7FF'];
const ink = (c) => (LIGHT.includes(c) ? '#12142A' : '#FFFFFF');
const UNASSIGNED = { id: null, name: 'Unassigned', color: '#9CA3AF', type: 'none' };
const PX_PER_HOUR = 48;

const startOfDay = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const addDays = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };
const weekStart = (t) => { const d = new Date(startOfDay(t)); const wd = (d.getDay() + 6) % 7; return addDays(d.getTime(), -wd); };
const ymd = (t) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const parseYmd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const monthStart = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
const fmtTime = (t) => { const d = new Date(t); let h = d.getHours(); const m = d.getMinutes(); const ap = h >= 12 ? 'pm' : 'am'; h = ((h + 11) % 12) + 1; return h + (m ? ':' + String(m).padStart(2, '0') : '') + ap; };
const hhmm = (t) => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const fmtDate = (t, o = { month: 'short', day: 'numeric' }) => new Date(t).toLocaleDateString(undefined, o);
const hrs = (ms) => Math.round((ms / HOUR) * 100) / 100;
const fmtH = (ms) => { const h = ms / HOUR; return (h >= 10 ? h.toFixed(1) : (Math.round(h * 100) / 100).toString()) + 'h'; };
const fmtClock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
const parseHours = (v) => { if (v == null || v === '') return null; const s = String(v).trim().toLowerCase(); if (s.endsWith('m')) return Math.round(parseFloat(s)) || null; const n = parseFloat(s); return isNaN(n) ? null : Math.round(n * 60); };
const minLabel = (m) => (m == null ? '' : m < 60 ? m + 'm' : (Math.round((m / 60) * 100) / 100) + 'h');
const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

// ---------- data ----------
const LS_DATA = 'planner.data';
const DEFAULT_PHASES = ['Lit review', 'Data', 'Analysis', 'Drafting', 'Revisions', 'R&R', 'Admin', 'Meetings'];
function blankData() {
  return {
    version: 1, updatedAt: 0,
    settings: { dropboxAppKey: '', phases: DEFAULT_PHASES.slice(), scrollHour: 6, fteHoursPerWeek: 40 },
    projects: [], tasks: [], todos: [], entries: [], dayNotes: {}, timer: null
  };
}
let data = load();
function load() {
  try { const d = JSON.parse(localStorage.getItem(LS_DATA)); if (d && d.version) return normalize(d); } catch (e) { /* ignore */ }
  return blankData();
}
function normalize(d) {
  const b = blankData();
  d.settings = Object.assign(b.settings, d.settings || {});
  for (const k of ['projects', 'tasks', 'todos', 'entries']) d[k] = d[k] || [];
  d.dayNotes = d.dayNotes || {};
  return d;
}
let uploadTimer = null;
function save(opts = {}) {
  data.updatedAt = Date.now();
  localStorage.setItem(LS_DATA, JSON.stringify(data));
  if (!opts.noSync) scheduleUpload();
}
const proj = (id) => (id ? data.projects.find((p) => p.id === id) : null) || UNASSIGNED;
const task = (id) => data.tasks.find((t) => t.id === id);
const todo = (id) => data.todos.find((t) => t.id === id);
const entryHours = (e, a, b) => overlap(e.start, e.end, a, b);
const phaseOf = (e) => e.phase || (e.taskId && task(e.taskId)?.phase) || (e.todoId && todo(e.todoId)?.taskId && task(todo(e.todoId).taskId)?.phase) || '';

// ---------- UI state ----------
const ui = { planShift: 0, planType: 'all', weekOf: weekStart(Date.now()), filter: 'all', laterOpen: true, laterTab: 'todos', taskProj: '', selProject: null, projFilter: 'all', archOpen: false,
  rep: { range: 'month', from: '', to: '', type: 'all', taskProj: '' } };

// ---------- toast & modal ----------
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }
function modal(html, onMount) {
  const root = $('#modalRoot');
  root.innerHTML = `<div class="modal-bg"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  const bg = root.firstChild;
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) closeModal(); });
  const first = root.querySelector('input,select,textarea'); if (first) setTimeout(() => first.focus(), 30);
  // Enter in any field saves (instead of the browser reloading the page)
  const saveBtn = () => root.querySelector('[data-m=save]');
  root.querySelectorAll('form').forEach((f) => f.addEventListener('submit', (e) => { e.preventDefault(); const b = saveBtn(); if (b) b.click(); }));
  bg.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || !e.target.matches('input:not([type=checkbox]):not([type=radio]):not([type=button]), select')) return;
    e.preventDefault(); const b = saveBtn(); if (b) b.click();
  });
  onMount && onMount(root.querySelector('.modal'));
}
function closeModal() { $('#modalRoot').innerHTML = ''; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#modalRoot').innerHTML) closeModal(); });

function projectOptions(sel, { includeNone = true, includeArchived = false } = {}) {
  const act = data.projects.filter((p) => includeArchived || !p.archived);
  const grp = (type, label) => { const ps = act.filter((p) => p.type === type); return ps.length ? `<optgroup label="${label}">${ps.map((p) => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>` : ''; };
  return (includeNone ? `<option value="">No project</option>` : '') + grp('work', 'Work') + grp('personal', 'Personal');
}
function taskOptions(projectId, sel) {
  const ts = data.tasks.filter((t) => t.projectId === projectId);
  return `<option value="">No task</option>` + ts.map((t) => `<option value="${t.id}" ${t.id === sel ? 'selected' : ''}>${esc(t.title)}</option>`).join('');
}
function phaseOptions(sel) {
  const ph = data.settings.phases.slice(); if (sel && !ph.includes(sel)) ph.push(sel);
  return `<option value="">No phase</option>` + ph.map((p) => `<option ${p === sel ? 'selected' : ''}>${esc(p)}</option>`).join('') + `<option value="__new">+ New phase…</option>`;
}
function handleNewPhase(selectEl) {
  if (selectEl.value !== '__new') return;
  const name = (prompt('Name for the new phase:') || '').trim();
  if (name) { if (!data.settings.phases.includes(name)) data.settings.phases.push(name); save(); selectEl.innerHTML = phaseOptions(name); }
  else selectEl.value = '';
}

// ---------- timer ----------
function startTimer({ projectId = null, todoId = null, taskId = null, title = '' } = {}) {
  if (data.timer) stopTimer(true);
  data.timer = { start: Date.now(), projectId, todoId, taskId, title };
  save(); renderTop(); if (route() === 'week') renderWeek();
}
function stopTimer(silent) {
  const t = data.timer; if (!t) return;
  const end = Date.now();
  if (end - t.start >= MIN) {
    data.entries.push({ id: uid(), start: t.start, end, projectId: t.projectId, todoId: t.todoId, taskId: t.taskId || (t.todoId && todo(t.todoId)?.taskId) || null, title: t.title || (t.todoId && todo(t.todoId)?.title) || '', phase: '', notes: '' });
    if (!silent) toast('Saved ' + fmtH(end - t.start) + (t.projectId ? ' to ' + proj(t.projectId).name : ' as Unassigned'));
  } else if (!silent) toast('Under a minute, so nothing was saved');
  data.timer = null; save(); renderTop(); if (route() === 'week') renderWeek();
}
function renderTop() {
  const r = route();
  $$('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === r));
  $('.icon-btn[data-tab=settings]').classList.toggle('on', r === 'settings');
  $('#filterSlot').innerHTML = r === 'week' ? `<div class="seg" role="group" aria-label="Show">${[['all', 'All'], ['work', 'Work'], ['personal', 'Personal']].map(([k, l]) => `<button data-act="filter" data-v="${k}" class="${ui.filter === k ? 'on' : ''}">${l}</button>`).join('')}</div>` : '';
  const t = data.timer, slot = $('#timerSlot');
  if (!t) {
    slot.innerHTML = `<img class="dog" src="dog-sit.png" alt="" title="Waiting for you to press start" width="56" height="56"><span class="muted small">No timer running</span><button class="btn primary pill" data-act="quickstart"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5l12 7-12 7z"></path></svg>Start timer</button>`;
  } else {
    const p = proj(t.projectId);
    const assigned = t.projectId || t.todoId;
    const opts = data.todos.filter((x) => x.week === ymd(weekStart(Date.now())) && !x.done).map((x) => `<option value="t:${x.id}">${esc(x.title)}</option>`).join('')
      + data.projects.filter((x) => !x.archived).map((x) => `<option value="p:${x.id}">Project: ${esc(x.name)}</option>`).join('');
    slot.innerHTML = `<img class="dog" src="dog-run.webp" alt="" width="68" height="56"><div class="run-pill"><span class="dot" style="background:${p.color}"></span>
      ${assigned ? `<span style="font-weight:500;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(t.title || p.name)}</span>` : `<label class="small muted" style="display:flex;align-items:center;gap:6px">Assign to <select data-act="assign"><option value="" selected disabled>Pick a to-do or project…</option>${opts}</select></label>`}
      <span class="clock" id="clock">${fmtClock(Date.now() - t.start)}</span><button class="btn dark pill" data-act="stop">Stop</button></div>`;
  }
  document.title = t ? fmtClock(Date.now() - t.start) + ' · Planner' : 'Planner';
}
setInterval(() => {
  if (!data.timer) return;
  const c = $('#clock'); const txt = fmtClock(Date.now() - data.timer.start);
  if (c) c.textContent = txt; document.title = txt + ' · Planner';
}, 1000);
setInterval(() => { if (route() === 'week' && !$('#modalRoot').innerHTML && !document.activeElement.matches('input,textarea,select')) renderWeek(); }, 60000);

// ---------- routing ----------
const route = () => (location.hash || '#week').slice(1).split('/')[0] || 'week';
function render() {
  renderTop();
  const r = route();
  if (r === 'projects') renderProjects(); else if (r === 'plan') renderPlan(); else if (r === 'reports') renderReports(); else if (r === 'settings') renderSettings(); else renderWeek();
}
window.addEventListener('hashchange', render);

// ---------- WEEK ----------
function carryOver() {
  const cur = ymd(weekStart(Date.now())); let changed = false;
  for (const t of data.todos) if (t.week && t.week < cur && !t.done) { t.week = cur; changed = true; }
  if (changed) save();
}
const showType = (pid) => ui.filter === 'all' || proj(pid).type === ui.filter;
// ---- links between project tasks/subtasks and to-dos ----
let ptDrag = null; // {taskId, subId} while dragging a project task
const subOf = (t, sid) => (t && sid ? (t.subs || []).find((x) => x.id === sid) : null);
function linkedTodos(taskId, subId) { return data.todos.filter((x) => x.fromTask && x.taskId === taskId && (x.subId || null) === (subId || null)); }
function todoFromTask(taskId, subId, week) {
  const t = task(taskId); if (!t) return null; const sb = subOf(t, subId);
  let td = linkedTodos(taskId, subId).find((x) => !x.done);
  if (td) { td.week = week; return td; }
  td = { id: uid(), title: sb ? sb.title : t.title, parent: sb ? t.title : '', projectId: t.projectId, taskId, subId: subId || null, fromTask: true, estMin: sb ? null : t.estMin || null, week, done: false, order: 9999, createdAt: Date.now() };
  data.todos.push(td); return td;
}
function setItemDone(taskId, subId, done) {
  const t = task(taskId); if (!t) return;
  const sb = subOf(t, subId);
  if (sb) sb.done = done; else if (!subId) { t.done = done; t.doneAt = done ? Date.now() : null; }
  for (const x of linkedTodos(taskId, subId)) { if (x.done !== done) { x.done = done; x.doneAt = done ? Date.now() : null; } }
}
function todoActual(id) { return data.entries.filter((e) => e.todoId === id).reduce((s, e) => s + (e.end - e.start), 0); }

function projectTasksPanel() {
  const wkey = ymd(ui.weekOf);
  const projs = data.projects.filter((p) => !p.archived && showType(p.id) && (!ui.taskProj || p.id === ui.taskProj));
  const onWeek = (tid, sid) => linkedTodos(tid, sid).some((x) => x.week === wkey && !x.done);
  const row = (p, t, sb) => {
    const on = onWeek(t.id, sb ? sb.id : null);
    return `<div class="item ptask ${sb ? 'psub' : ''}" draggable="true" data-ptask="${t.id}" data-psub="${sb ? sb.id : ''}" title="Drag to This week or onto the calendar">
      <svg class="grip" width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="1.4"/><circle cx="9" cy="3" r="1.4"/><circle cx="3" cy="8" r="1.4"/><circle cx="9" cy="8" r="1.4"/><circle cx="3" cy="13" r="1.4"/><circle cx="9" cy="13" r="1.4"/></svg>
      <input type="checkbox" data-act="ptDone" data-id="${t.id}" data-sid="${sb ? sb.id : ''}" aria-label="Done">
      <span class="pdot" style="background:${p.color}"></span>
      <span class="title">${esc(sb ? sb.title : t.title)}${!sb && t.due ? `<div class="small muted">Due ${fmtDate(parseYmd(t.due))}</div>` : ''}</span>
      ${on ? '<span class="small muted" style="flex:0 0 auto">on list</span>' : `<button class="mini" data-act="ptToWeek" data-id="${t.id}" data-sid="${sb ? sb.id : ''}" title="Add to this week" aria-label="Add to this week"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>`}
    </div>`;
  };
  const body = projs.map((p) => {
    const ts = data.tasks.filter((t) => t.projectId === p.id && !t.done);
    if (!ts.length) return '';
    return `<div class="grouplabel" style="display:flex;align-items:center;gap:6px"><span class="pdot" style="background:${p.color}"></span>${esc(p.name)}</div>` +
      ts.map((t) => row(p, t) + (t.subs || []).filter((x) => !x.done).map((x) => row(p, t, x)).join('')).join('');
  }).join('');
  return `<select data-act="taskProj" aria-label="Filter by project" style="width:100%;margin-bottom:6px"><option value="">All projects</option>${projectOptions(ui.taskProj, { includeNone: false }).replace(/ selected/g, '').replace(`value="${ui.taskProj}"`, `value="${ui.taskProj}" selected`)}</select>
    <p class="small muted" style="margin:0 0 6px">Drag a task or subtask to This week or onto the calendar, or click the arrow.</p>
    <div>${body || '<p class="small muted">No open tasks. Add tasks on the Projects page.</p>'}</div>`;
}
function renderWeek() {
  carryOver();
  const ws = ui.weekOf, wkey = ymd(ws), now = Date.now();
  const days = [...Array(7)].map((_, i) => addDays(ws, i));
  const later = data.todos.filter((t) => !t.week && !t.done && showType(t.projectId)).sort((a, b) => (a.order || 0) - (b.order || 0));
  const wk = data.todos.filter((t) => t.week === wkey && showType(t.projectId));
  const open = wk.filter((t) => !t.done).sort((a, b) => (a.order || 0) - (b.order || 0));
  const done = wk.filter((t) => t.done).sort((a, b) => (a.doneAt || 0) - (b.doneAt || 0));
  const allWk = data.todos.filter((t) => t.week === wkey);

  const todoRow = (t, isLater) => {
    const p = proj(t.projectId), act = todoActual(t.id);
    const est = t.estMin ? (act ? fmtH(act) + ' / ' : '') + minLabel(t.estMin) : act ? fmtH(act) : '';
    return `<div class="item ${t.done ? 'done' : ''}" draggable="true" data-todo="${t.id}">
      <svg class="grip" width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="1.4"/><circle cx="9" cy="3" r="1.4"/><circle cx="3" cy="8" r="1.4"/><circle cx="9" cy="8" r="1.4"/><circle cx="3" cy="13" r="1.4"/><circle cx="9" cy="13" r="1.4"/></svg>
      ${isLater ? '' : `<input type="checkbox" ${t.done ? 'checked' : ''} data-act="toggleTodo" data-id="${t.id}" aria-label="Done">`}
      <span class="pdot" style="background:${p.color}" title="${esc(p.name)}"></span>
      <span class="title" data-act="editTodo" data-id="${t.id}">${esc(t.title)}${isLater && t.when ? `<div class="small muted">${esc(t.when)}</div>` : ''}${t.fromTask && t.parent ? `<div class="small muted">↳ ${esc(t.parent)}</div>` : ''}</span>
      <span class="small muted" style="flex:0 0 auto">${est}</span>
      ${isLater ? `<button class="mini" data-act="toWeek" data-id="${t.id}" title="Move to this week" aria-label="Move to this week"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>`
        : t.done ? '' : `<button class="mini to-later" data-act="toLater" data-id="${t.id}" title="Send back to Later" aria-label="Send back to Later"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg></button><button class="mini" data-act="playTodo" data-id="${t.id}" title="Start timer" aria-label="Start timer"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5l12 7-12 7z"/></svg></button>`}
    </div>`;
  };
  const addRow = (where) => `<form class="addrow" data-act="addTodo" data-where="${where}"><input type="text" name="title" placeholder="${where === 'later' ? 'Add to Later…' : 'Add a to-do…'}" aria-label="New to-do"><select name="project" aria-label="Project" style="max-width:110px">${projectOptions(null)}</select><button class="btn" aria-label="Add">+</button></form>`;

  // totals per day
  const blocksFor = (d0) => {
    const d1 = d0 + DAY, out = [];
    for (const e of data.entries) {
      if (e.end <= d0 || e.start >= d1 || !showType(e.projectId)) continue;
      const s = Math.max(e.start, d0), en = Math.min(e.end, d1), p = proj(e.projectId);
      out.push({ kind: e.plan ? 'plan' : 'tracked', id: e.id, s, en, p, title: e.title || (e.todoId && todo(e.todoId)?.title) || p.name });
    }
    if (data.timer && showType(data.timer.projectId)) {
      const t = data.timer, s = Math.max(t.start, d0), en = Math.min(now, d1);
      if (en > s) out.push({ kind: 'tracked live', id: '', s, en: Math.max(en, s + 15 * MIN), p: proj(t.projectId), title: t.title || 'Timer running' });
    }
    for (const g of gcalEventsFor(d0, d1)) out.push(g);
    // side-by-side lanes for overlapping blocks
    out.sort((a, b) => a.s - b.s || b.en - a.en);
    let cluster = [], cEnd = 0;
    const flush = () => { const lanes = []; for (const b of cluster) { let i = lanes.findIndex((e) => e <= b.s); if (i < 0) { i = lanes.length; lanes.push(0); } lanes[i] = b.en; b.lane = i; } for (const b of cluster) b.lanes = lanes.length; cluster = []; };
    for (const b of out) { if (cluster.length && b.s >= cEnd) flush(); cluster.push(b); cEnd = Math.max(cEnd, b.en); }
    flush();
    return out;
  };
  const dayTotals = (d0) => {
    let w = 0, pe = 0; const d1 = d0 + DAY;
    for (const e of data.entries) { if (e.plan) continue; const o = overlap(e.start, e.end, d0, d1); if (!o) continue; const ty = proj(e.projectId).type; if (ty === 'work') w += o; else if (ty === 'personal') pe += o; }
    if (data.timer) { const o = overlap(data.timer.start, now, d0, d1); const ty = proj(data.timer.projectId).type; if (ty === 'work') w += o; else if (ty === 'personal') pe += o; }
    return { w, pe };
  };
  const blockHtml = (b) => {
    const top = ((b.s - startOfDay(b.s)) / HOUR) * PX_PER_HOUR + 1, h = Math.max(14, ((b.en - b.s) / HOUR) * PX_PER_HOUR - 3);
    const c = b.p ? b.p.color : '#999';
    let style = `top:${top}px;height:${h}px;`;
    if (b.lanes > 1) style += `left:calc(${(b.lane / b.lanes) * 100}% + 2px);right:auto;width:calc(${100 / b.lanes}% - 4px);`;
    if (b.kind.startsWith('tracked')) style += `background:${c};color:${ink(c)};`;
    else if (b.kind === 'plan') style += `background:${c}29;border-color:${c};`;
    else if (b.kind === 'gcal') style += `border-left:3px solid ${b.color};`;
    return `<div class="blk ${b.kind}" style="${style}" ${b.id ? `data-entry="${b.id}"` : ''} ${b.gid ? `data-gcal="${esc(b.gid)}"` : ''} title="${esc(b.title)} · ${fmtTime(b.s)}–${fmtTime(b.en)}">${b.id ? '<div class="rz rz-t"></div>' : ''}<div class="t">${esc(b.title)}</div>${h > 26 ? `<div class="s">${fmtTime(b.s)}–${fmtTime(b.en)}</div>` : ''}${b.id ? '<div class="rz rz-b"></div>' : ''}</div>`;
  };
  const isThisWeek = wkey === ymd(weekStart(now));
  const v = $('#view');
  const scrollPrev = $('#scroller')?.scrollTop;
  v.innerHTML = `<div class="wrap">
    ${ui.laterOpen ? `<section class="panel later" aria-label="Later">
      <div class="panel-head"><h2>${ui.laterTab === 'tasks' ? 'Project tasks' : 'Later'}</h2><button class="mini" data-act="toggleLater" aria-label="Collapse Later list"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button></div>
      <div class="seg" style="margin-bottom:8px">${[['todos', 'To-dos'], ['tasks', 'Tasks']].map(([k, l]) => `<button style="flex:1 1 0" data-act="laterTab" data-v="${k}" class="${ui.laterTab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${ui.laterTab === 'tasks' ? projectTasksPanel() : `<div data-list="later">${later.map((t) => todoRow(t, true)).join('') || '<p class="small muted">Nothing here yet. Park future to-dos here.</p>'}</div>${addRow('later')}`}</section>`
      : `<button class="later-closed" data-act="toggleLater" aria-label="Open Later list">Later (${data.todos.filter((t) => !t.week && !t.done).length})</button>`}
    <section class="panel weeklist" aria-label="This week's to-dos">
      <div class="panel-head"><h2>${isThisWeek ? 'This week' : 'Week of ' + fmtDate(ws)}</h2><span class="small muted">${allWk.filter((t) => t.done).length} of ${allWk.length} done</span></div>
      <p class="small muted" style="margin:0 0 8px">Drag to reorder, or drag onto the calendar to plan it.</p>
      <div data-list="week">${open.map((t) => todoRow(t)).join('')}${done.map((t) => todoRow(t)).join('')}${!open.length && !done.length ? '<p class="small muted">No to-dos yet.</p>' : ''}</div>${addRow('week')}</section>
    <section class="panel cal" aria-label="Week calendar">
      <div class="cal-head">
        <button class="btn" data-act="prevWeek" aria-label="Previous week">‹</button>
        <h2 style="font-size:16px">${fmtDate(ws)} – ${fmtDate(addDays(ws, 6), { month: 'short', day: 'numeric', year: 'numeric' })}</h2>
        <button class="btn" data-act="nextWeek" aria-label="Next week">›</button>
        ${isThisWeek ? '' : '<button class="btn" data-act="thisWeek">Today</button>'}
        <div class="spacer"></div>
        ${gcalHeaderNote()}
        <div class="legend"><span><i class="sw" style="background:#F034FD29;border:1.5px dashed #F034FD"></i>Planned</span><span><i class="sw" style="background:#F034FD"></i>Tracked</span><span><i class="sw" style="background:var(--gcalBg);border:1px solid var(--gcalLine)"></i>Google Calendar</span></div>
      </div>
      <div class="scrollx"><div style="min-width:760px">
        <div class="grid7"><div></div>${days.map((d) => { const tt = dayTotals(d); const today = ymd(d) === ymd(now); return `<div class="dayhead ${today ? 'today' : ''}"><div style="font-weight:600">${fmtDate(d, { weekday: 'short' })} ${new Date(d).getDate()}</div><div class="tot">Work ${fmtH(tt.w)}</div><div class="tot">Personal ${fmtH(tt.pe)}</div>${gcalAllDay(d).map((g) => `<div class="allday" data-gcal="${esc(g.gid)}" style="border-left-color:${g.color}" title="${esc(g.title)}">${esc(g.title)}</div>`).join('')}</div>`; }).join('')}</div>
        <div class="scroller" id="scroller"><div class="grid7">
          <div class="hours">${[...Array(24)].map((_, h) => `<div>${h ? fmtTime(new Date(2000, 0, 1, h).getTime()).toUpperCase() : ''}</div>`).join('')}</div>
          ${days.map((d) => { const today = ymd(d) === ymd(now); return `<div class="daycol ${today ? 'today' : ''}" data-day="${d}">${blocksFor(d).map(blockHtml).join('')}${today ? `<div class="nowline" style="top:${((now - d) / HOUR) * PX_PER_HOUR}px"></div>` : ''}</div>`; }).join('')}
        </div></div>
        <div class="grid7 notes-row" style="border-top:1px solid var(--line);padding-top:8px"><div class="small muted" style="padding-top:6px">Notes</div>${days.map((d) => `<div style="padding:0 3px"><textarea data-act="dayNote" data-day="${ymd(d)}" placeholder="Notes…" aria-label="Notes for ${fmtDate(d, { weekday: 'long' })}">${esc(data.dayNotes[ymd(d)] || '')}</textarea></div>`).join('')}</div>
      </div></div>
      <p class="small muted" style="margin:8px 0 0">Click and drag on the calendar to log or plan time (15-minute steps). Click a block to edit it.</p>
    </section></div>`;
  const sc = $('#scroller');
  sc.scrollTop = scrollPrev != null ? scrollPrev : (data.settings.scrollHour || 6) * PX_PER_HOUR - 10;
  wireCalendar(); wireDrag();
  gcalEnsure(ui.weekOf);
}

// calendar drag-to-create
function wireCalendar() {
  // drag a block to move it (also to another day); drag its top or bottom edge to resize
  $$('.blk[data-entry]').forEach((el) => el.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const en = data.entries.find((x) => x.id === el.dataset.entry); if (!en) return;
    e.preventDefault(); e.stopPropagation();
    const mode = e.target.closest('.rz-t') ? 't' : e.target.closest('.rz-b') ? 'b' : 'm';
    const x0 = e.clientX, y0 = e.clientY, s0 = en.start, e0 = en.end, q = 15 * MIN;
    const d00 = +el.closest('.daycol').dataset.day;
    let moved = false, ns = s0, ne = e0;
    const mv = (ev) => {
      const dy = ev.clientY - y0;
      if (!moved && Math.abs(dy) < 4 && Math.abs(ev.clientX - x0) < 4) return;
      if (!moved) { moved = true; el.classList.add('dragging'); document.body.classList.add('noselect'); if (mode === 'm') { el.style.left = ''; el.style.right = ''; el.style.width = ''; } }
      const dm = Math.round(((dy / PX_PER_HOUR) * 60) / 15) * 15 * MIN;
      let col = el.closest('.daycol');
      if (mode === 'm') {
        const under = document.elementsFromPoint(ev.clientX, ev.clientY).find((n) => n.classList && n.classList.contains('daycol'));
        if (under && under !== col) { under.appendChild(el); col = under; }
        const dd = +col.dataset.day - d00;
        ns = s0 + dm + dd; ne = e0 + dm + dd;
      } else if (mode === 't') ns = Math.min(s0 + dm, e0 - q);
      else ne = Math.max(e0 + dm, s0 + q);
      const cd = +col.dataset.day;
      el.style.top = ((ns - cd) / HOUR) * PX_PER_HOUR + 1 + 'px';
      el.style.height = Math.max(14, ((ne - ns) / HOUR) * PX_PER_HOUR - 3) + 'px';
      const st = el.querySelector('.s'); if (st) st.textContent = fmtTime(ns) + '–' + fmtTime(ne);
      el.title = fmtTime(ns) + '–' + fmtTime(ne);
    };
    const up = () => {
      document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up);
      document.body.classList.remove('noselect');
      if (!moved) return;
      const kill = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
      document.addEventListener('click', kill, { capture: true, once: true });
      setTimeout(() => document.removeEventListener('click', kill, true), 60);
      if (ns !== s0 || ne !== e0) { en.start = ns; en.end = ne; save(); toast((mode === 'm' ? 'Moved to ' : 'Now ') + fmtTime(ns) + '–' + fmtTime(ne)); }
      renderWeek();
    };
    document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
  }));
  $$('.daycol').forEach((col) => {
    col.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.target !== col) return;
      const d0 = +col.dataset.day, rect = col.getBoundingClientRect();
      const snap = (y) => Math.max(0, Math.min(24 * 60, Math.round((((y - rect.top) / PX_PER_HOUR) * 60) / 15) * 15));
      const a = snap(e.clientY); let b = a + 15;
      const g = document.createElement('div'); g.className = 'ghost'; col.appendChild(g);
      const draw = () => { const s = Math.min(a, b), en = Math.max(a, b); g.style.top = (s / 60) * PX_PER_HOUR + 'px'; g.style.height = ((en - s) / 60) * PX_PER_HOUR + 'px'; g.textContent = fmtTime(d0 + s * MIN) + '–' + fmtTime(d0 + en * MIN); };
      draw();
      const mv = (ev) => { b = snap(ev.clientY); if (b === a) b = a + 15; draw(); };
      const up = () => {
        document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); g.remove();
        let s = Math.min(a, b), en = Math.max(a, b); if (en - s < 15) en = s + 30;
        entryModal(null, { start: d0 + s * MIN, end: d0 + en * MIN });
      };
      document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
    });
    col.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/todo') || ptDrag) { e.preventDefault(); col.classList.add('dropzone'); } });
    col.addEventListener('dragleave', () => col.classList.remove('dropzone'));
    col.addEventListener('drop', (e) => {
      col.classList.remove('dropzone');
      const d0 = +col.dataset.day, rect = col.getBoundingClientRect();
      let t;
      if (ptDrag) { t = todoFromTask(ptDrag.taskId, ptDrag.subId, ymd(weekStart(d0))); ptDrag = null; }
      else t = todo(e.dataTransfer.getData('text/todo'));
      if (!t) return;
      e.preventDefault();
      const m = Math.round((((e.clientY - rect.top) / PX_PER_HOUR) * 60) / 15) * 15;
      const len = Math.min(t.estMin || 60, 4 * 60);
      data.entries.push({ id: uid(), plan: true, start: d0 + m * MIN, end: d0 + (m + len) * MIN, projectId: t.projectId || null, todoId: t.id, taskId: t.taskId || null, title: t.title, phase: '', notes: '' });
      if (!t.week) t.week = ymd(weekStart(d0));
      save(); renderWeek(); toast('Planned “' + t.title + '”');
    });
  });
}
// drag reorder of to-dos
function wireDrag() {
  let dragId = null;
  $$('.item[data-todo]').forEach((el) => {
    el.addEventListener('dragstart', (e) => { dragId = el.dataset.todo; e.dataTransfer.setData('text/todo', dragId); e.dataTransfer.effectAllowed = 'copyMove'; el.classList.add('dragging'); });
    el.addEventListener('dragend', () => { el.classList.remove('dragging'); $$('.drop-above').forEach((x) => x.classList.remove('drop-above')); });
    el.addEventListener('dragover', (e) => { if (ptDrag && el.closest('[data-list=week]')) { e.preventDefault(); return; } if (!dragId || dragId === el.dataset.todo) return; e.preventDefault(); $$('.drop-above').forEach((x) => x.classList.remove('drop-above')); el.classList.add('drop-above'); });
    el.addEventListener('drop', (e) => {
      e.preventDefault(); e.stopPropagation();
      let moving;
      if (ptDrag) { if (!el.closest('[data-list=week]')) return; moving = todoFromTask(ptDrag.taskId, ptDrag.subId, ymd(ui.weekOf)); ptDrag = null; }
      else { if (!dragId || dragId === el.dataset.todo) return; moving = todo(dragId); }
      const target = todo(el.dataset.todo); if (!moving || !target) return;
      moving.week = target.week || null;
      const list = data.todos.filter((t) => (t.week || null) === (target.week || null) && t.id !== moving.id && !t.done).sort((a, b) => (a.order || 0) - (b.order || 0));
      list.splice(list.indexOf(target), 0, moving); list.forEach((t, i) => (t.order = i));
      save(); renderWeek();
    });
  });
  $$('.item[data-ptask]').forEach((el) => {
    el.addEventListener('dragstart', (e) => { ptDrag = { taskId: el.dataset.ptask, subId: el.dataset.psub || null }; e.dataTransfer.setData('text/ptask', '1'); e.dataTransfer.effectAllowed = 'copy'; el.classList.add('dragging'); });
    el.addEventListener('dragend', () => { el.classList.remove('dragging'); setTimeout(() => { ptDrag = null; }, 0); });
  });
  $$('[data-list]').forEach((list) => {
    list.addEventListener('dragover', (e) => { if (dragId || (ptDrag && list.dataset.list === 'week')) e.preventDefault(); });
    list.addEventListener('drop', (e) => {
      if (ptDrag && list.dataset.list === 'week') { e.preventDefault(); todoFromTask(ptDrag.taskId, ptDrag.subId, ymd(ui.weekOf)); ptDrag = null; save(); renderWeek(); return; }
      if (!dragId) return; e.preventDefault(); const t = todo(dragId); if (!t) return;
      t.week = list.dataset.list === 'later' ? null : ymd(ui.weekOf); t.order = 9999; save(); renderWeek();
    });
  });
}

// ---------- Google Calendar (view only) ----------
// Tokens stay on this computer only (never synced). Settings (client ID, chosen calendars) sync with your data.
const GSCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
const gcalCfg = () => (data.settings.gcal = data.settings.gcal || { clientId: '', accounts: [], cals: [] });
const gtoks = () => { try { return JSON.parse(localStorage.getItem('planner.gcal.tokens')) || {}; } catch (e) { return {}; } };
const setTok = (acct, tok, exp) => { const t = gtoks(); if (tok) t[acct] = { tok, exp }; else delete t[acct]; localStorage.setItem('planner.gcal.tokens', JSON.stringify(t)); };
const tokFor = (acct) => { const t = gtoks()[acct]; return t && t.exp > Date.now() + 60000 ? t.tok : null; };
let gcache = (() => { try { return JSON.parse(localStorage.getItem('planner.gcal.cache')) || {}; } catch (e) { return {}; } })();
const gInflight = {};
function gcalOnCals() { const c = gcalCfg(); return c.cals.filter((x) => x.on && c.accounts.includes(x.acct)); }
function gcalWeekEvents(ws) { const c = gcache[ymd(ws)]; return c ? c.events : []; }
function gcalEventsFor(d0, d1) {
  return gcalWeekEvents(weekStart(d0)).filter((g) => !g.allDay && g.end > d0 && g.start < d1)
    .map((g) => ({ kind: 'gcal', gid: g.key, s: Math.max(g.start, d0), en: Math.min(g.end, d1), color: g.color, title: g.title }));
}
function gcalAllDay(d0) { return gcalWeekEvents(weekStart(d0)).filter((g) => g.allDay && g.end > d0 && g.start < d0 + DAY).map((g) => ({ gid: g.key, title: g.title, color: g.color })); }
function gcalHeaderNote() {
  const c = gcalCfg(); if (!c.clientId || !c.accounts.length) return '';
  const need = c.accounts.filter((a) => !tokFor(a) && gcalOnCals().some((x) => x.acct === a));
  return need.map((a) => `<button class="btn" data-act="gRefresh" data-acct="${esc(a)}" title="Google asks you to confirm about once an hour">↻ Refresh ${esc(a.split('@')[1] || a)} calendar</button>`).join('');
}
function gisReady() { return window.google && google.accounts && google.accounts.oauth2; }
function gAuth(acct, cb) {
  const c = gcalCfg();
  if (!c.clientId) { toast('Paste your Google Client ID in Settings first'); return; }
  if (!gisReady()) { toast('Google sign-in is still loading. Try again in a moment.'); return; }
  const client = google.accounts.oauth2.initTokenClient({
    client_id: c.clientId, scope: GSCOPE,
    callback: async (r) => {
      if (r.error) { toast('Google: ' + (r.error_description || r.error)); return; }
      try {
        const list = await gget(r.access_token, 'users/me/calendarList?maxResults=250');
        const prim = list.items.find((x) => x.primary); const email = prim ? prim.id : (acct || 'Google account');
        setTok(email, r.access_token, Date.now() + (r.expires_in || 3600) * 1000);
        if (!c.accounts.includes(email)) c.accounts.push(email);
        for (const it of list.items) {
          const ex = c.cals.find((x) => x.acct === email && x.id === it.id);
          if (ex) { ex.name = it.summaryOverride || it.summary; ex.color = it.backgroundColor || ex.color; }
          else c.cals.push({ acct: email, id: it.id, name: it.summaryOverride || it.summary, color: it.backgroundColor || '#9CA3AF', on: !!it.primary });
        }
        save(); gcache = {}; localStorage.removeItem('planner.gcal.cache');
        cb && cb(email); render();
      } catch (e) { toast('Google Calendar: ' + e.message); }
    },
    error_callback: (e) => { if (e && e.type !== 'popup_closed') toast('Google sign-in: ' + (e.message || e.type)); }
  });
  client.requestAccessToken(acct ? { prompt: '', login_hint: acct } : { prompt: 'select_account consent' });
}
async function gget(tok, path) {
  const r = await fetch('https://www.googleapis.com/calendar/v3/' + path, { headers: { Authorization: 'Bearer ' + tok } });
  if (r.status === 401) { const e = new Error('expired'); e.expired = true; throw e; }
  if (!r.ok) { let m = r.status + ''; try { m = (await r.json()).error.message; } catch (x) { /* */ } throw new Error(m); }
  return r.json();
}
async function gcalEnsure(ws, force) {
  const key = ymd(ws), cached = gcache[key], cals = gcalOnCals();
  if (!cals.length || gInflight[key]) return;
  if (!force && cached && Date.now() - cached.at < 5 * 60000) return;
  const usable = cals.filter((x) => tokFor(x.acct)); if (!usable.length) return;
  gInflight[key] = true;
  try {
    const tMin = new Date(ws).toISOString(), tMax = new Date(addDays(ws, 7)).toISOString();
    const events = (cached ? cached.events.filter((g) => !usable.some((c) => c.acct + '|' + c.id === g.cal)) : []);
    for (const c of usable) {
      try {
        const res = await gget(tokFor(c.acct), `calendars/${encodeURIComponent(c.id)}/events?singleEvents=true&orderBy=startTime&maxResults=500&timeMin=${encodeURIComponent(tMin)}&timeMax=${encodeURIComponent(tMax)}`);
        for (const it of res.items || []) {
          if (it.status === 'cancelled') continue;
          const me = (it.attendees || []).find((a) => a.self); if (me && me.responseStatus === 'declined') continue;
          const allDay = !!(it.start && it.start.date);
          const start = allDay ? parseYmd(it.start.date) : Date.parse(it.start.dateTime);
          const end = allDay ? parseYmd(it.end.date) : Date.parse(it.end.dateTime);
          events.push({ key: c.acct + '|' + c.id + '|' + it.id, cal: c.acct + '|' + c.id, calName: c.name, title: it.summary || '(busy)', start, end, allDay, color: c.color, location: it.location || '', link: it.htmlLink || '' });
        }
      } catch (e) { if (e.expired) setTok(c.acct, null); else console.warn('Calendar', c.name, e.message); }
    }
    gcache[key] = { at: Date.now(), events };
    const keep = Object.keys(gcache).sort().slice(-12); gcache = Object.fromEntries(keep.map((k) => [k, gcache[k]]));
    localStorage.setItem('planner.gcal.cache', JSON.stringify(gcache));
  } finally { gInflight[key] = false; }
  if (route() === 'week' && ymd(ui.weekOf) === key && !$('#modalRoot').innerHTML && !(document.activeElement && document.activeElement.matches('input,textarea,select'))) renderWeek();
}
function gcalEventModal(gid) {
  let g = null; for (const k in gcache) { g = gcache[k].events.find((x) => x.key === gid); if (g) break; }
  if (!g) return;
  const when = g.allDay ? fmtDate(g.start, { weekday: 'long', month: 'short', day: 'numeric' }) + ' (all day)' : fmtDate(g.start, { weekday: 'long', month: 'short', day: 'numeric' }) + ', ' + fmtTime(g.start) + '–' + fmtTime(g.end);
  modal(`<h3 style="display:flex;align-items:center;gap:8px"><span class="pdot" style="background:${g.color}"></span>${esc(g.title)}</h3>
    <p style="margin:4px 0">${esc(when)}</p>${g.location ? `<p class="muted" style="margin:4px 0">${esc(g.location)}</p>` : ''}<p class="small muted" style="margin:4px 0">From Google Calendar: ${esc(g.calName)}. This view is read-only.</p>
    <div class="actions">${g.link ? `<a class="btn left" href="${esc(g.link)}" target="_blank" rel="noopener">Open in Google</a>` : ''}<button class="btn" data-m="cancel">Close</button>${g.allDay ? '' : '<button class="btn dark" data-m="log">Log this as tracked time</button>'}</div>`, (m) => {
    m.addEventListener('click', (ev) => { const a = ev.target.closest('[data-m]')?.dataset.m; if (a === 'cancel') closeModal(); if (a === 'log') { closeModal(); entryModal(null, { start: g.start, end: g.end, title: g.title, plan: false }); } });
  });
}

// entry (time block) editor
function entryModal(id, preset = {}) {
  const e = id ? data.entries.find((x) => x.id === id) : null;
  const isNew = !e;
  const v = e || { start: preset.start, end: preset.end, plan: preset.plan != null ? preset.plan : preset.start > Date.now(), projectId: null, title: preset.title || '', todoId: null, taskId: null, phase: '', notes: '' };
  const wkTodos = data.todos.filter((t) => t.week === ymd(weekStart(v.start)) || t.id === v.todoId);
  modal(`<h3>${isNew ? 'New time block' : 'Edit time block'}</h3>
    <form id="ef" class="form">
      <label style="grid-column:1/-1">Type<div class="seg" style="width:max-content"><button type="button" data-k="tracked" class="${!v.plan ? 'on' : ''}">Tracked (time I spent)</button><button type="button" data-k="plan" class="${v.plan ? 'on' : ''}">Planned</button></div></label>
      <label style="grid-column:1/-1">What<input type="text" name="title" value="${esc(v.title)}" placeholder="e.g. Draft findings"></label>
      <label>Project<select name="projectId">${projectOptions(v.projectId, { includeArchived: true })}</select></label>
      <label>To-do (optional)<select name="todoId"><option value="">None</option>${wkTodos.map((t) => `<option value="${t.id}" ${t.id === v.todoId ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}</select></label>
      <label>Task (optional)<select name="taskId">${taskOptions(v.projectId, v.taskId)}</select></label>
      <label>Date<input type="date" name="date" value="${ymd(v.start)}"></label>
      <label>Start<input type="time" name="s" step="900" value="${hhmm(v.start)}"></label>
      <label>End<input type="time" name="e" step="900" value="${hhmm(v.end)}"></label>
      <label style="grid-column:1/-1">Notes<textarea name="notes" rows="2">${esc(v.notes)}</textarea></label>
    </form>
    <div class="actions">${isNew ? '' : '<button class="btn danger left" data-m="del">Delete</button>'}${!isNew && v.plan ? '<button class="btn" data-m="convert">Mark as done (tracked)</button>' : ''}<button class="btn" data-m="cancel">Cancel</button><button class="btn dark" data-m="save">Save</button></div>`, (m) => {
    let plan = !!v.plan;
    $$('.seg button', m).forEach((b) => b.addEventListener('click', () => { plan = b.dataset.k === 'plan'; $$('.seg button', m).forEach((x) => x.classList.toggle('on', x === b)); }));
    const f = $('#ef', m);
    f.projectId.addEventListener('change', () => { f.taskId.innerHTML = taskOptions(f.projectId.value || null, null); });
    f.todoId.addEventListener('change', () => { const t = todo(f.todoId.value); if (t) { if (!f.title.value) f.title.value = t.title; if (t.projectId) { f.projectId.value = t.projectId; f.taskId.innerHTML = taskOptions(t.projectId, t.taskId); } } });
    const collect = () => {
      const d0 = parseYmd(f.date.value); const [sh, sm] = f.s.value.split(':').map(Number); const [eh, em] = f.e.value.split(':').map(Number);
      let start = d0 + (sh * 60 + sm) * MIN, end = d0 + (eh * 60 + em) * MIN; if (end <= start) end += DAY;
      return { start, end, plan, title: f.title.value.trim(), projectId: f.projectId.value || null, todoId: f.todoId.value || null, taskId: f.taskId.value || null, phase: v.phase || '', notes: f.notes.value };
    };
    m.addEventListener('click', (ev) => {
      const a = ev.target.closest('[data-m]')?.dataset.m; if (!a) return;
      if (a === 'cancel') return closeModal();
      if (a === 'del') { data.entries = data.entries.filter((x) => x.id !== id); save(); closeModal(); renderWeek(); return; }
      const vals = collect();
      if (a === 'convert') vals.plan = false;
      if (isNew) data.entries.push({ id: uid(), ...vals }); else Object.assign(e, vals);
      save(); closeModal(); render();
    });
  });
}

function todoModal(id) {
  const t = todo(id); if (!t) return;
  modal(`<h3>Edit to-do</h3><form id="tf" class="form">
    <label style="grid-column:1/-1">To-do<input type="text" name="title" value="${esc(t.title)}"></label>
    <label>Project<select name="projectId">${projectOptions(t.projectId)}</select></label>
    <label>Task (optional)<select name="taskId">${taskOptions(t.projectId, t.taskId)}</select></label>
    <label>Estimate (e.g. 1.5 or 30m)<input type="text" name="est" value="${t.estMin ? minLabel(t.estMin) : ''}"></label>
    <label>When<select name="where"><option value="week" ${t.week ? 'selected' : ''}>This week's list</option><option value="later" ${!t.week ? 'selected' : ''}>Later list</option></select></label>
    <label style="grid-column:1/-1">Note for Later list (e.g. "Due Mar 1")<input type="text" name="when" value="${esc(t.when || '')}"></label>
    </form><p class="small muted">Time tracked on this to-do: ${fmtH(todoActual(t.id))}</p>
    <div class="actions"><button class="btn danger left" data-m="del">Delete</button><button class="btn" data-m="cancel">Cancel</button><button class="btn dark" data-m="save">Save</button></div>`, (m) => {
    const f = $('#tf', m);
    f.projectId.addEventListener('change', () => { f.taskId.innerHTML = taskOptions(f.projectId.value || null, null); });
    m.addEventListener('click', (ev) => {
      const a = ev.target.closest('[data-m]')?.dataset.m; if (!a) return;
      if (a === 'cancel') return closeModal();
      if (a === 'del') { if (!confirm('Delete this to-do? Time already tracked stays.')) return; data.todos = data.todos.filter((x) => x.id !== id); save(); closeModal(); render(); return; }
      t.title = f.title.value.trim() || t.title; t.projectId = f.projectId.value || null; t.taskId = f.taskId.value || null;
      t.estMin = parseHours(f.est.value); t.when = f.when.value.trim();
      if (f.where.value === 'later') t.week = null; else if (!t.week) t.week = ymd(ui.weekOf);
      save(); closeModal(); render();
    });
  });
}

// ---------- PROJECTS ----------
function projHours(pid, a, b) { return data.entries.filter((e) => !e.plan && e.projectId === pid).reduce((s, e) => s + overlap(e.start, e.end, a, b), 0); }
function weeksIn(a, b) { return Math.max(1 / 7, (b - a) / (7 * DAY)); }
function renderProjects() {
  const now = Date.now();
  const ws = weekStart(now), ms = monthStart(now);
  const list = data.projects.filter((p) => !p.archived && (ui.projFilter === 'all' || p.type === ui.projFilter));
  const arch = data.projects.filter((p) => p.archived && (ui.projFilter === 'all' || p.type === ui.projFilter));
  if (!ui.selProject || !data.projects.find((p) => p.id === ui.selProject)) ui.selProject = (list[0] || arch[0] || {}).id || null;
  const pbtn = (p, isArch) => `<button class="pbtn ${isArch ? 'arch' : ''} ${p.id === ui.selProject ? 'sel' : ''}" style="--c:${p.color};${isArch ? '' : `background:${p.color};color:${ink(p.color)}`}" data-act="selProject" data-id="${p.id}"><span style="flex:1 1 0">${esc(p.name)}</span><span class="small" style="opacity:.9">${isArch ? (p.archivedAt ? fmtDate(p.archivedAt, { month: 'short', year: 'numeric' }) : '') : fmtH(projHours(p.id, ms, now + DAY))}</span></button>`;
  const group = (type, label) => { const ps = list.filter((p) => p.type === type); return ps.length ? `<div class="grouplabel">${label}</div>${ps.map((p) => pbtn(p)).join('')}` : ''; };
  const p = data.projects.find((x) => x.id === ui.selProject);
  let detail = `<div class="panel"><h2>No projects yet</h2><p class="muted">Click <b>+ New</b> to add your first project. Give work projects an FTE target and personal ones a rate if they're paid.</p></div>`;
  if (p) {
    const isWork = p.type === 'work';
    const wH = projHours(p.id, ws, now + DAY), mH = projHours(p.id, ms, now + DAY), tH = projHours(p.id, 0, now + DAY);
    const fpw = data.settings.fteHoursPerWeek || 40;
    const fteA = mH / HOUR / (fpw * weeksIn(ms, Math.min(now, addDays(monthStart(addDays(ms, 32)), 0))));
    const fteT = avgPlan(p, ms, monthStart(addDays(ms, 32)));
    const hasSched = !!(p.periods && p.periods.length);
    const bars = [...Array(8)].map((_, i) => { const a = addDays(ws, -7 * (7 - i)); return projHours(p.id, a, addDays(a, 7)); });
    const mx = Math.max(...bars, HOUR);
    const tasks = data.tasks.filter((t) => t.projectId === p.id).sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0));
    const taskAct = (tid) => data.entries.filter((e) => !e.plan && (e.taskId === tid || (e.todoId && todo(e.todoId)?.taskId === tid))).reduce((s, e) => s + (e.end - e.start), 0);
    const earned = p.paid ? (hrs(projHours(p.id, 0, now + DAY)) * (parseFloat(p.rate) || 0)) : 0;
    detail = `<div class="panel">
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px">
        <span style="width:16px;height:16px;border-radius:50%;background:${p.color}"></span>
        <input type="text" value="${esc(p.name)}" data-pf="name" aria-label="Project name" style="font-size:20px;font-weight:700;border-color:transparent;background:transparent;padding:4px 6px;min-width:0;flex:1 1 240px">
        <button class="btn" data-act="archive">${p.archived ? 'Restore' : 'Archive'}</button>
        <button class="btn" data-act="exportProject"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>Export CSV</button>
      </div>
      ${p.archived ? `<div class="box small" style="margin-top:10px">Archived${p.archivedAt ? ' ' + fmtDate(p.archivedAt, { month: 'short', day: 'numeric', year: 'numeric' }) : ''}. Hidden from the Week page and to-do menus, but everything is kept. Press Restore to make it active again.</div>` : ''}
      <div class="swatches" style="margin-top:14px"><span class="small muted" style="margin-right:4px">Color</span>${PALETTE.map((c) => `<button class="swatch ${c === p.color ? 'on' : ''}" style="background:${c}" data-act="color" data-c="${c}" aria-label="Use color ${c}"></button>`).join('')}</div>
      <div class="stats" style="margin-top:16px">
        <div class="stat"><div class="k">This week</div><div class="v">${fmtH(wH)}</div></div>
        <div class="stat"><div class="k">This month</div><div class="v">${fmtH(mH)}</div></div>
        <div class="stat"><div class="k">All time</div><div class="v">${fmtH(tH)}</div></div>
        ${isWork ? '' : `<div class="stat"><div class="k">Earned to date</div><div class="v">${p.paid ? '$' + earned.toLocaleString(undefined, { maximumFractionDigits: 0 }) : '—'}</div></div>`}
      </div>
      ${isWork && fteT ? `<div class="box" style="margin-top:16px"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px"><b>FTE this month: ${fteA.toFixed(2)} of ${fteT.toFixed(2)} target</b><span class="small muted">${p.fteStart ? fmtDate(parseYmd(p.fteStart), { month: 'short', day: 'numeric', year: 'numeric' }) : ''}${p.ongoing ? ' – ongoing' : p.fteEnd ? ' – ' + fmtDate(parseYmd(p.fteEnd), { month: 'short', day: 'numeric', year: 'numeric' }) : ''}</span></div>
        <div class="bar" style="margin-top:10px"><div style="width:${Math.min(100, (fteA / fteT) * 100)}%;background:${p.color}"></div></div>
        <div class="small muted" style="margin-top:6px">${fteA >= fteT ? 'Over' : 'Under'} target by ${(Math.abs(fteT - fteA) * fpw).toFixed(1)} hrs/week (1.0 FTE = ${fpw} hrs/week)</div></div>` : ''}
      <form class="form" style="margin-top:16px" data-pform>
        <label>Type<select data-pf="type"><option value="work" ${isWork ? 'selected' : ''}>Work</option><option value="personal" ${!isWork ? 'selected' : ''}>Personal</option></select></label>
        <label>${isWork ? 'Funder / client' : 'Client'}<input type="text" data-pf="client" value="${esc(p.client || '')}"></label>
        ${isWork ? `<label>Shared admin?<select data-pf="shared"><option value="" ${!p.shared ? 'selected' : ''}>No, its own project</option><option value="1" ${p.shared ? 'selected' : ''}>Yes, split across work projects</option></select></label>` : ''}
        ${isWork ? '' : `<label>Paid?<select data-pf="paid"><option value="" ${!p.paid ? 'selected' : ''}>Unpaid</option><option value="1" ${p.paid ? 'selected' : ''}>Paid</option></select></label>
          ${p.paid ? `<label>Hourly rate ($)<input type="number" step="1" min="0" data-pf="rate" value="${esc(p.rate || '')}"></label>` : ''}`}
        ${hasSched ? '' : `${isWork ? `<label>FTE target (e.g. 0.25)<input type="number" step="0.01" min="0" max="1" data-pf="fteTarget" value="${esc(p.fteTarget || '')}"></label>`
            : `<label>Planned hrs/week (optional)<input type="number" step="0.5" min="0" data-pf="hpw" value="${esc(p.hpw || '')}"></label>`}
          <label>${isWork ? 'Target starts' : 'Starts'}<input type="date" data-pf="fteStart" value="${esc(p.fteStart || '')}"></label>
          <label>End<select data-pf="ongoing"><option value="" ${!p.ongoing ? 'selected' : ''}>Has an end date</option><option value="1" ${p.ongoing ? 'selected' : ''}>Ongoing (no end date)</option></select></label>
          ${p.ongoing ? '' : `<label>${isWork ? 'Target ends' : 'Ends'}<input type="date" data-pf="fteEnd" value="${esc(p.fteEnd || '')}"></label>`}`}
      </form>
      <div class="sched">
        ${hasSched ? `<div style="font-weight:600;margin-bottom:6px">${isWork ? 'FTE schedule' : 'Hours schedule'}</div>
          <div class="sched-row sched-head small muted"><span>From</span><span>To (blank = ongoing)</span><span>${isWork ? 'FTE' : 'Hrs/week'}</span><span></span></div>
          ${p.periods.map((x) => `<div class="sched-row"><input type="date" data-per="start" data-id="${x.id}" value="${esc(x.start || '')}" aria-label="From"><input type="date" data-per="end" data-id="${x.id}" value="${esc(x.end || '')}" aria-label="To"><input type="number" step="${isWork ? '0.01' : '0.5'}" min="0" data-per="v" data-id="${x.id}" value="${esc(x.v || '')}" aria-label="${isWork ? 'FTE' : 'Hours per week'}"><button class="mini" data-act="delPeriod" data-id="${x.id}" aria-label="Remove period">×</button></div>`).join('')}
          <button class="btn" data-act="addPeriod" style="margin-top:6px">+ Add period</button>`
        : `<button class="btn" data-act="addPeriod">${isWork ? 'FTE changes over time? Add a schedule' : 'Hours change over time? Add a schedule'}</button>`}
      </div>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start">
      <div class="panel" style="flex:999 1 460px;min-width:0">
        <div class="panel-head"><h2>Tasks</h2><span class="small muted">Due · Est. / actual</span></div>
        ${tasks.map((t) => `<div class="task ${t.done ? 'task-done' : ''}">
          <div class="task-row">
            <input type="checkbox" ${t.done ? 'checked' : ''} data-tf="done" data-id="${t.id}" aria-label="Task done" style="width:18px;height:18px;accent-color:var(--ink)">
            <input type="text" value="${esc(t.title)}" data-tf="title" data-id="${t.id}" aria-label="Task name" style="${t.done ? 'text-decoration:line-through;color:var(--muted)' : ''}">
            <input type="date" class="hide-sm" value="${esc(t.due || '')}" data-tf="due" data-id="${t.id}" aria-label="Due date">
            <span class="small hide-sm" style="text-align:right;font-variant-numeric:tabular-nums"><input type="text" value="${t.estMin ? minLabel(t.estMin) : ''}" placeholder="est." data-tf="est" data-id="${t.id}" aria-label="Estimate" style="width:52px;padding:4px 5px"> / ${fmtH(taskAct(t.id))}</span>
            <span style="display:flex;align-items:center;gap:2px;justify-content:flex-end">${t.done ? '' : linkedTodos(t.id, null).some((x) => x.week === ymd(weekStart(Date.now())) && !x.done) ? '<span class="small muted" title="On this week\'s list">✓ This week</span>' : `<button class="mini" type="button" data-act="ptToWeek" data-id="${t.id}" data-sid="" title="Add to this week's to-dos" aria-label="Add to this week" style="width:24px;height:24px"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>`}<button class="mini" data-act="delTask" data-id="${t.id}" aria-label="Delete task">×</button></span>
          </div>
          <div class="subs">${(t.subs || []).slice().sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0)).map((s) => `<label class="sub ${s.done ? 'done' : ''}"><input type="checkbox" ${s.done ? 'checked' : ''} data-act="toggleSub" data-id="${t.id}" data-sid="${s.id}"><span>${esc(s.title)}</span>${s.done ? '' : linkedTodos(t.id, s.id).some((x) => x.week === ymd(weekStart(Date.now())) && !x.done) ? '<span class="small muted" title="On this week\'s list">✓ This week</span>' : `<button class="mini" type="button" data-act="ptToWeek" data-id="${t.id}" data-sid="${s.id}" title="Add to this week's to-dos" aria-label="Add to this week" style="width:24px;height:24px"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>`}<button class="mini" type="button" data-act="delSub" data-id="${t.id}" data-sid="${s.id}" aria-label="Delete subtask" style="width:22px;height:22px">×</button></label>`).join('')}
            <form data-act="addSub" data-id="${t.id}" style="display:flex;gap:6px;align-items:center"><input type="text" name="s" placeholder="Add a subtask, then press Enter" aria-label="New subtask" style="padding:4px 7px;font-size:13px;flex:1 1 0;max-width:320px"><button class="btn" style="padding:3px 10px;font-size:13px">+ Subtask</button></form></div>
        </div>`).join('') || '<p class="small muted">No tasks yet.</p>'}
        <form class="addrow" data-act="addTask"><input type="text" name="t" placeholder="Add a task…" aria-label="New task"><button class="btn">Add task</button></form>
      </div>
      <div style="flex:1 1 280px;display:flex;flex-direction:column;gap:16px">
        <div class="panel"><h2 style="margin-bottom:12px">Hours per week</h2>
          <div class="chart">${bars.map((b) => `<div><span>${b ? (Math.round((b / HOUR) * 10) / 10) : 0}</span><div class="b" style="height:${Math.max(2, (b / mx) * 96)}px;background:${p.color}"></div></div>`).join('')}</div>
          <div class="small muted" style="display:flex;justify-content:space-between;margin-top:6px"><span>${fmtDate(addDays(ws, -49))}</span><span>This week</span></div></div>
        <div class="panel"><h2 style="margin-bottom:4px">Key dates</h2><p class="small muted" style="margin:0 0 8px">Deadlines and milestones. These show on the Plan page with task due dates.</p>
          ${(p.dates || []).slice().sort((a, b) => (a.date > b.date ? 1 : -1)).map((d) => `<div style="display:flex;align-items:center;gap:8px;padding:4px 0;border-bottom:1px solid var(--line2)"><span class="small" style="flex:0 0 86px;font-variant-numeric:tabular-nums">${d.date ? fmtDate(parseYmd(d.date), { month: 'short', day: 'numeric', year: 'numeric' }) : ''}</span><span style="flex:1 1 0;min-width:0">${esc(d.label)}</span><button class="mini" data-act="delDate" data-id="${d.id}" aria-label="Delete date" style="width:24px;height:24px">×</button></div>`).join('')}
          <form data-act="addDate" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px"><input type="text" name="label" placeholder="e.g. Final report due" aria-label="What" style="flex:1 1 140px;min-width:0"><input type="date" name="date" aria-label="Date" required><button class="btn">Add</button></form></div>
        <div class="panel"><h2 style="margin-bottom:8px">Notes</h2><textarea data-pf="notes" rows="6" style="width:100%" aria-label="Project notes">${esc(p.notes || '')}</textarea></div>
        <button class="btn danger" data-act="delProject" style="align-self:flex-start">Delete project</button>
      </div>
    </div>`;
  }
  $('#view').innerHTML = `<div class="wrap">
    <section class="panel plist" aria-label="Project list">
      <div class="panel-head"><h2>Projects</h2><button class="btn dark" data-act="newProject">+ New</button></div>
      <div class="seg" style="margin-bottom:8px">${[['all', 'All'], ['work', 'Work'], ['personal', 'Personal']].map(([k, l]) => `<button style="flex:1 1 0" data-act="projFilter" data-v="${k}" class="${ui.projFilter === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${group('work', 'Work')}${group('personal', 'Personal')}
      <div style="border-top:1px solid var(--line);margin-top:6px;padding-top:4px">
        <button class="mini" data-act="toggleArch" style="width:100%;justify-content:flex-start;gap:8px;height:auto;padding:8px 4px;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:.04em"><span style="flex:1 1 0;text-align:left">Archived (${arch.length})</span><span>${ui.archOpen ? '−' : '+'}</span></button>
        ${ui.archOpen ? arch.map((x) => pbtn(x, true)).join('') : ''}
      </div>
      <p class="small muted" style="margin:8px 4px 0">Hours shown are for this month.</p>
    </section>
    <section class="pdetail" aria-label="Project detail">${detail}</section></div>`;
}
function newProjectModal() {
  modal(`<h3>New project</h3><form id="npf" class="form">
    <label style="grid-column:1/-1">Name<input type="text" name="name" required></label>
    <label>Type<select name="type"><option value="work">Work</option><option value="personal">Personal</option></select></label>
    <label>Funder / client (optional)<input type="text" name="client"></label>
    <label style="grid-column:1/-1">Color<div class="swatches">${PALETTE.map((c, i) => `<button type="button" class="swatch ${i === data.projects.length % PALETTE.length ? 'on' : ''}" style="background:${c}" data-c="${c}" aria-label="Color ${c}"></button>`).join('')}</div></label>
  </form><div class="actions"><button class="btn" data-m="cancel">Cancel</button><button class="btn dark" data-m="save">Create</button></div>`, (m) => {
    let color = PALETTE[data.projects.length % PALETTE.length];
    $$('.swatch', m).forEach((b) => b.addEventListener('click', () => { color = b.dataset.c; $$('.swatch', m).forEach((x) => x.classList.toggle('on', x === b)); }));
    const f = $('#npf', m);
    const go = () => { const name = f.name.value.trim(); if (!name) { f.name.focus(); return; } const p = { id: uid(), name, type: f.type.value, client: f.client.value.trim(), color, createdAt: Date.now() }; data.projects.push(p); ui.selProject = p.id; save(); closeModal(); location.hash = '#projects'; render(); };
    m.addEventListener('click', (ev) => { const a = ev.target.closest('[data-m]')?.dataset.m; if (a === 'cancel') closeModal(); if (a === 'save') go(); });
  });
}

// ---------- planned load (FTE for work, hrs/week for personal) ----------
// A project either has one target + dates, or a schedule of periods when the amount changes over time.
function periodsOf(p) {
  if (p.periods && p.periods.length) {
    return p.periods.filter((x) => parseFloat(x.v) > 0).map((x) => ({ a: x.start ? parseYmd(x.start) : null, b: x.end ? addDays(parseYmd(x.end), 1) : null, v: parseFloat(x.v) })).sort((x, y) => (x.a || 0) - (y.a || 0));
  }
  const v = parseFloat(p.type === 'work' ? p.fteTarget : p.hpw); if (!(v > 0)) return [];
  const undated = !p.fteStart && !p.fteEnd && !p.ongoing;
  return [{ a: p.fteStart ? parseYmd(p.fteStart) : null, b: !p.ongoing && p.fteEnd ? addDays(parseYmd(p.fteEnd), 1) : null, v, undated }];
}
// average planned amount over [t0, t1)
function avgPlan(p, t0, t1) {
  return periodsOf(p).reduce((s, x) => (x.undated && p.archived ? s : s + x.v * overlap(x.a == null ? -Infinity : x.a, x.b == null ? Infinity : x.b, t0, t1) / (t1 - t0)), 0);
}

function overbookCheck() {
  const start = monthStart(Date.now()), over = [];
  for (let i = 0; i < 24; i++) {
    const m0b = new Date(new Date(start).getFullYear(), new Date(start).getMonth() + i, 1).getTime(), m1 = new Date(new Date(start).getFullYear(), new Date(start).getMonth() + i + 1, 1).getTime();
    const tot = data.projects.filter((p) => p.type === 'work').reduce((s, p) => s + avgPlan(p, m0b, m1), 0);
    if (tot > 1.001) over.push(fmtDate(m0b, { month: 'short', year: 'numeric' }) + ' (' + tot.toFixed(2) + ')');
  }
  if (over.length) toast('Heads up: work FTE goes over 1.0 in ' + over.slice(0, 3).join(', ') + (over.length > 3 ? ' and ' + (over.length - 3) + ' more months' : ''));
}

// ---------- PLAN (year view) ----------
function renderPlan() {
  // rolling 12 months: starts the month before this one, moves with the calendar; arrows shift by 12 months
  const nd = new Date(), bY = nd.getFullYear(), bM = nd.getMonth() - 1 + ui.planShift;
  const y0 = new Date(bY, bM, 1).getTime(), y1 = new Date(bY, bM + 12, 1).getTime(), span = y1 - y0;
  const pct = (t) => Math.max(0, Math.min(100, ((t - y0) / span) * 100));
  const months = [...Array(12)].map((_, i) => [new Date(bY, bM + i, 1).getTime(), new Date(bY, bM + i + 1, 1).getTime()]);
  const fpw = data.settings.fteHoursPerWeek || 40;
  const rng = (p) => [p.fteStart ? parseYmd(p.fteStart) : null, !p.ongoing && p.fteEnd ? addDays(parseYmd(p.fteEnd), 1) : null];
  const hasRange = (p) => !!(p.fteStart || p.ongoing || (p.fteEnd && !p.ongoing) || (p.periods && p.periods.length));
  const want = (p) => ui.planType === 'all' || p.type === ui.planType;
  const projs = data.projects.filter((p) => want(p) && (() => {
    const [a, b] = rng(p);
    const hasDates = (p.dates || []).some((d) => d.date && parseYmd(d.date) >= y0 && parseYmd(d.date) < y1) || data.tasks.some((t) => t.projectId === p.id && t.due && parseYmd(t.due) >= y0 && parseYmd(t.due) < y1);
    const inYear = p.periods && p.periods.length ? avgPlan(p, y0, y1) > 0 : hasRange(p) ? (a || 0) < y1 && (b || Infinity) > y0 : false;
    return inYear || hasDates || (!p.archived && !a && !b);
  })()).sort((a, b) => (a.type === b.type ? 0 : a.type === 'work' ? -1 : 1) || ((rng(a)[0] || 0) - (rng(b)[0] || 0)));
  // monthly load: share of each month covered by each project's range
  const share = (p, m0, m1) => { const [a, b] = rng(p); if (!hasRange(p)) return p.archived ? 0 : 1; return overlap(a || m0, b || m1, m0, m1) / (m1 - m0); };
  const workM = months.map(([m0, m1]) => data.projects.filter((p) => p.type === 'work').reduce((s, p) => s + avgPlan(p, m0, m1), 0));
  const persM = months.map(([m0, m1]) => data.projects.filter((p) => p.type === 'personal').reduce((s, p) => s + (parseFloat(p.hpw) || 0) * share(p, m0, m1), 0));
  const now = Date.now();
  const marks = (p) => [
    ...(p.dates || []).filter((d) => d.date).map((d) => ({ t: parseYmd(d.date), label: d.label, kind: 'key' })),
    ...data.tasks.filter((t) => t.projectId === p.id && t.due).map((t) => ({ t: parseYmd(t.due), label: t.title + (t.done ? ' (done)' : ''), kind: t.done ? 'done' : 'task' }))
  ].filter((m) => m.t >= y0 && m.t < y1);
  const grid = `<div class="pl-months">${months.map(([m0], i) => `<div>${fmtDate(m0, { month: 'short' })}${i === 0 || new Date(m0).getMonth() === 0 ? ` <span style="font-weight:400">'${String(new Date(m0).getFullYear()).slice(2)}</span>` : ''}</div>`).join('')}</div>`;
  const todayLine = now >= y0 && now < y1 ? `<div class="pl-today" style="left:${pct(now)}%"></div>` : '';
  const row = (p) => {
    const [a, b] = rng(p), isW = p.type === 'work';
    const label = isW ? (p.fteTarget ? (+p.fteTarget).toFixed(2) + ' FTE' : '') : (p.hpw ? p.hpw + ' hrs/wk' : '') + (p.paid ? (p.hpw ? ' · ' : '') + 'paid' : '');
    const pers = periodsOf(p), maxV = isW ? 0.5 : 10, unitLbl = (v) => (isW ? v.toFixed(2) + ' FTE' : Math.round(v * 10) / 10 + ' hrs/wk');
    const fmtD = (t) => fmtDate(t, { month: 'short', day: 'numeric', year: 'numeric' });
    let bar;
    if (pers.length && !pers[0].undated) {
      bar = pers.filter((x) => (x.a == null || x.a < y1) && (x.b == null || x.b > y0)).map((x, k, arr) => {
        const l = pct(x.a == null ? y0 : x.a), r = pct(x.b == null ? y1 : x.b), h = 22;
        const og = x.b == null && k === arr.length - 1;
        return `<div class="pl-bar" style="left:${l}%;width:${Math.max(0.6, r - l)}%;top:${(30 - h) / 2}px;height:${h}px;background:${og ? `linear-gradient(90deg, ${p.color} 85%, ${p.color}55)` : p.color};color:${ink(p.color)}" title="${esc(p.name)}: ${unitLbl(x.v)}, ${x.a ? fmtD(x.a) : '…'} – ${x.b ? fmtD(addDays(x.b, -1)) : 'ongoing'}"><span>${r - l > 4 ? esc(unitLbl(x.v)) + (k === 0 && p.paid ? ' · paid' : '') + (og ? ' · ongoing' : '') : ''}</span></div>`;
      }).join('');
    } else if (hasRange(p) && !(p.ongoing && !a)) {
      const og = !b;
      bar = `<div class="pl-bar" style="left:${pct(a || y0)}%;width:${Math.max(0.6, pct(b || y1) - pct(a || y0))}%;background:${og ? `linear-gradient(90deg, ${p.color} 85%, ${p.color}55)` : p.color};color:${ink(p.color)}"><span>${esc(label)}${og ? ' · ongoing' : ''}</span></div>`;
    } else bar = `<div class="pl-nodates small muted">${pers.length ? esc(unitLbl(pers[0].v)) + ', no dates (counted in every month)' : p.ongoing ? 'Ongoing, no time set' : 'No timeline yet'}</div>`;
    const ms = marks(p).map((m) => `<div class="pl-mark m-${m.kind}${LIGHT.includes(p.color) ? ' on-light' : ''}" style="left:${pct(m.t)}%;--c:${p.color}" title="${esc(fmtDate(m.t, { month: 'short', day: 'numeric' }) + ': ' + m.label)}"></div>`).join('');
    return `<div class="pl-row ${p.archived ? 'arch' : ''} ${bar.includes('pl-nodates') ? 'nobar' : ''}"><button class="pl-name" data-act="planOpen" data-id="${p.id}"><span class="pdot" style="background:${p.color}"></span><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.name)}</span></button><div class="pl-track">${bar}${ms}${todayLine}</div></div>`;
  };
  const stackRow = (type, unit, cap, label) => {
    const ps = data.projects.filter((p) => p.type === type);
    const per = months.map(([m0, m1]) => ps.map((p) => ({ p, v: avgPlan(p, m0, m1) })).filter((x) => x.v > 0.0001));
    const tot = per.map((xs) => xs.reduce((s, x) => s + x.v, 0));
    const topOf = (t) => Math.max(cap, t);
    const fmt = (v) => (unit === 'fte' ? v.toFixed(2) : Math.round(v * 10) / 10 + 'h');
    return `<div class="pl-row pl-stackrow"><div class="pl-name static">${label}</div><div class="pl-stack">
      ${per.map((xs, i) => `<div class="pl-col" title="${esc(fmtDate(months[i][0], { month: 'long' }) + ': ' + fmt(tot[i]) + (xs.length ? '\n' + xs.map((x) => x.p.name + ': ' + fmt(x.v)).join('\n') : ''))}">
        <div class="pl-tot ${unit === 'fte' && tot[i] > cap + 0.001 ? 'over' : ''}">${tot[i] ? fmt(tot[i]) : ''}</div>
        <div class="pl-area"><div class="pl-segs" style="height:${(tot[i] / topOf(tot[i])) * 100}%">${xs.map((x) => `<div style="flex:${x.v} 1 0;background:${x.p.color};color:${ink(x.p.color)}">${(x.v / topOf(tot[i])) * 100 >= 14 ? `<span>${unit === 'fte' ? x.v.toFixed(2) : Math.round(x.v * 10) / 10}</span>` : ''}</div>`).join('')}</div></div>
      </div>`).join('')}</div></div>`;
  };
  const loadRow = (vals, cap, fmt, label, colorOf) => `<div class="pl-row"><div class="pl-name static">${label}</div><div class="pl-track pl-load">${vals.map((v, i) => { const h = Math.min(100, (v / cap) * 100); return `<div class="pl-cell" title="${fmtDate(months[i][0], { month: 'long' })}: ${fmt(v)}"><div class="pl-fill" style="height:${h}%;background:${colorOf(v)}"></div><span>${fmt(v)}</span></div>`; }).join('')}</div></div>`;
  const deadlines = data.projects.filter(want).flatMap((p) => marks(p).filter((m) => m.kind !== 'done').map((m) => ({ ...m, p }))).sort((a, b) => a.t - b.t);
  const up = deadlines.filter((d) => d.t >= startOfDay(now)).slice(0, 12);
  const gaps = workM.map((v, i) => ({ i, open: 1 - v })).filter((g) => g.open >= 0.1 && months[g.i][1] > now);
  $('#view').innerHTML = `<div class="rep" style="max-width:1400px">
    <div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px">
      <h1 style="margin:0;font-size:22px">Plan</h1>
      <button class="btn" data-act="planShift" data-v="-12" aria-label="Previous 12 months">‹</button><b style="font-size:18px">${fmtDate(y0, { month: 'short', year: 'numeric' })} – ${fmtDate(months[11][0], { month: 'short', year: 'numeric' })}</b><button class="btn" data-act="planShift" data-v="12" aria-label="Next 12 months">›</button>${ui.planShift ? '<button class="btn" data-act="planShift" data-v="0">Today</button>' : ''}
      <div class="seg">${[['all', 'All'], ['work', 'Work'], ['personal', 'Personal']].map(([k, l]) => `<button data-act="planType" data-v="${k}" class="${ui.planType === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="spacer"></div>
      <div class="legend"><span><i class="sw" style="background:#2A9388"></i>Project dates</span><span><i class="pl-key-sw"></i>Key date</span><span><i class="pl-task-sw"></i>Task due</span><span><i class="sw" style="background:linear-gradient(90deg,#2A9388 60%,#2A938855)"></i>Ongoing</span><span><i class="sw" style="background:#F034FD;width:2px"></i>Today</span></div>
    </div>
    <section class="card" style="padding:14px">
      <div class="pl-row pl-head"><div class="pl-name static"></div>${grid}</div>
      ${ui.planType !== 'personal' ? stackRow('work', 'fte', 1, 'Work FTE booked<div class="small muted" style="font-weight:400">by project, full bar = 1.0 (' + fpw + ' hrs/wk)</div>') : ''}
      ${ui.planType !== 'work' ? stackRow('personal', 'hpw', 10, 'Personal hrs/week<div class="small muted" style="font-weight:400">by project, full bar = 10 hrs</div>') : ''}
      ${(() => { const rows = projs.map(row), withBar = rows.filter((r) => !r.includes(' nobar')), noBar = rows.filter((r) => r.includes(' nobar'));
        return (withBar.join('') || (noBar.length ? '' : '<p class="muted">No projects yet.</p>')) + (noBar.length ? `<div class="pl-sub small muted">No timeline yet</div>` + noBar.join('') : ''); })()}
    </section>
    <div style="display:flex;flex-wrap:wrap;gap:16px">
      <section class="card" style="flex:1 1 380px"><h2 style="margin-bottom:10px">Coming up</h2>
        ${up.map((d) => `<div style="display:flex;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid var(--line2)"><span class="small" style="flex:0 0 64px;font-variant-numeric:tabular-nums">${fmtDate(d.t)}</span><span class="pdot" style="background:${d.p.color}"></span><span style="flex:1 1 0;min-width:0">${esc(d.label)}<div class="small muted">${esc(d.p.name)}${d.kind === 'task' ? ' · task' : ''}</div></span></div>`).join('') || '<p class="small muted">No upcoming deadlines. Add key dates or task due dates on a project page.</p>'}</section>
      ${ui.planType !== 'personal' ? `<section class="card" style="flex:1 1 380px"><h2 style="margin-bottom:10px">Open work capacity <span class="small muted" style="font-weight:400">(FTE not yet booked)</span></h2>
        ${gaps.length ? gaps.map((g) => `<div class="hbar"><span>${fmtDate(months[g.i][0], { month: 'long' })}</span><div class="track"><div class="fill" style="width:${Math.min(100, g.open * 100)}%;background:#22D3EE"></div></div><span style="text-align:right">${g.open.toFixed(2)}</span></div>`).join('') + `<p class="small muted">Months with at least 0.10 FTE (${(0.1 * fpw).toFixed(0)} hrs/week) not yet booked, based on FTE targets and project dates.</p>` : '<p class="small muted">No open capacity in the rest of this year, based on FTE targets and project dates.</p>'}</section>` : ''}
    </div>
  </div>`;
}

// ---------- REPORTS ----------
function repRange() {
  const now = Date.now(), r = ui.rep;
  switch (r.range) {
    case 'week': return [weekStart(now), addDays(weekStart(now), 7), 'this week'];
    case '7': return [addDays(startOfDay(now), -6), addDays(startOfDay(now), 1), 'the last 7 days'];
    case 'lastmonth': { const a = monthStart(addDays(monthStart(now), -1)); return [a, monthStart(now), fmtDate(a, { month: 'long', year: 'numeric' })]; }
    case '3m': { const a = monthStart(addDays(monthStart(now), -62)); return [a, addDays(startOfDay(now), 1), 'the last 3 months']; }
    case 'custom': { const a = r.from ? parseYmd(r.from) : addDays(startOfDay(now), -30), b = r.to ? addDays(parseYmd(r.to), 1) : addDays(startOfDay(now), 1); return [a, b, fmtDate(a) + ' – ' + fmtDate(addDays(b, -1))]; }
    default: { const a = monthStart(now); return [a, addDays(startOfDay(now), 1), fmtDate(a, { month: 'long', year: 'numeric' }) + ' so far']; }
  }
}
function entriesIn(a, b, type = 'all') { return data.entries.filter((e) => !e.plan && e.end > a && e.start < b && (type === 'all' || proj(e.projectId).type === type)); }
function csvFor(entries) {
  const rows = [['Date', 'Project', 'Type', 'Client', 'Task', 'What', 'Start', 'End', 'Hours', 'Rate', 'Amount', 'Notes']];
  for (const e of entries.slice().sort((a, b) => a.start - b.start)) {
    const p = proj(e.projectId), h = hrs(e.end - e.start), rate = p.paid ? parseFloat(p.rate) || 0 : 0;
    rows.push([ymd(e.start), p.name, p.type === 'none' ? '' : p.type, p.client || '', e.taskId ? task(e.taskId)?.title || '' : '', e.title || (e.todoId && todo(e.todoId)?.title) || '', hhmm(e.start), hhmm(e.end), h.toFixed(2), rate ? rate : '', rate ? (h * rate).toFixed(2) : '', e.notes || '']);
  }
  return rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
}
function download(name, text, type = 'text/csv') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
function renderReports() {
  const [a, b, label] = repRange(), r = ui.rep, now = Date.now();
  const ents = entriesIn(a, b, r.type);
  const clipped = (e) => overlap(e.start, e.end, a, b);
  const fpw = data.settings.fteHoursPerWeek || 40;
  const wk = weeksIn(a, Math.min(b, now));
  let work = 0, pers = 0, earned = 0, earnedH = 0;
  for (const e of entriesIn(a, b)) { const p = proj(e.projectId), o = clipped(e); if (p.type === 'work') work += o; else if (p.type === 'personal') pers += o; if (p.paid && p.rate) { earned += hrs(o) * parseFloat(p.rate); earnedH += o; } }
  const byProjAll = new Map(); for (const e of entriesIn(a, b)) byProjAll.set(e.projectId || '', (byProjAll.get(e.projectId || '') || 0) + clipped(e));
  const byProj = new Map();
  for (const e of ents) byProj.set(e.projectId || '', (byProj.get(e.projectId || '') || 0) + clipped(e));
  const workProjs = data.projects.filter((p) => p.type === 'work' && (byProj.get(p.id) || (!p.archived && periodsOf(p).length)));
  const rangeWeeks = (b - a) / (7 * DAY);
  const planRows = data.projects.filter((p) => p.type === 'work' && !p.shared).map((p) => { const plan = avgPlan(p, a, b) * fpw * rangeWeeks, done = byProjAll.get(p.id) || 0; return { p, plan, done, pct: plan ? (hrs(done) / plan) * 100 : 0 }; }).filter((x) => x.plan > 0.05);
  // shared admin hours are split across work projects by their share of planned FTE
  const adminProjs = data.projects.filter((p) => p.type === 'work' && p.shared);
  const adminColor = adminProjs[0]?.color || '#3C4C6C', adminName = adminProjs.length === 1 ? adminProjs[0].name : 'Admin';
  const adminTot = adminProjs.reduce((t, p) => t + (byProjAll.get(p.id) || 0), 0);
  const planSum = planRows.reduce((t, x) => t + x.plan, 0);
  // fill by FTE share; once a project reaches its target, its extra admin flows to projects that still have room
  planRows.forEach((x) => { x.direct = x.done; x.admin = 0; });
  let pool = adminTot, open = planRows.filter((x) => x.plan * HOUR > x.direct);
  for (let it = 0; it < 20 && pool > 1000 && open.length; it++) {
    const sum = open.reduce((t, x) => t + x.plan, 0); let used = 0; const next = [];
    for (const x of open) { const room = x.plan * HOUR - x.direct - x.admin, give = pool * (x.plan / sum); if (give >= room) { x.admin += room; used += room; } else { x.admin += give; used += give; next.push(x); } }
    pool -= used; open = next;
  }
  if (pool > 1000 && planSum) planRows.forEach((x) => { x.admin += pool * (x.plan / planSum); }); // everyone full: share the rest
  planRows.forEach((x) => { x.done = x.direct + x.admin; x.pct = x.plan ? (hrs(x.done) / x.plan) * 100 : 0; });
  // whole-period target (this month / this week) so we can show hours left
  const fullEnd = (r.range === 'month' || !['week','7','lastmonth','3m','custom'].includes(r.range)) ? monthStart(addDays(monthStart(now), 40)) : r.range === 'week' ? b : null;
  const leftLbl = r.range === 'week' ? 'this week' : 'in ' + fmtDate(a, { month: 'long' });
  if (fullEnd) planRows.forEach((x) => { x.full = avgPlan(x.p, a, fullEnd) * fpw * ((fullEnd - a) / (7 * DAY)); x.left = Math.max(0, x.full - hrs(x.done)); });
  const planTot = planRows.reduce((t, x) => t + x.plan, 0), planDone = planRows.reduce((t, x) => t + x.done, 0), planPct = planTot ? (hrs(planDone) / planTot) * 100 : 0;
  const taskTime = (tid, t0, t1) => data.entries.filter((e) => !e.plan && (e.taskId === tid || (e.todoId && todo(e.todoId)?.taskId === tid))).reduce((t, e) => t + overlap(e.start, e.end, t0, t1), 0);
  const lastWork = (tid) => data.entries.filter((e) => !e.plan && (e.taskId === tid || (e.todoId && todo(e.todoId)?.taskId === tid))).reduce((m, e) => Math.max(m, e.end), 0);
  const taskRows = [];
  let hiddenTasks = 0;
  for (const p of data.projects.filter((x) => (!r.taskProj || x.id === r.taskProj) && (r.type === 'all' || x.type === r.type) && (!x.archived || x.id === r.taskProj))) {
    const rows = data.tasks.filter((t) => t.projectId === p.id).map((t) => { const tot = taskTime(t.id, 0, Infinity); return { t, p, tot, inR: taskTime(t.id, a, b), pct: t.estMin ? (tot / (t.estMin * MIN)) * 100 : 0, last: lastWork(t.id) }; });
    const active = rows.filter((x) => !x.t.done).sort((x, y) => y.inR - x.inR || y.last - x.last || ((x.t.due || '9') < (y.t.due || '9') ? -1 : 1));
    const fin = rows.filter((x) => x.t.done).sort((x, y) => (y.t.doneAt || y.last) - (x.t.doneAt || x.last));
    const showA = ui.rep.allTasks ? active : active.slice(0, 3), showF = ui.rep.allTasks ? fin : fin.slice(0, 2);
    hiddenTasks += active.length - showA.length + fin.length - showF.length;
    taskRows.push(...showA, ...showF);
  }
  // estimated vs actual on completed to-dos
  let estSum = 0, actSum = 0, nEst = 0;
  for (const t of data.todos) if (t.done && t.doneAt >= a && t.doneAt < b && t.estMin) { const act = todoActual(t.id); if (act) { estSum += t.estMin * MIN; actSum += act; nEst++; } }
  const diff = estSum ? Math.round(((actSum - estSum) / estSum) * 100) : null;
  // phases
  const projBars = [...byProj.entries()].sort((x, y) => y[1] - x[1]); const pbMax = Math.max(...byProj.values(), 1);
  const recent = ents.slice().sort((x, y) => y.start - x.start).slice(0, 50);
  $('#view').innerHTML = `<div class="rep">
    <div style="display:flex;flex-wrap:wrap;align-items:center;gap:12px">
      <h1 style="margin:0;font-size:22px;margin-right:8px">Reports</h1>
      <div class="seg" style="flex-wrap:wrap">${[['week', 'This week'], ['7', 'Last 7 days'], ['month', 'This month'], ['lastmonth', 'Last month'], ['3m', 'Last 3 months'], ['custom', 'Custom']].map(([k, l]) => `<button data-act="repRange" data-v="${k}" class="${r.range === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${r.range === 'custom' ? `<input type="date" data-act="repFrom" value="${r.from}" aria-label="From"><input type="date" data-act="repTo" value="${r.to}" aria-label="To">` : ''}
      <div class="seg">${[['all', 'All'], ['work', 'Work'], ['personal', 'Personal']].map(([k, l]) => `<button data-act="repType" data-v="${k}" class="${r.type === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="spacer"></div><button class="btn" data-act="repCsv"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>Download CSV</button>
    </div>
    <p class="small muted" style="margin:-6px 0 0">Showing ${esc(label)}. Work and personal hours are always counted separately.</p>
    <div class="cards">
      <div class="card"><div class="muted">Work hours</div><div class="big">${fmtH(work)}</div><div class="small muted">${(work / HOUR / (fpw * wk)).toFixed(2)} FTE (1.0 = ${fpw} hrs/week)</div></div>
      <div class="card"><div class="muted">Personal hours</div><div class="big">${fmtH(pers)}</div><div class="small muted">Not counted toward FTE</div></div>
      <div class="card"><div class="muted">Actual vs estimated</div><div class="big">${diff == null ? '—' : (diff >= 0 ? '+' : '') + diff + '%'}</div><div class="small muted">${diff == null ? 'Add estimates to to-dos and track time on them to see this' : `Completed to-dos took ${Math.abs(diff)}% ${diff >= 0 ? 'longer' : 'less time'} than planned (${nEst} with estimates)`}</div></div>
      <div class="card"><div class="muted">Earned (paid side work)</div><div class="big">$${earned.toLocaleString(undefined, { maximumFractionDigits: 0 })}</div><div class="small muted">${fmtH(earnedH)} on paid projects</div></div>
    </div>
    ${r.type !== 'personal' && fullEnd && planRows.length ? `<section class="card"><h2 style="margin-bottom:4px">Hours left ${leftLbl}</h2><p class="small muted" style="margin:0 0 12px">Your full ${r.range === 'week' ? 'week' : 'month'} target for each work project, minus what you've logged so far.</p>
      <table class="t left-t"><thead><tr><th>Project</th><th class="num">Target</th><th class="num">Logged</th>${adminTot ? `<th class="num">incl. ${esc(adminName)}</th>` : ''}<th class="num">Left</th></tr></thead><tbody>
      ${planRows.map((x) => `<tr><td><span class="pdot" style="background:${x.p.color}"></span> ${esc(x.p.name)}</td><td class="num">${x.full.toFixed(1)}h</td><td class="num">${hrs(x.done).toFixed(1)}h</td>${adminTot ? `<td class="num muted">${hrs(x.admin).toFixed(1)}h</td>` : ''}<td class="num"><b>${x.left.toFixed(1)}h</b></td></tr>`).join('')}
      <tr class="tot"><td><b>All work</b></td><td class="num">${planRows.reduce((t, x) => t + x.full, 0).toFixed(1)}h</td><td class="num">${hrs(planDone).toFixed(1)}h</td>${adminTot ? `<td class="num muted">${hrs(adminTot).toFixed(1)}h</td>` : ''}<td class="num"><b>${planRows.reduce((t, x) => t + x.left, 0).toFixed(1)}h</b></td></tr>
      </tbody></table></section>` : ''}
    ${r.type !== 'personal' ? `<section class="card"><h2 style="margin-bottom:4px">${b > now ? 'Planned hours to date' : 'Planned hours'}</h2><p class="small muted" style="margin:0 0 12px">${b > now ? `Hours logged vs. your FTE target up to today (${fmtDate(a)} – ${fmtDate(now)}).` : `Hours logged vs. your FTE target for ${esc(label)}.`}${adminTot ? ` <span style="display:inline-flex;align-items:center;gap:4px"><span class="pdot" style="background:${adminColor}"></span>${esc(adminName)} (${hrs(adminTot).toFixed(1)} hrs) is split by FTE share. When a project is full, its share moves to projects with room.</span>` : ''}</p>
      ${planRows.length ? planRows.map((x) => `<div class="prog"><span style="display:flex;align-items:center;gap:8px;min-width:0"><span class="pdot" style="background:${x.p.color}"></span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.p.name)}</span></span>
        <div class="track" style="display:flex">${(() => { const dp = x.plan ? Math.min(100, (hrs(x.direct) / x.plan) * 100) : 0, ap = x.plan ? Math.min(100 - dp, (hrs(x.admin) / x.plan) * 100) : 0; return `<div class="fill" style="width:${dp}%;background:${x.p.color};border-radius:${ap ? '6px 0 0 6px' : '6px'}" title="${esc(x.p.name)}: ${hrs(x.direct).toFixed(1)} hrs"></div>${ap ? `<div class="fill" style="width:${ap}%;background:${adminColor};border-radius:0 6px 6px 0;opacity:.85" title="${esc(adminName)} share: ${hrs(x.admin).toFixed(1)} hrs"></div>` : ''}`; })()}</div>
        <span class="small" style="text-align:right;font-variant-numeric:tabular-nums">${hrs(x.done).toFixed(1)} of ${x.plan.toFixed(1)} hrs${x.admin > 0.05 * HOUR ? `<br><span class="muted">incl. ${hrs(x.admin).toFixed(1)} ${esc(adminName)}</span>` : ''}</span><b style="text-align:right">${Math.round(x.pct)}%</b></div>`).join('')
        + `<div class="prog" style="border-top:1px solid var(--line);padding-top:8px;margin-top:4px"><b>All work</b><div class="track"><div class="fill" style="width:${Math.min(100, planPct)}%;background:#3C4C6C"></div></div><span class="small" style="text-align:right">${hrs(planDone).toFixed(1)} of ${planTot.toFixed(1)} hrs</span><b style="text-align:right">${Math.round(planPct)}%</b></div>`
        : '<p class="small muted">No FTE targets in this range yet. Set them on each project page.</p>'}</section>` : ''}
    <section class="card"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;align-items:center;margin-bottom:10px"><h2>Tasks <span class="small muted" style="font-weight:400">${ui.rep.allTasks ? '(all)' : '(3 active + 2 recently finished per project)'}</span></h2>
      <select data-act="repTaskProj" aria-label="Which project"><option value="">All projects</option>${data.projects.filter((p) => !p.archived || p.id === r.taskProj).map((p) => `<option value="${p.id}" ${r.taskProj === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
      ${taskRows.length ? `<div class="scrollx"><table class="t" style="min-width:680px"><thead><tr><th style="width:34%">Task</th><th class="r">In this range</th><th class="r">Total</th><th class="r">Estimate</th><th style="width:22%">Progress</th><th>Due</th></tr></thead><tbody>
        ${taskRows.map((x) => `<tr style="${x.t.done ? 'opacity:.6' : ''}"><td><span style="display:inline-flex;align-items:center;gap:8px"><span class="pdot" style="background:${x.p.color}"></span><span>${esc(x.t.title)}${x.t.done ? ' ✓' : ''}<div class="small muted">${esc(x.p.name)}</div></span></span></td>
          <td class="r">${x.inR ? fmtH(x.inR) : '—'}</td><td class="r">${fmtH(x.tot)}</td><td class="r">${x.t.estMin ? minLabel(x.t.estMin) : '—'}</td>
          <td>${x.t.estMin ? `<div style="display:flex;align-items:center;gap:8px"><div class="track" style="flex:1 1 0"><div class="fill" style="width:${Math.min(100, x.pct)}%;background:${x.pct > 100 ? '#FF4D6D' : x.p.color}"></div></div><span class="small" style="flex:0 0 38px;text-align:right">${Math.round(x.pct)}%</span></div>` : '<span class="small muted">Add an estimate</span>'}</td>
          <td class="small">${x.t.due ? fmtDate(parseYmd(x.t.due)) : ''}</td></tr>`).join('')}
      </tbody></table></div>${hiddenTasks || ui.rep.allTasks ? `<button class="btn" data-act="repAllTasks" style="margin-top:10px">${ui.rep.allTasks ? 'Show fewer' : 'Show all tasks (' + hiddenTasks + ' more)'}</button>` : ''}` : '<p class="small muted">No tasks with time in this range. Add tasks on a project page, then track time on them.</p>'}</section>
    <div style="display:flex;flex-wrap:wrap;gap:16px">
      <section class="card" style="flex:1 1 380px"><h2 style="margin-bottom:12px">Hours by project</h2>
        ${projBars.map(([pid, ms]) => { const p = proj(pid || null); return `<div class="hbar"><span style="display:flex;align-items:center;gap:6px;min-width:0"><span class="pdot" style="background:${p.color}"></span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.name)}</span></span><div class="track"><div class="fill" style="width:${(ms / pbMax) * 100}%;background:${p.color}"></div></div><span style="text-align:right">${fmtH(ms)}</span></div>`; }).join('') || '<p class="small muted">No tracked time yet.</p>'}</section>
    </div>
    <section class="card"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><h2>Time entries</h2><span class="small muted">${ui.rep.allEnt && ents.length > 50 ? 'Latest 50 shown. The CSV has all ' + ents.length + '.' : ''}</span></div>
      <div class="scrollx"><table class="t" style="min-width:760px"><thead><tr><th>Date</th><th>Project</th><th>What</th><th>Time</th><th class="r">Hours</th></tr></thead><tbody>
      ${(ui.rep.allEnt ? recent : recent.slice(0, 5)).map((e) => `<tr style="cursor:pointer" data-act="editEntry" data-id="${e.id}"><td>${fmtDate(e.start)}</td><td><span style="display:inline-flex;align-items:center;gap:6px"><span class="pdot" style="background:${proj(e.projectId).color}"></span>${esc(proj(e.projectId).name)}</span></td><td>${esc(e.title || (e.todoId && todo(e.todoId)?.title) || '')}</td><td>${fmtTime(e.start)}–${fmtTime(e.end)}</td><td class="r">${hrs(e.end - e.start).toFixed(2)}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">Nothing tracked in this range.</td></tr>'}
      </tbody></table></div>${recent.length > 5 ? `<button class="btn" data-act="repAllEnt" style="margin-top:10px">${ui.rep.allEnt ? '▲ Show fewer' : '▼ Show ' + (recent.length - 5) + ' more'}</button>` : ''}</section>
  </div>`;
}

// ---------- SETTINGS ----------
function gcalSettingsHtml() {
  const c = gcalCfg(), origin = location.origin;
  return `<section class="panel"><h2>Google Calendar</h2>
    <p class="muted">Shows your calendars on the week grid. View only: the planner never changes your Google Calendar.</p>
    <details ${c.clientId ? '' : 'open'}><summary style="cursor:pointer;font-weight:600">One-time setup (about 10 minutes)</summary><ol>
      <li>Go to <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noopener">console.cloud.google.com</a>, sign in with your <b>personal</b> Google account, and create a project named <code>Planner</code>.</li>
      <li>Open <a href="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com" target="_blank" rel="noopener">Google Calendar API</a> and click <b>Enable</b>.</li>
      <li>Open <a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noopener">Google Auth Platform</a> and click <b>Get started</b>. App name <code>Planner</code>, your email as support email, Audience <b>External</b>, then finish.</li>
      <li>Under <b>Audience → Test users</b>, click <b>Add users</b> and add <b>both</b> your personal Gmail and your PSU email.</li>
      <li>Under <b>Clients</b>, click <b>Create client</b>. Type <b>Web application</b>. Under <b>Authorized JavaScript origins</b>, add <code>${esc(origin)}</code> (no path, no slash at the end). Click <b>Create</b>.</li>
      <li>Copy the <b>Client ID</b> (ends in <code>.apps.googleusercontent.com</code>) and paste it below.</li></ol>
      <p class="small muted">When you sign in, Google will say the app isn't verified. That's expected for a personal app: click <b>Continue</b>.</p></details>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><input type="text" id="gClientId" value="${esc(c.clientId)}" placeholder="Google Client ID" aria-label="Google Client ID" style="flex:1 1 260px"><button class="btn" data-act="gSaveId">Save</button></div>
    ${c.clientId ? `<div style="margin-top:14px">
      ${c.accounts.map((a) => `<div class="box" style="margin-bottom:10px">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px"><b style="flex:1 1 auto">${esc(a)}</b>
          <span class="small muted">${tokFor(a) ? 'Connected on this computer' : 'Needs a refresh on this computer'}</span>
          <button class="btn" data-act="gRefresh" data-acct="${esc(a)}">Refresh</button><button class="btn danger" data-act="gRemove" data-acct="${esc(a)}">Remove</button></div>
        <div style="display:flex;flex-direction:column;gap:6px;margin-top:8px">${c.cals.filter((x) => x.acct === a).map((x) => `<label style="display:flex;align-items:center;gap:8px"><input type="checkbox" data-act="gCal" data-acct="${esc(a)}" data-cal="${esc(x.id)}" ${x.on ? 'checked' : ''}><span class="pdot" style="background:${x.color}"></span>${esc(x.name)}</label>`).join('')}</div>
      </div>`).join('')}
      <button class="btn dark" data-act="gAdd">+ Add Google account</button>
      <p class="small muted">Add your PSU account and your personal account separately. Tick the calendars you want on your week. Google asks you to confirm about once an hour; when it does, a <b>Refresh</b> button shows above your calendar.</p></div>` : ''}
  </section>`;
}
function renderSettings() {
  const s = data.settings, connected = DropboxSync.isConnected();
  $('#view').innerHTML = `<div class="settings">
    <h1 style="margin:0;font-size:22px">Settings</h1>
    <section class="panel"><h2>Sync with Dropbox</h2>
      <p class="muted">Saves your data to your own Dropbox so your work and home computers stay in sync. Without it, data stays only in this browser.</p>
      ${connected ? `<p><b>Connected.</b> Your data is saved to <code>Dropbox/Apps/&lt;your app name&gt;/planner-data.json</code>.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn dark" data-act="syncNow">Sync now</button><button class="btn" data-act="dbxDisconnect">Disconnect this computer</button></div>`
      : `<details ${s.dropboxAppKey ? '' : 'open'}><summary style="cursor:pointer;font-weight:600">One-time setup (about 5 minutes, 6 steps)</summary><ol>
          <li>Go to <a href="https://www.dropbox.com/developers/apps/create" target="_blank" rel="noopener">dropbox.com/developers/apps/create</a> and sign in.</li>
          <li>Choose <b>Scoped access</b>, then <b>App folder</b>. Name it anything, like <code>Planner-Ciara</code>. Click <b>Create app</b>.</li>
          <li>On the <b>Permissions</b> tab, tick <code>files.content.write</code> and <code>files.content.read</code>, then click <b>Submit</b>.</li>
          <li>Back on the <b>Settings</b> tab, under <b>OAuth 2 → Redirect URIs</b>, paste <code>${esc(DropboxSync.redirectUri())}</code> and click <b>Add</b>.</li>
          <li>On that same <b>Settings</b> tab, set <b>Allow public clients (Implicit Grant &amp; PKCE)</b> to <b>Allow</b>.</li>
          <li>Copy the <b>App key</b> from that page and paste it below.</li></ol></details>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><input type="text" id="dbxKey" value="${esc(s.dropboxAppKey)}" placeholder="Dropbox app key" aria-label="Dropbox app key" style="flex:1 1 220px"><button class="btn dark" data-act="dbxConnect">Connect Dropbox</button></div>
        <p class="small muted">The app key isn't secret, but no password is ever stored here. You'll sign in on Dropbox's own page.</p>`}
    </section>
    ${gcalSettingsHtml()}
    <section class="panel"><h2>Preferences</h2><div class="form">
      <label>Hours in 1.0 FTE<input type="number" id="fpw" value="${s.fteHoursPerWeek}" min="1" max="80"></label>
      <label>Week view opens at<select id="scrollHour">${[...Array(13)].map((_, h) => `<option value="${h + 4}" ${s.scrollHour === h + 4 ? 'selected' : ''}>${fmtTime(new Date(2000, 0, 1, h + 4).getTime())}</option>`).join('')}</select></label>
    </div><div style="margin-top:10px"><button class="btn" data-act="savePrefs">Save preferences</button></div>
    <p class="small muted">Light and dark mode follow your computer's setting automatically.</p></section>
    <section class="panel"><h2>Backup</h2><p class="small muted">Download everything as one file, or restore from one. Handy before big changes.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-act="backup">Download backup</button><label class="btn" style="cursor:pointer">Restore from backup<input type="file" id="restore" accept="application/json,.json" hidden></label></div></section>
  </div>`;
  $('#restore').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const d = normalize(JSON.parse(await f.text())); if (!confirm('Replace everything here with this backup?')) return; data = d; save(); toast('Backup restored'); render(); } catch (err) { alert('That file could not be read as a Planner backup.'); }
  });
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const a = el.dataset.act, id = el.dataset.id;
  if (el.tagName === 'SELECT' || el.tagName === 'FORM' || (el.tagName === 'INPUT' && el.type !== 'checkbox') || el.tagName === 'TEXTAREA') return;
  switch (a) {
    case 'filter': ui.filter = el.dataset.v; render(); break;
    case 'quickstart': startTimer(); break;
    case 'stop': stopTimer(); break;
    case 'toggleLater': ui.laterOpen = !ui.laterOpen; renderWeek(); break;
    case 'prevWeek': ui.weekOf = addDays(ui.weekOf, -7); renderWeek(); break;
    case 'nextWeek': ui.weekOf = addDays(ui.weekOf, 7); renderWeek(); break;
    case 'thisWeek': ui.weekOf = weekStart(Date.now()); renderWeek(); break;
    case 'toggleTodo': { const t = todo(id); t.done = el.checked; t.doneAt = t.done ? Date.now() : null; if (t.fromTask) setItemDone(t.taskId, t.subId, t.done); save(); renderWeek(); break; }
    case 'laterTab': ui.laterTab = el.dataset.v; renderWeek(); break;
    case 'ptDone': setItemDone(id, el.dataset.sid || null, el.checked); save(); render(); break;
    case 'ptToWeek': { const td = todoFromTask(id, el.dataset.sid || null, ymd(ui.weekOf)); td.order = 9999; save(); render(); toast('Added “' + td.title + '” to ' + (route() === 'week' ? 'this week' : 'this week’s to-dos')); break; }
    case 'playTodo': { const t = todo(id); startTimer({ projectId: t.projectId || null, todoId: t.id, taskId: t.taskId || null, title: t.title }); break; }
    case 'toLater': { const t = todo(id); if (!t) break; t.week = null; t.order = -1; save(); renderWeek(); toast('Moved “' + t.title + '” to Later'); break; }
    case 'toWeek': { const t = todo(id); t.week = ymd(ui.weekOf); t.order = -1; save(); renderWeek(); break; }
    case 'editTodo': todoModal(id); break;
    case 'selProject': ui.selProject = id; renderProjects(); break;
    case 'projFilter': ui.projFilter = el.dataset.v; renderProjects(); break;
    case 'toggleArch': ui.archOpen = !ui.archOpen; renderProjects(); break;
    case 'newProject': newProjectModal(); break;
    case 'addPeriod': { const p = proj(ui.selProject); p.periods = p.periods || [];
      if (!p.periods.length) { const v = p.type === 'work' ? p.fteTarget : p.hpw; p.periods.push({ id: uid(), start: p.fteStart || '', end: p.ongoing ? '' : p.fteEnd || '', v: v || '' }); }
      else { const last = p.periods[p.periods.length - 1]; const st = last.end ? ymd(addDays(parseYmd(last.end), 1)) : ''; p.periods.push({ id: uid(), start: st, end: '', v: '' }); }
      save(); renderProjects(); break; }
    case 'delPeriod': { const p = proj(ui.selProject); p.periods = (p.periods || []).filter((x) => x.id !== id); save(); renderProjects(); break; }
    case 'delDate': { const p = proj(ui.selProject); p.dates = (p.dates || []).filter((d) => d.id !== id); save(); renderProjects(); break; }
    case 'planShift': ui.planShift = +el.dataset.v === 0 ? 0 : ui.planShift + +el.dataset.v; renderPlan(); break;
    case 'planType': ui.planType = el.dataset.v; renderPlan(); break;
    case 'planOpen': ui.selProject = id; location.hash = '#projects'; break;
    case 'color': { const p = proj(ui.selProject); p.color = el.dataset.c; save(); renderProjects(); break; }
    case 'archive': { const p = proj(ui.selProject); p.archived = !p.archived; p.archivedAt = p.archived ? Date.now() : null; if (p.archived) ui.archOpen = true; save(); renderProjects(); toast(p.archived ? 'Archived' : 'Restored'); break; }
    case 'exportProject': { const p = proj(ui.selProject); download(p.name.replace(/[^\w-]+/g, '_') + '_time.csv', csvFor(data.entries.filter((x) => !x.plan && x.projectId === p.id))); break; }
    case 'delProject': { const p = proj(ui.selProject); if (!confirm(`Delete “${p.name}”? Its time entries become Unassigned. Archiving keeps everything instead.`)) return; data.projects = data.projects.filter((x) => x.id !== p.id); data.tasks = data.tasks.filter((t) => t.projectId !== p.id); data.entries.forEach((x) => { if (x.projectId === p.id) x.projectId = null; }); data.todos.forEach((x) => { if (x.projectId === p.id) x.projectId = null; }); ui.selProject = null; save(); renderProjects(); break; }
    case 'delTask': { if (!confirm('Delete this task and its subtasks?')) return; data.tasks = data.tasks.filter((t) => t.id !== id); save(); renderProjects(); break; }
    case 'toggleSub': setItemDone(id, el.dataset.sid, el.checked); save(); renderProjects(); break;
    case 'delSub': { e.preventDefault(); const t = task(id); t.subs = t.subs.filter((x) => x.id !== el.dataset.sid); save(); renderProjects(); break; }
    case 'repRange': ui.rep.range = el.dataset.v; renderReports(); break;
    case 'repType': ui.rep.type = el.dataset.v; renderReports(); break;
    case 'repAllEnt': ui.rep.allEnt = !ui.rep.allEnt; renderReports(); break;
    case 'repAllTasks': ui.rep.allTasks = !ui.rep.allTasks; renderReports(); break;
    case 'repCsv': { const [ra, rb] = repRange(); download('planner_' + ymd(ra) + '_to_' + ymd(addDays(rb, -1)) + '.csv', csvFor(entriesIn(ra, rb, ui.rep.type))); break; }
    case 'editEntry': entryModal(id); break;
    case 'dbxConnect': { const k = $('#dbxKey').value.trim(); if (!k) { toast('Paste your Dropbox app key first'); return; } data.settings.dropboxAppKey = k; save({ noSync: true }); DropboxSync.startConnect(k); break; }
    case 'dbxDisconnect': DropboxSync.disconnect(); setSync('Not syncing'); renderSettings(); break;
    case 'syncNow': pull(true); break;
    case 'gSaveId': gcalCfg().clientId = $('#gClientId').value.trim(); save(); toast('Saved'); renderSettings(); break;
    case 'gAdd': gAuth(null, (em) => toast('Connected ' + em)); break;
    case 'gRefresh': gAuth(el.dataset.acct, () => toast('Calendar refreshed')); break;
    case 'gRemove': { const c = gcalCfg(), a = el.dataset.acct; if (!confirm('Remove ' + a + ' from the planner?')) return; c.accounts = c.accounts.filter((x) => x !== a); c.cals = c.cals.filter((x) => x.acct !== a); const old = gtoks()[a]?.tok; setTok(a, null); try { if (old) google.accounts.oauth2.revoke(old, () => {}); } catch (e) { /* */ } gcache = {}; localStorage.removeItem('planner.gcal.cache'); save(); renderSettings(); break; }
    case 'gCal': { const x = gcalCfg().cals.find((y) => y.acct === el.dataset.acct && y.id === el.dataset.cal); x.on = el.checked; save(); gcache = {}; localStorage.removeItem('planner.gcal.cache'); break; }
    case 'savePhases': data.settings.phases = $('#phases').value.split('\n').map((x) => x.trim()).filter(Boolean); save(); toast('Phases saved'); break;
    case 'savePrefs': data.settings.fteHoursPerWeek = parseFloat($('#fpw').value) || 40; data.settings.scrollHour = +$('#scrollHour').value; save(); toast('Saved'); break;
    case 'backup': download('planner-backup-' + ymd(Date.now()) + '.json', JSON.stringify(data, null, 1), 'application/json'); break;
  }
});
document.addEventListener('click', (e) => { const b = e.target.closest('.blk[data-entry]'); if (b) entryModal(b.dataset.entry); const g = e.target.closest('[data-gcal]'); if (g) gcalEventModal(g.dataset.gcal); });
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.act === 'assign') {
    const [k, v] = el.value.split(':'); const t = data.timer; if (!t) return;
    if (k === 't') { const td = todo(v); Object.assign(t, { todoId: td.id, projectId: td.projectId || null, taskId: td.taskId || null, title: td.title }); }
    else { const p = proj(v); Object.assign(t, { projectId: p.id, title: p.name }); }
    save(); renderTop(); renderWeek(); return;
  }
  if (el.dataset.act === 'taskProj') { ui.taskProj = el.value; renderWeek(); return; }
  if (el.dataset.act === 'repTaskProj') { ui.rep.taskProj = el.value; renderReports(); return; }
  if (el.dataset.act === 'repFrom') { ui.rep.from = el.value; renderReports(); return; }
  if (el.dataset.act === 'repTo') { ui.rep.to = el.value; renderReports(); return; }
  if (el.dataset.act === 'dayNote') { const k = el.dataset.day; if (el.value.trim()) data.dayNotes[k] = el.value; else delete data.dayNotes[k]; save(); return; }
  if (el.dataset.per) { const p = proj(ui.selProject); const x = (p.periods || []).find((y) => y.id === el.dataset.id); if (x) { x[el.dataset.per] = el.value; p.periods.sort((m, n) => (m.start || '') < (n.start || '') ? -1 : 1); save(); renderProjects(); if (p.type === 'work') overbookCheck(); } return; }
  if (el.dataset.pf) {
    const p = proj(ui.selProject); const f = el.dataset.pf;
    p[f] = f === 'paid' || f === 'ongoing' || f === 'shared' ? !!el.value : el.value; save();
    if (['type', 'paid', 'shared', 'fteTarget', 'fteStart', 'fteEnd', 'rate', 'hpw', 'ongoing'].includes(f)) { renderProjects(); if (p.type === 'work' && ['fteTarget', 'fteStart', 'fteEnd', 'ongoing', 'type'].includes(f)) overbookCheck(); }
    return;
  }
  if (el.dataset.tf) {
    const t = task(el.dataset.id); const f = el.dataset.tf;
    if (f === 'done') setItemDone(t.id, null, el.checked); else if (f === 'est') t.estMin = parseHours(el.value);
    else if (f === 'phase') { handleNewPhase(el); t.phase = el.value === '__new' ? '' : el.value; } else t[f] = el.value;
    if (f === 'title') data.todos.forEach((x) => { if (x.fromTask && x.taskId === t.id) { if (x.subId) x.parent = t.title; else x.title = t.title; } });
    save(); if (f === 'done' || f === 'phase') renderProjects();
  }
});
document.addEventListener('submit', (e) => {
  const f = e.target; const a = f.dataset.act; if (!a) return; e.preventDefault();
  if (a === 'addTodo') {
    const title = f.title.value.trim(); if (!title) return;
    const where = f.dataset.where;
    data.todos.push({ id: uid(), title, projectId: f.project.value || null, week: where === 'later' ? null : ymd(ui.weekOf), done: false, order: 9999, createdAt: Date.now() });
    save(); renderWeek(); setTimeout(() => $(`form[data-where=${where}] input`)?.focus(), 0);
  } else if (a === 'addTask') {
    const title = f.t.value.trim(); if (!title) return;
    data.tasks.push({ id: uid(), projectId: ui.selProject, title, phase: '', due: '', estMin: null, done: false, subs: [] });
    save(); renderProjects(); setTimeout(() => $('form[data-act=addTask] input')?.focus(), 0);
  } else if (a === 'addDate') {
    if (!f.date.value) return; const p = proj(ui.selProject); p.dates = p.dates || [];
    p.dates.push({ id: uid(), label: f.label.value.trim() || 'Deadline', date: f.date.value }); save(); renderProjects();
  } else if (a === 'addSub') {
    const title = f.s.value.trim(); if (!title) return;
    const t = task(f.dataset.id); t.subs = t.subs || []; t.subs.push({ id: uid(), title, done: false });
    save(); renderProjects(); setTimeout(() => $(`form[data-act=addSub][data-id="${t.id}"] input`)?.focus(), 0);
  }
});

// ---------- sync ----------
let lastRev = localStorage.getItem('planner.dbx.rev') || null, syncing = false;
function setSync(txt) { const b = $('#syncBadge'); b.textContent = txt; }
function scheduleUpload() {
  if (!DropboxSync.isConnected() || !data.settings.dropboxAppKey) return;
  setSync('Saving…'); clearTimeout(uploadTimer); uploadTimer = setTimeout(push, 1500);
}
async function push() {
  if (syncing) { uploadTimer = setTimeout(push, 1000); return; }
  syncing = true;
  try { lastRev = await DropboxSync.upload(data.settings.dropboxAppKey, data); localStorage.setItem('planner.dbx.rev', lastRev); setSync('Synced'); }
  catch (e) { setSync('Sync error'); $('#syncBadge').title = e.message; }
  finally { syncing = false; }
}
async function pull(manual) {
  if (!DropboxSync.isConnected() || !data.settings.dropboxAppKey || syncing) return;
  syncing = true;
  try {
    const key = data.settings.dropboxAppKey;
    if (!manual) { const rev = await DropboxSync.remoteRev(key); if (rev && rev === lastRev) { setSync('Synced'); return; } }
    const remote = await DropboxSync.download(key);
    if (!remote) { syncing = false; await push(); return; }
    const rd = normalize(remote.data);
    if ((rd.updatedAt || 0) > (data.updatedAt || 0)) {
      rd.settings.dropboxAppKey = key; data = rd; localStorage.setItem(LS_DATA, JSON.stringify(data));
      lastRev = remote.rev; localStorage.setItem('planner.dbx.rev', lastRev);
      if (!$('#modalRoot').innerHTML && !document.activeElement.matches('input,textarea,select')) render();
      setSync('Synced'); if (manual) toast('Pulled the latest from Dropbox');
    } else if ((rd.updatedAt || 0) < (data.updatedAt || 0)) { syncing = false; await push(); if (manual) toast('Sent your latest to Dropbox'); return; }
    else { lastRev = remote.rev; setSync('Synced'); if (manual) toast('Already up to date'); }
  } catch (e) { setSync('Sync error'); $('#syncBadge').title = e.message; if (manual) toast(e.message); }
  finally { syncing = false; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(); });
setInterval(() => { if (!document.hidden) pull(); }, 60000);

// ---------- start ----------
(async () => {
  render();
  try {
    if (await DropboxSync.finishConnectIfReturning(data.settings.dropboxAppKey)) { toast('Dropbox connected'); location.hash = '#settings'; }
  } catch (e) { toast(e.message); }
  if (DropboxSync.isConnected()) { setSync('Syncing…'); await pull(true); render(); } else setSync('');
})();
})();
