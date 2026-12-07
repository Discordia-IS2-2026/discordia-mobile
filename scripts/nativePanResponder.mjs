import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

// Exercise the installed RN responder dispatcher and its touch-history math.
// Only strip Flow/module syntax using the existing Expo/Metro Babel toolchain.
// This does not simulate Android's native hit testing or hardware touch input.
export function nativePanResponder() {
  const require = createRequire(import.meta.url);
  const { transformSync } = require('@babel/core');
  const root = join(dirname(require.resolve('react-native/package.json')), 'Libraries/Interaction');
  const cache = new Map();
  const load = (name) => {
    if (cache.has(name)) return cache.get(name);
    const module = { exports: {} };
    cache.set(name, module.exports);
    const { code } = transformSync(readFileSync(join(root, `${name}.js`), 'utf8'), {
      configFile: false, babelrc: false,
      plugins: [require.resolve('babel-plugin-syntax-hermes-parser'), require.resolve('@babel/plugin-transform-flow-strip-types'), require.resolve('@babel/plugin-transform-modules-commonjs')],
    });
    const evaluate = new Function('require', 'module', 'exports', code);
    evaluate((id) => load(id.replace('./', '')), module, module.exports);
    return module.exports;
  };
  return load('PanResponder').default;
}
