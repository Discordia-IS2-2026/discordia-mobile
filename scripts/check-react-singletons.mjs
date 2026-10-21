#!/usr/bin/env node
// Verifica que un bundle de Metro tenga UNA sola copia de react y de react-native,
// y que sea la de discordia-mobile/node_modules. Dos Reacts rompen los hooks
// ("Cannot read property 'useState' of null") apenas abre la app.
//
// Uso: node scripts/check-react-singletons.mjs <bundle.map>
// Lee el source map (la lista `sources`), no el bundle minificado.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SINGLETONS = ['react', 'react-native'];
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const expectedRoot = path.join(projectRoot, 'node_modules');

const mapPath = process.argv[2];
if (!mapPath) {
  console.error('Uso: node scripts/check-react-singletons.mjs <bundle.map>');
  process.exit(2);
}

const { sources = [] } = JSON.parse(readFileSync(mapPath, 'utf8'));
let failed = false;

for (const name of SINGLETONS) {
  // Carpeta del paquete: todo lo que está antes de ".../node_modules/<name>/".
  const marker = `${path.sep}node_modules${path.sep}${name}${path.sep}`;
  const copies = new Set();
  for (const source of sources) {
    // Metro escribe las rutas relativas a la raíz del proyecto con una "/" adelante
    // ("/node_modules/react/index.js", "/../discordia-web/node_modules/..."). Si
    // alguna viniera absoluta y existe tal cual, se usa así.
    const relative = path.join(projectRoot, source);
    const absolute = existsSync(relative) || !existsSync(source) ? relative : source;
    const index = absolute.lastIndexOf(marker);
    if (index !== -1) copies.add(absolute.slice(0, index + marker.length - 1));
  }
  const expected = path.join(expectedRoot, name);
  const ok = copies.size === 1 && copies.has(expected);
  failed ||= !ok;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${copies.size} copia(s)`);
  for (const copy of copies) console.log(`       ${copy}${copy === expected ? '' : '   <- no es la de mobile'}`);
}

process.exit(failed ? 1 : 0);
