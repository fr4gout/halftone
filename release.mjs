// node release.mjs, after a signed build. Collects what a GitHub release needs: the installer and latest.json, which running copies look for.
// Signed build: TAURI_SIGNING_PRIVATE_KEY=<path to key> cargo tauri build --config "{\"bundle\":{\"createUpdaterArtifacts\":true}}"
import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const at = p => new URL(p, import.meta.url), { version } = JSON.parse(readFileSync(at('tauri.conf.json')));
const name = `Halftone_${version}_x64-setup.exe`, built = at(`target/release/bundle/nsis/${name}`);
mkdirSync(at('release'), { recursive: true }); copyFileSync(built, at(`release/${name}`));
writeFileSync(at('release/latest.json'), JSON.stringify({
  version, pub_date: new Date().toISOString(),
  platforms: { 'windows-x86_64': { signature: readFileSync(at(`target/release/bundle/nsis/${name}.sig`), 'utf8').trim(), url: `https://github.com/fr4gout/halftone/releases/download/v${version}/${name}` } },
}, null, 2));
console.log(name, 'SHA-256', createHash('sha256').update(readFileSync(built)).digest('hex'));
