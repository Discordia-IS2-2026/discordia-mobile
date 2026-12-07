// Run against the real module in a running Android development build + Metro.
// Uses ws (already installed by Metro) and TypeScript; installs nothing.
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';
import ts from 'typescript';

const cases = { exports: {} };
const fixture = readFileSync(new URL('./pointFormatting.cases.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(fixture, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
});
new Function('exports', outputText)(cases.exports);

const metro = new URL(process.env.POINTS_METRO_URL ?? 'http://127.0.0.1:8081');
const targets = await (await fetch(new URL('/json/list', metro))).json();
const target = targets.find((entry) => entry.appId === 'com.discordia.mobile');
if (!target) throw new Error('Abrí discordia-mobile en Android con Metro antes de ejecutar esta prueba.');

const expression = `(() => {
  if (typeof HermesInternal === 'undefined') throw new Error('El motor conectado no es Hermes');
  const entry = [...__r.getModules()].find(([, module]) => module.verboseName === 'src/points/state.ts');
  if (!entry) throw new Error('No se encontró el módulo real de puntos en Metro');
  const { pointNumber, pointPrice, pointPackageBonus } = __r(entry[0]);
  const { pointNumberCases, pointPriceCases } = ${JSON.stringify(cases.exports)};
  let checked = 0;
  const equal = (actual, expected) => {
    if (actual !== expected) throw new Error('Esperado ' + expected + '; recibido ' + actual);
    checked++;
  };
  for (const [value, expected] of pointNumberCases) equal(pointNumber(value), expected);
  for (const [value, currency, expected] of pointPriceCases) equal(pointPrice(value, currency), expected);
  equal(pointPackageBonus(
    { points: '9223372036854775807', amountMinor: '100', currency: 'ARS' },
    { points: '1', amountMinor: '100', currency: 'ARS' }
  ), '922337203685477580600');
  let intlBigInt;
  try { intlBigInt = new Intl.NumberFormat('es-AR').format(0n); }
  catch (error) { intlBigInt = String(error); }
  return { checked, runtime: HermesInternal.getRuntimeProperties(), intlBigInt };
})()`;

await new Promise((resolve, reject) => {
  const socket = new WebSocket(target.webSocketDebuggerUrl, { origin: metro.origin });
  const timer = setTimeout(() => finish(new Error('Hermes no respondió en 10 segundos')), 10000);
  function finish(error) {
    clearTimeout(timer);
    socket.close();
    if (error) reject(error);
    else resolve();
  }
  socket.on('error', finish);
  socket.on('open', () => socket.send(JSON.stringify({
    id: 1,
    method: 'Runtime.evaluate',
    params: { expression, returnByValue: true },
  })));
  socket.on('message', (bytes) => {
    const message = JSON.parse(String(bytes));
    if (message.id !== 1) return;
    if (message.error || message.result?.exceptionDetails) {
      finish(new Error(JSON.stringify(message.error ?? message.result.exceptionDetails)));
      return;
    }
    console.log(JSON.stringify(message.result.result.value, null, 2));
    finish();
  });
});
