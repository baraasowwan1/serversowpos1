import { createPrivateKey, createPublicKey, randomUUID, sign } from 'crypto';

/** Private keys are read only by the trusted API process, never returned. */
export function issueOfflineLicense(store: any, input: any) {
  const pem = process.env.OFFLINE_LICENSE_PRIVATE_KEY?.replace(/\\n/g, '\n');
  const keyId = process.env.OFFLINE_LICENSE_KEY_ID;
  if (!pem || !keyId) throw new Error('OFFLINE_SIGNING_NOT_CONFIGURED');
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyType !== 'ed25519') throw new Error('INVALID_SIGNING_KEY');
  const deviceIds = input.deviceIds;
  if (!Array.isArray(deviceIds) || !deviceIds.length || deviceIds.length > 100 ||
      deviceIds.some((id: unknown) => typeof id !== 'string' || !/^[a-zA-Z0-9-]{16,128}$/.test(id as string)) ||
      new Set(deviceIds).size !== deviceIds.length) throw new Error('INVALID_DEVICE_IDS');
  if (deviceIds.length > (store.offlineDeviceLimit || 1)) throw new Error('DEVICE_LIMIT_EXCEEDED');
  const expiresAt = input.permanent === true ? null : new Date(input.expiresAt).toISOString();
  if (expiresAt && Date.parse(expiresAt) <= Date.now()) throw new Error('INVALID_EXPIRY');
  const payload = {
    version: 1, licenseId: randomUUID(), keyId, storeId: String(store._id),
    issuedAt: new Date().toISOString(), expiresAt, deviceIds, deviceLimit: store.offlineDeviceLimit || 1,
    store: { id: String(store._id), nameAr: store.nameAr, nameEn: store.nameEn,
      category: store.category, currency: store.currency, vatRate: store.vatRate,
      appName: store.appName, primaryColor: store.primaryColor, phone: store.phone, city: store.city,
      plan: store.plan, sidebarFeatures: store.sidebarFeatures, operatingMode: store.operatingMode },
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return { payload: encoded, signature: sign(null, Buffer.from(encoded), key).toString('base64url') };
}

export function offlinePublicKey() {
  const pem = process.env.OFFLINE_LICENSE_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (!pem || !process.env.OFFLINE_LICENSE_KEY_ID) throw new Error('OFFLINE_SIGNING_NOT_CONFIGURED');
  return { keyId: process.env.OFFLINE_LICENSE_KEY_ID, publicKey: createPublicKey(pem).export({ type: 'spki', format: 'pem' }) };
}
