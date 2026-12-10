import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  CheckCircle2,
  Clock,
  Lock,
  MapPin,
  MessageSquare,
  QrCode,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest, getStoredToken } from '../lib/api';
import { MapPicker } from '../components/MapPicker';

const WORKFLOW_STAGES = [
  'Report Submitted',
  'AI Analysis in Progress',
  'Potential Match Found',
  'Ownership Verification Pending',
  'Ownership Verified',
  'Recovery Coordination',
  'Item Returned',
  'Case Closed',
];

export const RecoveryListPage: React.FC = () => {
  const [recoveries, setRecoveries] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<{ recoveries: any[] }>('/recoveries')
      .then((d) => setRecoveries(d.recoveries))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
          Recovery Tracking
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Monitor verification progress, coordinate safe public pickups, and confirm QR handovers.
        </p>
      </div>

      {loading ? (
        <p className="text-slate-500 py-8">Loading recoveries...</p>
      ) : recoveries.length === 0 ? (
        <div className="glass-card rounded-2xl p-12 text-center text-slate-500">
          No recovery workflows initialized yet. Verify ownership on an AI Match to start recovery coordination.
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-5">
          {recoveries.map((r) => (
            <Link
              key={r.id}
              to={`/recoveries/${r.id}`}
              className="glass-card rounded-2xl p-6 hover:border-indigo-400 transition space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="px-3 py-1 rounded-full text-xs font-semibold bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300">
                  {r.status}
                </span>
                <span className="text-xs text-slate-500">
                  Verification: {r.verificationConfidence}%
                </span>
              </div>
              <h3 className="font-bold text-slate-900 dark:text-white">
                {r.lostTitle} ↔ {r.foundTitle}
              </h3>
              <p className="text-xs text-slate-500 flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-blue-500" />
                {r.pickupPointName || 'Pickup point pending'}
              </p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
};

export const RecoveryDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPointIdx, setSelectedPointIdx] = useState(0);
  const [scheduledAt, setScheduledAt] = useState(() =>
    new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 16)
  );
  const [chatText, setChatText] = useState('');
  const [qrInput, setQrInput] = useState('');
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadDetail = async () => {
    if (!id) return;
    try {
      const res = await apiRequest(`/recoveries/${id}`);
      setDetail(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDetail();
  }, [id]);

  // Subscribe to real-time WebSocket recovery messages
  useEffect(() => {
    const token = getStoredToken();
    if (!id || !token) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(
      `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}&recoveryId=${encodeURIComponent(id)}`
    );
    ws.onmessage = (evt) => {
      try {
        const data = JSON.parse(evt.data);
        if (data.event === 'chat_message' && data.recoveryId === id) {
          setDetail((prev: any) => {
            if (!prev) return prev;
            if (prev.messages.some((m: any) => m.id === data.message.id)) return prev;
            return { ...prev, messages: [...prev.messages, data.message] };
          });
        }
      } catch {
        // Ignore
      }
    };
    return () => ws.close();
  }, [id]);

  const handleArrangePickup = async () => {
    if (!detail) return;
    setError(null);
    const pt = detail.safePickupSuggestions[selectedPointIdx];
    try {
      await apiRequest(`/recoveries/${id}/pickup`, {
        method: 'PATCH',
        body: JSON.stringify({
          pickupPointName: pt.name,
          pickupPointLat: pt.latitude,
          pickupPointLng: pt.longitude,
          scheduledAt: new Date(scheduledAt).toISOString(),
        }),
      });
      setActionMsg(`Safe pickup scheduled at ${pt.name}.`);
      await loadDetail();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    try {
      const res = await apiRequest<{ message: any }>(`/recoveries/${id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: chatText }),
      });
      setChatText('');
      setDetail((prev: any) => {
        if (!prev) return prev;
        if (prev.messages.some((m: any) => m.id === res.message.id)) return prev;
        return { ...prev, messages: [...prev.messages, res.message] };
      });
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleConfirmReturn = async (useQr = false) => {
    setError(null);
    try {
      await apiRequest(`/recoveries/${id}/confirm`, {
        method: 'POST',
        body: JSON.stringify(useQr ? { qrToken: qrInput.trim() } : {}),
      });
      setActionMsg('Return confirmation recorded.');
      await loadDetail();
    } catch (err: any) {
      setError(err.message);
    }
  };

  if (loading) {
    return <div className="max-w-6xl mx-auto px-4 py-12 text-center text-slate-500">Loading recovery timeline...</div>;
  }
  if (!detail) {
    return <div className="max-w-6xl mx-auto px-4 py-12 text-center text-rose-600">{error || 'Not found'}</div>;
  }

  const r = detail.recovery;
  const activeStageIdx = Math.max(0, WORKFLOW_STAGES.indexOf(r.status));
  const selectedSuggestion = detail.safePickupSuggestions[selectedPointIdx];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="glass-card rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Recovery Case #{r.id.slice(0, 8)}
            </span>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              {r.lostTitle} ↔ {r.foundTitle}
            </h1>
          </div>
          <span className="px-3.5 py-1.5 rounded-full text-xs font-bold accent-gradient text-white">
            {r.status}
          </span>
        </div>

        {/* 8-Stage Progress Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 pt-2">
          {WORKFLOW_STAGES.map((stage, i) => {
            const done = i <= activeStageIdx;
            return (
              <div
                key={stage}
                className={`p-2.5 rounded-xl border text-[11px] font-semibold flex flex-col gap-1 ${
                  done
                    ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-400'
                }`}
              >
                <CheckCircle2 className={`w-3.5 h-3.5 ${done ? 'text-indigo-600' : 'text-slate-300'}`} />
                <span className="leading-tight">{stage}</span>
              </div>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {actionMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-xs text-emerald-700 dark:text-emerald-300">
          {actionMsg}
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Safe Pickup Coordination & QR */}
        <div className="space-y-6">
          <div className="glass-card rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <MapPin className="w-5 h-5 text-blue-500" />
              Safe Public Pickup Coordination
            </h2>

            {r.status === 'Ownership Verification Pending' ? (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                Pickup scheduling unlocks once ownership verification is approved.
              </p>
            ) : (
              <>
                <div className="space-y-2">
                  {detail.safePickupSuggestions.map((pt: any, idx: number) => (
                    <label
                      key={pt.name}
                      className={`block p-3 rounded-xl border cursor-pointer transition ${
                        selectedPointIdx === idx
                          ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="radio"
                          name="pickup"
                          checked={selectedPointIdx === idx}
                          onChange={() => setSelectedPointIdx(idx)}
                        />
                        <span className="text-sm font-semibold text-slate-900 dark:text-white">
                          {pt.name}
                        </span>
                        <span className="ml-auto text-[10px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {pt.category}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1 ml-6">{pt.safetyNote}</p>
                    </label>
                  ))}
                </div>

                <div className="flex flex-wrap gap-3 items-end">
                  <div className="flex-1 min-w-[200px]">
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Scheduled Meetup Time
                    </label>
                    <input
                      type="datetime-local"
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleArrangePickup}
                    className="px-4 py-2.5 rounded-xl accent-gradient text-white text-xs font-semibold"
                  >
                    Confirm Pickup Point
                  </button>
                </div>

                {selectedSuggestion && (
                  <MapPicker
                    latitude={selectedSuggestion.latitude}
                    longitude={selectedSuggestion.longitude}
                    interactive={false}
                    heightClass="h-44"
                    markers={[
                      {
                        lat: selectedSuggestion.latitude,
                        lng: selectedSuggestion.longitude,
                        label: selectedSuggestion.name,
                        color: 'emerald',
                      },
                    ]}
                  />
                )}
              </>
            )}
          </div>

          {/* QR Code Handover Pass */}
          <div className="glass-card rounded-2xl p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <QrCode className="w-5 h-5 text-purple-500" />
              QR-Code Recovery Handover
            </h2>
            <div className="flex flex-col sm:flex-row items-center gap-5">
              <div className="p-3 bg-white rounded-2xl border border-slate-200">
                <QRCodeSVG
                  value={JSON.stringify({ recoveryId: r.id, qrToken: r.qrToken })}
                  size={120}
                />
              </div>
              <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300 flex-1">
                <p>
                  <strong>QR Verification Token:</strong>{' '}
                  <code className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono">
                    {r.qrToken}
                  </code>
                </p>
                <p>
                  Owner Confirmed: <strong>{r.ownerConfirmed ? 'Yes' : 'Pending'}</strong> • Finder Confirmed:{' '}
                  <strong>{r.finderConfirmed ? 'Yes' : 'Pending'}</strong>
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleConfirmReturn(false)}
                    disabled={r.status === 'Case Closed'}
                    className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 inline mr-1" />
                    Confirm Handover
                  </button>
                </div>
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={qrInput}
                    onChange={(e) => setQrInput(e.target.value)}
                    placeholder="Enter scanned QR token to instant-close"
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleConfirmReturn(true)}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white font-semibold"
                  >
                    Verify QR
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Anonymous Encrypted Chat & Audit History */}
        <div className="space-y-6">
          <div className="glass-card rounded-2xl p-6 flex flex-col h-[420px]">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-indigo-500" />
                Anonymous Encrypted Chat
              </h2>
              <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 font-semibold">
                <Lock className="w-3 h-3" /> Private Info Protected
              </span>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-3">
              {detail.messages.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-12">
                  No messages yet. Coordinate safely without sharing personal phone numbers or home addresses.
                </p>
              ) : (
                detail.messages.map((m: any) => (
                  <div
                    key={m.id}
                    className={`flex flex-col ${m.isMine ? 'items-end' : 'items-start'}`}
                  >
                    <span className="text-[10px] text-slate-400 mb-0.5">{m.senderAlias}</span>
                    <div
                      className={`max-w-[80%] px-3.5 py-2 rounded-2xl text-xs ${
                        m.isMine
                          ? 'accent-gradient text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      {m.body}
                    </div>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleSendMessage} className="pt-3 border-t border-slate-200 dark:border-slate-800 flex gap-2">
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Type an encrypted message..."
                className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl accent-gradient text-white flex items-center gap-1 text-xs font-semibold"
              >
                <Send className="w-3.5 h-3.5" /> Send
              </button>
            </form>
          </div>

          <div className="glass-card rounded-2xl p-6">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-3">
              <Clock className="w-4 h-4 text-slate-500" /> Recovery Audit Timeline
            </h2>
            <div className="space-y-2.5 max-h-48 overflow-y-auto">
              {detail.history.map((h: any) => (
                <div key={h.id} className="text-xs border-l-2 border-indigo-500 pl-3 py-0.5">
                  <p className="font-semibold text-slate-800 dark:text-slate-200">{h.status}</p>
                  <p className="text-slate-500">{h.notes}</p>
                  <p className="text-[10px] text-slate-400">
                    {new Date(h.createdAt).toLocaleString()} ({h.actorRole})
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
