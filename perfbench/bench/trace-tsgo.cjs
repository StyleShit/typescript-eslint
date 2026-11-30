// Preload: logs every rules/tsgo module that gets loaded, with its full path (shows which checkout's build ran).
const Module = require('node:module');
const original = Module._extensions['.js'];
Module._extensions['.js'] = function (module, filename) {
  if (filename.includes('/rules/tsgo/')) process.stderr.write(`LOADED ${filename}\n`);
  return original.call(this, module, filename);
};
