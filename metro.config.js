// Metro config para que Expo resuelva el monorepo:
// - watchFolders incluye la raíz de discordia/ (para ver packages/discordia-core).
// - nodeModulesPaths incluye las dependencias hoisted en la raíz.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '..');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [monorepoRoot];

config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'discordia-web/node_modules'),
];

config.resolver.disableHierarchicalLookup = true;

// FIX crash al abrir en el celular (Hermes):
// `disableHierarchicalLookup` hace que Metro ignore los node_modules ANIDADOS de cada paquete.
// whatwg-url-without-unicode (lo trae @livekit/react-native vía react-native-url-polyfill) necesita
// webidl-conversions@5, que npm deja anidado porque jsdom (de discordia-web) hoistea la v8 en la raíz.
// Sin este resolver, Metro le entrega la v8, que al cargarse hace
//   Object.getOwnPropertyDescriptor(SharedArrayBuffer.prototype, 'byteLength').get
// y Hermes no tiene SharedArrayBuffer -> crash al arrancar. Acá resolvemos ese import desde la
// carpeta del paquete que lo pide (como haría Node), así toma la versión correcta.
const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    moduleName === 'webidl-conversions' &&
    context.originModulePath.includes(`${path.sep}whatwg-url-without-unicode${path.sep}`)
  ) {
    try {
      const filePath = require.resolve(moduleName, {
        paths: [path.dirname(context.originModulePath)],
      });
      return { type: 'sourceFile', filePath };
    } catch {
      // si no está anidada, cae al resolver normal
    }
  }
  return (defaultResolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
