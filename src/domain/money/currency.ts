import type { Minor } from '../types';

/** Currencies offered in the UI. Minor-unit exponent comes from Intl. */
export const SUPPORTED_CURRENCIES = [
  'INR',
  'USD',
  'EUR',
  'GBP',
  'AED',
  'SGD',
  'THB',
  'JPY',
  'AUD',
  'CAD',
  'CHF',
  'IDR',
  'MYR',
  'NPR',
  'LKR',
] as const;

const exponentCache = new Map<string, number>();

/** Number of decimal places for a currency: INR 2, JPY 0. */
export function minorExponent(currency: string): number {
  const cached = exponentCache.get(currency);
  if (cached !== undefined) return cached;
  let exp = 2;
  try {
    exp = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    exp = 2;
  }
  exponentCache.set(currency, exp);
  return exp;
}

/**
 * Parse a user-typed amount ("1,234.50", "1234.5", "₹ 99") into minor units.
 * Returns null for invalid or non-positive input. Never uses float rounding
 * on the digits themselves.
 */
export function parseAmount(input: string, currency: string): Minor | null {
  const cleaned = input.replace(/[^\d.]/g, '');
  if (!cleaned || (cleaned.match(/\./g)?.length ?? 0) > 1) return null;
  const exp = minorExponent(currency);
  const [whole, frac = ''] = cleaned.split('.');
  if (frac.length > exp) return null;
  const digits = (whole || '0') + frac.padEnd(exp, '0');
  const value = Number(digits);
  if (!Number.isSafeInteger(value) || value <= 0) return null;
  return value;
}

/** Minor units to a plain decimal string for inputs, e.g. 123450 -> "1234.50". */
export function toDecimalString(amount: Minor, currency: string): string {
  const exp = minorExponent(currency);
  if (exp === 0) return String(amount);
  const sign = amount < 0 ? '-' : '';
  const abs = String(Math.abs(amount)).padStart(exp + 1, '0');
  return `${sign}${abs.slice(0, -exp)}.${abs.slice(-exp)}`;
}

const formatterCache = new Map<string, Intl.NumberFormat>();

/** Format minor units for display, e.g. 240000 INR -> "₹2,400". */
export function formatMoney(amount: Minor, currency: string, opts: { compact?: boolean; signed?: boolean } = {}): string {
  const exp = minorExponent(currency);
  const value = amount / 10 ** exp;
  const key = `${currency}|${opts.compact ? 'c' : ''}|${Number.isInteger(value) ? 'i' : 'f'}`;
  let f = formatterCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en', {
      style: 'currency',
      currency,
      notation: opts.compact ? 'compact' : 'standard',
      minimumFractionDigits: Number.isInteger(value) && !opts.compact ? 0 : undefined,
      maximumFractionDigits: opts.compact ? 1 : exp,
    });
    formatterCache.set(key, f);
  }
  const text = f.format(Math.abs(value));
  if (opts.signed && amount !== 0) return `${amount > 0 ? '+' : '−'}${text}`;
  return amount < 0 ? `−${text}` : text;
}

/**
 * Convert an amount in a foreign currency to the base currency using a fixed
 * rate (1 unit foreign = `rate` units base). The rate is frozen on the
 * expense when it is saved so later recalculations are deterministic.
 */
export function convertMinor(amount: Minor, from: string, to: string, rate: number): Minor {
  if (from === to) return amount;
  if (!(rate > 0) || !Number.isFinite(rate)) throw new RangeError('rate must be a positive number');
  const value = (amount / 10 ** minorExponent(from)) * rate;
  return Math.round(value * 10 ** minorExponent(to));
}
