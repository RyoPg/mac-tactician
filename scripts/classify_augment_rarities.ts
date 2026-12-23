import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import type { AugmentRarity } from '../src/engine/types';

interface CompsAugment {
  apiName: string;
  name: string;
  description?: string;
  iconUrl: string;
  rarity: AugmentRarity;
  rarityTag?: AugmentRarity;
}

interface DecodedPng {
  width: number;
  height: number;
  rgba: Uint8Array;
}

interface HsvMetrics {
  validPixels: number;
  goldRatio: number;      // hue 20..65, S >= 0.28, V >= 0.25
  prismaticRatio: number; // hue 245..345, S >= 0.20, V >= 0.20
  cyanRatio: number;      // hue 165..215, S >= 0.35, V >= 0.30
  silverRatio: number;    // low-sat or cool desaturated steel
  meanSat: number;
  hsvRarity: AugmentRarity;
  confidence: number;
}

interface CDragonSignal {
  found: boolean;
  iconPath: string;
  rarity: AugmentRarity | null;
  reason: string;
}

const CDRAGON_EN_URL = 'https://raw.communitydragon.org/latest/cdragon/tft/en_us.json';
const CDRAGON_VI_URL = 'https://raw.communitydragon.org/latest/cdragon/tft/vi_vn.json';

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePng(buf: Buffer): DecodedPng {
  if (
    buf.length < 33 ||
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47
  ) {
    throw new Error('Invalid PNG signature');
  }

  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let palette: Buffer | null = null;
  let trns: Buffer | null = null;
  const idatChunks: Buffer[] = [];

  let offset = 8;
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > buf.length) break;

    if (type === 'IHDR') {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
    } else if (type === 'PLTE') {
      palette = buf.subarray(dataStart, dataEnd);
    } else if (type === 'tRNS') {
      trns = buf.subarray(dataStart, dataEnd);
    } else if (type === 'IDAT') {
      idatChunks.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4;
  }

  if (bitDepth !== 8) {
    throw new Error(`Unsupported PNG bitDepth: ${bitDepth}`);
  }

  let bpp: number;
  if (colorType === 6) bpp = 4;
  else if (colorType === 2) bpp = 3;
  else if (colorType === 4) bpp = 2;
  else if (colorType === 0 || colorType === 3) bpp = 1;
  else throw new Error(`Unsupported PNG colorType: ${colorType}`);

  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const recon = new Uint8Array(height * stride);

  let inPos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[inPos++];
    const rowStart = y * stride;
    const prevRowStart = (y - 1) * stride;

    for (let x = 0; x < stride; x++) {
      const byte = raw[inPos++];
      const a = x >= bpp ? recon[rowStart + x - bpp] : 0;
      const b = y > 0 ? recon[prevRowStart + x] : 0;
      const c = x >= bpp && y > 0 ? recon[prevRowStart + x - bpp] : 0;

      let val = byte;
      if (filter === 1) val = (byte + a) & 0xff;
      else if (filter === 2) val = (byte + b) & 0xff;
      else if (filter === 3) val = (byte + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (byte + paethPredictor(a, b, c)) & 0xff;
      recon[rowStart + x] = val;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    if (colorType === 6) {
      rgba[o] = recon[o];
      rgba[o + 1] = recon[o + 1];
      rgba[o + 2] = recon[o + 2];
      rgba[o + 3] = recon[o + 3];
    } else if (colorType === 2) {
      const s = i * 3;
      rgba[o] = recon[s];
      rgba[o + 1] = recon[s + 1];
      rgba[o + 2] = recon[s + 2];
      rgba[o + 3] = 255;
    } else if (colorType === 4) {
      const s = i * 2;
      rgba[o] = recon[s];
      rgba[o + 1] = recon[s];
      rgba[o + 2] = recon[s];
      rgba[o + 3] = recon[s + 1];
    } else if (colorType === 0) {
      const g = recon[i];
      rgba[o] = g;
      rgba[o + 1] = g;
      rgba[o + 2] = g;
      rgba[o + 3] = 255;
    } else if (colorType === 3 && palette) {
      const idx = recon[i];
      rgba[o] = palette[idx * 3] ?? 0;
      rgba[o + 1] = palette[idx * 3 + 1] ?? 0;
      rgba[o + 2] = palette[idx * 3 + 2] ?? 0;
      rgba[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
    }
  }

  return { width, height, rgba };
}

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;
  const max = Math.max(rf, gf, bf);
  const min = Math.min(rf, gf, bf);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rf) h = ((gf - bf) / d) % 6;
    else if (max === gf) h = (bf - rf) / d + 2;
    else h = (rf - gf) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return [h, s, max];
}

export function analyzeIconHsv(png: DecodedPng): HsvMetrics {
  const { width, height, rgba } = png;
  let validPixels = 0;
  let goldCount = 0;
  let prismaticPurpleCount = 0;
  let cyanCount = 0;
  let silverCount = 0;
  let satSum = 0;

  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const a = rgba[idx + 3];
      if (a < 128) continue;

      const [h, s, v] = rgbToHsv(r, g, b);
      if (v < 0.16) continue;

      validPixels++;
      satSum += s;

      // Warm gold / amber / yellow-orange
      if (h >= 20 && h <= 65 && s >= 0.28 && v >= 0.25) {
        goldCount++;
      }
      // Prismatic purple / violet / magenta / pink
      if (h >= 245 && h <= 345 && s >= 0.20 && v >= 0.20) {
        prismaticPurpleCount++;
      }
      // Cool teal/cyan metallic tint (present on Silver TFT augment icons)
      if (h >= 165 && h <= 215 && s >= 0.35 && v >= 0.30) {
        cyanCount++;
      }
      // Low-saturation steel / cool desaturated blue-grey
      if (s < 0.24 || (h >= 190 && h <= 245 && s < 0.42)) {
        silverCount++;
      }
    }
  }

  const denom = Math.max(1, validPixels);
  const goldRatio = goldCount / denom;
  const prismaticRatio = prismaticPurpleCount / denom;
  const cyanRatio = cyanCount / denom;
  const silverRatio = silverCount / denom;
  const meanSat = satSum / denom;

  // Riot's TFT augment icon palettes are cleanly separated in HSV space:
  //   - Gold:      goldRatio >= 0.25 (empirically 0.74..0.98; non-gold = 0.00)
  //   - Prismatic: prismaticRatio >= 0.08 (empirically 0.20..0.48; non-prismatic = 0.00)
  //   - Silver:    goldRatio < 0.25 && prismaticRatio < 0.08 (empirically both = 0.00)
  let hsvRarity: AugmentRarity;
  let confidence: number;
  if (goldRatio >= 0.25 && goldRatio > prismaticRatio) {
    hsvRarity = 'gold';
    confidence = goldRatio - Math.max(prismaticRatio, 0);
  } else if (prismaticRatio >= 0.08) {
    hsvRarity = 'prismatic';
    confidence = prismaticRatio - goldRatio;
  } else {
    hsvRarity = 'silver';
    confidence = Math.max(0, 1 - (goldRatio + prismaticRatio) * 5);
  }

  return {
    validPixels,
    goldRatio,
    prismaticRatio,
    cyanRatio,
    silverRatio,
    meanSat,
    hsvRarity,
    confidence,
  };
}

function parseCDragonIconRarity(iconPath: string): { rarity: AugmentRarity | null; reason: string } {
  const lower = iconPath.toLowerCase();
  if (!lower) return { rarity: null, reason: 'no_icon' };
  // Check explicit tier suffix first (handles both `_iii` and `-iii`, e.g. `silver-ticket-iii.tex` = prismatic!)
  if (
    /[_-]iii(\.|_|-|$)/.test(lower) ||
    /3\.(tex|png|dds)$/.test(lower) ||
    /[_-]t3(\.|_|-|$)/.test(lower) ||
    lower.includes('prismatic')
  ) {
    return { rarity: 'prismatic', reason: `cdragon_icon:${iconPath}` };
  }
  if (
    /[_-]ii(\.|_|-|$)/.test(lower) ||
    /2\.(tex|png|dds)$/.test(lower) ||
    /[_-]t2(\.|_|-|$)/.test(lower)
  ) {
    return { rarity: 'gold', reason: `cdragon_icon:${iconPath}` };
  }
  if (
    /[_-]i(\.|_|-|$)/.test(lower) ||
    /1\.(tex|png|dds)$/.test(lower) ||
    /[_-]t1(\.|_|-|$)/.test(lower)
  ) {
    return { rarity: 'silver', reason: `cdragon_icon:${iconPath}` };
  }
  if (lower.includes('gold')) return { rarity: 'gold', reason: `cdragon_icon:${iconPath}` };
  if (lower.includes('silver')) return { rarity: 'silver', reason: `cdragon_icon:${iconPath}` };
  return { rarity: null, reason: `cdragon_icon_unmarked:${iconPath}` };
}

async function fetchCDragonItems(): Promise<Map<string, any>> {
  const map = new Map<string, any>();
  for (const url of [CDRAGON_EN_URL, CDRAGON_VI_URL]) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'MacTactician-Classifier/1.0' },
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { items?: any[] };
      for (const item of json.items || []) {
        if (item?.apiName && !map.has(item.apiName)) {
          map.set(item.apiName, item);
        }
      }
      if (map.size > 0) {
        console.log(`Loaded ${map.size} CDragon items from ${url}`);
        break;
      }
    } catch (err) {
      console.warn(`CDragon fetch failed for ${url}:`, (err as Error).message);
    }
  }
  return map;
}

async function fetchPngWithRetry(url: string, retries = 3): Promise<DecodedPng> {
  const safeUrl = url.replace(/\+/g, '%2B');
  let lastErr: unknown = null;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(safeUrl, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${safeUrl}`);
      const buf = Buffer.from(await res.arrayBuffer());
      return decodePng(buf);
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 300 * (i + 1)));
    }
  }
  throw lastErr;
}

async function mapConcurrent<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIdx = 0;
  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

async function main() {
  const updateComps = process.argv.includes('--update-comps');
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const rootDir = path.resolve(scriptDir, '..');
  const compsPath = path.join(rootDir, 'data', 'comps.json');
  const outTagsPath = path.join(rootDir, 'data', 'augment_rarity_tags.json');

  const compsJson = JSON.parse(fs.readFileSync(compsPath, 'utf-8'));
  const augments: CompsAugment[] = compsJson.augments || [];
  console.log(`Loaded ${augments.length} augments from ${compsPath}`);

  const cdragonMap = await fetchCDragonItems();

  let cdragonMatches = 0;
  const rows = await mapConcurrent(augments, 20, async (aug) => {
    const cdItem = cdragonMap.get(aug.apiName);
    let cdSignal: CDragonSignal = { found: false, iconPath: '', rarity: null, reason: 'not_in_cdragon' };
    if (cdItem) {
      cdragonMatches++;
      const iconPath = String(cdItem.icon || '');
      const parsed = parseCDragonIconRarity(iconPath);
      cdSignal = { found: true, iconPath, rarity: parsed.rarity, reason: parsed.reason };
    }

    let hsv: HsvMetrics | null = null;
    let iconError: string | null = null;
    try {
      const png = await fetchPngWithRetry(aug.iconUrl);
      hsv = analyzeIconHsv(png);
    } catch (err) {
      iconError = (err as Error).message;
    }

    // DDragon PNG icon HSV is the authoritative visual ground truth; CDragon is fallback/cross-check.
    const finalRarity: AugmentRarity = hsv?.hsvRarity || cdSignal.rarity || aug.rarity;

    return { aug, cdSignal, hsv, iconError, finalRarity };
  });

  const failedIcons = rows.filter((r) => r.iconError);
  if (failedIcons.length > 0) {
    throw new Error(`Failed to fetch ${failedIcons.length} augment icons`);
  }

  const counts: Record<AugmentRarity, number> = { silver: 0, gold: 0, prismatic: 0 };
  let changedCount = 0;
  for (const r of rows) {
    counts[r.finalRarity]++;
    if (r.finalRarity !== r.aug.rarity) changedCount++;
  }

  console.log(`CDragon direct apiName matches: ${cdragonMatches}/${augments.length}`);
  console.log('Verified rarity counts:', counts, '| Changed from previous comps.json:', changedCount);

  const cdDisagreements = rows.filter((r) => r.cdSignal.rarity && r.cdSignal.rarity !== r.finalRarity);
  console.log(`CDragon icon-name vs live DDragon PNG HSV differences: ${cdDisagreements.length}`);
  for (const r of cdDisagreements) {
    const h = r.hsv!;
    console.log(
      `  ${r.aug.apiName.padEnd(32)} png=${r.finalRarity.padEnd(9)} cd=${String(r.cdSignal.rarity).padEnd(9)} ` +
      `[G:${h.goldRatio.toFixed(2)} P:${h.prismaticRatio.toFixed(2)} C:${h.cyanRatio.toFixed(2)}] cdIcon=${r.cdSignal.iconPath}`
    );
  }

  const spotChecks = [
    'DA_ShoppingSpree',
    'DA_InvestedPlus',
    'DA_InvestedPlusPlus',
    'DA_GlassCannon_Silver',
    'DA_CookingPot',
    'DA_PatienceIsAVirtue',
    'DA_19_RenegadeCrown',
    'DA_PrismaticTicket',
    'DA_BandOfThievesII',
  ];
  console.log('\nSpot-checks:');
  for (const id of spotChecks) {
    const r = rows.find((x) => x.aug.apiName === id);
    if (!r) continue;
    const h = r.hsv!;
    console.log(
      `  ${id.padEnd(28)} rarity=${r.finalRarity.padEnd(9)} (was ${r.aug.rarity.padEnd(9)}) ` +
      `[G:${h.goldRatio.toFixed(2)} P:${h.prismaticRatio.toFixed(2)} C:${h.cyanRatio.toFixed(2)}]`
    );
  }

  // Write deterministic sorted tag map
  const sortedTags: Record<string, AugmentRarity> = {};
  for (const r of [...rows].sort((a, b) => a.aug.apiName.localeCompare(b.aug.apiName))) {
    sortedTags[r.aug.apiName] = r.finalRarity;
  }
  fs.writeFileSync(outTagsPath, JSON.stringify(sortedTags, null, 2) + '\n', 'utf-8');
  console.log(`\nWrote ${Object.keys(sortedTags).length} tags to ${outTagsPath}`);

  if (updateComps) {
    const seen = new Set<string>();
    const updatedAugments: CompsAugment[] = [];
    for (const aug of augments) {
      if (seen.has(aug.apiName)) continue;
      seen.add(aug.apiName);
      const tag = sortedTags[aug.apiName] || aug.rarity;
      updatedAugments.push({
        ...aug,
        rarity: tag,
        rarityTag: tag,
      });
    }
    compsJson.augments = updatedAugments;
    fs.writeFileSync(compsPath, JSON.stringify(compsJson, null, 2) + '\n', 'utf-8');
    console.log(`Updated ${updatedAugments.length} augments in ${compsPath} (0 duplicates)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
