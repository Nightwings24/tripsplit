import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { computeLedger, settle, type PersonLedger, type SettlementPlan } from '@/domain';
import type { TripData } from '@/hooks/useTripData';
import type { Actor } from '@/services/tripService';
import type { TripMember } from '@/services/models';
import type { Trip } from '@/services/models';

export interface TripCtx extends Omit<TripData, 'trip'> {
  trip: Trip;
  actor: Actor;
  me: TripMember | undefined;
  isAdmin: boolean;
  isClosed: boolean;
  currency: string;
  memberById: Map<string, TripMember>;
  nameOf: (id: string) => string;
  ledger: Map<string, PersonLedger>;
  plan: SettlementPlan;
}

const Ctx = createContext<TripCtx | null>(null);

export function TripProvider({ data, actor, children }: { data: TripData & { trip: Trip }; actor: Actor; children: ReactNode }) {
  const { members, expenses, payments, trip } = data;

  const value = useMemo<TripCtx>(() => {
    const memberById = new Map(members.map((m) => [m.id, m]));
    // Live balances: deterministic engine, recomputed on every change.
    const ledger = computeLedger(members, expenses, payments);
    const balances = new Map([...ledger].map(([id, r]) => [id, r.net]));
    let plan: SettlementPlan;
    try {
      plan = settle(balances);
    } catch {
      plan = { transfers: [], method: 'greedy' };
    }
    return {
      ...data,
      trip,
      actor,
      me: memberById.get(actor.uid),
      isAdmin: trip.adminIds.includes(actor.uid),
      isClosed: trip.status === 'closed',
      currency: trip.baseCurrency,
      memberById,
      nameOf: (id: string) => (id === actor.uid ? 'You' : (memberById.get(id)?.name ?? 'Former member')),
      ledger,
      plan,
    };
  }, [data, members, expenses, payments, trip, actor]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTrip(): TripCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTrip must be used inside <TripProvider>');
  return v;
}
