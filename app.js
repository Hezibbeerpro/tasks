'use strict';
const $ = id => document.getElementById(id);
const CODE = 'tasks.code', CACHE = 'tasks.view';
let view = null, history = [], pending = 0, chain = Promise.resolve(), editing = null;

/* ---------- talking to the sheet ---------- */

async function call(body) {
  let res;
  try {
    // text/plain keeps this a "simple" request, which Apps Script can answer.
    res = await fetch(window.TASKS_API, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ code: localStorage.getItem(CODE), ...body }),
    });
    if (!res.ok) throw new Error();
    res = await res.json();
  } catch { throw new Error('אין חיבור לגיליון'); }
  if (res.error === 'code') { signOut('הקוד לא נכון'); throw new Error('הקוד לא נכון'); }
  if (res.error) throw new Error(res.message);
  return res;
}

/** One request at a time; an answer replaces the page only when nothing newer is waiting. */
function send(body) {
  pending++;
  const run = chain.then(() => call(body)).finally(() => { pending--; });
  chain = run.catch(() => {});
  return run.then(r => {
    if (!pending) { view = r.view; localStorage.setItem(CACHE, JSON.stringify(view)); render(); say(''); }
    return r;
  });
}

async function refresh() {
  if (pending || !localStorage.getItem(CODE)) return;
  try { await send({ action: 'view' }); }
  catch (e) { if (localStorage.getItem(CODE)) say(e.message + (view ? '. מוצגת הרשימה האחרונה שנשמרה כאן' : '')); }
}

function signOut(message) {
  localStorage.removeItem(CODE); localStorage.removeItem(CACHE);
  view = null; history = [];
  $('lists').replaceChildren(); $('chat').replaceChildren(); $('chat').hidden = true;
  $('app').hidden = true; $('login').hidden = false;
  $('login-error').textContent = message || '';
}

function say(text) { $('status').textContent = text; $('status').hidden = !text; }

/* ---------- the lists ---------- */

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

const DAYS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];
function dayText(iso) {
  const d = new Date(iso + 'T12:00:00'), gap = Math.round((d - new Date(view.day + 'T12:00:00')) / 864e5);
  if (gap === 1) return 'מחר';
  const text = d.getDate() + '.' + (d.getMonth() + 1);
  return gap > 1 && gap < 7 ? 'יום ' + DAYS[d.getDay()] + '׳, ' + text
    : d.getFullYear() === new Date(view.day + 'T12:00:00').getFullYear() ? text : text + '.' + d.getFullYear();
}

function card(item, group) {
  const done = group === 'done';
  const li = el('li', 'task' + (item.small ? ' small' : '') + (done ? ' done' : ''));
  const tick = el('label', 'tick'), box = el('input');
  box.type = 'checkbox'; box.checked = done;
  box.setAttribute('aria-label', item.title);
  box.addEventListener('change', () => toggle(item, group, box.checked));
  tick.append(box);
  const open = el('button', 'open'); open.type = 'button';
  open.append(el('span', 'title', item.title));
  const sub = [item.note, item.repeat].filter(Boolean).join(' · ');
  if (sub) open.append(el('span', 'sub', sub));
  if (item.waiting && !done) open.append(el('span', 'wait', 'מחכה מ־' + item.waiting));
  if (item.problem) open.append(el('span', 'problem', item.problem));
  open.addEventListener('click', () => edit(item));
  li.append(tick, open);
  const when = done ? '' : [group === 'later' && dayText(item.date), item.time].filter(Boolean).join(' ');
  if (when) li.append(el('span', 'when', when));
  return li;
}

function section(name, items, group, empty) {
  if (!items.length && !empty) return [];
  const ul = el('ul');
  ul.append(...items.map(i => card(i, group)));
  return [el('h2', '', name), items.length ? ul : el('p', 'empty', empty)];
}

function render() {
  $('lists').replaceChildren(
    ...section('היום', view.today, 'today', 'אין משימות פתוחות להיום'),
    ...section('בהמשך', view.later, 'later'),
    ...section('בוצע', view.done, 'done'));
}

function toggle(item, group, done) {
  // Move it at once; the sheet's answer then sets the exact place.
  view[group] = view[group].filter(i => i !== item);
  const to = done ? 'done' : item.date > view.day ? 'later' : 'today';
  view[to] = done ? [item, ...view[to]] : [...view[to], item];
  render();
  send({ action: 'done', id: item.id, done, occ: item.occ }).catch(e => failed(e, 'הסימון לא נשמר'));
}

async function failed(e, what) {
  if (!localStorage.getItem(CODE)) return;
  await refresh();
  const saved = localStorage.getItem(CACHE);
  if (!pending && saved) { view = JSON.parse(saved); render(); }
  say(what + ': ' + e.message);
}

/* ---------- adding and AI ---------- */

const text = $('text');
function grow() { text.style.height = 'auto'; text.style.height = text.scrollHeight + 'px'; }
text.addEventListener('input', grow);
text.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('bar').requestSubmit($('add')); }
});

$('bar').addEventListener('submit', async e => {
  e.preventDefault();
  const title = text.value.trim();
  if (!title) return text.focus();
  $('add').disabled = true;
  try {
    await send({ action: 'add', fields: { title, date: $('when').value } });
    text.value = ''; $('when').value = ''; grow();
  } catch (err) { say('המשימה לא נוספה: ' + err.message); }
  $('add').disabled = false;
});

function bubble(cls, message) {
  $('chat').hidden = false;
  const p = el('p', cls, message);
  const close = $('chat').querySelector('.close') || el('button', 'close', 'סגירת השיחה');
  close.type = 'button';
  close.onclick = () => { $('chat').replaceChildren(); $('chat').hidden = true; history = []; };
  $('chat').append(p, close);
  return p;
}

$('ask').addEventListener('click', async () => {
  const q = text.value.trim();
  if (!q) return text.focus();
  $('ask').disabled = true;
  text.value = ''; grow();
  bubble('me', q);
  const answer = bubble('ai', 'חושב…');
  try {
    const r = await send({ action: 'ai', text: q, history });
    answer.textContent = r.reply;
    history = [...history, { role: 'user', content: q }, { role: 'assistant', content: r.reply }].slice(-6);
    r.confirm.forEach(confirmRemove);
  } catch (err) { answer.textContent = err.message; if (!text.value) { text.value = q; grow(); } }
  $('ask').disabled = false;
});

function confirmRemove({ id, title }) {
  const row = bubble('ai confirm', 'למחוק את "' + title + '"?');
  const yes = el('button', 'danger', 'מחיקה'), no = el('button', '', 'השארה');
  yes.type = no.type = 'button';
  yes.onclick = () => { row.remove(); send({ action: 'remove', id }).catch(e => failed(e, 'המשימה לא נמחקה')); };
  no.onclick = () => row.remove();
  row.append(yes, no);
}

/* ---------- editing ---------- */

const form = $('edit-form'), f = form.elements;
const FIELDS = ['title', 'note', 'date', 'time', 'repeat', 'every', 'monthlyBy', 'untilTime', 'until', 'count', 'reminders', 'size'];
const UNITS = { 'שעות': 'שעות', 'יום': 'ימים', 'שבוע': 'שבועות', 'חודש': 'חודשים', 'שנה': 'שנים' };
DAYS.forEach(d => {
  const l = el('label', '', d + '׳'), i = el('input');
  i.type = 'checkbox'; i.value = d; l.append(i); $('days').append(l);
});
const dayBoxes = [...$('days').querySelectorAll('input')];

function shape() {
  const r = f.repeat.value;
  $('repeat-box').hidden = !r;
  $('unit').textContent = UNITS[r] || '';
  $('days').hidden = r !== 'שבוע' && r !== 'שעות';
  $('monthly').hidden = r !== 'חודש';
  $('until-time').hidden = $('count').hidden = false;
  $('until-time').hidden = r !== 'שעות';
  $('count').hidden = r === 'שעות';
  $('reminders').hidden = !f.remind.checked;
  $('date-label').textContent = r ? 'מתאריך' : 'תאריך';
}
form.addEventListener('change', shape);

function edit(item) {
  editing = item;
  FIELDS.forEach(k => { f[k].value = item.fields[k] || ''; });
  if (f.monthlyBy.selectedIndex < 0) f.monthlyBy.value = '';
  if (f.repeat.selectedIndex < 0) f.repeat.value = '';
  const on = (item.fields.days || '').replace(/[׳']/g, '').split(/[\s,]+/);
  dayBoxes.forEach(b => { b.checked = on.includes(b.value); });
  f.remind.checked = item.remind;
  $('edit-error').textContent = '';
  shape();
  $('editor').showModal();
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const fields = Object.fromEntries(FIELDS.map(k => [k, f[k].value]));
  fields.days = $('days').hidden ? '' : dayBoxes.filter(b => b.checked).map(b => b.value).join(',');
  fields.remind = f.remind.checked ? 'כן' : '';
  if (!fields.repeat) Object.assign(fields, { every: '', days: '', monthlyBy: '', untilTime: '', until: '', count: '' });
  const save = form.querySelector('.primary');
  save.disabled = true;
  try { await send({ action: 'update', id: editing.id, fields }); $('editor').close(); }
  catch (err) { $('edit-error').textContent = err.message; }
  save.disabled = false;
});
$('cancel').addEventListener('click', () => $('editor').close());
$('remove').addEventListener('click', () => {
  if (!confirm('למחוק את "' + editing.title + '" מהגיליון?')) return;
  $('editor').close();
  send({ action: 'remove', id: editing.id }).catch(e => failed(e, 'המשימה לא נמחקה'));
});

/* ---------- start ---------- */

$('login-form').addEventListener('submit', e => {
  e.preventDefault();
  localStorage.setItem(CODE, $('code').value.trim());
  $('code').value = '';
  start();
});

function start() {
  if (!window.TASKS_API) { $('login').hidden = false; $('login-error').textContent = 'האתר עוד לא חובר לגיליון (config.js)'; return; }
  if (!localStorage.getItem(CODE)) { $('login').hidden = false; return; }
  $('login').hidden = true; $('app').hidden = false;
  try { view = JSON.parse(localStorage.getItem(CACHE)); } catch { view = null; }
  if (view) render(); else say('טוען…');
  refresh();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
setInterval(() => { if (!document.hidden) refresh(); }, 5 * 60 * 1000);
start();
