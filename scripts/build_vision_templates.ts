import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

interface RawCatalogEntry {
  apiName?: string;
  name?: string;
  iconUrl?: string;
}

interface CatalogJson {
  items?: RawCatalogEntry[];
  components?: RawCatalogEntry[];
  traits?: RawCatalogEntry[];
}

interface CompsJson {
  itemStats?: RawCatalogEntry[];
  traitStats?: RawCatalogEntry[];
}

export interface VisionItemTemplate {
  apiName: string;
  /** Base64-encoded 12x12 RGB bytes (432 uint8 values) from inner 80% crop */
  rgb: string;
}

export interface VisionTraitTemplate {
  apiName: string;
  /** Base64-encoded 12x12 grayscale bytes (144 uint8 values) from inner 80% crop */
  mask: string;
  /** Base64-encoded 12x12 grayscale bytes (144 uint8 values) from tight glyph bounding square */
  tightMask: string;
}

export interface VisionTemplatesAtlas {
  version: number;
  gridSize: number;
  innerCropRatio: number;
  generatedAt: string;
  items: VisionItemTemplate[];
  traits: VisionTraitTemplate[];
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');

async function fetchWithRetry(url: string, retries = 3): Promise<Buffer> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return Buffer.from(await res.arrayBuffer());
    } catch (err) {
      lastErr = err;
      if (attempt + 1 < retries) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

async function mapConcurrent<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function runLane(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  const lanes = Array.from({ length: Math.min(concurrency, items.length) }, () => runLane());
  await Promise.all(lanes);
  return results;
}

const SWIFT_RESAMPLER = `
import Foundation
import AppKit

struct ManifestEntry: Codable {
    let kind: String
    let apiName: String
    let filePath: String
}

struct ItemOut: Codable {
    let apiName: String
    let rgb: String
}

struct TraitOut: Codable {
    let apiName: String
    let mask: String
    let tightMask: String
}

struct BatchOut: Codable {
    let items: [ItemOut]
    let traits: [TraitOut]
}

func decodeRGBA(_ path: String) -> (w: Int, h: Int, raw: [UInt8])? {
    guard let img = NSImage(contentsOfFile: path),
          let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
        return nil
    }
    let w = cg.width
    let h = cg.height
    guard w >= 8, h >= 8 else { return nil }
    var raw = [UInt8](repeating: 0, count: w * h * 4)
    let space = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: &raw,
        width: w,
        height: h,
        bitsPerComponent: 8,
        bytesPerRow: w * 4,
        space: space,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { return nil }
    ctx.clear(CGRect(x: 0, y: 0, width: w, height: h))
    ctx.interpolationQuality = .high
    ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
    return (w, h, raw)
}

func sampleBilinearRGB(_ raw: [UInt8], w: Int, h: Int, fx: Double, fy: Double) -> (Double, Double, Double) {
    let cx = min(Double(w - 1), max(0.0, fx))
    let cy = min(Double(h - 1), max(0.0, fy))
    let x0 = Int(floor(cx))
    let y0 = Int(floor(cy))
    let x1 = min(w - 1, x0 + 1)
    let y1 = min(h - 1, y0 + 1)
    let dx = cx - Double(x0)
    let dy = cy - Double(y0)

    let i00 = (y0 * w + x0) * 4
    let i10 = (y0 * w + x1) * 4
    let i01 = (y1 * w + x0) * 4
    let i11 = (y1 * w + x1) * 4

    let w00 = (1.0 - dx) * (1.0 - dy)
    let w10 = dx * (1.0 - dy)
    let w01 = (1.0 - dx) * dy
    let w11 = dx * dy

    let r = Double(raw[i00]) * w00 + Double(raw[i10]) * w10 + Double(raw[i01]) * w01 + Double(raw[i11]) * w11
    let g = Double(raw[i00 + 1]) * w00 + Double(raw[i10 + 1]) * w10 + Double(raw[i01 + 1]) * w01 + Double(raw[i11 + 1]) * w11
    let b = Double(raw[i00 + 2]) * w00 + Double(raw[i10 + 2]) * w10 + Double(raw[i01 + 2]) * w01 + Double(raw[i11 + 2]) * w11
    return (r, g, b)
}

func resampleItemInner80(_ raw: [UInt8], w: Int, h: Int, grid: Int = 12) -> [UInt8] {
    let x0 = Double(w) * 0.10
    let y0 = Double(h) * 0.10
    let cw = Double(w) * 0.80
    let ch = Double(h) * 0.80
    let sub = 4
    var out = [UInt8](repeating: 0, count: grid * grid * 3)

    for ty in 0..<grid {
        for tx in 0..<grid {
            var rSum = 0.0, gSum = 0.0, bSum = 0.0
            let cellX = x0 + (Double(tx) * cw) / Double(grid)
            let cellY = y0 + (Double(ty) * ch) / Double(grid)
            let cellW = cw / Double(grid)
            let cellH = ch / Double(grid)
            for sy in 0..<sub {
                for sx in 0..<sub {
                    let fx = cellX + ((Double(sx) + 0.5) * cellW) / Double(sub) - 0.5
                    let fy = cellY + ((Double(sy) + 0.5) * cellH) / Double(sub) - 0.5
                    let (r, g, b) = sampleBilinearRGB(raw, w: w, h: h, fx: fx, fy: fy)
                    rSum += r
                    gSum += g
                    bSum += b
                }
            }
            let denom = Double(sub * sub)
            let idx = (ty * grid + tx) * 3
            out[idx] = UInt8(clamping: Int((rSum / denom).rounded()))
            out[idx + 1] = UInt8(clamping: Int((gSum / denom).rounded()))
            out[idx + 2] = UInt8(clamping: Int((bSum / denom).rounded()))
        }
    }
    return out
}

func buildTraitIntensity(_ raw: [UInt8], w: Int, h: Int) -> [Double] {
    let cornerAlpha = (Int(raw[3]) + Int(raw[(w - 1) * 4 + 3]) + Int(raw[((h - 1) * w) * 4 + 3]) + Int(raw[((h - 1) * w + (w - 1)) * 4 + 3])) / 4
    let useAlpha = cornerAlpha < 40
    var vals = [Double](repeating: 0.0, count: w * h)
    var maxV = 1.0
    for i in 0..<(w * h) {
        let r = Double(raw[i * 4])
        let g = Double(raw[i * 4 + 1])
        let b = Double(raw[i * 4 + 2])
        let a = Double(raw[i * 4 + 3])
        let lum = 0.299 * r + 0.587 * g + 0.114 * b
        let v = useAlpha ? max(a * 0.5, lum) : lum
        vals[i] = v
        if v > maxV { maxV = v }
    }
    if maxV > 0 {
        for i in 0..<(w * h) {
            vals[i] = (vals[i] / maxV) * 255.0
        }
    }
    return vals
}

func sampleBilinearGray(_ vals: [Double], w: Int, h: Int, fx: Double, fy: Double) -> Double {
    if fx < -0.5 || fy < -0.5 || fx > Double(w) - 0.5 || fy > Double(h) - 0.5 {
        return 0.0
    }
    let cx = min(Double(w - 1), max(0.0, fx))
    let cy = min(Double(h - 1), max(0.0, fy))
    let x0 = Int(floor(cx))
    let y0 = Int(floor(cy))
    let x1 = min(w - 1, x0 + 1)
    let y1 = min(h - 1, y0 + 1)
    let dx = cx - Double(x0)
    let dy = cy - Double(y0)

    let v00 = vals[y0 * w + x0]
    let v10 = vals[y0 * w + x1]
    let v01 = vals[y1 * w + x0]
    let v11 = vals[y1 * w + x1]

    return v00 * (1.0 - dx) * (1.0 - dy)
         + v10 * dx * (1.0 - dy)
         + v01 * (1.0 - dx) * dy
         + v11 * dx * dy
}

func resampleGrayBox(_ vals: [Double], w: Int, h: Int, x0: Double, y0: Double, cw: Double, ch: Double, grid: Int = 12) -> [UInt8] {
    let sub = 4
    var out = [UInt8](repeating: 0, count: grid * grid)
    for ty in 0..<grid {
        for tx in 0..<grid {
            var sum = 0.0
            let cellX = x0 + (Double(tx) * cw) / Double(grid)
            let cellY = y0 + (Double(ty) * ch) / Double(grid)
            let cellW = cw / Double(grid)
            let cellH = ch / Double(grid)
            for sy in 0..<sub {
                for sx in 0..<sub {
                    let fx = cellX + ((Double(sx) + 0.5) * cellW) / Double(sub) - 0.5
                    let fy = cellY + ((Double(sy) + 0.5) * cellH) / Double(sub) - 0.5
                    sum += sampleBilinearGray(vals, w: w, h: h, fx: fx, fy: fy)
                }
            }
            out[ty * grid + tx] = UInt8(clamping: Int((sum / Double(sub * sub)).rounded()))
        }
    }
    return out
}

let manifestPath = CommandLine.arguments[1]
let manifestData = try Data(contentsOf: URL(fileURLWithPath: manifestPath))
let entries = try JSONDecoder().decode([ManifestEntry].self, from: manifestData)

var itemsOut: [ItemOut] = []
var traitsOut: [TraitOut] = []

for entry in entries {
    guard let decoded = decodeRGBA(entry.filePath) else {
        fputs("Warning: could not decode \\(entry.apiName) at \\(entry.filePath)\\n", stderr)
        continue
    }
    if entry.kind == "item" {
        let rgbBytes = resampleItemInner80(decoded.raw, w: decoded.w, h: decoded.h)
        itemsOut.append(ItemOut(apiName: entry.apiName, rgb: Data(rgbBytes).base64EncodedString()))
    } else if entry.kind == "trait" {
        let vals = buildTraitIntensity(decoded.raw, w: decoded.w, h: decoded.h)
        let innerMask = resampleGrayBox(
            vals,
            w: decoded.w,
            h: decoded.h,
            x0: Double(decoded.w) * 0.10,
            y0: Double(decoded.h) * 0.10,
            cw: Double(decoded.w) * 0.80,
            ch: Double(decoded.h) * 0.80
        )

        var minX = decoded.w, maxX = -1, minY = decoded.h, maxY = -1
        for y in 0..<decoded.h {
            for x in 0..<decoded.w {
                if vals[y * decoded.w + x] >= 75.0 {
                    if x < minX { minX = x }
                    if x > maxX { maxX = x }
                    if y < minY { minY = y }
                    if y > maxY { maxY = y }
                }
            }
        }
        let tightBytes: [UInt8]
        if maxX >= minX && maxY >= minY {
            let gw = Double(maxX - minX + 1)
            let gh = Double(maxY - minY + 1)
            let span = max(4.0, max(gw, gh) * 1.08)
            let cx = Double(minX) + gw * 0.5
            let cy = Double(minY) + gh * 0.5
            tightBytes = resampleGrayBox(
                vals,
                w: decoded.w,
                h: decoded.h,
                x0: cx - span * 0.5,
                y0: cy - span * 0.5,
                cw: span,
                ch: span
            )
        } else {
            tightBytes = innerMask
        }

        traitsOut.append(TraitOut(
            apiName: entry.apiName,
            mask: Data(innerMask).base64EncodedString(),
            tightMask: Data(tightBytes).base64EncodedString()
        ))
    }
}

let output = BatchOut(items: itemsOut, traits: traitsOut)
let encoded = try JSONEncoder().encode(output)
FileHandle.standardOutput.write(encoded)
`;

async function main(): Promise<void> {
  const catalogPath = path.join(DATA_DIR, 'catalog.json');
  const compsPath = path.join(DATA_DIR, 'comps.json');

  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf-8')) as CatalogJson;
  const comps = JSON.parse(fs.readFileSync(compsPath, 'utf-8')) as CompsJson;

  const itemUrls = new Map<string, string>();
  for (const list of [catalog.items ?? [], comps.itemStats ?? [], catalog.components ?? []]) {
    for (const entry of list) {
      if (entry?.apiName && entry?.iconUrl && !itemUrls.has(entry.apiName)) {
        itemUrls.set(entry.apiName, entry.iconUrl);
      }
    }
  }

  const traitUrls = new Map<string, string>();
  for (const list of [catalog.traits ?? [], comps.traitStats ?? []]) {
    for (const entry of list) {
      if (entry?.apiName && entry?.iconUrl && !traitUrls.has(entry.apiName)) {
        traitUrls.set(entry.apiName, entry.iconUrl);
      }
    }
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tft-vision-tpl-'));
  try {
    interface DownloadTask {
      kind: 'item' | 'trait';
      apiName: string;
      url: string;
      filePath: string;
    }

    const tasks: DownloadTask[] = [];
    for (const [apiName, url] of itemUrls.entries()) {
      const safeName = apiName.replace(/[^a-zA-Z0-9_-]/g, '_');
      tasks.push({
        kind: 'item',
        apiName,
        url,
        filePath: path.join(tmpDir, `item_${safeName}.png`),
      });
    }
    for (const [apiName, url] of traitUrls.entries()) {
      const safeName = apiName.replace(/[^a-zA-Z0-9_-]/g, '_');
      tasks.push({
        kind: 'trait',
        apiName,
        url,
        filePath: path.join(tmpDir, `trait_${safeName}.png`),
      });
    }

    console.log(
      `[build:templates] Downloading ${itemUrls.size} item icons + ${traitUrls.size} trait icons...`
    );

    const downloaded = await mapConcurrent(tasks, 16, async (task) => {
      try {
        const buf = await fetchWithRetry(task.url);
        fs.writeFileSync(task.filePath, buf);
        return task;
      } catch (err) {
        console.warn(`[build:templates] Skipped ${task.apiName}: ${(err as Error).message}`);
        return null;
      }
    });

    const validManifest = downloaded
      .filter((t): t is DownloadTask => t !== null)
      .map(({ kind, apiName, filePath }) => ({ kind, apiName, filePath }));

    const manifestPath = path.join(tmpDir, 'manifest.json');
    const swiftScriptPath = path.join(tmpDir, 'resample.swift');
    fs.writeFileSync(manifestPath, JSON.stringify(validManifest), 'utf-8');
    fs.writeFileSync(swiftScriptPath, SWIFT_RESAMPLER, 'utf-8');

    const stdout = execFileSync('/usr/bin/swift', [swiftScriptPath, manifestPath], {
      maxBuffer: 16 * 1024 * 1024,
    });

    const parsed = JSON.parse(stdout.toString('utf-8')) as {
      items: VisionItemTemplate[];
      traits: VisionTraitTemplate[];
    };

    const itemRank = (api: string): number => {
      if (api.includes('QuestItem')) return 2;
      if (api.includes('Radiant')) return 1;
      return 0;
    };
    parsed.items.sort((a, b) => itemRank(a.apiName) - itemRank(b.apiName) || a.apiName.localeCompare(b.apiName));
    parsed.traits.sort((a, b) => a.apiName.localeCompare(b.apiName));

    const atlas: VisionTemplatesAtlas = {
      version: 1,
      gridSize: 12,
      innerCropRatio: 0.8,
      generatedAt: new Date().toISOString(),
      items: parsed.items,
      traits: parsed.traits,
    };

    const outPath = path.join(DATA_DIR, 'vision_templates.json');
    const json = JSON.stringify(atlas);
    fs.writeFileSync(outPath, json, 'utf-8');

    const kb = (Buffer.byteLength(json, 'utf-8') / 1024).toFixed(1);
    console.log(
      `[build:templates] Wrote ${outPath} (${kb} KB): ${atlas.items.length} items, ${atlas.traits.length} traits`
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[build:templates] Failed:', err);
  process.exit(1);
});
