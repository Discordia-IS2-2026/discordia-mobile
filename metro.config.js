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

module.exports = config;