// Metro config para que Expo resuelva @discordia/core, que vive fuera del
// proyecto (../discordia-web/packages/discordia-core, linkeado por npm):
// - watchFolders incluye la raíz de discordia/ para ver los archivos de core.
// - nodeModulesPaths agrega discordia-web/node_modules para las dependencias de
//   core (socket.io-client, @stomp/stompjs), que mobile no instala.
// - La búsqueda jerárquica queda activa (default de Metro): npm deja algunos
//   paquetes anidados (ej. node_modules/expo/node_modules/expo-asset).
// - react y react-native se resuelven SIEMPRE desde index.ts de mobile (su
//   node_modules o, si npm lo hoisteó, el de la raíz): desde core, la búsqueda
//   jerárquica podría encontrar la copia de discordia-web y el bundle tendría dos
//   Reacts (hooks rotos).
const { getDefaultConfig } = require('expo/metro-config');
const path = require('node:path');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '..');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [monorepoRoot];

config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'discordia-web/node_modules'),
];

// Paquetes que tienen que existir UNA sola vez en el bundle (estado global o
// contexto de React). Core solo importa react (y react/jsx-runtime por el JSX);
// react-native va por las dudas: si alguna vez lo importa, también tiene que ser
// el de mobile. Incluye los subpaths (react/jsx-runtime, react-native/Libraries/...).
const SINGLETONS = ['react', 'react-native'];
const projectOrigin = path.join(projectRoot, 'index.ts');
// npm workspaces instala en la raíz de discordia/ y hoistea lo que no choca:
// react queda anidado en mobile (mobile pide 19.2.3 y la web 19.3.x) y
// react-native se instala una sola vez en discordia/node_modules. Las dos
// ubicaciones son válidas; la que no vale es la copia de discordia-web.
const projectNodeModules = path.join(projectRoot, 'node_modules') + path.sep;
const rootNodeModules = path.join(monorepoRoot, 'node_modules') + path.sep;
const isSingletonFromProject = (filePath) =>
  filePath.startsWith(projectNodeModules) || filePath.startsWith(rootNodeModules);

const isSingleton = (moduleName) =>
  SINGLETONS.some((name) => moduleName === name || moduleName.startsWith(`${name}/`));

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
  const resolve = defaultResolveRequest ?? context.resolveRequest;

  // Los singletons se resuelven como si los importara index.ts de mobile, venga
  // de donde venga el import (core, una dependencia, mobile): la búsqueda
  // jerárquica encuentra primero discordia-mobile/node_modules y, si npm lo
  // hoisteó, discordia/node_modules. Así todos comparten la misma copia. Si
  // igual resolviera afuera (p. ej. la copia de discordia-web), falla el bundle
  // en vez de meter una segunda copia en silencio.
  if (isSingleton(moduleName)) {
    const resolution = resolve({ ...context, originModulePath: projectOrigin }, moduleName, platform);
    if (resolution.type === 'sourceFile' && !isSingletonFromProject(resolution.filePath)) {
      throw new Error(
        `${moduleName} se resolvió fuera del workspace de mobile (${resolution.filePath}). ` +
          'Corré npm install en discordia/.',
      );
    }
    return resolution;
  }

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
  return resolve(context, moduleName, platform);
};

module.exports = config;
