import { computeImageSimilarity } from './visionService.js';
import { computeSemanticSimilarity } from './nlpService.js';
import { computeLocationSimilarity, computeTimeSimilarity } from './geoTimeService.js';

export interface ItemMatchInput {
  id: string;
  title: string;
  category: string;
  description: string;
  brand?: string | null;
  color?: string | null;
  model?: string | null;
  timestamp: string;
  latitude: number;
  longitude: number;
  textEmbedding: number[];
  images: Array<{
    visualVector: number[];
    perceptualHash: string;
    dominantColors: string[];
  }>;
}

export interface MatchComputationResult {
  confidenceScore: number;
  confidenceBand:
    | 'Very strong potential match'
    | 'Strong potential match'
    | 'Possible match'
    | 'Low-priority match';
  imageSimilarity: number;
  textSimilarity: number;
  categorySimilarity: number;
  locationSimilarity: number;
  timeSimilarity: number;
  distanceKm: number;
  explanation: string;
}

export function getConfidenceBand(score: number): MatchComputationResult['confidenceBand'] {
  if (score >= 90) return 'Very strong potential match';
  if (score >= 75) return 'Strong potential match';
  if (score >= 50) return 'Possible match';
  return 'Low-priority match';
}

export function computeWeightedMatch(
  lost: ItemMatchInput,
  found: ItemMatchInput
): MatchComputationResult {
  // 1. Category + Brand + Color + Model similarity
  const sameCategory = lost.category.trim().toLowerCase() === found.category.trim().toLowerCase();
  let categorySimilarity = sameCategory ? 0.75 : 0.1;

  if (
    lost.brand &&
    found.brand &&
    lost.brand.trim().toLowerCase() === found.brand.trim().toLowerCase()
  ) {
    categorySimilarity += 0.12;
  }
  if (
    lost.color &&
    found.color &&
    (lost.color.toLowerCase().includes(found.color.toLowerCase()) ||
      found.color.toLowerCase().includes(lost.color.toLowerCase()))
  ) {
    categorySimilarity += 0.08;
  }
  if (
    lost.model &&
    found.model &&
    lost.model.trim().toLowerCase() === found.model.trim().toLowerCase()
  ) {
    categorySimilarity += 0.05;
  }
  categorySimilarity = Math.min(1, categorySimilarity);

  // 2. Semantic NLP Similarity
  const combinedLostText = [lost.title, lost.brand, lost.color, lost.model, lost.description]
    .filter(Boolean)
    .join(' ');
  const combinedFoundText = [found.title, found.brand, found.color, found.model, found.description]
    .filter(Boolean)
    .join(' ');

  const textSimilarity = computeSemanticSimilarity(
    combinedLostText,
    lost.textEmbedding,
    combinedFoundText,
    found.textEmbedding
  );

  // 3. Computer Vision Image Similarity (best pair across uploaded images)
  let imageSimilarity = 0;
  const hasImages = lost.images.length > 0 && found.images.length > 0;
  if (hasImages) {
    for (const imgL of lost.images) {
      for (const imgF of found.images) {
        const sim = computeImageSimilarity(imgL, imgF);
        if (sim > imageSimilarity) imageSimilarity = sim;
      }
    }
  }

  // 4. Location Intelligence
  const { similarity: locationSimilarity, distanceKm } = computeLocationSimilarity(
    lost.latitude,
    lost.longitude,
    found.latitude,
    found.longitude
  );

  // 5. Time Analysis
  const timeSimilarity = computeTimeSimilarity(lost.timestamp, found.timestamp);

  // Weighted aggregate
  let weighted: number;
  if (hasImages) {
    weighted =
      imageSimilarity * 0.25 +
      textSimilarity * 0.32 +
      categorySimilarity * 0.18 +
      locationSimilarity * 0.15 +
      timeSimilarity * 0.1;
  } else {
    // Re-distribute image weight proportionally when photos aren't available on both sides
    weighted =
      textSimilarity * 0.42 +
      categorySimilarity * 0.25 +
      locationSimilarity * 0.2 +
      timeSimilarity * 0.13;
  }

  const confidenceScore = Number((Math.max(0, Math.min(1, weighted)) * 100).toFixed(1));
  const confidenceBand = getConfidenceBand(confidenceScore);

  const reasons: string[] = [];
  if (sameCategory) reasons.push(`same category (${lost.category})`);
  if (hasImages) reasons.push(`visual similarity ${(imageSimilarity * 100).toFixed(0)}%`);
  reasons.push(`semantic description match ${(textSimilarity * 100).toFixed(0)}%`);
  reasons.push(`location ${distanceKm} km apart`);
  reasons.push(`temporal alignment ${(timeSimilarity * 100).toFixed(0)}%`);

  const explanation = `AI indicator (${confidenceBand}): ${reasons.join(', ')}. Note: AI confidence scores are advisory only and require ownership verification.`;

  return {
    confidenceScore,
    confidenceBand,
    imageSimilarity: Number((imageSimilarity * 100).toFixed(1)),
    textSimilarity: Number((textSimilarity * 100).toFixed(1)),
    categorySimilarity: Number((categorySimilarity * 100).toFixed(1)),
    locationSimilarity: Number((locationSimilarity * 100).toFixed(1)),
    timeSimilarity: Number((timeSimilarity * 100).toFixed(1)),
    distanceKm,
    explanation,
  };
}
