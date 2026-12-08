import { describe, expect, it } from 'vitest';
import { convertMinor, formatMoney, minorExponent, parseAmount, toDecimalString } from './currency';

describe('currency helpers', () => {
  it('knows minor-unit exponents', () => {
    expect(minorExponent('INR')).toBe(2);
    expect(minorExponent('JPY')).toBe(0);
    expect(minorExponent('NOT_A_CURRENCY')).toBe(2);
    expect(minorExponent('INR')).toBe(2); // cached path
  });

  it('parses user input into integer minor units without float error', () => {
    expect(parseAmount('2,400', 'INR')).toBe(240_000);
    expect(parseAmount('₹ 0.1', 'INR')).toBe(10);
    expect(parseAmount('1234.56', 'INR')).toBe(123_456);
    expect(parseAmount('.5', 'INR')).toBe(50);
    expect(parseAmount('1500', 'JPY')).toBe(1500);
    expect(parseAmount('1.5', 'JPY')).toBeNull();
    expect(parseAmount('1.234', 'INR')).toBeNull();
    expect(parseAmount('1.2.3', 'INR')).toBeNull();
    expect(parseAmount('', 'INR')).toBeNull();
    expect(parseAmount('0', 'INR')).toBeNull();
    expect(parseAmount('abc', 'INR')).toBeNull();
  });

  it('formats back to decimal strings', () => {
    expect(toDecimalString(123_450, 'INR')).toBe('1234.50');
    expect(toDecimalString(5, 'INR')).toBe('0.05');
    expect(toDecimalString(-5, 'INR')).toBe('-0.05');
    expect(toDecimalString(1500, 'JPY')).toBe('1500');
  });

  it('formats money for display', () => {
    expect(formatMoney(240_000, 'INR')).toBe('₹2,400');
    expect(formatMoney(12_345_678, 'INR')).toBe('₹1,23,456.78');
    expect(formatMoney(-30_000, 'INR')).toBe('−₹300');
    expect(formatMoney(30_000, 'INR', { signed: true })).toBe('+₹300');
    expect(formatMoney(-30_000, 'INR', { signed: true })).toBe('−₹300');
    expect(formatMoney(0, 'INR', { signed: true })).toBe('₹0');
    expect(formatMoney(150_000_000, 'INR', { compact: true })).toMatch(/₹15/);
    expect(formatMoney(1999, 'USD')).toBe('$19.99');
  });

  it('converts with a frozen rate', () => {
    expect(convertMinor(1000, 'USD', 'USD', 99)).toBe(1000);
    expect(convertMinor(1000, 'USD', 'INR', 83.25)).toBe(83_250); // $10 -> ₹832.50
    expect(convertMinor(1000, 'JPY', 'INR', 0.56)).toBe(56_000); // ¥1000 -> ₹560
    expect(() => convertMinor(1, 'USD', 'INR', 0)).toThrow();
    expect(() => convertMinor(1, 'USD', 'INR', Number.NaN)).toThrow();
  });
});
