// Runs Code.gs outside Google, against an in-memory sheet. Sample data only.
import vm from 'node:vm';
import fs from 'node:fs';

export function load(clock) {
  const store = { CODE: 'TEST-TEST-TEST-TEST' }, sheets = {};
  const makeSheet = () => {
    const s = { cells: [] };
    const range = (r, c, h = 1, w = 1) => {
      const api = {
        setValues(v) { v.forEach((line, i) => line.forEach((x, j) => { (s.cells[r - 1 + i] ??= [])[c - 1 + j] = String(x).replace(/^'/, ''); })); return api; },
        setValue(v) { return api.setValues([[v]]); },
        getDisplayValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => s.cells[r - 1 + i]?.[c - 1 + j] ?? '')),
        setNumberFormat: () => api, setWrap: () => api,
      };
      return api;
    };
    return Object.assign(s, {
      getRange: range,
      getDataRange: () => range(1, 1, s.cells.length, s.cells[0].length),
      deleteRow: r => s.cells.splice(r - 1, 1),
      clearContents: () => { s.cells = []; return s; }, setRightToLeft: () => s, setColumnWidth: () => s,
    });
  };
  const book = { getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = makeSheet()) };
  const ctx = vm.createContext({
    console, JSON,
    SpreadsheetApp: { getActive: () => book, flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => store[k] ?? null, setProperty: (k, v) => { store[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: { formatDate: () => clock.now, getUuid: () => crypto.randomUUID() },
    ContentService: { MimeType: {}, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
  });
  vm.runInContext(fs.readFileSync(new URL('../apps-script/Code.gs', import.meta.url), 'utf8'), ctx);
  const get = n => vm.runInContext(n, ctx);
  const COLS = get('COLS'), keys = Object.keys(COLS);
  const tasks = book.insertSheet('משימות');
  tasks.cells = [keys.map(k => COLS[k])];
  return {
    get, sheets, store, ctx,
    seed: rows => rows.forEach(r => tasks.cells.push(keys.map(k => r[k] ?? ''))),
    post: body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ code: 'test test test test', ...body }) } }).text),
  };
}
