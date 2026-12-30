// Runs Code.gs outside Google, against an in-memory sheet. Sample data only.
import vm from 'node:vm';
import fs from 'node:fs';
import { createHash } from 'node:crypto';

export function load(clock, clientId = 'page.apps.googleusercontent.com') {
  const store = { CODE: 'TEST-TEST-TEST-TEST' }, files = {}, tokens = {}, answers = [], shown = [];
  const makeSheet = () => {
    const s = { cells: [] };
    const range = (r, c, h = 1, w = 1) => {
      const api = {
        setValues(v) { v.forEach((line, i) => line.forEach((x, j) => { (s.cells[r - 1 + i] ??= [])[c - 1 + j] = String(x).replace(/^'/, ''); })); return api; },
        setValue(v) { return api.setValues([[v]]); },
        getDisplayValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => s.cells[r - 1 + i]?.[c - 1 + j] ?? '')),
        setNumberFormat: () => api, setWrap: () => api, setFontWeight: () => api, setBackground: () => api, setDataValidation: () => api,
      };
      return api;
    };
    return Object.assign(s, {
      getRange: range,
      getDataRange: () => range(1, 1, s.cells.length, s.cells[0].length),
      deleteRow: r => s.cells.splice(r - 1, 1),
      clearContents: () => { s.cells = []; return s; }, setRightToLeft: () => s, setColumnWidth: () => s, setFrozenRows: () => s,
      getLastColumn: () => s.cells[0]?.length || 0, getMaxRows: () => 1000,
    });
  };
  const makeBook = id => {
    const sheets = {};
    return (files[id] = {
      sheets, getId: () => id, getUrl: () => 'https://docs.google.com/spreadsheets/d/' + id + '/edit', setSpreadsheetTimeZone() {},
      getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = makeSheet()), getSheets: () => Object.values(sheets),
      deleteSheet: s => { delete sheets[Object.keys(sheets).find(k => sheets[k] === s)]; },
    });
  };
  const book = makeBook('owner-sheet-id-000000000000000'), sheets = book.sheets;
  // The menu's boxes: each takes the next of `answers` (null = closed), and what they said is in `shown`.
  const rule = { requireValueInList: () => rule, setAllowInvalid: () => rule, build() {} };
  const ui = {
    ButtonSet: { OK: 'OK', OK_CANCEL: 'OK_CANCEL', YES_NO: 'YES_NO' }, Button: { OK: 'OK', YES: 'YES' },
    alert: (title, text, set) => { shown.push(text); return set === 'YES_NO' ? answers.shift() : 'OK'; },
    prompt: (title, text) => { shown.push(text); const a = answers.shift(); return { getSelectedButton: () => a === null ? 'CANCEL' : 'OK', getResponseText: () => a }; },
  };
  const ctx = vm.createContext({
    console, JSON,
    SpreadsheetApp: {
      getActive: () => book, flush() {}, getUi: () => ui, newDataValidation: () => rule,
      openById: id => { if (!files[id]) throw new Error('no file ' + id); return files[id]; },
      create: () => { const b = makeBook('new-sheet-id-' + String(Object.keys(files).length).padStart(20, '0')); b.insertSheet('Sheet1'); return b; },
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => store[k] ?? null, setProperty: (k, v) => { store[k] = v; }, getProperties: () => ({ ...store }), deleteProperty: k => { delete store[k]; } }) },
    // What Google would answer about each sign-in is in `tokens`.
    UrlFetchApp: { fetch: url => { const t = tokens[new URL(url).searchParams.get('id_token')]; return { getResponseCode: () => t ? 200 : 400, getContentText: () => JSON.stringify(t || { error: 'invalid_token' }) }; } },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { DigestAlgorithm: {}, computeDigest: (_, text) => [...new Int8Array(createHash('sha256').update(text).digest())], formatDate: () => clock.now, getUuid: () => crypto.randomUUID() },
    ContentService: { MimeType: {}, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
  });
  vm.runInContext(fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8').replace(/GOOGLE_CLIENT_ID = '[^']*'/, "GOOGLE_CLIENT_ID = '" + clientId + "'"), ctx);
  const get = n => vm.runInContext(n, ctx);
  const COLS = get('COLS'), keys = Object.keys(COLS);
  const tasks = book.insertSheet('משימות');
  tasks.cells = [keys.map(k => COLS[k])];
  return {
    get, sheets, files, store, tokens, ctx, answers, shown,
    seed: rows => rows.forEach(r => tasks.cells.push(keys.map(k => r[k] ?? ''))),
    post: body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ code: 'test test test test', ...body }) } }).text),
  };
}
