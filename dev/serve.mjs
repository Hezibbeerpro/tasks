// Local preview: the real page and the real Code.gs over a sample in-memory sheet.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { load } from './fake.mjs';
const root = path.resolve(import.meta.dirname, '..');
const clock = { get now() { return new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Jerusalem' }).slice(0, 16); } };
const back = load(clock), iso = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
back.seed([
  { title: 'להשקות את העציצים', repeat: 'יום', date: iso(-30), time: '07:00', reminders: '07:00, 09:30', remind: 'כן' },
  { title: 'מתיחות', repeat: 'יום', date: iso(-30) },
  { title: 'לשתות מים', repeat: 'שעות', every: '3', date: iso(-30), time: '08:00', untilTime: '20:00' },
  { title: 'להדפיס טופס', date: iso(0), links: 'הטופס | https://example.com/form' }, { title: 'להחזיר ספר לספרייה', date: iso(-1) },
  { title: 'לכתוב מייל', date: iso(0), time: '09:00' }, { title: 'לחדש ביטוח', date: iso(4), note: 'להשוות מחירים', links: 'השוואה | https://example.com/a\nhttps://www.example.org/very/long' },
  { title: 'לנקות מסננים', repeat: 'חודש', date: iso(-20) }, { title: 'לקנות נורה', date: iso(-3), doneAt: iso(-1) + ' 10:00' },
]);
const types = { '.woff2': 'font/woff2', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
// A second person, added through the real menu function.
back.answers.push('דוגמה', '', 'NO'); back.ctx.addUser();
const second = back.get('added()')[0].code;
back.post({ code: second, action: 'add', fields: { title: 'לדוגמה, משתמש שני' } });
back.answers.push('נועם', 'דנה'); back.ctx.setupTogether();
// GOOGLE=some-id shows the button; a sign-in with the made-up token 'sample' is the first person's.
back.tokens.sample = { aud: 'page.apps.googleusercontent.com', iss: 'accounts.google.com', exp: '9999999999', email: 'noam@example.com', email_verified: 'true' };
back.answers.push('הגיליון הזה', 'noam@example.com'); back.ctx.connectGoogle();
const give = (code, title, who, more) => back.post({ ...(code ? { code } : {}), action: 'add', shared: true, fields: { title, who, ...more } });
give('', 'לקבוע תור לטכנאי', ''); give(second, 'להזמין מתנה', 'נועם'); give('', 'לשלם חשבון', 'דנה', { date: iso(3) }); give('', 'לסדר את המחסן', 'שנינו');
http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (req.method === 'POST') {
    let body = ''; req.on('data', d => { body += d; });
    req.on('end', () => setTimeout(() => res.end(back.ctx.doPost({ postData: { contents: body } }).text), 1500));
    return;
  }
  if (url === '/config.js' && !process.env.REAL) { res.setHeader('Content-Type', 'text/javascript'); return res.end("window.TASKS_API='/api';window.GOOGLE_CLIENT_ID='" + (process.env.GOOGLE || '') + "'"); }
  const file = path.join(root, url.endsWith('/') ? url + 'index.html' : url);
  if (!types[path.extname(file)] || !file.startsWith(root) || !fs.existsSync(file)) { res.statusCode = 404; return res.end(); }
  res.setHeader('Content-Type', types[path.extname(file)] + ';charset=utf-8');
  res.end(fs.readFileSync(file));
}).listen(4173, 'localhost', () => console.log('http://localhost:4173  code: TEST-TEST-TEST-TEST  second person: ' + second));
