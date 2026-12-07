/** Invoice-only products never represent inventory records. */
export function isManualProductId(id: unknown): boolean {
  return typeof id === 'string' && /^manual_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
}
