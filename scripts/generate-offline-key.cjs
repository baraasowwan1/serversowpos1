// Usage: node scripts/generate-offline-key.cjs <directory-outside-repository>
// Never writes a private key to stdout or overwrites an existing key.
const { generateKeyPairSync, randomUUID } = require('node:crypto');
const { mkdirSync, writeFileSync } = require('node:fs');
const { resolve, relative, isAbsolute } = require('node:path');
const destination = process.argv[2] && resolve(process.argv[2]);
const repository = resolve(__dirname, '..');
const rel = destination && relative(repository, destination);
if (!destination || (!rel.startsWith('..') && !isAbsolute(rel))) throw new Error('Choose a secure directory outside the repository');
mkdirSync(destination, { recursive: true, mode: 0o700 });
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const keyId = randomUUID();
writeFileSync(resolve(destination, 'license-private.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx', mode: 0o600 });
writeFileSync(resolve(destination, 'license-public.json'), JSON.stringify({ [keyId]: publicKey.export({ type: 'spki', format: 'pem' }) }, null, 2), { flag: 'wx' });
writeFileSync(resolve(destination, 'key-id.txt'), keyId, { flag: 'wx' });
console.log('Keys created. Store the private key securely in Render OFFLINE_LICENSE_PRIVATE_KEY; use key-id.txt for OFFLINE_LICENSE_KEY_ID.');
