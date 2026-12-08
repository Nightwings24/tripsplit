import { MODE_META } from './ui/meta';
import type { TravelMode } from '@/domain';

/**
 * Landing illustration: the sample Rajasthan route as a transit-map line,
 * with the settlement it produces underneath. Real content, not decoration.
 */
const STOPS: Array<{ name: string; day: string; mode?: TravelMode; note?: string }> = [
  { name: 'Delhi', day: 'Day 1', mode: 'train' },
  { name: 'Jaipur', day: 'Day 1–3', mode: 'car', note: 'Hotel ₹9,000 for 3' },
  { name: 'Ajmer', day: 'Day 3', mode: 'car', note: 'Added mid-trip' },
  { name: 'Pushkar', day: 'Day 3–5', mode: 'bus', note: 'Neha joins' },
  { name: 'Udaipur', day: 'Day 5–6' },
];

export function HeroRoute() {
  return (
    <figure className="card relative overflow-hidden p-6 shadow-[var(--shadow-lift)]" aria-label="Example trip: Delhi to Udaipur">
      <ol className="relative">
        {STOPS.map((s, i) => {
          const meta = s.mode ? MODE_META[s.mode] : null;
          const Icon = meta?.icon;
          return (
            <li key={s.name} className="relative flex gap-4 pb-5 last:pb-0">
              <div className="relative flex w-5 justify-center">
                <span
                  className={`relative z-10 mt-1 size-4 rounded-full border-[3px] bg-surface ${i === 0 || i === STOPS.length - 1 ? 'border-text' : 'border-muted'}`}
                />
                {meta ? (
                  <span
                    aria-hidden
                    className="absolute top-5 -bottom-1 w-[5px] rounded-full"
                    style={{ background: meta.color }}
                  />
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex items-baseline justify-between gap-2">
                  <span className="font-display text-lg font-bold">{s.name}</span>
                  <span className="text-sm text-faint">{s.day}</span>
                </p>
                {s.note ? <p className="text-sm text-muted">{s.note}</p> : null}
                {meta && Icon ? (
                  <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: meta.color }}>
                    <Icon className="size-3.5" aria-hidden /> {meta.label}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      <figcaption className="mt-5 rounded-2xl bg-surface-2 p-4">
        <p className="text-sm font-semibold text-muted">Settle up: 3 payments</p>
        <ul className="mt-2 space-y-1 text-[15px]">
          <li className="flex justify-between">
            <span>Karan pays Aman</span>
            <span className="tabular font-semibold">₹2,900</span>
          </li>
          <li className="flex justify-between">
            <span>Riya pays Aman</span>
            <span className="tabular font-semibold">₹1,700</span>
          </li>
          <li className="flex justify-between">
            <span>Neha pays Aman</span>
            <span className="tabular font-semibold">₹300</span>
          </li>
        </ul>
      </figcaption>
    </figure>
  );
}
