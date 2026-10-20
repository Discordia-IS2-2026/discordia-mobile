import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const URL_VARIABLES = [
  'EXPO_PUBLIC_API_URL',
  'EXPO_PUBLIC_MESSAGING_URL',
  'EXPO_PUBLIC_NOTIFICATIONS_URL',
  'EXPO_PUBLIC_RABBITMQ_WS_URL',
];

// Hermes conserva estas URLs literales en su tabla de strings. Revisamos el APK
// final, no el log ni el sourcemap, que podrían pertenecer a otra compilación.
export function verifyBackendBundle(bundle, environment) {
  for (const name of URL_VARIABLES) {
    const expected = environment[name];
    if (!expected) throw new Error(`Falta configurar ${name}.`);
    if (!bundle.includes(Buffer.from(expected))) {
      throw new Error(
        `El APK no contiene ${name}=${expected}. El bundle no corresponde al entorno solicitado.`,
      );
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const apkPath = process.argv[2];
    if (!apkPath) throw new Error('Uso: node scripts/verify-apk-backend.mjs ruta/al.apk');
    const bundle = execFileSync('unzip', ['-p', apkPath, 'assets/index.android.bundle'], {
      maxBuffer: 32 * 1024 * 1024,
    });
    verifyBackendBundle(bundle, process.env);
    console.log('[apk] URLs verificadas dentro del APK.');
  } catch (error) {
    console.error(`[apk] ${error.message}`);
    process.exitCode = 1;
  }
}
