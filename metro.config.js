// Metro config: force tslib's single-file ESM build. Its `modules/index.js` wrapper breaks
// interop on web ("Cannot destructure property '__extends'"), used by pdf-lib and supabase-js.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);
const defaultResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'tslib') return { type: 'sourceFile', filePath: path.join(__dirname, 'node_modules/tslib/tslib.es6.js') };
  return (defaultResolve ?? context.resolveRequest)(context, moduleName, platform);
};
module.exports = config;
