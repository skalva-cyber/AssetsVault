// Test entry: the real desktop/main.js, with a stand-in for Windows DPAPI unless AV_NO_DPAPI=1 (to test upgrades from unencrypted data).
if (process.env.AV_NO_DPAPI !== '1') require('./fake-dpapi.cjs');
require('../../desktop/main.js');
