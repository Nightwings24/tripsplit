import { useState } from 'react';
import { Copy, RefreshCw, Share2 } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { useTrip } from '@/features/trip/TripContext';
import { regenerateJoinCode } from '@/services/tripService';
import { errorMessage } from '@/lib/utils';
import { shareText } from '@/features/summary/exports';

export function InviteSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { trip, isAdmin, actor } = useTrip();
  const [busy, setBusy] = useState(false);
  const link = `${window.location.origin}/join/${trip.joinCode}`;

  async function share() {
    const r = await shareText(`Join ${trip.name} on TripSplit`, `Join our trip “${trip.name}” on TripSplit. Code: ${trip.joinCode}`, link);
    if (r === 'copied') toast.success('Invite copied.');
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      toast.success('Link copied.');
    } catch {
      toast.error('Could not copy. Select the link and copy it manually.');
    }
  }

  async function regenerate() {
    setBusy(true);
    try {
      await regenerateJoinCode(trip.id, trip.name, actor, trip.joinCode);
      toast.success('New code created. The old link no longer works.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Invite people" description="Anyone with the link or code can join. Their join time is recorded so they only share costs from then on.">
      <div className="space-y-5 pb-2">
        <div className="flex flex-col items-center gap-4 rounded-2xl bg-surface-2 p-5 sm:flex-row">
          <div className="rounded-xl bg-white p-3">
            <QRCodeSVG value={link} size={132} aria-label="QR code with the invite link" />
          </div>
          <div className="text-center sm:text-left">
            <p className="text-sm font-semibold text-muted">Join code</p>
            <p className="font-display text-4xl font-extrabold tracking-[0.18em]">{trip.joinCode}</p>
            <p className="mt-1 text-sm text-muted">Scan the QR or enter the code on the TripSplit home page.</p>
          </div>
        </div>
        <div className="flex gap-2">
          <input readOnly aria-label="Invite link" className="field text-sm" value={link} onFocus={(e) => e.currentTarget.select()} />
          <Button variant="secondary" onClick={copy} aria-label="Copy invite link">
            <Copy className="size-4" />
          </Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="flex-1" onClick={share}>
            <Share2 className="size-4" /> Share invite
          </Button>
          {isAdmin ? (
            <Button variant="ghost" onClick={regenerate} loading={busy}>
              <RefreshCw className="size-4" /> New code
            </Button>
          ) : null}
        </div>
      </div>
    </Sheet>
  );
}
