import { useEffect, useState, type FormEvent } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Check, Flame, Sparkles } from 'lucide-react';
import { db, OWNER_HANDLE } from '../firebase/config';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import type { StatusRequest } from '../types';
import { extractErrorMessage } from '../utils/format';

const PREMIUM_PERKS = [
  'Exclusive glowing Ember Premium profile badge',
  'Access to exclusive collectible gift designs (Blue Diamond & Chill Flame Crown)',
  'Premium chat wallpapers and custom profile themes',
  'Special sticker & emoji reaction accents',
  'Priority review for new TEAM EMBER features',
];

export function PremiumPage() {
  const { profile, authReady } = useAuth();
  const { showToast } = useToast();
  const [req, setReq] = useState<StatusRequest | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authReady || !profile?.uid) return;
    return onSnapshot(doc(db, 'premiumRequests', profile.uid), (snap) => {
      setReq(snap.exists() ? (snap.data() as StatusRequest) : null);
    });
  }, [authReady, profile?.uid]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setBusy(true);
    try {
      const reqRef = doc(db, 'premiumRequests', profile.uid);
      if (req) {
        await updateDoc(reqRef, {
          note: note.trim().slice(0, 400),
          status: 'pending',
          reviewedBy: '',
          reviewNote: '',
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(reqRef, {
          uid: profile.uid,
          username: profile.username,
          displayName: profile.displayName,
          note: note.trim().slice(0, 400),
          status: 'pending',
          reviewedBy: '',
          reviewNote: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      setNote('');
      showToast('Premium request submitted for owner review.', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      <section className="rounded-2xl border border-[#FF6A00]/35 bg-gradient-to-br from-[#FF6A00]/20 via-[#150e0a] to-[#0b0b0b] p-8 space-y-4">
        <div className="w-12 h-12 rounded-2xl ember-gradient ember-glow flex items-center justify-center">
          <Flame className="w-6 h-6 text-white" />
        </div>
        <h1 className="text-3xl font-bold text-white">EMBER PREMIUM</h1>
        <p className="text-base font-medium text-white">
          Want EMBER PREMIUM? Contact the owner on ID: <span className="text-[#FF6A00] font-mono">{OWNER_HANDLE}</span>
        </p>
        <p className="text-sm text-zinc-300 leading-relaxed max-w-xl">
          Premium membership unlocks exclusive collectibles, themes, and profile styling. Approvals are granted manually by the owner account only.
        </p>
      </section>

      <section className="bg-[#111111] border border-white/8 rounded-2xl p-6 space-y-4">
        <h2 className="text-lg font-semibold text-white">Included Benefits</h2>
        <ul className="space-y-2.5">
          {PREMIUM_PERKS.map((perk) => (
            <li key={perk} className="flex items-start gap-2.5 text-sm text-zinc-300">
              <Check className="w-4 h-4 text-[#FF6A00] shrink-0 mt-0.5" />
              <span>{perk}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-[#111111] border border-white/8 rounded-2xl p-6 space-y-4">
        <h2 className="text-lg font-semibold text-white">Your Status</h2>
        {profile?.isPremium ? (
          <div className="rounded-xl bg-[#FF6A00]/12 border border-[#FF6A00]/35 p-4 text-sm text-white flex items-center gap-3">
            <Sparkles className="w-5 h-5 text-[#FF6A00]" />
            EMBER PREMIUM is active on your profile.
          </div>
        ) : (
          <>
            {req && (
              <div className="rounded-xl bg-white/5 border border-white/10 p-4 text-sm space-y-1">
                <p className="text-zinc-200 font-medium capitalize">
                  Request status:{' '}
                  <span
                    className={
                      req.status === 'approved'
                        ? 'text-emerald-400'
                        : req.status === 'rejected'
                        ? 'text-[#FF4D4D]'
                        : 'text-[#FF6A00]'
                    }
                  >
                    {req.status}
                  </span>
                </p>
                {req.reviewNote && <p className="text-xs text-zinc-400">Owner note: {req.reviewNote}</p>}
              </div>
            )}

            {req?.status !== 'pending' && (
              <form onSubmit={handleSubmit} className="space-y-3">
                <label htmlFor="prem-note" className="block text-xs font-medium text-zinc-300">
                  Optional message for {OWNER_HANDLE}
                </label>
                <textarea
                  id="prem-note"
                  rows={3}
                  maxLength={400}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Share why you'd like EMBER PREMIUM..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0a0a0a] border border-white/10 text-sm text-white resize-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2.5 rounded-xl ember-gradient ember-glow-sm text-sm font-semibold text-white disabled:opacity-50"
                >
                  {busy ? 'Submitting...' : 'Request Premium'}
                </button>
              </form>
            )}
          </>
        )}
      </section>
    </div>
  );
}
