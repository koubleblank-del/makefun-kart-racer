// Hand-in for Lantern Drift GP (Node 22, standard library
// only). The game is this directory's game/ folder: plain static files a
// desktop browser loads offline. This program copies game/ and
// screenshots/ to /output (or MAKEFUN_OUTPUT_DIR) and writes
// /output/dossier.json with the kit's vendor/makefun-game.ts, unchanged.
// Screenshots are also embedded in screenshots-data.ts so a text-only
// checkout still hands in real renders.
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';
import { embeddedScreenshots } from './screenshots-data.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

console.log('handing in Lantern Drift GP');
mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}
if (readdirSync(join(out, 'screenshots')).filter((n) => !n.startsWith('.')).length === 0) {
  for (const [name, b64] of Object.entries(embeddedScreenshots)) {
    writeFileSync(join(out, 'screenshots', name), Buffer.from(b64, 'base64'));
  }
}

const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('dossier.json written');
} catch (err) {
  if (err instanceof DossierError) console.error(`main.ts: no dossier.json written: ${err.message}`);
  else throw err;
  process.exitCode = 1;
}
