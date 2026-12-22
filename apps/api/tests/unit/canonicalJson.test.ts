import { describe, it, expect } from 'vitest';
import { canonicalJson, computeFingerprint } from '../../src/domain/canonicalJson.js';

describe('canonicalJson', () => {
  it('case 1: sorts top-level object keys alphabetically', () => {
    const a = canonicalJson({ z: 1, a: 2, m: 3 });
    const b = canonicalJson({ a: 2, m: 3, z: 1 });
    expect(a).toBe('{"a":2,"m":3,"z":1}');
    expect(a).toBe(b);
  });

  it('case 2: recursively sorts nested object keys', () => {
    const a = canonicalJson({ outer: { y: 20, x: 10 }, name: 'test' });
    const b = canonicalJson({ name: 'test', outer: { x: 10, y: 20 } });
    expect(a).toBe('{"name":"test","outer":{"x":10,"y":20}}');
    expect(a).toBe(b);
  });

  it('case 3: preserves array order while sorting object elements inside array', () => {
    const arr = [{ b: 2, a: 1 }, { d: 4, c: 3 }];
    expect(canonicalJson(arr)).toBe('[{"a":1,"b":2},{"c":3,"d":4}]');
  });

  it('case 4: handles null, booleans, and primitives', () => {
    expect(canonicalJson(null)).toBe('null');
    expect(canonicalJson(42)).toBe('42');
    expect(canonicalJson('hello')).toBe('"hello"');
    expect(canonicalJson(true)).toBe('true');
  });

  it('case 5: handles empty objects and arrays', () => {
    expect(canonicalJson({})).toBe('{}');
    expect(canonicalJson([])).toBe('[]');
    expect(canonicalJson({ emptyObj: {}, emptyArr: [] })).toBe('{"emptyArr":[],"emptyObj":{}}');
  });

  it('case 6: computeFingerprint produces identical sha256 for reordered JSON bodies', () => {
    const fp1 = computeFingerprint('POST', '/api/holds', 'user_1', {
      seatIds: ['s1', 's2'],
      eventId: 'e1',
    });
    const fp2 = computeFingerprint('POST', '/api/holds', 'user_1', {
      eventId: 'e1',
      seatIds: ['s1', 's2'],
    });
    expect(fp1).toBe(fp2);

    // Mismatched body produces different fingerprint
    const fp3 = computeFingerprint('POST', '/api/holds', 'user_1', {
      eventId: 'e1',
      seatIds: ['s1', 's3'],
    });
    expect(fp1).not.toBe(fp3);
  });
});
