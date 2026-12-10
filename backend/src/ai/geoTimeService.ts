export function haversineDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371; // Earth radius in km
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

export function computeLocationSimilarity(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): { similarity: number; distanceKm: number } {
  const distanceKm = haversineDistanceKm(lat1, lon1, lat2, lon2);
  // 0 km => 1.0, 1 km => 0.93, 5 km => 0.72, 20 km => 0.35, 100 km => 0.04
  const similarity = Math.exp(-distanceKm / 15);
  return { similarity: Number(similarity.toFixed(4)), distanceKm };
}

export function computeTimeSimilarity(lostIso: string, foundIso: string): number {
  const lostMs = new Date(lostIso).getTime();
  const foundMs = new Date(foundIso).getTime();
  if (Number.isNaN(lostMs) || Number.isNaN(foundMs)) return 0.5;

  const diffHours = (foundMs - lostMs) / (1000 * 60 * 60);
  // Found more than 4 hours BEFORE reported lost -> implausible match unless clock error
  if (diffHours < -4) {
    return Math.max(0.05, Math.exp(diffHours / 24) * 0.25);
  }
  // Found within 24 hours after lost (or slight 4h reporting skew)
  if (diffHours <= 24) {
    return 1.0;
  }
  const diffDays = diffHours / 24;
  return Number(Math.max(0.1, Math.exp(-diffDays / 21)).toFixed(4));
}

export interface SafePickupPoint {
  name: string;
  category: string;
  latitude: number;
  longitude: number;
  safetyNote: string;
}

export function suggestSafePickupPoints(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): SafePickupPoint[] {
  const midLat = (lat1 + lat2) / 2;
  const midLng = (lon1 + lon2) / 2;

  return [
    {
      name: 'Central Civic Police Help Desk',
      category: 'Police & Security Post',
      latitude: Number((midLat + 0.0021).toFixed(6)),
      longitude: Number((midLng + 0.0018).toFixed(6)),
      safetyNote: '24/7 CCTV monitored public lobby with duty officer verification.',
    },
    {
      name: 'Main Transit Hub Lost & Found Counter',
      category: 'Public Transit Station',
      latitude: Number((midLat - 0.0016).toFixed(6)),
      longitude: Number((midLng + 0.0024).toFixed(6)),
      safetyNote: 'Well-lit public concourse with station security staff nearby.',
    },
    {
      name: 'City Public Library Reception',
      category: 'Civic / Campus Facility',
      latitude: Number((midLat + 0.0011).toFixed(6)),
      longitude: Number((midLng - 0.0022).toFixed(6)),
      safetyNote: 'Daytime staffed front desk ideal for safe QR-verified handovers.',
    },
  ];
}
