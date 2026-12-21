import { useState, type FormEvent } from 'react';
import { BarChart2, Plus, Trash2, X } from 'lucide-react';
import type { NewPollPayload } from '../services/groupsChannels';

interface PollCreatorModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: NewPollPayload) => Promise<void>;
  contextLabel?: string;
}

export function PollCreatorModal({
  open,
  onClose,
  onSubmit,
  contextLabel = 'Poll',
}: PollCreatorModalProps) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [multiChoice, setMultiChoice] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [closesAt, setClosesAt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!open) return null;

  const resetAndClose = () => {
    setQuestion('');
    setOptions(['', '']);
    setMultiChoice(false);
    setAnonymous(false);
    setClosesAt('');
    setError('');
    onClose();
  };

  const handleAddOption = () => {
    if (options.length >= 10) return;
    setOptions((prev) => [...prev, '']);
  };

  const handleRemoveOption = (idx: number) => {
    if (options.length <= 2) return;
    setOptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleOptionChange = (idx: number, val: string) => {
    setOptions((prev) => prev.map((item, i) => (i === idx ? val : item)));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const trimmedQ = question.trim();
    const cleanOpts = options.map((o) => o.trim()).filter(Boolean);
    if (!trimmedQ) {
      setError('Enter a poll question.');
      return;
    }
    if (cleanOpts.length < 2) {
      setError('Add at least two answer options.');
      return;
    }

    let closesAtMs = 0;
    if (closesAt) {
      const parsed = new Date(closesAt).getTime();
      if (!Number.isFinite(parsed) || parsed <= Date.now()) {
        setError('Closing time must be in the future.');
        return;
      }
      closesAtMs = parsed;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        question: trimmedQ,
        options: cleanOpts,
        multiChoice,
        anonymous,
        closesAtMs,
      });
      resetAndClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create poll.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-[#0f1632] border border-white/10 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white flex items-center gap-2">
            <BarChart2 className="w-5 h-5 text-[#8B5CF6]" />
            Create {contextLabel}
          </h2>
          <button
            type="button"
            onClick={resetAndClose}
            className="text-zinc-400 hover:text-white"
            aria-label="Close poll modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="poll-question" className="text-xs font-medium text-zinc-300">
            Question
          </label>
          <input
            id="poll-question"
            type="text"
            required
            maxLength={240}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#8B5CF6]/60"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-300">Options ({options.length}/10)</span>
            {options.length < 10 && (
              <button
                type="button"
                onClick={handleAddOption}
                className="text-xs text-[#8B5CF6] hover:underline inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add option
              </button>
            )}
          </div>
          <div className="space-y-2">
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={120}
                  value={opt}
                  onChange={(e) => handleOptionChange(idx, e.target.value)}
                  placeholder={`Option ${idx + 1}`}
                  className="flex-1 px-3.5 py-2 rounded-xl bg-[#080d1e] border border-white/10 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#8B5CF6]/60"
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveOption(idx)}
                    className="p-2 rounded-lg text-zinc-500 hover:text-[#FF4D4D]"
                    aria-label={`Remove option ${idx + 1}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-2.5 pt-1 border-t border-white/8">
          <label className="flex items-center justify-between gap-3 text-xs text-zinc-300 cursor-pointer">
            <span>Allow multiple answers</span>
            <input
              type="checkbox"
              checked={multiChoice}
              onChange={(e) => setMultiChoice(e.target.checked)}
              className="accent-[#8B5CF6] w-4 h-4"
            />
          </label>
          <label className="flex items-center justify-between gap-3 text-xs text-zinc-300 cursor-pointer">
            <span>Anonymous voting (hides voters)</span>
            <input
              type="checkbox"
              checked={anonymous}
              onChange={(e) => setAnonymous(e.target.checked)}
              className="accent-[#8B5CF6] w-4 h-4"
            />
          </label>
          <div className="space-y-1">
            <label htmlFor="poll-close" className="text-xs text-zinc-400">
              Closing time (optional)
            </label>
            <input
              id="poll-close"
              type="datetime-local"
              value={closesAt}
              onChange={(e) => setClosesAt(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-[#080d1e] border border-white/10 text-xs text-white focus:outline-none focus:border-[#8B5CF6]/60"
            />
          </div>
        </div>

        {error && (
          <p className="text-xs text-[#FF5555] bg-[#FF3030]/10 border border-[#FF3030]/30 rounded-xl px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={resetAndClose}
            className="px-4 py-2 rounded-xl bg-white/5 text-sm text-zinc-300 hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 rounded-xl ember-gradient text-sm font-semibold text-white disabled:opacity-50"
          >
            {submitting ? 'Creating...' : 'Create Poll'}
          </button>
        </div>
      </form>
    </div>
  );
}
