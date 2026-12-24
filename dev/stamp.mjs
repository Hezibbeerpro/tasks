// Run after any change to the page: gives sw.js a new version, so devices fetch the new files.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const at = f => new URL('../' + f, import.meta.url);
export function stamp() {
  const sw = fs.readFileSync(at('sw.js'), 'utf8'), hash = createHash('sha256');
  const files = [...sw.match(/FILES = \[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1] === './' ? 'index.html' : m[1]);
  for (const f of files) {
    const data = fs.readFileSync(at(f));
    hash.update(f.endsWith('.woff2') ? data : data.toString('utf8').replace(/\r/g, '')); // same on any line ending
  }
  return { sw, version: hash.digest('hex').slice(0, 12) };
}
if (process.argv[1]?.endsWith('stamp.mjs')) {
  const { sw, version } = stamp();
  fs.writeFileSync(at('sw.js'), sw.replace(/VERSION = '[^']*'/, `VERSION = '${version}'`));
  console.log(version);
}
