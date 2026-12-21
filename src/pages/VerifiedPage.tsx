import { useEffect, useState, type FormEvent } from 'react';
import { doc, onSnapshot, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { BadgeCheck, Check, ShieldAlert, Trash2 } from 'lucide-react';
import { db, OWNER_HANDLE } from '../firebase/config';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { deleteResolvedStatusRequest } from '../services/history';
import type { StatusRequest } from '../types';
import { extractErrorMessage } from '../utils/format';

const VERIFIED_FEATURES = [
  'Blue TEAM EMBER Verified badge displayed next to your username',
  'Verified creator indicator across chats, groups, channels, and profiles',
  'Dedicated profile highlight and priority trust signal inside EMBER CHAT',
  'Manually reviewed and granted solely by the authorized owner account',
];

export function VerifiedPage() {
  const { profile, authReady } = useAuth();
  const { showToast } = useToast();
  const [req, setReq] = useState<StatusRequest | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!authReady || !profile?.uid) return;
    return onSnapshot(doc(db, 'verificationRequests', profile.uid), (snap) => {
      setReq(snap.exists() ? (snap.data() as StatusRequest) : null);
    });
  }, [authReady, profile?.uid]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setBusy(true);
    try {
      const reqRef = doc(db, 'verificationRequests', profile.uid);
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
      showToast('Verification request submitted for owner review.', 'success');
    } catch (err) {
      showToast(extractErrorMessage(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      <section className="rounded-2xl border border-[#3B9EFF]/35 bg-gradient-to-br from-[#3B9EFF]/18 via-[#0c141d] to-[#080c1d] p-8 space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[#3B9EFF] text-white flex items-center justify-center shadow-[0_0_24px_-6px_rgba(59,158,255,0.6)]">
          <BadgeCheck className="w-6 h-6" />
        </div>
        <h1 className="text-3xl font-bold text-white">EMBER VERIFIED</h1>
        <p className="text-base font-medium text-white">
          Want EMBER VERIFIED? Contact the owner on ID: <span className="text-[#3B9EFF] font-mono">{OWNER_HANDLE}</span>
        </p>
        <div className="flex items-start gap-2.5 text-xs text-zinc-300 bg-black/35 border border-white/10 rounded-xl p-3.5 max-w-xl">
          <ShieldAlert className="w-4 h-4 text-[#3B9EFF] shrink-0 mt-0.5" />
          <p>
            EMBER VERIFIED is an independent verification program operated exclusively by TEAM EMBER inside EMBER CHAT. It is not affiliated with Meta, Instagram, Telegram, or any third-party platform.
          </p>
        </div>
      </section>

      <section className="bg-[#0d132b] border border-white/8 rounded-2xl p-6 space-y-4">
        <h2 className="text-lg font-semibold text-white">Verification Benefits</h2>
        <ul className="space-y-2.5">
          {VERIFIED_FEATURES.map((item) => (
            <li key={item} className="flex items-start gap-2.5 text-sm text-zinc-300">
              <Check className="w-4 h-4 text-[#3B9EFF] shrink-0 mt-0.5" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-[#0d132b] border border-white/8 rounded-2xl p-6 space-y-4">
        <h2 className="text-lg font-semibold text-white">Verification Status</h2>
        {profile?.isVerified ? (
          <div className="rounded-xl bg-[#3B9EFF]/12 border border-[#3B9EFF]/35 p-4 text-sm text-white flex items-center gap-3">
            <BadgeCheck className="w-5 h-5 text-[#3B9EFF]" />
            Your account carries the independent TEAM EMBER Verified badge.
          </div>
        ) : (
          <>
            {req && (
              <div className="rounded-xl bg-white/5 border border-white/10 p-4 text-sm flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-zinc-200 font-medium capitalize">
                    Request status:{' '}
                    <span
                      className={
                        req.status === 'approved'
                          ? 'text-emerald-400'
                          : req.status === 'rejected'
                          ? 'text-[#FF4D4D]'
                          : 'text-[#3B9EFF]'
                      }
                    >
                      {req.status}
                    </span>
                  </p>
                  {req.reviewNote && <p className="text-xs text-zinc-400">Owner note: {req.reviewNote}</p>}
                </div>
                {req.status !== 'pending' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmClear(true)}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-medium text-rose-300 inline-flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear History
                  </button>
                )}
              </div>
            )}

            {req?.status !== 'pending' && (
              <form onSubmit={handleSubmit} className="space-y-3">
                <label htmlFor="ver-note" className="block text-xs font-medium text-zinc-300">
                  Identity or community details for {OWNER_HANDLE}
                </label>
                <textarea
                  id="ver-note"
                  rows={3}
                  maxLength={400}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Share why your account should receive TEAM EMBER verification..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white resize-none"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2.5 rounded-xl bg-[#3B9EFF] hover:opacity-90 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {busy ? 'Submitting...' : 'Request Verification'}
                </button>
              </form>
            )}
          </>
        )}
      </section>

      <ConfirmDialog
        open={confirmClear}
        title="Clear verification request history?"
        description="Removes your resolved verification request record from history. Your active Verified badge is never affected."
        confirmLabel="Clear History"
        loading={busy}
        onCancel={() => setConfirmClear(false)}
        onConfirm={async () => {
          setConfirmClear(false);
          if (!profile) return;
          setBusy(true);
          try {
            await deleteResolvedStatusRequest('verified', profile.uid);
            showToast('Verification request history cleared.', 'success');
          } catch (err) {
            showToast(extractErrorMessage(err), 'error');
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
}
