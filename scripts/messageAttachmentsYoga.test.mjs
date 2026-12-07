import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const mobile = fileURLToPath(new URL('../', import.meta.url));
const yoga = join(mobile, 'node_modules/react-native/ReactCommon/yoga');
const cppFiles = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const path = join(directory, entry.name);
  return entry.isDirectory() ? cppFiles(path) : path.endsWith('.cpp') ? [path] : [];
});

test('native Yoga preserves attachment viewports, overlays and hit areas in channels and DMs', { timeout: 120_000 }, (t) => {
  const compiler = process.env.CXX || 'c++';
  const available = spawnSync(compiler, ['--version'], { encoding: 'utf8' });
  if (available.error?.code === 'ENOENT') {
    t.skip('Requires a C++20 compiler (CXX or c++); no packages are downloaded.');
    return;
  }
  assert.equal(available.status, 0, available.stderr || String(available.error));
  const directory = mkdtempSync(join(tmpdir(), 'discordia-attachments-yoga-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const binary = join(directory, process.platform === 'win32' ? 'layout.exe' : 'layout');
  const compiled = spawnSync(compiler, [
    '-std=c++20', '-O0', '-I', yoga,
    join(mobile, 'scripts/fixtures/messageAttachments.yoga.cpp'),
    ...cppFiles(join(yoga, 'yoga')), '-o', binary,
  ], { encoding: 'utf8', timeout: 110_000 });
  assert.equal(compiled.status, 0, compiled.stderr || String(compiled.error));

  const broken = spawnSync(binary, ['stretch'], { encoding: 'utf8', timeout: 5000 });
  assert.equal(broken.status, 1, 'The old stretch layout must fail the positive-bounds assertions');
  assert.match(broken.stderr, /non-positive bounds 240\.00x0\.00/);

  // Read the actual list settings. Removing the production fix must fail this
  // native regression even if DOM adapters continue to render/click the tile.
  const source = readFileSync(join(mobile, 'src/components/MessageAttachments.tsx'), 'utf8');
  const list = source.match(/list:\s*\{([^}]+)\}/)?.[1];
  assert.ok(list, 'Attachment list style must be identifiable');
  assert.match(list, /flexDirection:\s*['"]row['"]/);
  assert.match(list, /flexWrap:\s*['"]wrap['"]/);
  const alignItems = list.match(/alignItems:\s*['"]([^'"]+)['"]/)?.[1] ?? 'stretch';
  const result = spawnSync(binary, [alignItems], { encoding: 'utf8', timeout: 5000 });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Control reproduced: row=314x160 tile=240x0/);
  assert.match(result.stdout, /Verified 108 native layout cases/);
  t.diagnostic(result.stdout.trim());
});
