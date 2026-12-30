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

test('star: kept in the sheet, and off again', () => {
  const a = at('2026-12-23 10:00');
  a.seed([{ title: 'x', id: 'x', date: '2026-12-23' }]);
  const of = r => r.view.today[0].star;
  assert.equal(of(a.post({ action: 'view' })), false);
  assert.equal(of(a.post({ action: 'update', id: 'x', fields: { star: 'כן' } })), true);
  assert.equal(of(a.post({ action: 'update', id: 'x', fields: { title: 'y' } })), true);
  assert.equal(of(a.post({ action: 'update', id: 'x', fields: { star: '' } })), false);
});

test('a sheet from before stars and links gets the columns by itself', () => {
  const a = at('2026-12-23 10:00');
  a.seed([{ title: 'x', id: 'x', date: '2026-12-23' }]);
  const cells = a.sheets['משימות'].cells;
  cells.forEach(l => l.splice(-2));
  a.post({ action: 'view' });
  a.post({ action: 'update', id: 'x', fields: { star: 'כן' } });
  assert.deepEqual(cells[0].slice(-2), ['כוכב', 'לינקים']); assert.equal(cells[0].length, 19); assert.equal(cells[1][17], 'כן');
  assert.ok(a.sheets['הוראות לקלוד דואט'].cells.some(l => /כוכב/.test(l[0])));
});

test('days written as words', () => {
  assert.equal(on({ title: 'x', repeat: 'שבוע', days: 'שלישי', date: '2026-12-01' }, '2026-12-22'), true);
  assert.equal(on({ title: 'x', repeat: 'שבוע', days: 'שלישי', date: '2026-12-01' }, '2026-12-23'), false);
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

test('each entry code reaches only its own sheet', () => {
  const a = at('2026-12-23 10:00');
  a.seed([{ title: 'owner task', id: 'mine' }]);
  a.answers.push('Dana', '', 'NO'); a.ctx.addUser();
  const dana = a.get('added()')[0], hers = body => a.post({ code: dana.code, ...body });
  assert.deepEqual(Object.keys(a.files[dana.sheet].sheets).sort(), ['היום', 'הוראות לקלוד דואט', 'משימות'].sort());
  assert.ok(a.shown.at(-1).includes(dana.code));
  assert.deepEqual(hers({ action: 'view' }).view.today, []);
  assert.deepEqual(titles(hers({ action: 'add', fields: { title: 'her task' } }).view.today), ['her task']);
  const v = a.post({ action: 'view' }).view;
  assert.deepEqual(titles(v.today), ['owner task']);
  assert.equal(v.school, true);
  assert.equal(hers({ action: 'view' }).view.school, false);
  for (const action of ['done', 'update', 'remove']) assert.equal(hers({ action, id: 'mine', done: true, fields: { title: 'x' } }).error, 'failed');
  assert.deepEqual(titles(a.post({ action: 'view' }).view.today), ['owner task']);
  a.get('refreshToday')();
  assert.equal(a.sheets['היום'].cells[1][1], 'owner task');
  assert.equal(a.files[dana.sheet].sheets['היום'].cells[1][1], 'her task');
  for (const code of ['', null, undefined, 'WRONG']) assert.equal(a.post({ code, action: 'view' }).error, 'code');
});

test('people: existing sheet, new code, removal', () => {
  const a = at('2026-12-23 10:00');
  a.answers.push('Dana', '', 'YES'); a.ctx.addUser();
  const first = a.get('added()')[0];
  a.post({ code: first.code, action: 'add', fields: { title: 'kept' } });
  a.answers.push('Dana'); a.ctx.addUser();                          // name taken
  a.answers.push('Noa', a.files[first.sheet].getUrl()); a.ctx.addUser(); // sheet taken
  a.answers.push('Noa', 'not a link'); a.ctx.addUser();
  a.answers.push('Noa', null); a.ctx.addUser();                     // closed the box
  assert.equal(a.get('added()').length, 1);
  a.answers.push('Dana', 'YES'); a.ctx.replaceCode();
  assert.equal(a.post({ code: first.code, action: 'view' }).error, 'code');
  assert.deepEqual(titles(a.post({ code: a.get('added()')[0].code, action: 'view' }).view.today), ['kept']);
  a.answers.push('NO'); a.ctx.removeUser();
  assert.equal(a.get('added()').length, 1);
  const code = a.get('added()')[0].code;
  a.answers.push('YES'); a.ctx.removeUser();
  assert.equal(a.post({ code, action: 'view' }).error, 'code');
  a.answers.push('Dana again', a.files[first.sheet].getUrl(), 'YES'); a.ctx.addUser(); // her tasks were kept
  assert.deepEqual(titles(a.post({ code: a.get('added()')[0].code, action: 'view' }).view.today), ['kept']);
  assert.equal(a.answers.length, 0);
});

test("one person's missing sheet does not stop the others", () => {
  const a = at('2026-12-23 10:00');
  for (const n of ['A', 'B']) { a.answers.push(n, '', 'NO'); a.ctx.addUser(); }
  const [x, y] = a.get('added()');
  a.post({ code: y.code, action: 'add', fields: { title: 'b task' } });
  a.files[y.sheet].sheets['היום'].cells = []; delete a.files[x.sheet];
  assert.throws(() => a.get('refreshToday')(), /A: /);
  assert.equal(a.files[y.sheet].sheets['היום'].cells[1][1], 'b task');
});

test('links: up to three, names optional, only web addresses', () => {
  const a = at('2026-12-23 10:00');
  a.seed([{ title: 'x', id: 'x', date: '2026-12-23', links: 'Menu | https://a.example/1, https://b.example/2\nhttps://c.example\nhttps://d.example' },
    { title: 'bad', id: 'bad', date: '2026-12-23', links: 'nothing here' }]);
  const { view } = a.post({ action: 'view' });
  assert.equal(view.links, true);
  assert.deepEqual(view.today[0].links, [{ name: 'Menu', url: 'https://a.example/1' }, { name: '', url: 'https://b.example/2' }, { name: '', url: 'https://c.example' }]);
  assert.match(view.today[1].problem, /לינקים/); assert.deepEqual(view.today[1].links, []);
  const set = links => a.post({ action: 'update', id: 'bad', fields: { links } });
  const long = 'https://a.example/' + 'q'.repeat(1500);
  assert.deepEqual(set('Two words | ' + long + '\nhttps://b.example/?a=1,2|3').view.today[1].links, [{ name: 'Two words', url: long }, { name: '', url: 'https://b.example/?a=1,2|3' }]);
  assert.match(set('javascript:alert(1)').message, /לינקים/);
  assert.match(set('https://a.b https://a.b https://a.b https://a.b').message, /לינקים/);
  assert.deepEqual(set('').view.today[1].links, []);
});

test('links: on shared tasks too, also in a shared sheet made before them', () => {
  const { me, her, add, shared } = couple();
  const cells = shared()['משימות'].cells, i = cells[0].indexOf('לינקים');
  cells[0].splice(i, 1);
  const x = add(me, 'x', 'Dana');
  me({ action: 'update', id: x.id, fields: { links: 'https://a.example' } });
  assert.equal(get(her({ action: 'view' }), x.id).links[0].url, 'https://a.example');
  assert.equal(get(her({ action: 'view' }), x.id).who, 'Dana');
});

function couple() {
  const a = at('2026-12-23 10:00');
  a.answers.push('Dana', '', 'NO'); a.ctx.addUser();
  a.answers.push('Noam', 'Dana'); a.ctx.setupTogether();
  const code = a.get('added()')[0].code, me = b => a.post(b), her = b => a.post({ code, ...b });
  const add = (from, title, who, more) => { const r = from({ action: 'add', shared: true, fields: { title, who, ...more } }); return all(r.view).find(i => i.title === title); };
  return { a, code, me, her, add, shared: () => a.files[JSON.parse(a.store.TOGETHER).sheet].sheets };
}
const all = v => [...v.today, ...v.later, ...v.done];
const get = (r, id) => all(r.view).find(i => i.id === id);

test('together: one task, in both boxes, mine only for who does it', () => {
  const { a, me, her, add, shared } = couple();
  assert.deepEqual(Object.keys(shared()).sort(), ['הוראות לקלוד דואט', 'משימות'].sort());
  me({ action: 'add', fields: { title: 'private' } });
  const x = add(me, 'x', 'Dana'), y = add(me, 'y', ''), z = add(her, 'z', 'שנינו');
  assert.match(x.id, /^s-/);
  const mine = r => all(r.view).filter(i => !i.shared || i.mine).map(i => i.title).sort().join();
  assert.equal(mine(me({ action: 'view' })), 'private,z'); assert.equal(mine(her({ action: 'view' })), 'x,z');
  assert.ok(!titles(all(her({ action: 'view' }).view)).includes('private'));
  assert.equal(get(her({ action: 'view' }), x.id).fresh, true); assert.equal(get(me({ action: 'view' }), z.id).fresh, true);
  assert.equal(get(me({ action: 'seen', id: z.id }), z.id).fresh, false); assert.equal(get(her({ action: 'view' }), x.id).fresh, true);
  // whoever ticks it closes it for both, and is written down
  const seen = get(me({ action: 'done', id: x.id, done: true }), x.id);
  assert.equal(seen.by, 'Noam'); assert.ok(titles(her({ action: 'view' }).view.done).includes('x'));
  assert.equal(get(her({ action: 'done', id: x.id, done: false }), x.id).by, '');
  assert.equal(get(her({ action: 'take', id: y.id }), y.id).mine, true);
  assert.match(me({ action: 'take', id: y.id }).message, /Dana/);
  assert.match(me({ action: 'update', id: y.id, fields: { who: 'Someone' } }).message, /מבצע/);
  const back = her({ action: 'update', id: y.id, fields: { who: 'Noam', title: 'y2' } });
  assert.equal(get(back, y.id).mine, false); assert.equal(get(me({ action: 'view' }), y.id).fresh, true);
  assert.equal(get(me({ action: 'update', id: z.id, fields: { star: 'כן' } }), z.id).star, true);
  assert.equal(get(her({ action: 'view' }), z.id).star, false);
  assert.equal(get(her({ action: 'update', id: z.id, fields: { star: 'כן' } }), z.id).star, true);
  assert.equal(get(me({ action: 'update', id: z.id, fields: { star: '' } }), z.id).star, false);
  assert.equal(get(her({ action: 'view' }), z.id).star, true);
  me({ action: 'remove', id: z.id });
  assert.equal(get(her({ action: 'view' }), z.id), undefined);
});

test('together: today tabs, guides, repeats, unknown names', () => {
  const { a, me, her, add, shared } = couple();
  add(me, 'hers', 'Dana', { repeat: 'יום', remind: 'כן' }); add(me, 'free', '');
  a.ctx.refreshToday();
  const rows = s => s['היום'].cells.slice(1).map(l => l[1]);
  const dana = a.files[a.get('added()')[0].sheet].sheets;
  assert.deepEqual(rows(dana), ['hers']); assert.deepEqual(rows(a.sheets), []);
  for (const s of [a.sheets, dana]) assert.ok(s['הוראות לקלוד דואט'].cells.some(l => l[0].includes('docs.google.com')));
  const id = all(her({ action: 'view' }).view).find(i => i.title === 'hers').id;
  her({ action: 'done', id, done: true, occ: '2026-12-23' });
  a.clock.now = '2026-12-24 08:00';
  assert.ok(titles(her({ action: 'view' }).view.today).includes('hers'));
  const cells = shared()['משימות'].cells, who = cells[0].indexOf('מבצע');
  cells[2][who] = 'Dan';
  const bad = all(me({ action: 'view' }).view).find(i => i.title === 'free');
  assert.match(bad.problem, /מבצע/); assert.equal(bad.who, '');
  assert.equal(all(me({ action: 'view' }).view).filter(i => i.problem).length, 1);
});

test('together: a third person sees nothing, renaming keeps tasks, a lost sheet hurts nobody', () => {
  const { a, me, her, add } = couple();
  add(me, 'x', 'Dana'); add(me, 'b', 'שנינו');
  a.answers.push('Third', '', 'NO'); a.ctx.addUser();
  const code = a.get('added()')[1].code, third = b => a.post({ code, ...b });
  const v = third({ action: 'view' }).view;
  assert.equal(v.together, undefined); assert.equal(all(v).length, 0);
  assert.equal(third({ action: 'add', shared: true, fields: { title: 'q' } }).error, 'failed');
  assert.equal(third({ action: 'remove', id: all(me({ action: 'view' }).view)[0].id }).error, 'failed');
  const sheet = JSON.parse(a.store.TOGETHER).sheet;
  a.answers.push('N', 'D'); a.ctx.setupTogether();
  assert.equal(JSON.parse(a.store.TOGETHER).sheet, sheet);
  assert.deepEqual(her({ action: 'view' }).view.today.map(i => i.who), ['D', 'שנינו']);
  assert.ok(her({ action: 'view' }).view.today.every(i => i.mine));
  a.answers.push('Same', 'Same'); a.ctx.setupTogether();
  assert.equal(me({ action: 'view' }).view.together.me, 'N');
  me({ action: 'add', fields: { title: 'private' } });
  delete a.files[sheet];
  const left = me({ action: 'view' }).view;
  assert.deepEqual(titles(left.today), ['private']); assert.match(left.together.error, /לא נפתח/);
  assert.equal(me({ action: 'add', shared: true, fields: { title: 'q' } }).error, 'failed');
  assert.throws(() => a.ctx.refreshToday(), /לא נפתח/);
  assert.equal(a.sheets['היום'].cells[1][1], 'private');
});

test('together: rows copied between sheets get ids of their own', () => {
  const { a, me, add, shared } = couple();
  me({ action: 'add', fields: { title: 'mine' } }); add(me, 'ours', 'Noam');
  const ours = shared()['משימות'].cells, own = a.sheets['משימות'].cells;
  ours.push([...own[1], '', '', '']); own.push(ours[1].slice(0, 19));
  const ids = all(me({ action: 'view' }).view).map(i => i.id);
  assert.equal(ids.length, 4); assert.equal(new Set(ids).size, 4); assert.equal(ids.filter(i => i.startsWith('s-')).length, 2);
});

test('google: only a connected account, only a sign-in meant for this page', () => {
  const a = at('2026-12-23 10:00');
  a.seed([{ title: 'owner task', id: 'mine' }]);
  a.answers.push('Dana', '', 'NO'); a.ctx.addUser();
  const token = (email, more) => { const id = 't' + Math.random(); a.tokens[id] = { aud: 'page.apps.googleusercontent.com', iss: 'https://accounts.google.com', exp: String(Date.now() / 1000 + 3600), email, email_verified: 'true', ...more }; return id; };
  const enter = credential => a.post({ code: null, action: 'google', credential });
  assert.match(enter(token('no.am@gmail.com')).message, /לא מחובר/);
  a.answers.push('הגיליון הזה', 'no.am@gmail.com'); a.ctx.connectGoogle();
  a.answers.push('Dana', 'Dana@example.com'); a.ctx.connectGoogle();
  const mine = enter(token('Noam@gmail.com')), hers = enter(token('dana@example.com'));
  assert.deepEqual(titles(mine.view.today), ['owner task']); assert.deepEqual(hers.view.today, []); assert.equal(hers.view.school, false);
  assert.match(mine.key, /^g-[0-9a-f]{64}$/); assert.ok(!JSON.stringify(a.store).includes(mine.key));
  const view = key => a.post({ code: key, action: 'view' });
  assert.deepEqual(titles(view(mine.key).view.today), ['owner task']); assert.deepEqual(view(hers.key).view.today, []);
  assert.equal(a.post({ code: hers.key, action: 'remove', id: 'mine' }).error, 'failed');
  for (const bad of [{ aud: 'other-page' }, { iss: 'https://evil.example' }, { exp: '1' }, { email_verified: 'false' }]) assert.match(enter(token('noam@gmail.com', bad)).message, /לא אושרה/);
  for (const t of ['made-up', '', undefined]) assert.match(enter(t).message, /לא אושרה/);
  for (const k of ['g-', 'g-' + '0'.repeat(64), mine.key.toUpperCase()]) assert.equal(view(k).error, 'code');
  assert.ok(view('test test test test').view); // the code still works
  // the address of one person cannot open two lists
  a.answers.push('Dana', 'noam@gmail.com'); a.ctx.connectGoogle(); assert.match(a.shown.at(-1), /משתמש אחר/);
  a.answers.push('Dana', 'not mail'); a.ctx.connectGoogle(); assert.match(a.shown.at(-1), /לא כתובת/);
  // leaving, disconnecting, replacing the code and removing each close the door
  const second = enter(token('noam@gmail.com')).key;
  a.post({ code: mine.key, action: 'leave' }); assert.equal(view(mine.key).error, 'code'); assert.ok(view(second).view);
  a.answers.push('הגיליון הזה', ''); a.ctx.connectGoogle(); assert.equal(view(second).error, 'code'); assert.ok(view(hers.key).view);
  assert.match(enter(token('noam@gmail.com')).message, /לא מחובר/); assert.match(enter(token('')).message, /לא מחובר/);
  a.answers.push('Dana', 'YES'); a.ctx.replaceCode(); assert.equal(view(hers.key).error, 'code');
  const again = enter(token('dana@example.com')).key; assert.ok(view(again).view);
  const s = Object.keys(a.store).find(k => k.startsWith('SESSION:')); a.store[s] = JSON.stringify({ ...JSON.parse(a.store[s]), at: Date.now() - 401 * 864e5 });
  assert.equal(view(again).error, 'code');
  const last = enter(token('dana@example.com')).key; assert.equal(Object.keys(a.store).filter(k => k.startsWith('SESSION:')).length, 1);
  a.answers.push('YES'); a.ctx.removeUser(); assert.equal(view(last).error, 'code'); assert.match(enter(token('dana@example.com')).message, /לא מחובר/);
  assert.equal(a.answers.length, 0);
  const off = load({ now: '2026-12-23 10:00' }, ''); assert.match(off.post({ action: 'google', credential: 'x' }).message, /לא הוגדרה/);
});

test('the page and the script name the same Google client', async () => {
  const fs = await import('node:fs'), read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').match(/GOOGLE_CLIENT_ID = '([^']*)'/)[1];
  assert.equal(read('config.js'), read('apps-script/Code.gs'));
});

test('people: picked by number, or by name as it was copied', () => {
  const a = at('2026-12-23 10:00');
  a.answers.push('Dana', '', 'NO'); a.ctx.addUser();
  const pick = v => { a.answers.push(v); return a.get('(v => (pickUser("t", users()) || {}).name)')(); };
  assert.equal(pick('1'), 'הגיליון הזה'); assert.equal(pick(' 2. '), 'Dana'); assert.equal(pick('dana'), 'Dana');
  assert.equal(pick('\u200f"הגיליון הזה"\u2069'), 'הגיליון הזה');
  for (const bad of ['3', '0', '', 'Noa', null]) assert.equal(pick(bad), undefined);
});

test('move: private to shared and back, with everything on it', () => {
  const { a, me, her, add, shared } = couple();
  a.seed([{ title: 'x', id: 'x', date: '2026-12-01', repeat: 'שבוע', days: 'ג', time: '09:00', note: 'n', links: 'M | https://a.example', remind: 'כן', reminders: '08:00', star: 'כן', doneAt: '2026-12-22 09:00' },
    { title: 'stays', id: 'stays', date: '2026-12-23' }]);
  const own = () => a.sheets['משימות'].cells.slice(1).map(l => l[0]), ours = () => shared()['משימות'].cells.slice(1).map(l => l[0]);
  const before = get(me({ action: 'view' }), 'x');
  let i = get(me({ action: 'move', id: 'x', shared: true, fields: { title: 'x2', who: 'Dana' } }), 's-x');
  assert.deepEqual(own(), ['stays']); assert.deepEqual(ours(), ['x2']);
  assert.deepEqual([i.shared, i.who, i.mine, i.star, i.fresh], [true, 'Dana', false, true, false]);
  for (const k of ['repeat', 'time', 'note', 'links', 'remind', 'date', 'doneAt']) assert.deepEqual(i[k], before[k], k);
  const hers = get(her({ action: 'view' }), 's-x');
  assert.deepEqual([hers.mine, hers.fresh, hers.star], [true, true, false]);
  // a tick sent with the old id still lands, and so does the same move sent again
  assert.equal(get(me({ action: 'done', id: 'x', done: true, occ: i.occ }), 's-x').by, 'Noam');
  me({ action: 'move', id: 'x', shared: true, fields: { title: 'x2', who: 'שנינו' } });
  assert.deepEqual(ours(), ['x2']); assert.equal(get(her({ action: 'view' }), 's-x').mine, true);
  // whoever takes it back has it alone
  i = get(her({ action: 'move', id: 's-x', shared: false, fields: { title: 'x3' } }), 'x');
  assert.equal(i.shared, undefined); assert.equal(i.star, false); assert.deepEqual(ours(), []);
  assert.equal(all(me({ action: 'view' }).view).length, 1);
  assert.match(me({ action: 'done', id: 's-x', done: true }).message, /לא קיימת/);
  // back to its owner keeps the owner's star
  const y = add(me, 'y', 'Noam', { star: '' }); me({ action: 'update', id: y.id, fields: { star: 'כן' } });
  assert.equal(get(me({ action: 'move', id: y.id, shared: false, fields: {} }), y.id.slice(2)).star, true);
});

test('move: refused values change nothing, half a move is finished by the next try, no pair no move', () => {
  const { a, me, add, shared } = couple();
  const id = all(me({ action: 'add', fields: { title: 'x' } }).view)[0].id;
  assert.match(me({ action: 'move', id, shared: true, fields: { who: 'Someone' } }).message, /מבצע/);
  assert.match(me({ action: 'move', id, shared: true, fields: { title: '' } }).message, /שם/);
  assert.equal(shared()['משימות'].cells.length, 1); assert.equal(a.sheets['משימות'].cells.length, 2);
  const sheet = a.sheets['משימות'], cut = sheet.deleteRow;
  sheet.deleteRow = () => { throw new Error('Google'); };
  assert.match(me({ action: 'move', id, shared: true, fields: { who: 'Noam' } }).message, /Google/);
  assert.equal(all(me({ action: 'view' }).view).length, 2); // twice for a moment, never lost
  sheet.deleteRow = cut;
  assert.equal(all(me({ action: 'move', id, shared: true, fields: { who: 'Noam' } }).view).length, 1);
  const b = at('2026-12-23 10:00'); b.seed([{ title: 'z', id: 'z', date: '2026-12-23' }]);
  assert.equal(b.post({ action: 'move', id: 'z', shared: true, fields: {} }).error, 'failed');
  assert.equal(b.post({ action: 'view' }).view.today.length, 1);
});

test('the page was stamped after its last change (node dev/stamp.mjs)', async () => {
  const { sw, version } = (await import('./stamp.mjs')).stamp();
  assert.ok(sw.includes(`VERSION = '${version}'`));
});
