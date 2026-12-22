import crypto from 'node:crypto';

/**
 * Deterministically serialize a JavaScript value to JSON with recursively sorted object keys.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalJson(item)).join(',') + ']';
  }

  const obj = value as Record<string, unknown>;
  const sortedKeys = Object.keys(obj).sort();
  const pairs = sortedKeys.map((key) => {
    return JSON.stringify(key) + ':' + canonicalJson(obj[key]);
  });

  return '{' + pairs.join(',') + '}';
}

/**
 * Compute SHA256 hex digest for method, path, userId, and canonical body.
 */
export function computeFingerprint(
  method: string,
  path: string,
  userId: string,
  body: unknown
): string {
  const canonicalBody = canonicalJson(body);
  const raw = `${method.toUpperCase()}|${path}|${userId}|${canonicalBody}`;
  return crypto.createHash('sha256').update(raw).digest('hex');
}
