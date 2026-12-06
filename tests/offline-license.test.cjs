const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generateKeyPairSync, verify, randomUUID } = require('node:crypto');
const { issueOfflineLicense } = require('../dist/services/offlineLicense');
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
process.env.OFFLINE_LICENSE_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' });
process.env.OFFLINE_LICENSE_KEY_ID = 'test';
test('signed licenses contain identity and device grants without cloud credentials', () => {
  const license = issueOfflineLicense({ _id: '1234567890abcdef12345678', nameAr: 'test', offlineDeviceLimit: 2 }, { permanent: true, deviceIds: [randomUUID(), randomUUID()] });
  assert.equal(verify(null, Buffer.from(license.payload), publicKey, Buffer.from(license.signature, 'base64url')), true);
  const payload = JSON.parse(Buffer.from(license.payload, 'base64url'));
  assert.equal(payload.storeId, '1234567890abcdef12345678');
  assert.equal(payload.expiresAt, null);
  assert.equal(payload.deviceIds.length, 2);
  assert.equal(JSON.stringify(payload).includes('password'), false);
  assert.equal('owner' in payload, false);
});
test('device limits and expiry are enforced', () => {
  assert.throws(() => issueOfflineLicense({ offlineDeviceLimit: 1 }, { permanent: true, deviceIds: [randomUUID(), randomUUID()] }), /DEVICE_LIMIT/);
  assert.throws(() => issueOfflineLicense({}, { expiresAt: '2020-01-01', deviceIds: [randomUUID()] }), /INVALID_EXPIRY/);
});
