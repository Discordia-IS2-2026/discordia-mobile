#!/usr/bin/env node
// Verifica que un bundle de Metro tenga UNA sola copia de react y de react-native,
// y que sea la que resuelve mobile: mobile/node_modules o, si npm workspaces lo
// hoisteó, discordia/node_modules. Dos Reacts rompen los hooks ("Cannot read
// property 'useState' of null") apenas abre la app.
//
// Uso: node scripts/check-react-singletons.mjs <bundle.map>
// Lee el source map (la lista `sources`), no el bundle minificado.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SINGLETONS = ['react', 'react-native'];
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const monorepoRoot = path.resolve(projectRoot, '..');

// Mismo orden que la resolución jerárquica de Metro desde index.ts de mobile:
// primero el node_modules del proyecto, después el de la raíz.
function expectedPackageDir(name) {
  const candidates = [
    path.join(projectRoot, 'node_modules', name),
    path.join(monorepoRoot, 'node_modules', name),
  ];
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) {
    console.error(`No se encontró ${name} en ${candidates.join(' ni en ')}. Corré npm install en discordia/.`);
    process.exit(1);
  }
  return found;
}

// Metro escribe las rutas del source map relativas a la raíz desde la que sirvió
// el bundle. En un workspace esa raíz es discordia/, así que pueden venir
// "/node_modules/react-native/..." o "/discordia-mobile/node_modules/react/...".
// Probamos ambas raíces y, si la ruta fuera absoluta de verdad, la usamos tal cual.
function resolveSource(source) {
  if (path.isAbsolute(source) && existsSync(source)) return source;
  const stripped = source.replace(/^[/\\]+/, '');
  for (const base of [projectRoot, monorepoRoot]) {
    const candidate = path.join(base, stripped);
    if (existsSync(candidate)) return candidate;
  }
  return path.join(monorepoRoot, stripped);
}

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
    const absolute = resolveSource(source);
    const index = absolute.lastIndexOf(marker);
    if (index !== -1) copies.add(absolute.slice(0, index + marker.length - 1));
  }
  const expected = expectedPackageDir(name);
  const ok = copies.size === 1 && copies.has(expected);
  failed ||= !ok;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${copies.size} copia(s)`);
  for (const copy of copies) console.log(`       ${copy}${copy === expected ? '' : '   <- no es la que resuelve mobile'}`);
}

process.exit(failed ? 1 : 0);
