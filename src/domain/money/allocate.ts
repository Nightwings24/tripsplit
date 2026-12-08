import type { Minor } from '../types';

/**
 * Split `total` minor units across weighted recipients so that the parts are
 * integers and always sum to exactly `total` (largest-remainder method).
 *
 * Each recipient first gets floor(total * w / W). The leftover units go one
 * each to the recipients with the largest fractional remainders. Ties are
 * broken by the order of `entries`, so callers control fairness of ties.
 *
 * BigInt is used for the intermediate product so large totals with large
 * weights never lose precision.
 */
export function allocate<K extends string>(
  total: Minor,
  entries: ReadonlyArray<readonly [K, number]>,
): Map<K, Minor> {
  assertInteger(total, 'total');
  if (total < 0) throw new RangeError('total must be >= 0');
  const result = new Map<K, Minor>();
  if (entries.length === 0) {
    if (total !== 0) throw new RangeError('cannot allocate a non-zero total to nobody');
    return result;
  }

  let weightSum = 0n;
  for (const [key, w] of entries) {
    assertInteger(w, `weight for ${key}`);
    if (w < 0) throw new RangeError(`weight for ${key} must be >= 0`);
    weightSum += BigInt(w);
  }
  if (weightSum === 0n) throw new RangeError('weights must not all be zero');

  const bigTotal = BigInt(total);
  let assigned = 0n;
  const remainders: Array<{ key: K; rem: bigint; index: number }> = [];

  entries.forEach(([key, w], index) => {
    const product = bigTotal * BigInt(w);
    const base = product / weightSum;
    const rem = product % weightSum;
    result.set(key, (result.get(key) ?? 0) + Number(base));
    assigned += base;
    remainders.push({ key, rem, index });
  });

  let leftover = Number(bigTotal - assigned);
  remainders.sort((a, b) => (a.rem === b.rem ? a.index - b.index : a.rem > b.rem ? -1 : 1));
  for (let i = 0; leftover > 0; i++, leftover--) {
    const { key } = remainders[i % remainders.length];
    result.set(key, (result.get(key) ?? 0) + 1);
  }
  return result;
}

function assertInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`${label} must be a safe integer, got ${value}`);
  }
}

/**
 * Deterministic rotation of `ids` seeded by `seed`. Used so that when an
 * equal split leaves an odd paisa, the extra paisa does not always land on
 * the same person across many expenses.
 */
export function rotateBySeed<T>(ids: readonly T[], seed: string): T[] {
  if (ids.length === 0) return [];
  let hash = 2166136261; // FNV-1a
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const offset = (hash >>> 0) % ids.length;
  return [...ids.slice(offset), ...ids.slice(0, offset)];
}
