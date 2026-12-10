import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

export interface MapMarker {
  lat: number;
  lng: number;
  label: string;
  color?: 'blue' | 'purple' | 'emerald' | 'rose';
}

interface MapPickerProps {
  latitude: number;
  longitude: number;
  onChange?: (lat: number, lng: number) => void;
  markers?: MapMarker[];
  heightClass?: string;
  interactive?: boolean;
}

export const MapPicker: React.FC<MapPickerProps> = ({
  latitude,
  longitude,
  onChange,
  markers,
  heightClass = 'h-64',
  interactive = true,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [latitude, longitude],
      zoom: 13,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    if (interactive && onChange) {
      map.on('click', (e: L.LeafletMouseEvent) => {
        onChange(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)));
      });
    }

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const list: MapMarker[] =
      markers && markers.length > 0
        ? markers
        : [{ lat: latitude, lng: longitude, label: 'Selected Location', color: 'blue' }];

    const bounds: L.LatLngExpression[] = [];

    for (const m of list) {
      const hex =
        m.color === 'purple'
          ? '#7c3aed'
          : m.color === 'emerald'
          ? '#10b981'
          : m.color === 'rose'
          ? '#e11d48'
          : '#2563eb';
      const circle = L.circleMarker([m.lat, m.lng], {
        radius: 9,
        color: '#ffffff',
        weight: 2.5,
        fillColor: hex,
        fillOpacity: 0.92,
      }).bindPopup(m.label);
      circle.addTo(group);
      bounds.push([m.lat, m.lng]);
    }

    if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [32, 32], maxZoom: 15 });
    } else if (bounds.length === 1) {
      map.setView([list[0].lat, list[0].lng], map.getZoom());
    }
  }, [latitude, longitude, markers]);

  return (
    <div className="relative w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
      <div ref={containerRef} className={`w-full ${heightClass}`} />
      {interactive && (
        <div className="absolute bottom-2 left-2 z-20 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-[11px] pointer-events-none">
          Click map to drop pin ({latitude.toFixed(4)}, {longitude.toFixed(4)})
        </div>
      )}
    </div>
  );
};
