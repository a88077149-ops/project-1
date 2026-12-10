import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ConfidenceBadge } from '../components/ConfidenceBadge';

export const VerificationPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<any>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{
    verificationScore: number;
    decision: 'verified' | 'admin_review' | 'rejected';
    recoveryId: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    apiRequest(`/matches/${id}`)
      .then((res) => setData(res))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !data) return;
    setSubmitting(true);
    setError(null);
    try {
      const payload = {
        answers: data.questions.map((q: any) => ({
          questionId: q.id,
          answer: answers[q.id] || '',
        })),
      };
      const res = await apiRequest<any>(`/matches/${id}/verify`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setResult(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="max-w-3xl mx-auto px-4 py-12 text-center text-slate-500">Loading verification challenge...</div>;
  }

  if (!data) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12 text-center text-rose-600">
        {error || 'Match not found'}
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
      <div className="glass-card rounded-3xl p-6 sm:p-8 shadow-xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              <Lock className="w-3.5 h-3.5" /> Smart Ownership Verification
            </span>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
              Verify Ownership for "{data.match.lostTitle}"
            </h1>
          </div>
          <ConfidenceBadge score={data.match.confidenceScore} band={data.match.confidenceBand} />
        </div>

        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 space-y-1">
          <p>
            <strong>Found Item Summary:</strong> {data.match.foundTitle} — {data.match.foundDescription}
          </p>
          <p>
            <strong>Privacy Guarantee:</strong> Your answers are encrypted and compared strictly against the finder&apos;s private hidden traits. Answers are never shared publicly.
          </p>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {result ? (
          <div className="p-6 rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/30 space-y-4">
            <div className="flex items-center gap-3">
              {result.decision === 'verified' ? (
                <CheckCircle2 className="w-8 h-8 text-emerald-500" />
              ) : (
                <ShieldAlert className="w-8 h-8 text-amber-500" />
              )}
              <div>
                <h2 className="font-bold text-lg text-slate-900 dark:text-white">
                  {result.decision === 'verified'
                    ? 'Ownership Verified!'
                    : result.decision === 'admin_review'
                    ? 'Escalated to Administrator Review'
                    : 'Verification Confidence Too Low'}
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Verification Confidence Score: <strong>{result.verificationScore}%</strong>
                </p>
              </div>
            </div>

            <Link
              to={`/recoveries/${result.recoveryId}`}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl accent-gradient text-white text-sm font-semibold"
            >
              Proceed to Recovery Tracking →
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            {data.questions.map((q: any, idx: number) => (
              <div key={q.id} className="space-y-1.5">
                <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                  {idx + 1}. {q.questionText}
                </label>
                <textarea
                  required
                  rows={2}
                  value={answers[q.id] || ''}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                  placeholder="Provide specific details only the true owner would know..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>
            ))}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl accent-gradient text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/20"
            >
              <ShieldCheck className="w-4 h-4" />
              {submitting ? 'Evaluating Answers Securely...' : 'Submit Encrypted Verification Answers'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
