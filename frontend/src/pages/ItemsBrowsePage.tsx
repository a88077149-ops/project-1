import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Compass, MapPin, Search, Tag } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { MapPicker } from '../components/MapPicker';

const CATEGORIES = [
  'All',
  'Electronics',
  'Wallets & Bags',
  'Keys & Access Cards',
  'Documents & IDs',
  'Jewelry & Watches',
  'Eyewear',
  'Clothing & Accessories',
  'Other',
];

export const ItemsBrowsePage: React.FC<{ mode: 'lost' | 'found' }> = ({ mode }) => {
  const { t } = useAuth();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('All');
  const [locationFilter, setLocationFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [nearbyCoords, setNearbyCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [radiusKm, setRadiusKm] = useState(15);

  const loadItems = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (category !== 'All') params.set('category', category);
      if (locationFilter) params.set('location', locationFilter);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (mode === 'found' && nearbyCoords) {
        params.set('lat', String(nearbyCoords.lat));
        params.set('lng', String(nearbyCoords.lng));
        params.set('radiusKm', String(radiusKm));
      }
      const data = await apiRequest<{ items: any[] }>(`/items/${mode}?${params.toString()}`);
      setItems(data.items);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadItems();
  }, [mode, category, nearbyCoords, radiusKm]);

  const enableNearbyDiscovery = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setNearbyCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        // Default to city center if geolocation blocked
        setNearbyCoords({ lat: 17.4486, lng: 78.3808 });
      }
    );
  };

  const markers = items.map((item) => ({
    lat: item.latitude,
    lng: item.longitude,
    label: `${item.title} (${item.locationName || item.category})`,
    color: (mode === 'lost' ? 'blue' : 'purple') as 'blue' | 'purple',
  }));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            {mode === 'lost' ? 'Reported Lost Items' : 'Submitted Found Items'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {mode === 'found'
              ? 'Private identifying clues are hidden to protect rightful owners.'
              : 'Browse active missing item reports and help reconnect belongings.'}
          </p>
        </div>
        <Link
          to={mode === 'lost' ? '/report-lost' : '/report-found'}
          className="px-4 py-2.5 rounded-xl accent-gradient text-white text-sm font-semibold shadow-sm"
        >
          + {mode === 'lost' ? t('reportLost') : t('reportFound')}
        </Link>
      </div>

      {/* Filters */}
      <div className="glass-card rounded-2xl p-4 grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadItems()}
            placeholder={t('searchPlaceholder')}
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c === 'All' ? t('allCategories') : c}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={locationFilter}
          onChange={(e) => setLocationFilter(e.target.value)}
          placeholder="Filter by city/area..."
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        />
        <div className="flex gap-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="flex-1 px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
          />
          <button
            type="button"
            onClick={loadItems}
            className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white text-xs font-semibold"
          >
            Apply
          </button>
        </div>
      </div>

      {mode === 'found' && (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={enableNearbyDiscovery}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-semibold border border-indigo-200 dark:border-indigo-800"
          >
            <Compass className="w-4 h-4" />
            {nearbyCoords ? 'Nearby Discovery Active' : 'Discover Nearby Found Items'}
          </button>
          {nearbyCoords && (
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span>Within {radiusKm} km</span>
              <input
                type="range"
                min={2}
                max={50}
                value={radiusKm}
                onChange={(e) => setRadiusKm(Number(e.target.value))}
              />
              <button
                type="button"
                onClick={() => setNearbyCoords(null)}
                className="text-rose-600 font-semibold"
              >
                Reset
              </button>
            </div>
          )}
        </div>
      )}

      {/* Map Overview */}
      {items.length > 0 && (
        <MapPicker
          latitude={items[0].latitude}
          longitude={items[0].longitude}
          markers={markers}
          interactive={false}
          heightClass="h-56"
        />
      )}

      {/* Cards Grid */}
      {loading ? (
        <p className="text-center text-slate-500 py-12">Loading items...</p>
      ) : items.length === 0 ? (
        <div className="glass-card rounded-2xl p-12 text-center text-slate-500">
          No {mode} items match your current filters.
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map((item) => (
            <div key={item.id} className="glass-card rounded-2xl overflow-hidden flex flex-col">
              <div className="h-44 bg-slate-100 dark:bg-slate-800 relative">
                {item.images?.[0] ? (
                  <img
                    src={item.images[0].filePath}
                    alt={item.title}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                    No photo uploaded
                  </div>
                )}
                <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-900/75 text-white backdrop-blur">
                  {item.category}
                </span>
                <span className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-indigo-600/90 text-white">
                  {item.status}
                </span>
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between space-y-3">
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white line-clamp-1">
                    {item.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                    {item.description}
                  </p>
                  {item.visionTags?.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1">
                      {item.visionTags.slice(0, 3).map((tag: string) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-medium text-slate-600 dark:text-slate-300"
                        >
                          <Tag className="w-2.5 h-2.5" /> {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                    <span className="truncate">
                      {item.locationName || `${item.latitude.toFixed(3)}, ${item.longitude.toFixed(3)}`}
                    </span>
                    {item.distanceKm !== null && item.distanceKm !== undefined && (
                      <span className="ml-auto font-semibold text-indigo-600">
                        {item.distanceKm} km
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-purple-500" />
                      {new Date(mode === 'lost' ? item.lastSeenAt : item.foundAt).toLocaleDateString()}
                    </span>
                    {item.matchCount > 0 && (
                      <Link
                        to="/matches"
                        className="font-semibold text-indigo-600 hover:underline"
                      >
                        {item.matchCount} AI Match{item.matchCount > 1 ? 'es' : ''}
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
