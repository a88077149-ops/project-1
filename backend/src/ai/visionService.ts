import sharp from 'sharp';

export interface ImageAnalysisResult {
  width: number;
  height: number;
  dominantColors: string[];
  perceptualHash: string;
  visualVector: number[];
  aiLabels: string[];
  provider: 'local-sharp-cv' | 'openai-vision' | 'gemini-vision';
}

interface ColorAnchor {
  name: string;
  r: number;
  g: number;
  b: number;
}

const COLOR_ANCHORS: ColorAnchor[] = [
  { name: 'Black', r: 22, g: 24, b: 30 },
  { name: 'White', r: 240, g: 242, b: 246 },
  { name: 'Silver', r: 176, g: 184, b: 194 },
  { name: 'Grey', r: 112, g: 118, b: 128 },
  { name: 'Navy Blue', r: 24, g: 45, b: 92 },
  { name: 'Blue', r: 45, g: 115, b: 225 },
  { name: 'Red', r: 208, g: 44, b: 54 },
  { name: 'Green', r: 38, g: 146, b: 86 },
  { name: 'Gold', r: 215, g: 175, b: 64 },
  { name: 'Brown', r: 126, g: 78, b: 48 },
  { name: 'Purple', r: 124, g: 58, b: 237 },
  { name: 'Orange', r: 234, g: 112, b: 36 },
];

function nearestColorAnchorIndex(r: number, g: number, b: number): number {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < COLOR_ANCHORS.length; i++) {
    const c = COLOR_ANCHORS[i];
    const d = (r - c.r) ** 2 + (g - c.g) ** 2 + (b - c.b) ** 2;
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function l2Normalize(vec: number[]): number[] {
  const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
  if (norm === 0) return vec;
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

export async function analyzeImageBuffer(
  buffer: Buffer,
  hintText = ''
): Promise<ImageAnalysisResult> {
  const image = sharp(buffer);
  const metadata = await image.metadata();
  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;

  // 1. Compute 64-bit difference hash (dHash) on 9x8 grayscale
  const { data: dhashPixels } = await sharp(buffer)
    .resize(9, 8, { fit: 'fill' })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  let bits = '';
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = dhashPixels[y * 9 + x];
      const right = dhashPixels[y * 9 + x + 1];
      bits += left > right ? '1' : '0';
    }
  }
  // Convert 64 bits to 16-char hex
  let perceptualHash = '';
  for (let i = 0; i < 64; i += 4) {
    perceptualHash += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }

  // 2. Compute 4x4 spatial grid mean-RGB feature vector (48 floats, smooth & color-accurate)
  //    plus dominant color palette via nearest anchor buckets.
  const { data: rgbPixels } = await sharp(buffer)
    .resize(32, 32, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const spatialRgb = new Array<number>(48).fill(0);
  const cellCounts = new Array<number>(16).fill(0);
  const globalColorCounts = new Array<number>(COLOR_ANCHORS.length).fill(0);

  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const idx = (y * 32 + x) * 3;
      const r = rgbPixels[idx];
      const g = rgbPixels[idx + 1];
      const b = rgbPixels[idx + 2];
      const colorIdx = nearestColorAnchorIndex(r, g, b);
      globalColorCounts[colorIdx]++;

      const cell = Math.floor(y / 8) * 4 + Math.floor(x / 8);
      spatialRgb[cell * 3] += r / 255;
      spatialRgb[cell * 3 + 1] += g / 255;
      spatialRgb[cell * 3 + 2] += b / 255;
      cellCounts[cell]++;
    }
  }

  for (let c = 0; c < 16; c++) {
    const cnt = cellCounts[c] || 1;
    spatialRgb[c * 3] = Number((spatialRgb[c * 3] / cnt).toFixed(4));
    spatialRgb[c * 3 + 1] = Number((spatialRgb[c * 3 + 1] / cnt).toFixed(4));
    spatialRgb[c * 3 + 2] = Number((spatialRgb[c * 3 + 2] / cnt).toFixed(4));
  }
  const visualVector = spatialRgb;
  const dominantColors = globalColorCounts
    .map((count, i) => ({ name: COLOR_ANCHORS[i].name, count }))
    .sort((a, b) => b.count - a.count)
    .filter((c) => c.count > 40)
    .slice(0, 3)
    .map((c) => c.name);

  if (dominantColors.length === 0) {
    dominantColors.push('Neutral');
  }

  // Extract visual labels locally + optionally via OpenAI/Gemini Vision if configured
  const aiLabels: string[] = [
    ...dominantColors.map((c) => `${c.toLowerCase()} tone`),
    width >= height ? 'landscape framing' : 'portrait framing',
  ];

  let provider: ImageAnalysisResult['provider'] = 'local-sharp-cv';

  if (process.env.OPENAI_API_KEY) {
    try {
      const b64 = buffer.toString('base64');
      const mime = metadata.format === 'png' ? 'image/png' : 'image/jpeg';
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          max_tokens: 120,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: `List 5 concise comma-separated visual tags (object type, color, brand if visible, condition) for this lost/found item. Context: ${hintText}`,
                },
                { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } },
              ],
            },
          ],
        }),
      });
      if (resp.ok) {
        const json = (await resp.json()) as any;
        const text: string = json?.choices?.[0]?.message?.content || '';
        const tags = text
          .split(',')
          .map((t: string) => t.trim())
          .filter(Boolean)
          .slice(0, 6);
        if (tags.length > 0) {
          aiLabels.push(...tags);
          provider = 'openai-vision';
        }
      }
    } catch {
      // Fallback cleanly to local Sharp CV analysis
    }
  }

  return {
    width,
    height,
    dominantColors,
    perceptualHash,
    visualVector,
    aiLabels: Array.from(new Set(aiLabels)),
    provider,
  };
}

export function hammingSimilarityHex(hashA: string, hashB: string): number {
  if (!hashA || !hashB || hashA.length !== hashB.length) return 0;
  let diffBits = 0;
  for (let i = 0; i < hashA.length; i++) {
    const xor = parseInt(hashA[i], 16) ^ parseInt(hashB[i], 16);
    diffBits += xor.toString(2).replace(/0/g, '').length;
  }
  const totalBits = hashA.length * 4;
  return Math.max(0, 1 - diffBits / totalBits);
}

export function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (!vecA.length || !vecB.length || vecA.length !== vecB.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
}

export function computeImageSimilarity(
  imgA: { visualVector: number[]; perceptualHash: string; dominantColors: string[] },
  imgB: { visualVector: number[]; perceptualHash: string; dominantColors: string[] }
): number {
  let rgbSim = 0;
  if (imgA.visualVector.length > 0 && imgA.visualVector.length === imgB.visualVector.length) {
    let sqDist = 0;
    for (let i = 0; i < imgA.visualVector.length; i++) {
      const diff = imgA.visualVector[i] - imgB.visualVector[i];
      sqDist += diff * diff;
    }
    const rmsd = Math.sqrt(sqDist / imgA.visualVector.length);
    rgbSim = Math.max(0, 1 - rmsd * 1.8);
  }
  const dhashSim = hammingSimilarityHex(imgA.perceptualHash, imgB.perceptualHash);
  const colorsA = new Set(imgA.dominantColors.map((c) => c.toLowerCase()));
  const colorsB = new Set(imgB.dominantColors.map((c) => c.toLowerCase()));
  const overlap = [...colorsA].filter((c) => colorsB.has(c)).length;
  const union = new Set([...colorsA, ...colorsB]).size;
  const colorSim = union > 0 ? overlap / union : 0;

  return Math.min(1, rgbSim * 0.55 + colorSim * 0.3 + dhashSim * 0.15);
}
