import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { BarChart2, Check, Clock, EyeOff, Users } from 'lucide-react';
import { db } from '../firebase/config';
import type { PollData, PollVote } from '../types';

interface PollCardProps {
  poll: PollData;
  /** Path segments to the parent message/post document, e.g. ['groups', gid, 'messages', mid] */
  parentDocPath: string[];
  currentUid: string;
  onVote: (optionIds: string[]) => Promise<void>;
  /** Light contrast variant when rendered inside an orange sent-bubble */
  onOrange?: boolean;
}

export function PollCard({
  poll,
  parentDocPath,
  currentUid,
  onVote,
  onOrange = false,
}: PollCardProps) {
  const [mySelection, setMySelection] = useState<string[]>([]);
  const [draftSelection, setDraftSelection] = useState<string[]>([]);
  const [voters, setVoters] = useState<PollVote[]>([]);
  const [showVoters, setShowVoters] = useState(false);
  const [voting, setVoting] = useState(false);
  const [error, setError] = useState('');

  const [parentCol, ...parentRest] = parentDocPath;

  const isClosed = poll.closesAtMs > 0 && Date.now() > poll.closesAtMs;

  // Listen to the current user's own vote document
  useEffect(() => {
    if (!currentUid || parentDocPath.length < 4) return;
    const voteRef = doc(db, parentCol, ...parentRest, 'pollVotes', currentUid);
    return onSnapshot(
      voteRef,
      (snap) => {
        if (snap.exists()) {
          const ids = ((snap.data() as PollVote).optionIds || []).filter(Boolean);
          setMySelection(ids);
          setDraftSelection(ids);
        } else {
          setMySelection([]);
          setDraftSelection([]);
        }
      },
      () => {}
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUid, parentDocPath.join('/')]);

  // Listen to voters list ONLY when non-anonymous and user expanded "View voters"
  useEffect(() => {
    if (poll.anonymous || !showVoters || parentDocPath.length < 4) return;
    const votesCol = collection(db, parentCol, ...parentRest, 'pollVotes');
    return onSnapshot(
      votesCol,
      (snap) => {
        setVoters(snap.docs.map((d) => d.data() as PollVote).filter((v) => v.optionIds?.length > 0));
      },
      () => {
        setVoters([]);
      }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poll.anonymous, showVoters, parentDocPath.join('/')]);

  const totalOptionVotes = useMemo(() => {
    return poll.options.reduce((sum, opt) => sum + Number(poll.counts?.[opt.id] || 0), 0);
  }, [poll.options, poll.counts]);

  const denominator = poll.multiChoice
    ? Math.max(1, poll.totalVotes || 0)
    : Math.max(1, totalOptionVotes || poll.totalVotes || 0);

  const handleToggleOption = async (optId: string) => {
    if (isClosed || voting) return;
    setError('');
    if (!poll.multiChoice) {
      const next = mySelection.includes(optId) ? [] : [optId];
      setVoting(true);
      try {
        await onVote(next);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Vote failed.');
      } finally {
        setVoting(false);
      }
      return;
    }

    setDraftSelection((prev) =>
      prev.includes(optId) ? prev.filter((id) => id !== optId) : [...prev, optId]
    );
  };

  const handleSubmitMulti = async () => {
    if (isClosed || voting) return;
    setError('');
    setVoting(true);
    try {
      await onVote(draftSelection);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vote failed.');
    } finally {
      setVoting(false);
    }
  };

  const draftChanged =
    poll.multiChoice &&
    (draftSelection.length !== mySelection.length ||
      draftSelection.some((id) => !mySelection.includes(id)));

  const closesLabel = poll.closesAtMs > 0
    ? new Date(poll.closesAtMs).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  return (
    <div
      className={`rounded-xl p-3 space-y-3 min-w-[240px] ${
        onOrange
          ? 'bg-black/25 border border-white/20 text-white'
          : 'bg-[#0e0e0e] border border-white/10 text-zinc-100'
      }`}
    >
      <div className="space-y-1">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide opacity-80">
          <BarChart2 className="w-3.5 h-3.5" />
          <span>{poll.multiChoice ? 'Multiple Choice Poll' : 'Poll'}</span>
          {poll.anonymous && (
            <span className="inline-flex items-center gap-0.5 ml-1">
              · <EyeOff className="w-3 h-3" /> Anonymous
            </span>
          )}
        </div>
        <p className="text-sm font-semibold leading-snug">{poll.question}</p>
      </div>

      <div className="space-y-2">
        {poll.options.map((opt) => {
          const count = Number(poll.counts?.[opt.id] || 0);
          const pct = (poll.totalVotes || totalOptionVotes) > 0
            ? Math.min(100, Math.round((count / denominator) * 100))
            : 0;
          const isSelected = poll.multiChoice
            ? draftSelection.includes(opt.id)
            : mySelection.includes(opt.id);
          const isSavedSelected = mySelection.includes(opt.id);

          return (
            <button
              key={opt.id}
              type="button"
              disabled={isClosed || voting}
              onClick={() => void handleToggleOption(opt.id)}
              className={`relative w-full text-left rounded-xl overflow-hidden border px-3 py-2 transition-colors ${
                isSelected
                  ? onOrange
                    ? 'border-white/70 bg-white/15'
                    : 'border-[#FF6A00]/70 bg-[#FF6A00]/10'
                  : onOrange
                    ? 'border-white/20 bg-black/20 hover:bg-black/30'
                    : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
              } disabled:opacity-80`}
            >
              <div
                className={`absolute inset-y-0 left-0 transition-all duration-300 ${
                  onOrange ? 'bg-white/20' : 'bg-[#FF6A00]/20'
                }`}
                style={{ width: `${pct}%` }}
              />
              <div className="relative flex items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-4 h-4 rounded-${poll.multiChoice ? 'md' : 'full'} border flex items-center justify-center shrink-0 ${
                      isSelected
                        ? onOrange
                          ? 'bg-white text-[#FF6A00] border-white'
                          : 'bg-[#FF6A00] text-white border-[#FF6A00]'
                        : 'border-white/30'
                    }`}
                  >
                    {isSelected && <Check className="w-2.5 h-2.5" />}
                  </span>
                  <span className={`truncate ${isSavedSelected ? 'font-semibold' : ''}`}>
                    {opt.text}
                  </span>
                </span>
                <span className="font-mono tabular-nums shrink-0 opacity-90">
                  {pct}% <span className="opacity-70">({count})</span>
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {poll.multiChoice && !isClosed && (draftChanged || mySelection.length === 0) && (
        <button
          type="button"
          disabled={voting || !draftChanged}
          onClick={() => void handleSubmitMulti()}
          className={`w-full py-1.5 rounded-lg text-xs font-semibold transition-opacity disabled:opacity-40 ${
            onOrange ? 'bg-white text-[#FF6A00]' : 'ember-gradient text-white'
          }`}
        >
          {voting ? 'Saving vote...' : mySelection.length > 0 ? 'Update Vote' : 'Submit Vote'}
        </button>
      )}

      {error && (
        <p className="text-[11px] text-[#FF8080] bg-black/30 rounded-lg px-2 py-1">{error}</p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] opacity-80 pt-1 border-t border-white/10">
        <span className="tabular-nums">
          {poll.totalVotes} {poll.totalVotes === 1 ? 'voter' : 'voters'}
          {isClosed ? ' · Closed' : ''}
        </span>
        {closesLabel && (
          <span className="inline-flex items-center gap-1">
            <Clock className="w-3 h-3" />
            {isClosed ? `Closed ${closesLabel}` : `Closes ${closesLabel}`}
          </span>
        )}
      </div>

      {!poll.anonymous && poll.totalVotes > 0 && (
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => setShowVoters((v) => !v)}
            className="text-[11px] inline-flex items-center gap-1 opacity-85 hover:opacity-100 underline"
          >
            <Users className="w-3 h-3" />
            {showVoters ? 'Hide voters' : 'View voters'}
          </button>
          {showVoters && (
            <div className="space-y-1.5 pt-1 max-h-40 overflow-y-auto">
              {poll.options.map((opt) => {
                const optionVoters = voters.filter((v) => v.optionIds?.includes(opt.id));
                if (optionVoters.length === 0) return null;
                return (
                  <div key={opt.id} className="text-[11px]">
                    <p className="font-semibold opacity-90">{opt.text}:</p>
                    <p className="opacity-75">
                      {optionVoters.map((v) => `@${v.username}`).join(', ')}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
