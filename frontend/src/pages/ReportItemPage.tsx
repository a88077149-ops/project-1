import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Crosshair, ImagePlus, Lock, Sparkles, UploadCloud } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { MapPicker } from '../components/MapPicker';
import { VoiceInputButton } from '../components/VoiceInputButton';

const CATEGORIES = [
  'Electronics',
  'Wallets & Bags',
  'Keys & Access Cards',
  'Documents & IDs',
  'Jewelry & Watches',
  'Eyewear',
  'Clothing & Accessories',
  'Other',
];

export const ReportItemPage: React.FC<{ mode: 'lost' | 'found' }> = ({ mode }) => {
  const { t } = useAuth();
  const navigate = useNavigate();

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Electronics');
  const [description, setDescription] = useState('');
  const [brand, setBrand] = useState('');
  const [color, setColor] = useState('');
  const [model, setModel] = useState('');
  const [identifyingFeatures, setIdentifyingFeatures] = useState('');
  const [privateDetails, setPrivateDetails] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [timestamp, setTimestamp] = useState(() => new Date().toISOString().slice(0, 16));
  const [latitude, setLatitude] = useState(17.4486);
  const [longitude, setLongitude] = useState(78.3808);
  const [locationName, setLocationName] = useState('');
  const [contactPreference, setContactPreference] = useState<'in_app' | 'email' | 'phone'>('in_app');
  const [rewardInfo, setRewardInfo] = useState('');
  const [custodyStatus, setCustodyStatus] = useState<'safely_stored' | 'handed_to_authority'>('safely_stored');
  const [authorityDetails, setAuthorityDetails] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);

  const [aiDrafting, setAiDrafting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []).slice(0, 5);
    setFiles(selected);
    setPreviews(selected.map((f) => URL.createObjectURL(f)));
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(Number(pos.coords.latitude.toFixed(6)));
        setLongitude(Number(pos.coords.longitude.toFixed(6)));
      },
      () => setError('Unable to access browser geolocation. You can click the map directly.')
    );
  };

  const handleAiDescribe = async () => {
    setAiDrafting(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('title', title);
      form.append('category', category);
      form.append('brand', brand);
      form.append('color', color);
      form.append('model', model);
      form.append('rawNotes', description);
      if (files[0]) form.append('image', files[0]);
      const res = await apiRequest<{ description: string }>('/items/ai-describe', {
        method: 'POST',
        body: form,
      });
      setDescription(res.description);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setAiDrafting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('title', title);
      form.append('category', category);
      form.append('description', description);
      if (brand) form.append('brand', brand);
      if (color) form.append('color', color);
      if (model) form.append('model', model);
      form.append('latitude', String(latitude));
      form.append('longitude', String(longitude));
      if (locationName) form.append('locationName', locationName);
      form.append('isAnonymous', String(isAnonymous));

      if (mode === 'lost') {
        if (identifyingFeatures) form.append('identifyingFeatures', identifyingFeatures);
        if (privateDetails) form.append('privateIdentifyingDetails', privateDetails);
        if (serialNumber) form.append('serialNumber', serialNumber);
        form.append('lastSeenAt', new Date(timestamp).toISOString());
        form.append('contactPreference', contactPreference);
        if (rewardInfo) form.append('rewardInfo', rewardInfo);
      } else {
        form.append('privateIdentifyingDetails', privateDetails);
        form.append('foundAt', new Date(timestamp).toISOString());
        form.append('custodyStatus', custodyStatus);
        if (authorityDetails) form.append('authorityDetails', authorityDetails);
      }

      for (const f of files) {
        form.append('images', f);
      }

      const data = await apiRequest<{ matchesFound: number }>(`/items/${mode}`, {
        method: 'POST',
        body: form,
      });

      if (data.matchesFound > 0) {
        navigate('/matches');
      } else {
        navigate('/dashboard');
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
      <div className="glass-card rounded-3xl p-6 sm:p-8 shadow-xl">
        <div className="mb-6">
          <span
            className={`inline-block px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider mb-2 ${
              mode === 'lost'
                ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                : 'bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300'
            }`}
          >
            {mode === 'lost' ? 'Lost Item Report' : 'Found Item Submission'}
          </span>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            {mode === 'lost' ? t('reportLost') : t('reportFound')}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            AI agents will automatically analyze your images, extract semantic embeddings, and scan for matches.
          </p>
        </div>

        {error && (
          <div className="mb-5 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Basic Details */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Item Name *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={mode === 'lost' ? 'e.g., Navy Blue iPhone 15 Pro' : 'e.g., Black Leather Wallet'}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Category *
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Brand
              </label>
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="Apple, Fossil, Sony..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Colour
              </label>
              <input
                type="text"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                placeholder="Navy Blue, Black..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Model
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="iPhone 15 Pro, WH-1000XM5..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
              />
            </div>
          </div>

          {/* Photos */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Upload Photographs (Up to 5 images — analyzed by Computer Vision)
            </label>
            <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-6 cursor-pointer hover:border-indigo-500 transition bg-slate-50/50 dark:bg-slate-900/40">
              <ImagePlus className="w-8 h-8 text-indigo-500 mb-2" />
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Click to choose JPEG, PNG, or WebP photos
              </span>
              <input
                type="file"
                multiple
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
            {previews.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-3">
                {previews.map((src, i) => (
                  <img
                    key={i}
                    src={src}
                    alt={`Preview ${i + 1}`}
                    className="w-20 h-20 object-cover rounded-xl border border-slate-200 dark:border-slate-700"
                  />
                ))}
              </div>
            )}
          </div>

          {/* Description + Voice + AI Generate */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Detailed Public Description *
              </label>
              <div className="flex items-center gap-2">
                <VoiceInputButton
                  onTranscript={(spoken) =>
                    setDescription((prev) => (prev ? `${prev} ${spoken}` : spoken))
                  }
                />
                <button
                  type="button"
                  onClick={handleAiDescribe}
                  disabled={aiDrafting}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-50 text-purple-700 hover:bg-purple-100 dark:bg-purple-950/60 dark:text-purple-300 text-xs font-semibold"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {aiDrafting ? 'Generating...' : t('aiDraftBtn')}
                </button>
              </div>
            </div>
            <textarea
              required
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe appearance, case, context where it was lost/found (avoid posting private serial numbers here)..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
            />
          </div>

          {/* Private Encrypted Ownership Details */}
          <div className="p-4 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/25 border border-indigo-200 dark:border-indigo-900 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-indigo-800 dark:text-indigo-300">
              <Lock className="w-4 h-4" />
              Encrypted Private Verification Details (Never Shown Publicly)
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {mode === 'found'
                  ? 'Hidden Identifying Clues (scratches, stickers, lockscreen, contents) *'
                  : 'Private Identifying Marks / Unique Clues'}
              </label>
              <textarea
                required={mode === 'found'}
                rows={2}
                value={privateDetails}
                onChange={(e) => setPrivateDetails(e.target.value)}
                placeholder="e.g., Astronaut sticker inside cover, dog lockscreen wallpaper, small dent on top-right corner..."
                className="w-full px-3.5 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 text-sm"
              />
            </div>

            {mode === 'lost' && (
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Serial / IMEI Number (Encrypted)
                  </label>
                  <input
                    type="text"
                    value={serialNumber}
                    onChange={(e) => setSerialNumber(e.target.value)}
                    placeholder="Optional — encrypted at rest"
                    className="w-full px-3.5 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    General Identifying Features
                  </label>
                  <input
                    type="text"
                    value={identifyingFeatures}
                    onChange={(e) => setIdentifyingFeatures(e.target.value)}
                    placeholder="Clear MagSafe case, lanyard..."
                    className="w-full px-3.5 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Date/Time & Location Map */}
          <div className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {mode === 'lost' ? 'Last Seen Date & Time *' : 'Found Date & Time *'}
                </label>
                <input
                  type="datetime-local"
                  required
                  value={timestamp}
                  onChange={(e) => setTimestamp(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Landmark / Location Name
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={locationName}
                    onChange={(e) => setLocationName(e.target.value)}
                    placeholder="e.g., Hitec City Metro Station"
                    className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                  <button
                    type="button"
                    onClick={handleUseMyLocation}
                    title="Use current GPS"
                    className="px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Crosshair className="w-4 h-4 text-indigo-500" />
                  </button>
                </div>
              </div>
            </div>

            <MapPicker
              latitude={latitude}
              longitude={longitude}
              onChange={(lat, lng) => {
                setLatitude(lat);
                setLongitude(lng);
              }}
            />
          </div>

          {/* Role-Specific Options */}
          {mode === 'lost' ? (
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Contact Preference
                </label>
                <select
                  value={contactPreference}
                  onChange={(e) => setContactPreference(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                >
                  <option value="in_app">Secure Anonymous In-App Messaging (Recommended)</option>
                  <option value="email">Email Notification</option>
                  <option value="phone">Phone Notification</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Optional Reward Information
                </label>
                <input
                  type="text"
                  value={rewardInfo}
                  onChange={(e) => setRewardInfo(e.target.value)}
                  placeholder="Optional gratitude reward"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                />
              </div>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Item Custody Status
                </label>
                <select
                  value={custodyStatus}
                  onChange={(e) => setCustodyStatus(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                >
                  <option value="safely_stored">Safely Stored by Me</option>
                  <option value="handed_to_authority">Handed to Local Authority / Security Desk</option>
                </select>
              </div>
              {custodyStatus === 'handed_to_authority' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Authority / Desk Name
                  </label>
                  <input
                    type="text"
                    value={authorityDetails}
                    onChange={(e) => setAuthorityDetails(e.target.value)}
                    placeholder="Metro Security Desk / Police Station"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
                  />
                </div>
              )}
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={isAnonymous}
              onChange={(e) => setIsAnonymous(e.target.checked)}
              className="rounded"
            />
            <span>Submit anonymously (hide my identity in public listings and chat aliases)</span>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 rounded-xl accent-gradient text-white font-semibold text-sm shadow-lg shadow-indigo-500/25 flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-60 transition"
          >
            <UploadCloud className="w-4 h-4" />
            {submitting ? 'Analyzing & Matching with AI Agents...' : t('submitReport')}
          </button>
        </form>
      </div>
    </div>
  );
};
