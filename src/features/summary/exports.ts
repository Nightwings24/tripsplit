import { computeShares, formatMoney, toDecimalString, type Member, type Transfer } from '@/domain';
import type { Trip, TripExpense, TripStop } from '@/services/models';

/** Quote a CSV cell and neutralise spreadsheet formula injection. */
export function csvCell(value: unknown): string {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

export function expensesCsv(trip: Trip, members: readonly Member[], expenses: readonly TripExpense[], stops: readonly TripStop[]): string {
  const names = new Map(members.map((m) => [m.id, m.name]));
  const stopNames = new Map(stops.map((s) => [s.id, s.name]));
  const header = ['Date', 'Title', 'Category', `Amount (${trip.baseCurrency})`, 'Paid by', 'Split', 'Stop', 'Pre-booked', ...members.map((m) => `${m.name} share`)];
  const rows = [...expenses]
    .sort((a, b) => a.date - b.date)
    .map((e) => {
      const { shares } = computeShares(e, members);
      return [
        new Date(e.date).toISOString(),
        e.title,
        e.category,
        toDecimalString(e.amount, trip.baseCurrency),
        names.get(e.paidBy) ?? e.paidBy,
        e.splitType,
        e.stopId ? (stopNames.get(e.stopId) ?? '') : '',
        e.isFixed ? 'yes' : 'no',
        ...members.map((m) => toDecimalString(shares.get(m.id) ?? 0, trip.baseCurrency)),
      ];
    });
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}

export function downloadExpensesCsv(trip: Trip, members: readonly Member[], expenses: readonly TripExpense[], stops: readonly TripStop[]) {
  const blob = new Blob(['﻿', expensesCsv(trip, members, expenses, stops)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${trip.name.replace(/[^\w-]+/g, '-').toLowerCase()}-expenses.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function settlementText(tripName: string, transfers: readonly Transfer[], nameOf: (id: string) => string, currency: string): string {
  const name = (id: string) => (nameOf(id) === 'You' ? 'Me' : nameOf(id));
  if (transfers.length === 0) return `${tripName}: everyone is settled up.`;
  return [
    `${tripName}: settle up (${transfers.length} ${transfers.length === 1 ? 'payment' : 'payments'})`,
    ...transfers.map((t) => `• ${name(t.from)} pays ${name(t.to)} ${formatMoney(t.amount, currency)}`),
    'Calculated by TripSplit',
  ].join('\n');
}

/** Native share sheet on phones, clipboard elsewhere. */
export async function shareText(title: string, text: string, url?: string): Promise<'shared' | 'copied' | 'failed'> {
  try {
    if (navigator.share) {
      await navigator.share({ title, text, url });
      return 'shared';
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') return 'failed';
  }
  try {
    await navigator.clipboard.writeText(url ? `${text}\n${url}` : text);
    return 'copied';
  } catch {
    return 'failed';
  }
}
