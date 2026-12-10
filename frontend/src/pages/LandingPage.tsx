import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Cpu,
  Eye,
  Lock,
  MapPin,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';

interface PlatformStats {
  lostReports: number;
  foundReports: number;
  aiMatches: number;
  itemsRecovered: number;
  autonomousAgentsActive: number;
}

interface AiStatus {
  visionProvider: string;
  nlpEmbeddingProvider: string;
  externalAiConfigured: boolean;
  databaseClient: string;
}

export const LandingPage: React.FC = () => {
  const { t } = useAuth();
  const [stats, setStats] = useState<PlatformStats>({
    lostReports: 0,
    foundReports: 0,
    aiMatches: 0,
    itemsRecovered: 0,
    autonomousAgentsActive: 7,
  });
  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);

  useEffect(() => {
    apiRequest<PlatformStats>('/system/stats').then(setStats).catch(() => {});
    apiRequest<AiStatus>('/system/ai-status').then(setAiStatus).catch(() => {});
  }, []);

  return (
    <div className="min-h-screen">
      {/* Hero */}
      <section className="relative overflow-hidden navy-gradient text-white py-20 lg:py-28">
        <div className="absolute inset-0 opacity-25 pointer-events-none bg-[radial-gradient(circle_at_top_right,#7c3aed,transparent_50%),radial-gradient(circle_at_bottom_left,#2563eb,transparent_50%)]" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="max-w-3xl"
          >
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/10 border border-white/20 text-xs font-semibold text-indigo-200 mb-6">
              <Sparkles className="w-3.5 h-3.5 text-purple-300" />
              <span>{t('tagline')}</span>
            </div>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-tight">
              {t('heroTitle')}
            </h1>
            <p className="mt-5 text-lg text-slate-300 leading-relaxed max-w-2xl">
              {t('heroSubtitle')}
            </p>

            <div className="mt-8 flex flex-wrap gap-4">
              <Link
                to="/report-lost"
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow-lg shadow-blue-600/30 transition"
              >
                <Search className="w-4 h-4" />
                {t('reportLost')}
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/report-found"
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/25 text-white font-semibold backdrop-blur transition"
              >
                <Upload className="w-4 h-4" />
                {t('reportFound')}
              </Link>
            </div>

            {aiStatus && (
              <div className="mt-8 inline-flex flex-wrap items-center gap-3 px-4 py-2.5 rounded-xl bg-slate-950/60 border border-indigo-400/30 text-xs text-slate-300">
                <span className="flex items-center gap-1.5 font-semibold text-emerald-300">
                  <Cpu className="w-3.5 h-3.5" />
                  AI Mode: {aiStatus.externalAiConfigured ? 'Cloud + Local Hybrid' : 'Local CV & Semantic Engine'}
                </span>
                <span className="text-slate-500">|</span>
                <span>Vision: {aiStatus.visionProvider}</span>
                <span className="text-slate-500">|</span>
                <span>DB: {aiStatus.databaseClient}</span>
              </div>
            )}
          </motion.div>

          {/* Platform Stats */}
          <div className="mt-14 grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: t('totalLost'), value: stats.lostReports },
              { label: t('totalFound'), value: stats.foundReports },
              { label: t('potentialMatches'), value: stats.aiMatches },
              { label: t('itemsRecovered'), value: stats.itemsRecovered },
            ].map((s, idx) => (
              <motion.div
                key={s.label}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 + idx * 0.06 }}
                className="rounded-2xl bg-white/10 border border-white/15 backdrop-blur-md p-5"
              >
                <p className="text-3xl font-extrabold text-white">{s.value}</p>
                <p className="text-xs uppercase tracking-wider text-indigo-200 mt-1">{s.label}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section className="py-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-2xl mx-auto mb-12">
          <h2 className="text-3xl font-bold text-slate-900 dark:text-white">{t('howItWorks')}</h2>
          <p className="mt-3 text-slate-600 dark:text-slate-400">
            Seven coordinated autonomous AI agents process every report from submission to safe handover.
          </p>
        </div>

        <div className="grid md:grid-cols-4 gap-6">
          {[
            {
              step: '01',
              icon: Upload,
              title: 'Submit With Photos & Pin',
              desc: 'Report lost or found belongings with multi-image upload, voice dictation, and interactive map pins.',
            },
            {
              step: '02',
              icon: Eye,
              title: 'CV & Semantic Analysis',
              desc: 'Vision extracts color histograms & perceptual hashes while NLP encodes 128-dim semantic embeddings.',
            },
            {
              step: '03',
              icon: Lock,
              title: 'Zero-Leak Verification',
              desc: 'Claimants answer private hidden-mark questions. AI scores never act as sole proof of ownership.',
            },
            {
              step: '04',
              icon: CheckCircle2,
              title: 'Safe QR Recovery',
              desc: 'Coordinate anonymously via encrypted chat, meet at civic safe points, and confirm return with QR.',
            },
          ].map((card) => (
            <div
              key={card.step}
              className="glass-card rounded-2xl p-6 shadow-sm hover:shadow-md transition"
            >
              <div className="flex items-center justify-between mb-4">
                <div className="w-10 h-10 rounded-xl accent-gradient text-white flex items-center justify-center">
                  <card.icon className="w-5 h-5" />
                </div>
                <span className="text-xs font-bold text-indigo-500">{card.step}</span>
              </div>
              <h3 className="font-bold text-slate-900 dark:text-white">{card.title}</h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {card.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* AI Matching + Safety */}
      <section className="py-16 bg-slate-100/70 dark:bg-slate-900/50 border-y border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-2 gap-8">
          <div className="glass-card rounded-2xl p-8">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400 mb-3">
              <Bot className="w-4 h-4" />
              {t('aiMatchingTitle')}
            </div>
            <h3 className="text-2xl font-bold text-slate-900 dark:text-white">
              Transparent Weighted Confidence Bands
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Every match combines Computer Vision similarity, NLP semantic embeddings, category/brand alignment, Haversine distance, and timeline plausibility.
            </p>
            <div className="mt-6 space-y-3 text-sm">
              <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900">
                <span className="font-semibold text-emerald-800 dark:text-emerald-300">90–100%</span>
                <span className="text-emerald-700 dark:text-emerald-400">Very strong potential match</span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900">
                <span className="font-semibold text-blue-800 dark:text-blue-300">75–89%</span>
                <span className="text-blue-700 dark:text-blue-400">Strong potential match</span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900">
                <span className="font-semibold text-amber-800 dark:text-amber-300">50–74%</span>
                <span className="text-amber-700 dark:text-amber-400">Possible match</span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-100 dark:bg-slate-800">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Below 50%</span>
                <span className="text-slate-600 dark:text-slate-400">Low-priority match</span>
              </div>
            </div>
          </div>

          <div className="glass-card rounded-2xl p-8">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400 mb-3">
              <ShieldCheck className="w-4 h-4" />
              {t('safetyTitle')}
            </div>
            <h3 className="text-2xl font-bold text-slate-900 dark:text-white">
              Built-In Fraud & Privacy Protection
            </h3>
            <ul className="mt-5 space-y-4 text-sm text-slate-700 dark:text-slate-300">
              <li className="flex items-start gap-3">
                <Lock className="w-5 h-5 text-indigo-500 shrink-0 mt-0.5" />
                <span>
                  <strong>AES-256-GCM Encrypted Secrets:</strong> Serial numbers, phone numbers, and private finder clues are encrypted at rest and never published.
                </span>
              </li>
              <li className="flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-purple-500 shrink-0 mt-0.5" />
                <span>
                  <strong>Autonomous Fraud Detection Agent:</strong> Automatically flags duplicate photos via perceptual hashing, spam solicitation, and suspicious multi-claims.
                </span>
              </li>
              <li className="flex items-start gap-3">
                <MapPin className="w-5 h-5 text-blue-500 shrink-0 mt-0.5" />
                <span>
                  <strong>Safe Public Pickup Points:</strong> Suggests monitored police help desks, transit counters, and civic lobbies instead of private addresses.
                </span>
              </li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
};
