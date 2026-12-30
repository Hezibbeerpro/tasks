'use strict';
const $ = id => document.getElementById(id);
const CODE = 'tasks.code', CACHE = 'tasks.view', OUTBOX = 'tasks.outbox', CLOSED = 'tasks.doneClosed', TOGETHER = 'tasks.togetherOpen';
let view = null, pending = 0, chain = Promise.resolve(), editing = null;

/* ---------- talking to the sheet ---------- */

/** The reason in brackets tells a blocked address from a broken answer. */
async function ask(body, keepalive) {
  let why = 'הבקשה נחסמה או שאין רשת';
  try {
    // text/plain keeps this a "simple" request, which Apps Script can answer.
    const res = await fetch(window.TASKS_API, {
      method: 'POST', keepalive, headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ code: localStorage.getItem(CODE), ...body }),
    });
    why = 'תשובה לא תקינה, ' + res.status;
    if (!res.ok) throw new Error();
    return await res.json();
  } catch { throw Object.assign(new Error('אין חיבור לגיליון (' + why + ')'), { offline: true }); }
}

async function call(body) {
  // Reading, entering and ticking end the same when asked twice. The second try goes
  // without keepalive, which some browsers refuse across the script's redirect.
  const again = ['view', 'google', 'done'].includes(body.action);
  let res;
  try { res = await ask(body, true); }
  catch (first) {
    if (!again) throw first;
    await new Promise(done => setTimeout(done, 800));
    res = await ask(body, false);
  }
  if (res.error === 'code') { const why = /^g-/.test(localStorage.getItem(CODE)) ? 'צריך להיכנס שוב' : 'הקוד לא נכון'; signOut(why); throw new Error(why); }
  if (res.error) throw new Error(res.message);
  return res;
}

/** One request at a time; an answer replaces the page only when nothing newer is waiting. */
function send(body) {
  pending++;
  const run = chain.then(() => call(body)).finally(() => { pending--; if (!pending && !outbox().length) updating(false); });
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

/* While the first answer is on its way, the count may be old: the page says so in its place. */
let count = '';
function updating(on) {
  $('app').classList.toggle('updating', on);
  $('progress-text').textContent = on ? 'מתעדכן…' : count;
}

/** Time passed: redraw, so tasks whose hour is near move up even when the sheet has no news. */
function rise() { if (view) render(); }

async function refresh(opening) {
  if (pending || !localStorage.getItem(CODE)) return;
  if (opening) updating(true);
  // Ticks bring the list back with them, unless all were too old to send.
  if (outbox().length) { await flush(); if (outbox().length || pending || !$('app').classList.contains('updating')) return; }
  try { await send({ action: 'view' }); }
  catch (e) { if (localStorage.getItem(CODE)) say(e.message + (view ? '. מוצגת הרשימה האחרונה שנשמרה כאן' : '')); }
}

const forget = () => [CODE, CACHE, OUTBOX].forEach(k => localStorage.removeItem(k));
function signOut(message) {
  forget();
  view = null;
  $('lists').replaceChildren(); $('rest').replaceChildren(); $('together').hidden = true;
  askWho(message);
}

/* ---------- entering ---------- */

/** Google's button is fetched only here, so a signed-in page never waits for it. */
let googleReady = null; // not "google": that name is the library's
function askWho(message) {
  $('app').hidden = true; $('login').hidden = false;
  $('login-error').textContent = message || '';
  if (!window.GOOGLE_CLIENT_ID) return;
  $('google-box').hidden = false; $('by-code').hidden = false; $('login-form').hidden = true;
  googleReady ??= new Promise((done, fail) => {
    const s = el('script'); s.src = 'https://accounts.google.com/gsi/client?hl=he'; s.onload = done; s.onerror = fail;
    document.head.append(s);
  }).then(() => {
    const id = window.google.accounts.id;
    id.initialize({ client_id: window.GOOGLE_CLIENT_ID, callback: r => entered(r.credential) });
    id.renderButton($('google-box'), { type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', locale: 'he', width: Math.min(320, $('google-box').clientWidth) });
  }).catch(() => { googleReady = null; $('login-error').textContent ||= 'הכניסה עם Google לא נטענה. אפשר להיכנס עם קוד'; byCode(); });
}
function byCode() { $('by-code').hidden = true; $('login-form').hidden = false; }
$('by-code').addEventListener('click', () => { byCode(); $('code').focus(); });

/** Google said who this is; the script answers with a key for this device, kept where a code would be. */
async function entered(credential) {
  $('login-error').textContent = 'נכנסים…';
  try {
    const r = await call({ action: 'google', credential });
    localStorage.setItem(CODE, r.key);
    localStorage.setItem(CACHE, JSON.stringify(r.view));
    start();
  } catch (e) { $('login-error').textContent = e.message; }
}

function say(text) { updating(false); $('status').textContent = text; $('status').hidden = !text; }

/* ---------- the day ---------- */

const local = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const noon = day => new Date(day + 'T12:00:00');
const shift = (day, n) => { const d = noon(day); d.setDate(d.getDate() + n); return local(d); };
const today = () => local(new Date(Date.now() - 2 * 36e5)); // the day turns over at 02:00

/** A list saved yesterday, brought to today, so the morning opens at once and right. */
function roll(v) {
  const day = today();
  if (!v || v.day >= day) return v;
  const again = v.done.filter(i => i.repeat === 'כל יום').map(i => ({ ...i, doneAt: '', by: '' }));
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

/* ---------- links: an icon on the task, and a balloon with up to three of them ---------- */

const balloon = $('links');
let anchor = null, pinned = false, leaving = 0;
const host = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

function linkButton(item) {
  const b = el('button', 'link'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.append(path);
  b.type = 'button'; b.append(svg);
  b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-controls', 'links');
  b.setAttribute('aria-label', 'לינקים: ' + item.title);
  // A mouse opens it by hovering; a finger or the keyboard, by pressing.
  b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') { clearTimeout(leaving); if (anchor !== b) openLinks(b, item); } });
  b.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') leave(); });
  b.addEventListener('click', e => {
    if (anchor === b && pinned) return closeLinks();
    if (anchor !== b) openLinks(b, item);
    pinned = true;
    if (!e.detail) balloon.querySelector('a')?.focus();
  });
  return b;
}
function openLinks(b, item) {
  closeLinks();
  anchor = b; b.setAttribute('aria-expanded', 'true');
  balloon.replaceChildren(...item.links.map(l => {
    const a = el('a'); a.href = l.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.append(el('span', '', l.name || host(l.url)));
    if (l.name) a.append(el('small', '', host(l.url)));
    a.addEventListener('click', () => closeLinks());
    return a;
  }));
  balloon.hidden = false;
  const at = b.getBoundingClientRect(), box = balloon.getBoundingClientRect(), mid = at.left + at.width / 2;
  const left = Math.max(8, Math.min(mid - box.width / 2, document.documentElement.clientWidth - box.width - 8));
  const bar = $('bar').getBoundingClientRect(), floor = getComputedStyle($('bar')).position === 'fixed' ? bar.top : innerHeight;
  const middle = at.top + at.height / 2, up = middle + 20 + box.height > floor;
  balloon.classList.toggle('up', up);
  balloon.style.left = left + 'px';
  balloon.style.top = (up ? middle - 20 - box.height : middle + 20) + 'px';
  balloon.style.setProperty('--tip', mid - left + 'px');
}
function closeLinks(back) {
  clearTimeout(leaving);
  if (!anchor) return;
  anchor.setAttribute('aria-expanded', 'false');
  if (back) anchor.focus();
  anchor = null; pinned = false; balloon.hidden = true;
}
function leave() { clearTimeout(leaving); if (!pinned) leaving = setTimeout(closeLinks, 250); }
balloon.addEventListener('pointerenter', () => clearTimeout(leaving));
balloon.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') leave(); });
document.addEventListener('pointerdown', e => { if (!e.target.closest('#links, .link')) closeLinks(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && anchor) closeLinks(true); });
addEventListener('scroll', () => closeLinks(), { passive: true });
addEventListener('resize', () => closeLinks());

const DAYS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];
function dayText(iso) {
  const d = noon(iso), gap = Math.round((d - noon(view.day)) / 864e5);
  if (gap === 0) return 'היום';
  if (gap === 1) return 'מחר';
  const text = d.getDate() + '.' + (d.getMonth() + 1);
  return gap > 1 && gap < 7 ? 'יום ' + DAYS[d.getDay()] + '׳, ' + text
    : d.getFullYear() === noon(view.day).getFullYear() ? text : text + '.' + d.getFullYear();
}

/* A task of the two belongs in the box, and also in the list of whoever does it. */
const own = i => !i.shared || i.mine;
const owns = who => !!who && (who === view.together.me || who === view.together.both);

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

function card(item, group, boxed) {
  const done = group === 'done';
  const li = el('li', 'task' + (item.small || boxed ? ' small' : '') + (done ? ' done' : '') + (item.saving ? ' saving' : ''));
  li.dataset.id = (boxed ? 'box-' : '') + item.id;
  const tick = el('label', 'tick'), box = el('input');
  box.type = 'checkbox'; box.checked = done; box.disabled = !!item.saving;
  box.setAttribute('aria-label', item.title);
  box.addEventListener('change', () => toggle(item, box.checked));
  tick.append(box);
  const open = el('button', 'open'); open.type = 'button';
  const title = el('span', 'title', item.title);
  if (item.shared && !boxed) title.append(' ', el('span', 'tag', item.who === view.together?.both ? 'משפחתי, שנינו' : 'משפחתי'));
  if (item.fresh && item.mine && !done) title.append(' ', el('span', 'tag new', 'חדש'));
  open.append(title);
  const who = boxed && (done && item.by ? 'סומן על ידי ' + item.by : item.who || (done ? '' : 'עוד לא נקבע מי'));
  const sub = [who, item.note, repeatLine(item)].filter(Boolean).join(' · ');
  if (sub) open.append(el('span', 'sub', sub));
  if (item.waiting && !done) open.append(el('span', 'wait', 'מחכה מ־' + item.waiting));
  if (item.problem) open.append(el('span', 'problem', item.problem));
  open.addEventListener('click', () => { if (!item.saving) { edit(item); seen(item); } });
  li.append(tick, open);
  if (group !== 'done' && (item.date > view.day || laterToday(item))) group = 'later'; // also when pinned to the top
  const when = done ? '' : [group === 'later' && dayText(item.date), !(group === 'later' && repeatLine(item) !== item.repeat) && item.time].filter(Boolean).join(' ');
  if (when) li.append(el('span', 'when', when));
  if (item.links?.length) li.append(linkButton(item));
  if (boxed && !item.who && !done) {
    const b = el('button', 'take', 'אני על זה');
    b.type = 'button'; b.disabled = !!item.saving;
    b.setAttribute('aria-label', 'אני על זה: ' + item.title);
    b.addEventListener('click', () => takeOn(item));
    li.append(b);
  }
  if (view.stars && !done && !boxed) li.append(starButton(item)); // an older script cannot keep stars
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

/** The box of the two. It stays in the page between redraws, so a half-written task is not lost. */
function together() {
  const t = view.together, box = $('together');
  box.hidden = !t;
  if (!t) return;
  const of = g => view[g].filter(i => i.shared), open = [...of('today'), ...of('later')], done = of('done');
  const free = open.filter(i => !i.who).length;
  $('together-count').textContent = t.error ? '· לא זמין כרגע' : !open.length ? '· אין משימות פתוחות'
    : '· ' + (open.length === 1 ? 'אחת פתוחה' : open.length + ' פתוחות') + (free ? ', ' + (free === 1 ? 'אחת' : free) + ' בלי מבצע' : '');
  $('share-form').hidden = !!t.error;
  $('together-error').textContent = t.error || '';
  $('together-list').replaceChildren(...open.map(i => card(i, i.date > view.day ? 'later' : 'today', true)));
  $('together-done').hidden = !done.length;
  $('together-done-count').textContent = String(done.length);
  $('together-done-list').replaceChildren(...done.map(i => card(i, 'done', true)));
  for (const s of [$('share-who'), f.who]) {
    if ([...s.options].slice(1).map(o => o.value).join() === [t.me, t.other, t.both].join()) continue;
    s.replaceChildren(...['', t.me, t.other, t.both].map(n => new Option(n || 'עוד לא נקבע', n)));
  }
}

const doneToday = i => {
  if (!i.doneAt) return false;
  const d = new Date(i.doneAt.replace(' ', 'T'));
  return local(new Date(d - 2 * 36e5)) === view.day;
};

function render() {
  closeLinks();
  const before = new Map([...document.querySelectorAll('.task')].filter(n => n.offsetHeight).map(n => [n.dataset.id, n.getBoundingClientRect().top]));
  const active = document.activeElement, focus = active?.closest?.('.task')?.dataset.id;
  const part = active?.classList.contains('star') ? '.star' : active?.classList.contains('open') ? '.open' : 'input';
  const mine = { today: view.today.filter(own), later: view.later.filter(own), done: view.done.filter(own) };
  const done = mine.done.filter(doneToday).length, all = done + mine.today.length;
  $('date').textContent = noon(view.day).toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' });
  $('school').hidden = view.school === false;
  $('progress').max = all || 1; $('progress').value = done;
  count = all ? done + ' מתוך ' + all + ' בוצעו' : '';
  updating($('app').classList.contains('updating'));
  const starred = i => view.stars && i.star, usual = i => !starred(i);
  const now = mine.today.filter(i => !laterToday(i));
  const tonight = mine.today.filter(laterToday).sort((a, b) => minutes(...a.time.split(':').map(Number)) - minutes(...b.time.split(':').map(Number)));
  const later = [...tonight, ...mine.later];
  const top = [...[...now, ...later].filter(starred), ...now.filter(usual)];
  const none = tonight.length ? 'אין משימות כרגע' : done ? 'הכול בוצע להיום' : 'אין משימות להיום';
  $('lists').replaceChildren(
    ...(top.length ? section('', top, 'today') : [el('p', 'empty', none)]));
  together();
  $('rest').replaceChildren(...section('בהמשך', later.filter(usual), 'later'), ...section('בוצע', mine.done, 'done'));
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
  if (item.shared) Object.assign(moved, { by: done ? view.together?.me : '', fresh: false });
  const to = done ? 'done' : item.date > view.day ? 'later' : 'today';
  view[to] = done ? [moved, ...view[to]] : [...view[to], moved];
  keep(); render();
  outbox([...outbox().filter(j => j.id !== item.id || (flushing && j === outbox()[0])), { key: Date.now() + '-' + Math.random(), id: item.id, done, occ: item.occ, day: view.day }]);
  flush();
}

/** "I'm on it" on a task nobody has yet. */
function takeOn(item) {
  const before = copy(), me = view.together.me;
  change(item.id, { who: me, mine: true, fields: { ...item.fields, who: me } });
  send({ action: 'take', id: item.id }).catch(e => failed(e, 'לא נשמר', before));
}
/** Opened by the one it was given to: no longer new. */
function seen(item) {
  if (!item.fresh) return;
  change(item.id, { fresh: false });
  send({ action: 'seen', id: item.id }).catch(() => {});
}
function change(id, values) {
  GROUPS.forEach(g => { view[g] = view[g].map(i => i.id === id ? { ...i, ...values } : i); });
  keep(); render();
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
  const date = chosenDate();
  text.value = ''; pick.value = ''; pick.dispatchEvent(new Event('change')); grow();
  await addItem({ title, date }, {}, () => { if (!text.value) { text.value = title; grow(); } });
});

$('share-form').addEventListener('submit', async e => {
  e.preventDefault();
  const title = $('share-text').value.trim(), who = $('share-who').value;
  if (!title) return $('share-text').focus();
  $('share-text').value = ''; $('share-who').value = '';
  await addItem({ title, who, date: today() }, { shared: true, who, mine: owns(who), small: true },
    () => { if (!$('share-text').value) { $('share-text').value = title; $('share-who').value = who; } });
});

/** On the page at once; `undo` gives the words back when the sheet refused them. */
async function addItem(fields, extra, undo) {
  const { title, date } = fields, id = 'new-' + Date.now();
  if (view) {
    const group = date > view.day ? 'later' : 'today';
    view[group].push({ id, title, date, note: '', repeat: '', time: '', occ: '', waiting: '', saving: true, fields: {}, ...extra });
    if (group === 'later') view.later.sort((a, b) => a.date.localeCompare(b.date));
    render();
  }
  try {
    const r = await send({ action: 'add', fields, shared: !!extra.shared });
    if (view && view.today.concat(view.later).some(i => i.id === id)) { // ticks are still on their way
      const fresh = r.view.today.concat(r.view.later).find(i => i.title === title && !!i.shared === !!extra.shared && !GROUPS.some(g => view[g].some(o => o.id === i.id)));
      GROUPS.forEach(g => { view[g] = view[g].map(i => i.id === id && fresh ? fresh : i); });
      keep(); render();
    }
  } catch (err) {
    if (!localStorage.getItem(CODE)) return;
    if (view) { take(id); render(); }
    undo();
    say('המשימה לא נוספה: ' + err.message);
  }
}

/* ---------- editing ---------- */

const form = $('edit-form'), f = form.elements;
const FIELDS = ['title', 'note', 'date', 'time', 'repeat', 'every', 'monthlyBy', 'untilTime', 'until', 'count', 'reminders', 'size'];
const UNITS = { 'שעות': 'שעות', 'יום': 'ימים', 'שבוע': 'שבועות', 'חודש': 'חודשים', 'שנה': 'שנים' };
DAYS.forEach(d => {
  const l = el('label', '', d + '׳'), i = el('input');
  i.type = 'checkbox'; i.value = d; l.append(i); $('days').append(l);
});
for (let i = 0; i < 3; i++) {
  const row = el('div', 'link-row'), url = el('input'), name = el('input');
  url.dir = 'ltr'; url.inputMode = 'url'; url.maxLength = 2000; url.placeholder = 'https://'; url.autocomplete = name.autocomplete = 'off';
  name.maxLength = 100; name.placeholder = 'שם (לא חובה)';
  url.setAttribute('aria-label', 'כתובת לינק ' + (i + 1)); name.setAttribute('aria-label', 'שם לינק ' + (i + 1));
  row.append(url, name); $('link-rows').append(row);
}
const linkRows = [...$('link-rows').children].map(row => ({ row, url: row.children[0], name: row.children[1] }));
/** One empty row at a time: the next opens when this one is filled. */
function linkShape() {
  linkRows.forEach((r, i) => { r.row.hidden = i > 0 && !r.url.value.trim() && !r.name.value.trim() && !linkRows[i - 1].url.value.trim(); });
}
$('link-rows').addEventListener('input', linkShape);
/** What was typed -> [{name, url}]; an address without https:// gets it. */
function typedLinks() {
  return linkRows.filter(r => r.url.value.trim() || r.name.value.trim()).map(r => {
    const typed = r.url.value.trim();
    let url;
    try { url = new URL(/^[a-z][a-z\d+.-]*:(?!\d)/i.test(typed) ? typed : 'https://' + typed); } catch { /* reported below */ }
    if (!url || !/^https?:$/.test(url.protocol) || !/\.|^localhost$/.test(url.hostname) || url.href.length > 2000) {
      r.url.focus();
      throw new Error(typed ? 'הכתובת לא תקינה: ' + typed.slice(0, 60) : 'חסרה כתובת ללינק "' + r.name.value.trim() + '"');
    }
    return { name: r.name.value.replace(/https?:\/\/\S*/gi, '').replace(/[|,;\s]+/g, ' ').trim(), url: url.href };
  });
}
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
  $('who-box').hidden = f.owner.value !== 'shared';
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
  $('link-box').hidden = !view.links; // an older script cannot keep links
  linkRows.forEach((r, i) => { r.url.value = item.links?.[i]?.url || ''; r.name.value = item.links?.[i]?.name || ''; });
  linkShape();
  // Moving needs the shared list, and a script that knows how.
  $('owner-box').hidden = !view.move || !view.together || !!view.together.error;
  f.owner.value = item.shared ? 'shared' : 'private';
  f.who.value = item.shared ? item.who : view.together?.me || '';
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
  let links = editing.links || [];
  if (view.links) {
    try { links = typedLinks(); } catch (err) { $('edit-error').textContent = err.message; return; }
    fields.links = links.map(l => (l.name ? l.name + ' | ' : '') + l.url).join('\n');
  }
  const shared = f.owner.value === 'shared', item = editing, moved = shared !== !!item.shared;
  if (shared) fields.who = f.who.value;
  if (moved && !shared && !confirm('להעביר את "' + item.title + '" לרשימה הפרטית שלך? המשימה תוסר אצל ' + view.together.other + '.')) return;
  const id = !moved ? item.id : shared ? 's-' + item.id : item.id.slice(2), before = copy();
  const place = shared ? { who: fields.who, mine: owns(fields.who) } : {};
  if (moved) Object.assign(place, { id, shared, fresh: false, by: shared && item.doneAt ? view.together.me : '' });
  const date = v => v && v !== item.fields.date;
  $('editor').close();
  // Show the simple changes now; the sheet works out repeats and places.
  GROUPS.forEach(g => { view[g] = view[g].map(i => i.id !== item.id ? i : { ...i, title: fields.title, links, ...place,
    time: i.repeat || fields.repeat ? i.time : fields.time.replace(/^0/, ''), fields: { ...i.fields, ...fields } }); });
  if (date(fields.date) && !fields.repeat && !item.repeat && !item.doneAt) {
    const dated = { ...view.today.concat(view.later).find(i => i.id === id), date: fields.date, waiting: '' };
    take(id);
    view[fields.date > view.day ? 'later' : 'today'].push(dated);
    view.later.sort((a, b) => a.date.localeCompare(b.date));
  }
  render();
  try { await send(moved ? { action: 'move', id: item.id, shared, fields } : { action: 'update', id, fields }); }
  catch (err) {
    if (!localStorage.getItem(CODE)) return;
    view = before; render();
    edit({ ...item, links, remind: !!fields.remind, fields: { ...item.fields, ...fields } });
    f.owner.value = shared ? 'shared' : 'private';
    if (shared) f.who.value = fields.who;
    shape();
    $('edit-error').textContent = 'השינוי לא נשמר: ' + err.message;
  }
});
$('cancel').addEventListener('click', () => $('editor').close());
$('remove').addEventListener('click', () => {
  if (!confirm('למחוק את "' + editing.title + '" ' + (editing.shared ? 'אצל שניכם?' : 'מהגיליון?'))) return;
  $('editor').close();
  remove(editing.id);
});

/* ---------- start ---------- */

// Another person on this device. The reload also drops any answer still on its way to the last one.
$('switch').addEventListener('click', () => {
  const unsaved = pending || outbox().length;
  if (!confirm(unsaved ? 'יש שינויים שאולי עוד לא נשמרו בגיליון. לצאת בכל זאת?' : 'לצאת? כדי לחזור צריך להיכנס שוב.')) return;
  if (/^g-/.test(localStorage.getItem(CODE))) call({ action: 'leave' }).catch(() => {});
  forget(); location.reload();
});
addEventListener('storage', e => { if (e.key === CODE) location.reload(); });

$('login-form').addEventListener('submit', e => {
  e.preventDefault();
  localStorage.setItem(CODE, $('code').value.trim());
  $('code').value = '';
  start();
});

$('together').open = localStorage.getItem(TOGETHER) === '1';
$('together').addEventListener('toggle', () => localStorage.setItem(TOGETHER, $('together').open ? '1' : ''));

function start() {
  if (!window.TASKS_API) return askWho('האתר עוד לא חובר לגיליון (config.js)');
  if (!localStorage.getItem(CODE)) return askWho();
  $('login').hidden = true; $('app').hidden = false;
  try { view = roll(JSON.parse(localStorage.getItem(CACHE))); } catch { view = null; }
  if (view) render(); else $('lists').replaceChildren(...Array.from({ length: 5 }, () => el('div', 'ghost')));
  refresh(true);
}
let left = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { left = Date.now(); return; }
  rise(); refresh(Date.now() - left > 60 * 1000);
});
addEventListener('online', () => refresh());
setInterval(() => { if (!document.hidden) { rise(); refresh(); } }, 5 * 60 * 1000);
start();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
