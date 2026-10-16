// Metro config para que Expo resuelva @discordia/core, que vive fuera del
// proyecto (../discordia-web/packages/discordia-core, linkeado por npm):
// - watchFolders incluye la raíz de discordia/ para ver los archivos de core.
// - nodeModulesPaths agrega discordia-web/node_modules para las dependencias de
//   core (socket.io-client, @stomp/stompjs), que mobile no instala.
// - La búsqueda jerárquica queda activa (default de Metro): npm deja algunos
//   paquetes anidados (ej. node_modules/expo/node_modules/expo-asset).
// - react y react-native se resuelven SIEMPRE desde mobile: desde core, la
//   búsqueda jerárquica encontraría primero la copia de discordia-web y el bundle
//   tendría dos Reacts (hooks rotos).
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

const SINGLETONS = ['react', 'react-native'];
const projectOrigin = path.join(projectRoot, 'index.ts');

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const isSingleton = SINGLETONS.some(
    (name) => moduleName === name || moduleName.startsWith(`${name}/`),
  );
  const fromOutside = !context.originModulePath.startsWith(projectRoot + path.sep);
  return context.resolveRequest(
    isSingleton && fromOutside ? { ...context, originModulePath: projectOrigin } : context,
    moduleName,
    platform,
  );
};

module.exports = config;
