// TEST ONLY (Linux test machines have no keyring): stands in for Windows DPAPI behind Electron's safeStorage. Never shipped.
const { safeStorage } = require('electron');
const c = require('crypto');
const K = c.createHash('sha256').update('test-dpapi').digest();
safeStorage.isEncryptionAvailable = () => true;
safeStorage.encryptString = (s) => { const iv = c.randomBytes(12); const ci = c.createCipheriv('aes-256-gcm', K, iv); const b = Buffer.concat([ci.update(s, 'utf8'), ci.final()]); return Buffer.concat([iv, ci.getAuthTag(), b]); };
safeStorage.decryptString = (buf) => { const d = c.createDecipheriv('aes-256-gcm', K, buf.subarray(0, 12)); d.setAuthTag(buf.subarray(12, 28)); return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8'); };
