import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  CheckCircle2,
  PackageSearch,
  PlusCircle,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ConfidenceBadge } from '../components/ConfidenceBadge';

export const DashboardPage: React.FC = () => {
  const { user, notifications, t, logout } = useAuth();
  const navigate = useNavigate();

  const [myLost, setMyLost] = useState<any[]>([]);
  const [myFound, setMyFound] = useState<any[]>([]);
  const [matches, setMatches] = useState<any[]>([]);
  const [recoveries, setRecoveries] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    Promise.all([
      apiRequest<{ items: any[] }>('/items/lost?mine=true'),
      apiRequest<{ items: any[] }>('/items/found?mine=true'),
      apiRequest<{ matches: any[] }>('/matches'),
      apiRequest<{ recoveries: any[] }>('/recoveries'),
    ])
      .then(([l, f, m, r]) => {
        setMyLost(l.items);
        setMyFound(f.items);
        setMatches(m.matches);
        setRecoveries(r.recoveries);
      })
      .finally(() => setLoading(false));
  }, [user]);

  const handleDeleteAccount = async () => {
    if (!window.confirm('Permanently delete your account and anonymize personal data?')) return;
    await apiRequest('/auth/me', { method: 'DELETE' });
    logout();
    navigate('/');
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-12 text-center text-slate-500">
        Loading your FindIt AI dashboard...
      </div>
    );
  }

  const verifiedCount = recoveries.filter((r) => r.status !== 'Ownership Verification Pending').length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Welcome back, {user?.name}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Track your lost & found reports, AI matches, verification checks, and recovery handovers.
          </p>
        </div>
        <div className="flex gap-3">
          <Link
            to="/report-lost"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold shadow-sm"
          >
            <PlusCircle className="w-4 h-4" /> {t('reportLost')}
          </Link>
          <Link
            to="/report-found"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-sm font-semibold shadow-sm"
          >
            <PlusCircle className="w-4 h-4" /> {t('reportFound')}
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: t('totalLost'), value: myLost.length, icon: PackageSearch, color: 'text-blue-600' },
          { label: t('totalFound'), value: myFound.length, icon: CheckCircle2, color: 'text-purple-600' },
          { label: t('potentialMatches'), value: matches.length, icon: Sparkles, color: 'text-indigo-600' },
          { label: t('verificationPending'), value: `${verifiedCount}/${recoveries.length || 0}`, icon: ShieldCheck, color: 'text-emerald-600' },
          { label: t('recentNotifications'), value: notifications.length, icon: Bell, color: 'text-amber-600' },
        ].map((stat) => (
          <div key={stat.label} className="glass-card rounded-2xl p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                {stat.label}
              </span>
              <stat.icon className={`w-4 h-4 ${stat.color}`} />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-slate-900 dark:text-white">{stat.value}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        {/* Potential AI Matches */}
        <div className="lg:col-span-2 glass-card rounded-2xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Recent AI Matches
            </h2>
            <Link to="/matches" className="text-xs font-semibold text-indigo-600 hover:underline">
              View All →
            </Link>
          </div>
          {matches.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">
              No AI matches yet. Submit a lost or found report to trigger our 7-agent matching pipeline.
            </p>
          ) : (
            <div className="space-y-3">
              {matches.slice(0, 4).map((m) => (
                <div
                  key={m.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm text-slate-900 dark:text-white">
                        {m.lostItem.title} ↔ {m.foundItem.title}
                      </span>
                      <ConfidenceBadge score={m.confidenceScore} band={m.confidenceBand} />
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Distance: {m.distanceKm} km • Status: <strong className="uppercase">{m.status}</strong>
                    </p>
                  </div>
                  <Link
                    to={m.recovery ? `/recoveries/${m.recovery.id}` : `/matches/${m.id}`}
                    className="px-3.5 py-2 rounded-lg accent-gradient text-white text-xs font-semibold"
                  >
                    {m.recovery ? 'Track Recovery' : 'Verify Ownership'}
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recovery Progress & Notifications */}
        <div className="space-y-6">
          <div className="glass-card rounded-2xl p-6">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-4">
              Recovery Progress
            </h2>
            {recoveries.length === 0 ? (
              <p className="text-xs text-slate-500">No active recoveries yet.</p>
            ) : (
              <div className="space-y-3">
                {recoveries.slice(0, 4).map((r) => (
                  <Link
                    key={r.id}
                    to={`/recoveries/${r.id}`}
                    className="block p-3 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-indigo-400 transition"
                  >
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {r.lostTitle}
                    </p>
                    <p className="text-xs text-indigo-600 dark:text-indigo-400 font-medium mt-0.5">
                      {r.status}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="glass-card rounded-2xl p-6">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-2">
              Privacy & Data Control
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
              You control your data. Deleting your account removes personal identifiers and anonymizes reports.
            </p>
            <button
              type="button"
              onClick={handleDeleteAccount}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-600 hover:text-rose-700"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete Account & Personal Data
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
