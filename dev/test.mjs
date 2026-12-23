import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './fake.mjs';

const at = now => { const clock = { now }; return Object.assign(load(clock), { clock }); };
const titles = l => l.map(i => i.title);
const on = (task, day) => { const a = at('2026-12-23 10:00'); const t = a.get('readTask')(task, { day: '2026-12-23', min: 600 }); return a.get('occursOn')(t, a.get('num')(day)); };

test('order, waiting and groups', () => {
  const a = at('2026-12-23 10:00');
  a.seed([
    { title: 'timed', date: '2026-12-23', time: '9:00' }, { title: 'plain', date: '23.12' },
    { title: 'old', date: '22/12/2026' }, { title: 'daily', repeat: 'יום', date: '2026-01-01' },
    { title: 'daily7', repeat: 'יום', date: '2026-01-01', time: '07:00', reminders: '07:00, 9:30', remind: 'כן' },
    { title: 'future', date: '2027-01-05' }, { title: 'bare' },
  ]);
  const { view: v } = a.post({ action: 'view' });
  assert.deepEqual(titles(v.today), ['daily7', 'daily', 'old', 'plain', 'bare', 'timed']);
  assert.equal(v.today[2].waiting, '22.12');
  assert.equal(v.today[0].note, 'תזכורת נוספת ב־9:30');
  assert.equal(v.today[0].small, true);
  assert.deepEqual(titles(v.later), ['future']);
  assert.ok(v.today.every(i => i.id));
});

test('daily resets at 02:00, one-time stays 14 days', () => {
  const a = at('2026-12-23 23:00');
  a.seed([{ title: 'd', repeat: 'יום', date: '2026-01-01', id: 'd' }, { title: 'o', date: '2026-12-20', id: 'o' }]);
  a.post({ action: 'done', id: 'd', done: true, occ: '2026-12-23' });
  a.post({ action: 'done', id: 'o', done: true });
  const seen = now => { a.clock.now = now; const v = a.post({ action: 'view' }).view; return [titles(v.today).join(), titles(v.done).sort().join()]; };
  assert.deepEqual(seen('2026-12-24 01:59'), ['', 'd,o']);
  assert.deepEqual(seen('2026-12-24 02:00'), ['d', 'o']);
  assert.deepEqual(seen('2027-01-05 12:00'), ['d', 'o']);
  assert.deepEqual(seen('2027-01-06 12:00'), ['d', '']);
});

test('ticked after midnight belongs to the previous day', () => {
  const a = at('2026-12-24 01:00');
  a.seed([{ title: 'd', repeat: 'יום', date: '2026-01-01', id: 'd' }]);
  a.post({ action: 'done', id: 'd', done: true, occ: '2026-12-23' });
  a.clock.now = '2026-12-24 08:00';
  assert.deepEqual(titles(a.post({ action: 'view' }).view.today), ['d']);
});

test('repeating rules', () => {
  const w = { title: 'x', repeat: 'שבוע', every: '2', days: 'א,ד', date: '2026-12-23' };
  assert.ok(on(w, '2026-12-23')); assert.ok(!on(w, '2026-12-27')); assert.ok(!on(w, '2026-12-30'));
  assert.ok(on(w, '2027-01-03')); assert.ok(on(w, '2027-01-06'));
  const m = { title: 'x', repeat: 'חודש', date: '2026-01-31' };
  assert.ok(on(m, '2026-03-31')); assert.ok(!on(m, '2026-02-28'));
  const nth = { title: 'x', repeat: 'חודש', date: '2026-12-08', monthlyBy: 'אותו יום בשבוע' };
  assert.ok(on(nth, '2027-01-12')); assert.ok(!on(nth, '2027-01-08'));
  const last = { title: 'x', repeat: 'חודש', date: '2026-12-29', monthlyBy: 'אותו יום בשבוע, האחרון בחודש' };
  assert.ok(on(last, '2027-01-26')); assert.ok(!on(last, '2027-01-19'));
  assert.ok(on({ title: 'x', repeat: 'שנה', date: '2024-02-29' }, '2028-02-29'));
  const three = { title: 'x', repeat: 'יום', every: '3', count: '2', date: '2026-12-23' };
  assert.ok(on(three, '2026-12-26')); assert.ok(!on(three, '2026-12-29')); assert.ok(!on(three, '2026-12-24'));
  assert.ok(!on({ title: 'x', repeat: 'יום', date: '2026-12-01', until: '2026-12-10' }, '2026-12-11'));
});

test('every few hours opens again at the next slot', () => {
  const a = at('2026-12-23 08:30');
  a.seed([{ title: 'h', id: 'h', repeat: 'שעות', every: '3', date: '2026-01-01', time: '08:00', untilTime: '20:00' }]);
  const v = now => { a.clock.now = now; return a.post({ action: 'view' }).view; };
  a.post({ action: 'done', id: 'h', done: true, occ: '2026-12-23' });
  assert.equal(v('2026-12-23 10:59').done.length, 1);
  assert.equal(v('2026-12-23 11:00').today[0].time, '11:00');
  assert.equal(v('2026-12-23 23:30').today[0].time, '20:00');
  assert.equal(v('2026-12-24 06:00').today[0].time, '8:00');
});

test('weekly ticked ahead, untick, and next week', () => {
  const a = at('2026-12-23 10:00');
  a.seed([{ title: 'w', id: 'w', repeat: 'שבוע', date: '2026-12-01', days: 'ו' }]);
  assert.equal(a.post({ action: 'view' }).view.later[0].occ, '2026-12-25');
  assert.equal(a.post({ action: 'done', id: 'w', done: true, occ: '2026-12-25' }).view.done.length, 1);
  a.clock.now = '2026-12-24 10:00';
  assert.equal(a.post({ action: 'view' }).view.later[0].occ, '2027-01-01');
  a.clock.now = '2026-12-25 10:00';
  assert.equal(a.post({ action: 'view' }).view.today.length, 0);
  a.clock.now = '2027-01-01 10:00';
  assert.equal(a.post({ action: 'view' }).view.today.length, 1);
});

test('Duet writes only the done stamp', () => {
  const a = at('2026-12-23 10:00');
  a.seed([{ title: 'd', id: 'd', repeat: 'כל יום', date: '2026-01-01', doneAt: '2026-12-23 08:15', doneFor: '2026-12-22' }]);
  assert.deepEqual(titles(a.post({ action: 'view' }).view.done), ['d']);
});

test('add, edit, delete, bad code, bad values', () => {
  const a = at('2026-12-23 10:00');
  assert.equal(a.post({ action: 'view', code: 'x' }).error, 'code');
  let v = a.post({ action: 'add', fields: { title: '=1+1' } }).view;
  assert.equal(v.today[0].title, '=1+1');
  const id = v.today[0].id;
  v = a.post({ action: 'update', id, fields: { title: 'b', date: '2026-12-30' } }).view;
  assert.deepEqual(titles(v.later), ['b']);
  assert.match(a.post({ action: 'update', id, fields: { time: '29:00' } }).message, /שעה/);
  assert.equal(a.post({ action: 'remove', id }).view.later.length, 0);
});

test('unreadable values are reported, not hidden', () => {
  const a = at('2026-12-23 10:00');
  a.seed([{ title: 'x', repeat: 'לפעמים', date: '31.2' }]);
  assert.match(a.post({ action: 'view' }).view.today[0].problem, /תאריך, חזרה/);
});

test('AI answer: applies, and only proposes deletions', () => {
  const a = at('2026-12-23 10:00');
  a.seed([{ title: 'x', id: 'x', date: '2026-12-20' }, { title: 'y', id: 'y', date: '2026-12-20', time: '09:00' }]);
  a.store.ANTHROPIC_API_KEY = 'k';
  const none = Object.fromEntries(a.get('EDITABLE').map(k => [k, '']));
  let sent;
  a.ctx.UrlFetchApp = { fetch: (u, o) => { sent = JSON.parse(o.payload); return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ reply: 'ok', actions: [
    { ...none, type: 'add', id: '', title: 'new', date: '2026-12-25' }, { ...none, type: 'done', id: 'x' },
    { ...none, type: 'update', id: 'y', time: '-' }, { ...none, type: 'remove', id: 'y' }, { ...none, type: 'done', id: 'zzz' }] }) }] }) }; } };
  const r = a.post({ action: 'ai', text: 'hi' });
  assert.deepEqual(titles(r.view.later), ['new']); assert.deepEqual(titles(r.view.done), ['x']);
  assert.equal(r.view.today[0].time, ''); assert.deepEqual(r.confirm, [{ id: 'y', title: 'y' }]);
  assert.match(r.reply, /לא בוצע/); assert.equal(sent.model, 'claude-opus-5-6');
});

test('today tab for Duet', () => {
  const a = at('2026-12-23 10:00');
  a.seed([{ title: 'd', id: 'd', repeat: 'יום', date: '2026-01-01', remind: 'כן' }, { title: 'n', id: 'n', date: '2026-12-23' }]);
  a.ctx.refreshToday();
  const rows = a.sheets['היום'].cells;
  assert.equal(rows[1][3], '08:00'); assert.equal(rows[2][3], ''); assert.equal(rows[1][6], '2026-12-23');
});

test('a date alone, and midnight itself', () => {
  const a = at('2026-12-23 10:00');
  a.seed([{ title: 'd', id: 'd', repeat: 'יום', date: '2026-01-01', doneAt: '2026-12-23 00:00' }]);
  assert.deepEqual(titles(a.post({ action: 'view' }).view.done), ['d']);
  a.clock.now = '2026-12-24 00:00';
  assert.equal(a.post({ action: 'view' }).view.day, '2026-12-23');
});

test('the page was stamped after its last change (node dev/stamp.mjs)', async () => {
  const { sw, version } = (await import('./stamp.mjs')).stamp();
  assert.ok(sw.includes(`VERSION = '${version}'`));
});
