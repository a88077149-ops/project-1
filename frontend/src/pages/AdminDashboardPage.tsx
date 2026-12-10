import React, { useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  ShieldAlert,
  Users,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';

export const AdminDashboardPage: React.FC = () => {
  const [tab, setTab] = useState<'overview' | 'matches' | 'fraud' | 'users' | 'reports'>('overview');
  const [overview, setOverview] = useState<any>(null);
  const [matches, setMatches] = useState<any[]>([]);
  const [fraud, setFraud] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [reports, setReports] = useState<{ lost: any[]; found: any[] }>({ lost: [], found: [] });
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [ov, m, f, u, r] = await Promise.all([
        apiRequest('/admin/overview'),
        apiRequest<{ matches: any[] }>('/admin/matches'),
        apiRequest<{ fraudReports: any[] }>('/admin/fraud'),
        apiRequest<{ users: any[] }>('/admin/users'),
        apiRequest<{ lost: any[]; found: any[] }>('/admin/reports'),
      ]);
      setOverview(ov);
      setMatches(m.matches);
      setFraud(f.fraudReports);
      setUsers(u.users);
      setReports(r);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleMatchDecision = async (id: string, decision: 'approve' | 'reject') => {
    await apiRequest(`/admin/matches/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    await loadAll();
  };

  const handleFraudUpdate = async (id: string, status: 'resolved' | 'dismissed') => {
    await apiRequest(`/admin/fraud/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    await loadAll();
  };

  const handleSuspendToggle = async (id: string, current: boolean) => {
    await apiRequest(`/admin/users/${id}/suspend`, {
      method: 'PATCH',
      body: JSON.stringify({ suspend: !current }),
    });
    await loadAll();
  };

  if (loading || !overview) {
    return <div className="max-w-7xl mx-auto px-4 py-12 text-center text-slate-500">Loading Admin Control Center...</div>;
  }

  const m = overview.metrics;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
          Administrator Control Center
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Monitor autonomous AI agents, review disputed claims, resolve fraud alerts, and manage users.
        </p>
      </div>

      {/* Analytics KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: 'Total Users', value: m.totalUsers },
          { label: 'Total Reports (L/F)', value: `${m.totalLostReports} / ${m.totalFoundReports}` },
          { label: 'Recovery Success Rate', value: `${m.recoverySuccessRate}%` },
          { label: 'Open Fraud Alerts', value: m.openFraudAlerts },
        ].map((k) => (
          <div key={k.label} className="glass-card rounded-2xl p-5">
            <p className="text-xs font-semibold text-slate-500">{k.label}</p>
            <p className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">{k.value}</p>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'overview', label: 'AI Agent Activity', icon: Bot },
          { id: 'matches', label: `Matches & Disputes (${matches.length})`, icon: Activity },
          { id: 'fraud', label: `Fraud Alerts (${fraud.length})`, icon: ShieldAlert },
          { id: 'users', label: `Users (${users.length})`, icon: Users },
          { id: 'reports', label: 'All Reports', icon: Activity },
        ].map((tItem) => (
          <button
            key={tItem.id}
            type="button"
            onClick={() => setTab(tItem.id as any)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition ${
              tab === tItem.id
                ? 'accent-gradient text-white shadow-sm'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <tItem.icon className="w-3.5 h-3.5" />
            {tItem.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="glass-card rounded-2xl p-6 space-y-3">
          <h2 className="font-bold text-slate-900 dark:text-white">
            Autonomous 7-Agent Orchestration Feed
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {overview.recentAgentExecutions.map((a: any) => (
              <div key={a.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold text-indigo-600 dark:text-indigo-400">{a.agentName}</span>
                  <span className="mx-2 text-slate-400">•</span>
                  <span className="text-slate-700 dark:text-slate-300">{a.summary}</span>
                </div>
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold uppercase text-[10px]">
                  {a.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'matches' && (
        <div className="space-y-4">
          {matches.map((match) => (
            <div key={match.id} className="glass-card rounded-2xl p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white">
                    {match.lostTitle} ↔ {match.foundTitle}
                  </h3>
                  <p className="text-xs text-slate-500">
                    AI Confidence: {match.confidenceScore}% • Verification Score: {match.verificationConfidence}% • Status:{' '}
                    <strong className="uppercase">{match.status}</strong>
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleMatchDecision(match.id, 'approve')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMatchDecision(match.id, 'reject')}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                </div>
              </div>
              {match.qaAudit.length > 0 && (
                <div className="grid sm:grid-cols-2 gap-3 pt-2">
                  {match.qaAudit.map((qa: any) => (
                    <div key={qa.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 text-xs space-y-1">
                      <p className="font-semibold text-slate-700 dark:text-slate-200">{qa.questionText}</p>
                      <p className="text-blue-600 dark:text-blue-400">
                        <strong>Claimant Answer:</strong> {qa.claimantAnswer}
                      </p>
                      <p className="text-purple-600 dark:text-purple-400">
                        <strong>Finder Private Clue:</strong> {qa.finderHint}
                      </p>
                      <p className="text-slate-500">Similarity: {qa.similarityScore}%</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {tab === 'fraud' && (
        <div className="glass-card rounded-2xl p-6 space-y-3">
          {fraud.length === 0 ? (
            <p className="text-sm text-slate-500">No fraud alerts detected.</p>
          ) : (
            fraud.map((f) => (
              <div
                key={f.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="text-xs space-y-1">
                  <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-bold uppercase">
                    {f.severity} • {f.target_type}
                  </span>
                  <p className="font-semibold text-slate-900 dark:text-white">{f.reason}</p>
                  <p className="text-slate-500">Status: {f.status}</p>
                </div>
                {f.status === 'open' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleFraudUpdate(f.id, 'resolved')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                    >
                      Mark Resolved
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFraudUpdate(f.id, 'dismissed')}
                      className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-xs font-semibold"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'users' && (
        <div className="glass-card rounded-2xl p-6 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="pb-2">Name</th>
                <th className="pb-2">Email</th>
                <th className="pb-2">Role</th>
                <th className="pb-2">Status</th>
                <th className="pb-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-2.5 font-semibold text-slate-900 dark:text-white">{u.name}</td>
                  <td className="py-2.5 text-slate-500">{u.email || 'Phone Auth'}</td>
                  <td className="py-2.5 uppercase font-semibold text-indigo-600">{u.role}</td>
                  <td className="py-2.5">{u.isSuspended ? 'Suspended' : 'Active'}</td>
                  <td className="py-2.5">
                    {u.role !== 'admin' && (
                      <button
                        type="button"
                        onClick={() => handleSuspendToggle(u.id, u.isSuspended)}
                        className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 font-semibold"
                      >
                        {u.isSuspended ? 'Unsuspend' : 'Suspend'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'reports' && (
        <div className="grid md:grid-cols-2 gap-5">
          <div className="glass-card rounded-2xl p-5 space-y-2">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">Lost Reports ({reports.lost.length})</h3>
            {reports.lost.map((l) => (
              <div key={l.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 text-xs flex justify-between">
                <span>{l.title} ({l.category})</span>
                <span className="font-semibold text-blue-600">{l.status}</span>
              </div>
            ))}
          </div>
          <div className="glass-card rounded-2xl p-5 space-y-2">
            <h3 className="font-bold text-sm text-slate-900 dark:text-white">Found Reports ({reports.found.length})</h3>
            {reports.found.map((f) => (
              <div key={f.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 text-xs flex justify-between">
                <span>{f.title} ({f.category})</span>
                <span className="font-semibold text-purple-600">{f.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
