import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Calendar, MapPin, ShieldCheck, Sparkles } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ConfidenceBadge } from '../components/ConfidenceBadge';
import { MapPicker } from '../components/MapPicker';

export const MatchesPage: React.FC = () => {
  const { t } = useAuth();
  const [matches, setMatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedMapMatch, setSelectedMapMatch] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ matches: any[] }>('/matches')
      .then((d) => setMatches(d.matches))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="max-w-7xl mx-auto px-4 py-12 text-center text-slate-500">Loading AI matches...</div>;
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Sparkles className="w-6 h-6 text-indigo-500" />
          AI Match Results
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {t('confidenceNote')}
        </p>
      </div>

      {matches.length === 0 ? (
        <div className="glass-card rounded-2xl p-12 text-center text-slate-500">
          No potential AI matches found for your reports yet.
        </div>
      ) : (
        <div className="space-y-6">
          {matches.map((m) => (
            <div key={m.id} className="glass-card rounded-3xl p-6 shadow-sm space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <ConfidenceBadge score={m.confidenceScore} band={m.confidenceBand} />
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    Engine: {m.aiMode}
                  </span>
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 uppercase">
                    {m.status}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedMapMatch((cur) => (cur === m.id ? null : m.id))
                    }
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    {selectedMapMatch === m.id ? 'Hide Map' : 'Compare Map'}
                  </button>
                  {m.recovery ? (
                    <Link
                      to={`/recoveries/${m.recovery.id}`}
                      className="px-4 py-2 rounded-xl accent-gradient text-white text-xs font-semibold"
                    >
                      Open Recovery Workflow →
                    </Link>
                  ) : m.roleInMatch !== 'finder' ? (
                    <Link
                      to={`/matches/${m.id}`}
                      className="px-4 py-2 rounded-xl accent-gradient text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <ShieldCheck className="w-4 h-4" /> Verify Ownership
                    </Link>
                  ) : (
                    <span className="text-xs text-slate-500 font-medium">
                      Awaiting Owner Claim
                    </span>
                  )}
                </div>
              </div>

              {/* Side-by-side Lost vs Found comparison */}
              <div className="grid md:grid-cols-2 gap-4">
                {[
                  { label: 'Lost Report', item: m.lostItem, time: m.lostItem.lastSeenAt, accent: 'border-blue-200 dark:border-blue-900' },
                  { label: 'Found Submission', item: m.foundItem, time: m.foundItem.foundAt, accent: 'border-purple-200 dark:border-purple-900' },
                ].map((side) => (
                  <div
                    key={side.label}
                    className={`p-4 rounded-2xl border ${side.accent} bg-white/60 dark:bg-slate-900/50 flex gap-4`}
                  >
                    <div className="w-24 h-24 rounded-xl bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0">
                      {side.item.images?.[0] ? (
                        <img
                          src={side.item.images[0].filePath}
                          alt={side.item.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[10px] text-slate-400">
                          No Photo
                        </div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                        {side.label}
                      </span>
                      <h3 className="font-bold text-sm text-slate-900 dark:text-white truncate">
                        {side.item.title}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 mt-0.5">
                        {side.item.description}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-500">
                        <span className="flex items-center gap-1">
                          <MapPin className="w-3 h-3" /> {side.item.locationName || 'Pinned'}
                        </span>
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3" /> {new Date(side.time).toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* 5-Factor Similarity Breakdown */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2">
                {[
                  { label: 'Computer Vision', val: m.imageSimilarity },
                  { label: 'Semantic NLP', val: m.textSimilarity },
                  { label: 'Category/Brand', val: m.categorySimilarity },
                  { label: `Geo (${m.distanceKm} km)`, val: m.locationSimilarity },
                  { label: 'Time Alignment', val: m.timeSimilarity },
                ].map((f) => (
                  <div key={f.label} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/70">
                    <div className="flex justify-between text-[11px] font-semibold mb-1.5">
                      <span className="text-slate-600 dark:text-slate-400">{f.label}</span>
                      <span className="text-slate-900 dark:text-white">{f.val}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full accent-gradient rounded-full"
                        style={{ width: `${Math.min(100, f.val)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/50 p-3 rounded-xl">
                {m.explanation}
              </p>

              {selectedMapMatch === m.id && (
                <MapPicker
                  latitude={m.lostItem.latitude}
                  longitude={m.lostItem.longitude}
                  interactive={false}
                  heightClass="h-60"
                  markers={[
                    {
                      lat: m.lostItem.latitude,
                      lng: m.lostItem.longitude,
                      label: `Lost: ${m.lostItem.title}`,
                      color: 'blue',
                    },
                    {
                      lat: m.foundItem.latitude,
                      lng: m.foundItem.longitude,
                      label: `Found: ${m.foundItem.title}`,
                      color: 'purple',
                    },
                  ]}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
