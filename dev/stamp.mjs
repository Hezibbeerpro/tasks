// Run after any change to the page: rebuilds adi/index.html from index.html, and gives sw.js
// a new version, so devices fetch the new files.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const at = f => new URL('../' + f, import.meta.url);
/** The second page is the same page one folder down, with its own config and manifest. */
export const adiPage = () => fs.readFileSync(at('index.html'), 'utf8').replace(/\r/g, '')
  .replace(/(href|src)="(icon\.svg|style\.css|app\.js|fonts\/)/g, '$1="../$2');
export function stamp() {
  const sw = fs.readFileSync(at('sw.js'), 'utf8'), hash = createHash('sha256');
  const files = [...sw.match(/FILES = \[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1].replace(/^\.\/$/, '').replace(/^$|\/$/, '$&index.html'));
  for (const f of files) {
    const data = fs.readFileSync(at(f));
    hash.update(f.endsWith('.woff2') ? data : data.toString('utf8').replace(/\r/g, '')); // same on any line ending
  }
  return { sw, version: hash.digest('hex').slice(0, 12) };
}
if (process.argv[1]?.endsWith('stamp.mjs')) {
  fs.writeFileSync(at('adi/index.html'), adiPage());
  const { sw, version } = stamp();
  fs.writeFileSync(at('sw.js'), sw.replace(/VERSION = '[^']*'/, `VERSION = '${version}'`));
  console.log(version);
}
