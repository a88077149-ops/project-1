import crypto from 'node:crypto';
import { cosineSimilarity } from './visionService.js';

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with',
  'by', 'from', 'is', 'was', 'are', 'were', 'it', 'its', 'this', 'that', 'my', 'i',
  'found', 'lost', 'missing', 'near', 'around', 'item', 'object', 'very', 'has', 'have',
]);

// Domain semantic synonym groups so different descriptions map to shared concept dimensions
const CONCEPT_CLUSTERS: string[][] = [
  ['phone', 'smartphone', 'iphone', 'mobile', 'cellphone', 'android', 'galaxy', 'pixel', 'handset'],
  ['earbuds', 'airpods', 'headphones', 'earphones', 'headset', 'buds', 'audio'],
  ['wallet', 'purse', 'billfold', 'cardholder', 'clutch', 'pouch', 'moneybag'],
  ['bag', 'backpack', 'rucksack', 'knapsack', 'satchel', 'tote', 'duffel', 'luggage', 'suitcase'],
  ['laptop', 'macbook', 'notebook', 'ultrabook', 'chromebook', 'thinkpad', 'computer'],
  ['tablet', 'ipad', 'kindle', 'ereader'],
  ['watch', 'smartwatch', 'applewatch', 'timepiece', 'wristwatch', 'fitbit', 'garmin'],
  ['keys', 'keychain', 'keyfob', 'fob', 'keyring', 'car', 'housekey'],
  ['glasses', 'eyeglasses', 'sunglasses', 'spectacles', 'shades', 'eyewear', 'frames'],
  ['jewelry', 'ring', 'necklace', 'bracelet', 'earring', 'pendant', 'gold', 'silver'],
  ['card', 'id', 'passport', 'license', 'driver', 'aadhaar', 'pan', 'badge', 'document', 'wallet'],
  ['umbrella', 'parasol', 'rain'],
  ['bottle', 'flask', 'thermos', 'hydroflask', 'tumbler', 'waterbottle'],
  ['charger', 'powerbank', 'adapter', 'cable', 'usb', 'cables'],
  ['camera', 'dslr', 'gopro', 'lens', 'canon', 'sony', 'nikon'],
  ['black', 'dark', 'charcoal', 'midnight', 'obsidian', 'ebony', 'matte'],
  ['blue', 'navy', 'cobalt', 'azure', 'sky', 'cyan', 'indigo'],
  ['red', 'crimson', 'maroon', 'scarlet', 'burgundy', 'ruby'],
  ['silver', 'grey', 'gray', 'metallic', 'chrome', 'aluminum', 'titanium'],
  ['brown', 'tan', 'leather', 'camel', 'chocolate', 'khaki'],
  ['white', 'ivory', 'cream', 'pearl'],
  ['scratch', 'scratched', 'scuff', 'dent', 'crack', 'cracked', 'chipped', 'damaged', 'broken'],
  ['sticker', 'decal', 'engraving', 'engraved', 'initials', 'monogram', 'logo', 'patch'],
  ['case', 'cover', 'sleeve', 'protector', 'tempered', 'silicone', 'clear'],
  ['apple', 'samsung', 'sony', 'dell', 'hp', 'lenovo', 'nike', 'adidas', 'fossil', 'rayban', 'gucci'],
];

const EMBEDDING_DIM = 128;

export function tokenizeText(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/(ing|ed|es|s)$/, (m) => (w.length > 4 ? '' : m)))
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
}

function hashTokenToBucket(token: string, offset: number, buckets: number): number {
  const hash = crypto.createHash('md5').update(`${offset}:${token}`).digest();
  return hash.readUInt16BE(0) % buckets;
}

export function computeTextEmbedding(text: string): number[] {
  const vec = new Array<number>(EMBEDDING_DIM).fill(0);
  const tokens = tokenizeText(text);
  if (tokens.length === 0) return vec;

  // Dimensions 0..24 reserved for semantic concept clusters
  for (const token of tokens) {
    for (let cIdx = 0; cIdx < CONCEPT_CLUSTERS.length; cIdx++) {
      if (CONCEPT_CLUSTERS[cIdx].includes(token)) {
        vec[cIdx] += 2.2;
      }
    }
    // Dimensions 25..127 for signed feature hashing (unigrams + bigrams)
    const bucket1 = 25 + hashTokenToBucket(token, 1, EMBEDDING_DIM - 25);
    const sign1 = hashTokenToBucket(token, 2, 2) === 0 ? 1 : -1;
    vec[bucket1] += sign1 * 1.0;
  }

  for (let i = 0; i < tokens.length - 1; i++) {
    const bigram = `${tokens[i]}_${tokens[i + 1]}`;
    const bucket = 25 + hashTokenToBucket(bigram, 3, EMBEDDING_DIM - 25);
    vec[bucket] += 0.8;
  }

  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
  if (norm === 0) return vec;
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

export function computeSemanticSimilarity(
  textA: string,
  embA: number[],
  textB: string,
  embB: number[]
): number {
  const vecSim = cosineSimilarity(embA, embB);
  const tokA = new Set(tokenizeText(textA));
  const tokB = new Set(tokenizeText(textB));
  const intersection = [...tokA].filter((t) => tokB.has(t)).length;
  const union = new Set([...tokA, ...tokB]).size;
  const jaccard = union > 0 ? intersection / union : 0;

  // Expand concept matches
  const conceptsA = new Set<number>();
  const conceptsB = new Set<number>();
  for (let i = 0; i < CONCEPT_CLUSTERS.length; i++) {
    if (CONCEPT_CLUSTERS[i].some((w) => tokA.has(w))) conceptsA.add(i);
    if (CONCEPT_CLUSTERS[i].some((w) => tokB.has(w))) conceptsB.add(i);
  }
  const conceptOverlap = [...conceptsA].filter((c) => conceptsB.has(c)).length;
  const conceptUnion = new Set([...conceptsA, ...conceptsB]).size;
  const conceptSim = conceptUnion > 0 ? conceptOverlap / conceptUnion : 0;

  return Math.min(1, vecSim * 0.55 + conceptSim * 0.3 + jaccard * 0.15);
}

export interface ExtractedAttributes {
  keywords: string[];
  detectedBrand: string | null;
  detectedColor: string | null;
  hiddenMarkers: string[];
}

const KNOWN_BRANDS = [
  'apple', 'iphone', 'macbook', 'airpods', 'samsung', 'sony', 'dell', 'hp', 'lenovo',
  'google', 'pixel', 'oneplus', 'xiaomi', 'nike', 'adidas', 'puma', 'ray-ban', 'rayban',
  'fossil', 'casio', 'rolex', 'seiko', 'tissot', 'gucci', 'coach', 'samsonite', 'hydroflask',
  'bose', 'jbl', 'canon', 'nikon', 'gopro', 'garmin', 'fitbit', 'asus', 'acer',
];

const KNOWN_COLORS = [
  'black', 'white', 'silver', 'grey', 'gray', 'navy', 'blue', 'red', 'green',
  'gold', 'brown', 'tan', 'purple', 'pink', 'orange', 'yellow', 'rose gold', 'midnight',
];

export function extractAttributesFromText(text: string): ExtractedAttributes {
  const lower = text.toLowerCase();
  const tokens = tokenizeText(text);
  const detectedBrand = KNOWN_BRANDS.find((b) => lower.includes(b)) || null;
  const detectedColor = KNOWN_COLORS.find((c) => lower.includes(c)) || null;

  const markerRegex = /(?:scratch|sticker|crack|engraved|dent|initials|serial|tag|charm|ribbon|keychain|case|wallpaper|lockscreen)[^.,;]*/gi;
  const hiddenMarkers = (text.match(markerRegex) || []).map((m) => m.trim());

  return {
    keywords: Array.from(new Set(tokens)).slice(0, 15),
    detectedBrand: detectedBrand ? detectedBrand.charAt(0).toUpperCase() + detectedBrand.slice(1) : null,
    detectedColor: detectedColor ? detectedColor.charAt(0).toUpperCase() + detectedColor.slice(1) : null,
    hiddenMarkers,
  };
}

export async function generateSmartDescription(input: {
  title: string;
  category: string;
  brand?: string;
  color?: string;
  model?: string;
  rawNotes: string;
  visionTags?: string[];
}): Promise<{ description: string; provider: string }> {
  if (process.env.OPENAI_API_KEY) {
    try {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          max_tokens: 140,
          messages: [
            {
              role: 'system',
              content: 'Write a concise, clear, non-sensitive Lost & Found item summary in 2 sentences without revealing private serial numbers.',
            },
            { role: 'user', content: JSON.stringify(input) },
          ],
        }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as any;
        const text = json?.choices?.[0]?.message?.content?.trim();
        if (text) return { description: text, provider: 'openai-llm' };
      }
    } catch {
      // Fall back to deterministic generator
    }
  }

  const parts = [
    input.color ? `${input.color}` : '',
    input.brand ? `${input.brand}` : '',
    input.model ? `${input.model}` : '',
    input.title,
  ].filter(Boolean);

  const tagsNote =
    input.visionTags && input.visionTags.length > 0
      ? ` Visual indicators detected: ${input.visionTags.slice(0, 4).join(', ')}.`
      : '';

  const cleanedNotes = input.rawNotes.trim();
  const description = `${parts.join(' ')} (${input.category}). ${cleanedNotes}${tagsNote}`.trim();
  return { description, provider: 'local-nlp-synthesizer' };
}

export function scoreVerificationAnswer(expectedHint: string, claimantAnswer: string): number {
  const exp = expectedHint.trim().toLowerCase();
  const ans = claimantAnswer.trim().toLowerCase();
  if (!exp || !ans) return 0;
  if (exp === ans) return 1.0;
  if (ans.includes(exp) || exp.includes(ans)) return 0.92;

  const embExp = computeTextEmbedding(exp);
  const embAns = computeTextEmbedding(ans);
  const semScore = computeSemanticSimilarity(exp, embExp, ans, embAns);

  // Also check digit/alphanumeric sequences (e.g., last 4 of serial, pin, pattern)
  const expNums: string[] = exp.match(/[a-z0-9]{3,}/g) ?? [];
  const ansNums: string[] = ans.match(/[a-z0-9]{3,}/g) ?? [];
  const exactTokenMatches = expNums.filter((t) => ansNums.includes(t)).length;
  const tokenBonus = expNums.length > 0 ? exactTokenMatches / expNums.length : 0;

  return Math.min(1, Math.max(semScore, semScore * 0.65 + tokenBonus * 0.35));
}
