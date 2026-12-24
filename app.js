'use strict';
const $ = id => document.getElementById(id);
const CODE = 'tasks.code', CACHE = 'tasks.view', OUTBOX = 'tasks.outbox', CLOSED = 'tasks.doneClosed';
let view = null, pending = 0, chain = Promise.resolve(), editing = null;

/* ---------- talking to the sheet ---------- */

async function call(body) {
  let res;
  try {
    // text/plain keeps this a "simple" request, which Apps Script can answer.
    res = await fetch(window.TASKS_API, {
      method: 'POST', keepalive: true, headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ code: localStorage.getItem(CODE), ...body }),
    });
    if (!res.ok) throw new Error();
    res = await res.json();
  } catch { throw Object.assign(new Error('אין חיבור לגיליון'), { offline: true }); }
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
    if (!pending && !outbox().length) show(r.view);
    return r;
  });
}

function show(next) {
  say('');
  if (JSON.stringify(next) === JSON.stringify(view)) return;
  view = next; keep(); render();
}
const keep = () => localStorage.setItem(CACHE, JSON.stringify(view));

/* Ticks are written down here first, so closing the page or losing the network loses nothing. */
function outbox(next) {
  if (next) localStorage.setItem(OUTBOX, JSON.stringify(next));
  try { return JSON.parse(localStorage.getItem(OUTBOX)) || []; } catch { return []; }
}
let flushing = false;
async function flush() {
  if (flushing) return;
  flushing = true;
  try {
    for (let job; (job = outbox()[0]);) {
      // A repeating task ticked on a day that has passed must not tick the new day.
      const late = job.occ && job.day !== today();
      const drop = () => outbox(outbox().filter(j => j.key !== job.key));
      if (late) { drop(); continue; }
      try {
        const r = await call({ action: 'done', id: job.id, done: job.done, occ: job.occ });
        drop();
        if (!pending && !outbox().length) show(r.view);
      } catch (e) {
        if (!localStorage.getItem(CODE)) return;
        if (e.offline) { say('אין חיבור. הסימונים נשמרו כאן ויישלחו כשהחיבור יחזור'); return; }
        drop();
        await send({ action: 'view' }).catch(() => {});
        say('הסימון לא נשמר: ' + e.message);
      }
    }
  } finally { flushing = false; }
}

/** Time passed: redraw, so tasks whose hour is near move up even when the sheet has no news. */
function rise() { if (view) render(); }

async function refresh() {
  if (pending || !localStorage.getItem(CODE)) return;
  if (outbox().length) { await flush(); return; }
  try { await send({ action: 'view' }); }
  catch (e) { if (localStorage.getItem(CODE)) say(e.message + (view ? '. מוצגת הרשימה האחרונה שנשמרה כאן' : '')); }
}

const forget = () => [CODE, CACHE, OUTBOX].forEach(k => localStorage.removeItem(k));
function signOut(message) {
  forget();
  view = null;
  $('lists').replaceChildren();
  $('app').hidden = true; $('login').hidden = false;
  $('login-error').textContent = message || '';
}

function say(text) { $('status').textContent = text; $('status').hidden = !text; }

/* ---------- the day ---------- */

const local = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const noon = day => new Date(day + 'T12:00:00');
const shift = (day, n) => { const d = noon(day); d.setDate(d.getDate() + n); return local(d); };
const today = () => local(new Date(Date.now() - 2 * 36e5)); // the day turns over at 02:00

/** A list saved yesterday, brought to today, so the morning opens at once and right. */
function roll(v) {
  const day = today();
  if (!v || v.day >= day) return v;
  const again = v.done.filter(i => i.repeat === 'כל יום').map(i => ({ ...i, doneAt: '' }));
  const due = v.later.filter(i => i.date <= day);
  const all = [...v.today.filter(i => !i.repeat || i.repeat === 'כל יום'), ...again, ...due].map(i => i.repeat
    ? { ...i, date: day, occ: day }
    : i.date < day ? { ...i, waiting: noon(i.date).getDate() + '.' + (noon(i.date).getMonth() + 1) } : i);
  return {
    ...v, day,
    today: [...all.filter(i => i.repeat), ...all.filter(i => !i.repeat)],
    later: v.later.filter(i => i.date > day),
    done: v.done.filter(i => !i.repeat),
  };
}

/* ---------- the lists ---------- */

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

/** Pinned to the top of the page; without it the task returns to its usual place. */
function starButton(item) {
  const b = el('button', 'star'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1-5.4-3-5.4 3 1.1-6.1L3.2 9.6l6.1-.8z');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.append(path);
  b.type = 'button'; b.disabled = !!item.saving; b.append(svg);
  b.setAttribute('aria-pressed', String(!!item.star));
  b.setAttribute('aria-label', 'כוכב: ' + item.title);
  b.addEventListener('click', () => setStar(item.id, !item.star));
  return b;
}

const DAYS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];
function dayText(iso) {
  const d = noon(iso), gap = Math.round((d - noon(view.day)) / 864e5);
  if (gap === 0) return 'היום';
  if (gap === 1) return 'מחר';
  const text = d.getDate() + '.' + (d.getMonth() + 1);
  return gap > 1 && gap < 7 ? 'יום ' + DAYS[d.getDay()] + '׳, ' + text
    : d.getFullYear() === noon(view.day).getFullYear() ? text : text + '.' + d.getFullYear();
}

/** "כל יום בשעה 23:00"; an every-few-hours task has no single hour to name. */
function repeatLine(i) {
  if (!i.repeat || !i.time || i.fields?.repeat === 'שעות') return i.repeat;
  return i.repeat.replace(/(, עד .*|, \d+ פעמים)?$/, (_, end) => ' בשעה ' + i.time + (end || ''));
}

// Minutes into the task day: 01:00 is the end of tonight, not the start of the morning.
const minutes = (h, m) => (h < 2 ? h + 24 : h) * 60 + m;

/** A repeating task whose hour is still far off is a future task; it rises an hour before. */
function laterToday(i) {
  if (!i.repeat || !i.time) return false;
  const now = new Date();
  return minutes(...i.time.split(':').map(Number)) > minutes(now.getHours(), now.getMinutes()) + 60;
}

function card(item, group) {
  const done = group === 'done';
  const li = el('li', 'task' + (item.small ? ' small' : '') + (done ? ' done' : '') + (item.saving ? ' saving' : ''));
  li.dataset.id = item.id;
  const tick = el('label', 'tick'), box = el('input');
  box.type = 'checkbox'; box.checked = done; box.disabled = !!item.saving;
  box.setAttribute('aria-label', item.title);
  box.addEventListener('change', () => toggle(item, box.checked));
  tick.append(box);
  const open = el('button', 'open'); open.type = 'button';
  open.append(el('span', 'title', item.title));
  const sub = [item.note, repeatLine(item)].filter(Boolean).join(' · ');
  if (sub) open.append(el('span', 'sub', sub));
  if (item.waiting && !done) open.append(el('span', 'wait', 'מחכה מ־' + item.waiting));
  if (item.problem) open.append(el('span', 'problem', item.problem));
  open.addEventListener('click', () => { if (!item.saving) edit(item); });
  li.append(tick, open);
  if (group !== 'done' && (item.date > view.day || laterToday(item))) group = 'later'; // also when pinned to the top
  const when = done ? '' : [group === 'later' && dayText(item.date), !(group === 'later' && repeatLine(item) !== item.repeat) && item.time].filter(Boolean).join(' ');
  if (when) li.append(el('span', 'when', when));
  if (view.stars && !done) li.append(starButton(item)); // an older script cannot keep stars
  return li;
}

function section(name, items, group) {
  if (!items.length) return [];
  const ul = el('ul');
  ul.append(...items.map(i => card(i, group)));
  if (group === 'today') return [ul];
  if (group !== 'done') return [el('h2', '', name), ul];
  const box = el('details'), sum = el('summary', '', name + ' ');
  sum.append(el('span', 'count', String(items.length)));
  box.open = localStorage.getItem(CLOSED) !== '1';
  box.addEventListener('toggle', () => localStorage.setItem(CLOSED, box.open ? '' : '1'));
  box.append(sum, ul);
  return [box];
}

const doneToday = i => {
  if (!i.doneAt) return false;
  const d = new Date(i.doneAt.replace(' ', 'T'));
  return local(new Date(d - 2 * 36e5)) === view.day;
};

function render() {
  const before = new Map([...document.querySelectorAll('.task')].map(n => [n.dataset.id, n.getBoundingClientRect().top]));
  const active = document.activeElement, focus = active?.closest?.('.task')?.dataset.id;
  const part = active?.classList.contains('star') ? '.star' : 'input';
  const done = view.done.filter(doneToday).length, all = done + view.today.length;
  $('date').textContent = noon(view.day).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
  $('school').hidden = view.school === false;
  $('progress').max = all || 1; $('progress').value = done;
  $('progress-text').textContent = all ? done + ' מתוך ' + all + ' בוצעו' : '';
  const starred = i => view.stars && i.star, usual = i => !starred(i);
  const now = view.today.filter(i => !laterToday(i));
  const tonight = view.today.filter(laterToday).sort((a, b) => minutes(...a.time.split(':').map(Number)) - minutes(...b.time.split(':').map(Number)));
  const later = [...tonight, ...view.later];
  const top = [...[...now, ...later].filter(starred), ...now.filter(usual)];
  const none = tonight.length ? 'אין משימות כרגע' : done ? 'הכול בוצע להיום' : 'אין משימות להיום';
  $('lists').replaceChildren(
    ...(top.length ? section('', top, 'today') : [el('p', 'empty', none)]),
    ...section('בהמשך', later.filter(usual), 'later'), ...section('בוצע', view.done, 'done'));
  if (focus) document.querySelector('.task[data-id="' + CSS.escape(focus) + '"] ' + part)?.focus({ preventScroll: true });
  if (!before.size || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.querySelectorAll('.task').forEach(n => { // each card glides from where it was
    const old = before.get(n.dataset.id), top = n.getBoundingClientRect().top;
    if (!top && !n.offsetHeight) return;
    if (old === undefined) n.animate([{ opacity: 0, transform: 'translateY(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'ease-out' });
    else if (Math.abs(old - top) > 1) n.animate([{ transform: 'translateY(' + (old - top) + 'px)' }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' });
  });
}

const GROUPS = ['today', 'later', 'done'];
const take = id => GROUPS.forEach(g => { view[g] = view[g].filter(i => i.id !== id); });

function toggle(item, done) {
  // The page answers at once; the sheet follows, and its reply sets the exact place.
  take(item.id);
  const now = new Date(), moved = { ...item, doneAt: done ? local(now) + ' ' + now.toTimeString().slice(0, 5) : '' };
  const to = done ? 'done' : item.date > view.day ? 'later' : 'today';
  view[to] = done ? [moved, ...view[to]] : [...view[to], moved];
  keep(); render();
  outbox([...outbox().filter(j => j.id !== item.id || (flushing && j === outbox()[0])), { key: Date.now() + '-' + Math.random(), id: item.id, done, occ: item.occ, day: view.day }]);
  flush();
}

function setStar(id, on) {
  const put = v => { GROUPS.forEach(g => { view[g] = view[g].map(i => i.id === id ? { ...i, star: v } : i); }); keep(); render(); };
  put(on);
  send({ action: 'update', id, fields: { star: on ? 'כן' : '' } }).catch(async e => {
    if (!localStorage.getItem(CODE)) return;
    put(!on);
    await refresh();
    say('הכוכב לא נשמר: ' + e.message);
  });
}

/** Something did not reach the sheet: go back to what the sheet says. */
async function failed(e, what, before) {
  if (!localStorage.getItem(CODE)) return;
  view = before; keep(); render();
  await refresh();
  say(what + ': ' + e.message);
}
const copy = () => JSON.parse(JSON.stringify(view));

function remove(id) {
  const before = copy();
  take(id); keep(); render();
  send({ action: 'remove', id }).catch(e => failed(e, 'המשימה לא נמחקה', before));
}

/* ---------- adding ---------- */

const text = $('text');
const pick = $('pick');
function grow() { text.style.height = 'auto'; text.style.height = text.scrollHeight + 'px'; }
text.addEventListener('input', grow);
text.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('bar').requestSubmit($('add')); }
});
// The row of choices opens when you write, and leaves when you turn elsewhere.
text.addEventListener('focus', () => $('bar').classList.add('on'));
document.addEventListener('pointerdown', e => {
  if (!e.target.closest('#bar') && !text.value.trim()) $('bar').classList.remove('on');
});

const whenBox = v => document.querySelector('input[name="when"][value="' + v + '"]');
whenBox('pick').addEventListener('click', () => { try { pick.showPicker(); } catch { pick.focus(); } });
pick.addEventListener('change', () => {
  const d = pick.value && noon(pick.value);
  $('pick-text').textContent = d ? d.getDate() + '.' + (d.getMonth() + 1) : 'תאריך';
  whenBox(d ? 'pick' : '0').checked = true;
});
function chosenDate() {
  const v = document.querySelector('input[name="when"]:checked').value;
  return v === 'pick' ? pick.value || today() : shift(today(), Number(v));
}

$('bar').addEventListener('submit', async e => {
  e.preventDefault();
  const title = text.value.trim();
  if (!title) return text.focus();
  const date = chosenDate(), id = 'new-' + Date.now();
  text.value = ''; pick.value = ''; pick.dispatchEvent(new Event('change')); grow();
  if (view) {
    const group = date > view.day ? 'later' : 'today';
    view[group].push({ id, title, date, note: '', repeat: '', time: '', occ: '', waiting: '', saving: true, fields: {} });
    if (group === 'later') view.later.sort((a, b) => a.date.localeCompare(b.date));
    render();
  }
  try {
    const r = await send({ action: 'add', fields: { title, date } });
    if (view && view.today.concat(view.later).some(i => i.id === id)) { // ticks are still on their way
      const fresh = r.view.today.concat(r.view.later).find(i => i.title === title && !GROUPS.some(g => view[g].some(o => o.id === i.id)));
      GROUPS.forEach(g => { view[g] = view[g].map(i => i.id === id && fresh ? fresh : i); });
      keep(); render();
    }
  } catch (err) {
    if (!localStorage.getItem(CODE)) return;
    if (view) { take(id); render(); }
    if (!text.value) { text.value = title; grow(); }
    say('המשימה לא נוספה: ' + err.message);
  }
});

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
  const id = editing.id, before = copy(), item = editing;
  const date = v => v && v !== item.fields.date;
  $('editor').close();
  // Show the simple changes now; the sheet works out repeats and places.
  GROUPS.forEach(g => { view[g] = view[g].map(i => i.id !== id ? i : { ...i, title: fields.title,
    time: i.repeat || fields.repeat ? i.time : fields.time.replace(/^0/, ''), fields: { ...i.fields, ...fields } }); });
  if (date(fields.date) && !fields.repeat && !item.repeat && !item.doneAt) {
    const moved = { ...view.today.concat(view.later).find(i => i.id === id), date: fields.date, waiting: '' };
    take(id);
    view[fields.date > view.day ? 'later' : 'today'].push(moved);
    view.later.sort((a, b) => a.date.localeCompare(b.date));
  }
  render();
  try { await send({ action: 'update', id, fields }); }
  catch (err) {
    if (!localStorage.getItem(CODE)) return;
    view = before; render();
    edit({ ...item, remind: !!fields.remind, fields: { ...item.fields, ...fields } });
    $('edit-error').textContent = 'השינוי לא נשמר: ' + err.message;
  }
});
$('cancel').addEventListener('click', () => $('editor').close());
$('remove').addEventListener('click', () => {
  if (!confirm('למחוק את "' + editing.title + '" מהגיליון?')) return;
  $('editor').close();
  remove(editing.id);
});

/* ---------- start ---------- */

// Another person on this device. The reload also drops any answer still on its way to the last one.
$('switch').addEventListener('click', () => {
  const unsaved = pending || outbox().length;
  if (!confirm(unsaved ? 'יש שינויים שאולי עוד לא נשמרו בגיליון. לצאת בכל זאת?' : 'לצאת? כדי לחזור צריך את קוד הכניסה.')) return;
  forget(); location.reload();
});
addEventListener('storage', e => { if (e.key === CODE) location.reload(); });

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
  try { view = roll(JSON.parse(localStorage.getItem(CACHE))); } catch { view = null; }
  if (view) render(); else $('lists').replaceChildren(...Array.from({ length: 5 }, () => el('div', 'ghost')));
  refresh();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { rise(); refresh(); } });
addEventListener('online', refresh);
setInterval(() => { if (!document.hidden) { rise(); refresh(); } }, 5 * 60 * 1000);
start();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
