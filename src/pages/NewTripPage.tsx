import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/misc';
import { AppHeader } from '@/components/AppHeader';
import { SUPPORTED_CURRENCIES, parseAmount } from '@/domain';
import { useAuth } from '@/hooks/useAuth';
import { createTrip } from '@/services/tripService';
import { errorMessage, fromDateInput, toDateInput } from '@/lib/utils';
import { SignInSheet } from '@/features/auth/SignInSheet';

export function NewTripPage() {
  const { actor, loading } = useAuth();
  const navigate = useNavigate();
  const today = new Date();
  const [form, setForm] = useState({
    name: '',
    origin: '',
    destination: '',
    start: toDateInput(today.getTime()),
    end: toDateInput(today.getTime() + 3 * 86_400_000),
    currency: 'INR',
    budget: '',
  });
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);

  const start = fromDateInput(form.start);
  const end = fromDateInput(form.end);
  const errors = {
    name: !form.name.trim() ? 'Give the trip a name.' : null,
    origin: !form.origin.trim() ? 'Where does the trip start?' : null,
    destination: !form.destination.trim() ? 'Where does it end?' : null,
    dates: !start || !end ? 'Pick both dates.' : end < start ? 'The end date is before the start date.' : null,
    budget: form.budget && parseAmount(form.budget, form.currency) === null ? 'Enter a valid amount or leave it empty.' : null,
  };
  const valid = !Object.values(errors).some(Boolean);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!valid || !actor || !start || !end) return;
    setBusy(true);
    try {
      const id = await createTrip(actor, {
        name: form.name,
        origin: form.origin,
        destination: form.destination,
        startDate: start,
        endDate: end,
        baseCurrency: form.currency,
        budget: form.budget ? parseAmount(form.budget, form.currency) : null,
      });
      toast.success('Trip created. Share the invite link with your group.');
      navigate(`/trip/${id}?invite=1`);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }

  const show = (k: keyof typeof errors) => (touched ? errors[k] : null);

  return (
    <>
      <AppHeader />
      <main className="mx-auto max-w-xl px-5 pb-24">
        <button type="button" onClick={() => navigate(-1)} className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-text">
          <ArrowLeft className="size-4" /> Back
        </button>
        <h1 className="text-3xl font-extrabold">Plan a new trip</h1>
        <p className="mt-1 text-muted">You can add stops, people and expenses after this. You will be the trip admin.</p>

        <form onSubmit={submit} noValidate className="card mt-6 space-y-5 p-5">
          <Field label="Trip name" htmlFor="t-name" error={show('name')}>
            <input id="t-name" className="field" value={form.name} onChange={set('name')} placeholder="Rajasthan Trip" maxLength={80} autoFocus />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Starting from" htmlFor="t-origin" error={show('origin')}>
              <input id="t-origin" className="field" value={form.origin} onChange={set('origin')} placeholder="Delhi" maxLength={120} />
            </Field>
            <Field label="Final destination" htmlFor="t-dest" error={show('destination')}>
              <input id="t-dest" className="field" value={form.destination} onChange={set('destination')} placeholder="Udaipur" maxLength={120} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Start date" htmlFor="t-start" error={show('dates')}>
              <input id="t-start" type="date" className="field" value={form.start} onChange={set('start')} />
            </Field>
            <Field label="End date" htmlFor="t-end">
              <input id="t-end" type="date" className="field" value={form.end} min={form.start} onChange={set('end')} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Base currency" htmlFor="t-cur" hint="Balances and the settlement use this currency.">
              <select id="t-cur" className="field" value={form.currency} onChange={set('currency')}>
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </Field>
            <Field label="Group budget (optional)" htmlFor="t-budget" error={show('budget')}>
              <input id="t-budget" className="field tabular" inputMode="decimal" value={form.budget} onChange={set('budget')} placeholder="60,000" />
            </Field>
          </div>
          <Button type="submit" size="lg" className="w-full" loading={busy} disabled={loading}>
            Create trip
          </Button>
        </form>
      </main>
      <SignInSheet open={!loading && !actor} onClose={() => navigate('/')} reason="You need a name before creating a trip." />
    </>
  );
}
