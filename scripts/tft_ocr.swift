import Foundation
import Vision
import AppKit

struct OcrBox: Codable {
    let text: String
    let x: Double
    let y: Double
    let width: Double
    let height: Double
}

struct CvUnitObservation: Codable {
    let star: Int            // 1, 2, or 3
    let itemCount: Int       // 0..3
    let itemApis: [String]?  // matched Set 19 item apiNames (e.g. ["DA_InfinityEdge", "DA_BrambleVest"])
}

struct CvDetectedTrait: Codable {
    let apiName: String      // e.g. "DA_Bodyguard19"
    let style: Int           // 1=Bronze, 2=Silver, 3=Unique, 4=Gold, 5=Prismatic
    let count: Int?          // optional parsed integer from adjacent OCR box
}

struct ScanPayload: Codable {
    let boxes: [OcrBox]
    let enemyHpStripes: Int
    let friendlyUnits: [CvUnitObservation]
    let enemyUnits: [CvUnitObservation]
    let detectedTraits: [CvDetectedTrait]?
}

// MARK: - Vision Template Atlas

private struct RawItemTemplate: Codable {
    let apiName: String
    let rgb: String
}

private struct RawTraitTemplate: Codable {
    let apiName: String
    let mask: String
    let tightMask: String?
}

private struct RawVisionAtlas: Codable {
    let gridSize: Int?
    let items: [RawItemTemplate]
    let traits: [RawTraitTemplate]
}

struct PreparedVector144 {
    let zeroMean: [Float]
    let invNorm: Float
}

struct PreparedItemTemplate {
    let apiName: String
    let rgbBytes: [Float] // 432 floats (0..255)
    let rVec: PreparedVector144
    let gVec: PreparedVector144
    let bVec: PreparedVector144
    let lVec: PreparedVector144
}

struct PreparedTraitTemplate {
    let apiName: String
    let innerVec: PreparedVector144
    let tightVec: PreparedVector144
}

struct PreparedVisionAtlas {
    let items: [PreparedItemTemplate]
    let traits: [PreparedTraitTemplate]
}

private func prepareVec144(_ values: [Float]) -> PreparedVector144 {
    let n = Float(values.count)
    guard n > 0 else { return PreparedVector144(zeroMean: [], invNorm: 0) }
    var sum: Float = 0
    for v in values { sum += v }
    let mean = sum / n
    var zm = [Float](repeating: 0, count: values.count)
    var sq: Float = 0
    for i in 0..<values.count {
        let d = values[i] - mean
        zm[i] = d
        sq += d * d
    }
    let norm = sqrt(sq)
    let inv = norm > 1e-4 ? (1.0 / norm) : 0.0
    return PreparedVector144(zeroMean: zm, invNorm: inv)
}

@inline(__always)
private func znccPrepared(_ a: PreparedVector144, _ b: PreparedVector144) -> Float {
    guard a.invNorm > 0, b.invNorm > 0 else { return 0 }
    var dot: Float = 0
    let az = a.zeroMean
    let bz = b.zeroMean
    for i in 0..<144 {
        dot += az[i] * bz[i]
    }
    return dot * a.invNorm * b.invNorm
}

private func resolveTemplatesPath(explicitArg: String?) -> String? {
    let fm = FileManager.default
    if let explicit = explicitArg, !explicit.isEmpty, fm.fileExists(atPath: explicit) {
        return explicit
    }

    var candidates: [String] = []
    let cwd = fm.currentDirectoryPath
    candidates.append((cwd as NSString).appendingPathComponent("data/vision_templates.json"))

    let arg0 = CommandLine.arguments[0]
    let execUrl = URL(fileURLWithPath: arg0).resolvingSymlinksInPath()
    let execDir = execUrl.deletingLastPathComponent().path
    candidates.append(((execDir as NSString).appendingPathComponent("../data/vision_templates.json") as NSString).standardizingPath)
    candidates.append((execDir as NSString).appendingPathComponent("data/vision_templates.json"))

    if let bundleExec = Bundle.main.executableURL?.resolvingSymlinksInPath() {
        let bDir = bundleExec.deletingLastPathComponent().path
        candidates.append(((bDir as NSString).appendingPathComponent("../data/vision_templates.json") as NSString).standardizingPath)
    }

    for path in candidates {
        if fm.fileExists(atPath: path) {
            return path
        }
    }
    return nil
}

private func loadVisionAtlas(explicitArg: String?) -> PreparedVisionAtlas? {
    guard let path = resolveTemplatesPath(explicitArg: explicitArg),
          let data = try? Data(contentsOf: URL(fileURLWithPath: path)),
          let raw = try? JSONDecoder().decode(RawVisionAtlas.self, from: data) else {
        return nil
    }

    var items: [PreparedItemTemplate] = []
    items.reserveCapacity(raw.items.count)
    for entry in raw.items {
        guard let decoded = Data(base64Encoded: entry.rgb), decoded.count == 432 else { continue }
        var rgb = [Float](repeating: 0, count: 432)
        var r = [Float](repeating: 0, count: 144)
        var g = [Float](repeating: 0, count: 144)
        var b = [Float](repeating: 0, count: 144)
        var l = [Float](repeating: 0, count: 144)
        for i in 0..<144 {
            let rf = Float(decoded[i * 3])
            let gf = Float(decoded[i * 3 + 1])
            let bf = Float(decoded[i * 3 + 2])
            rgb[i * 3] = rf
            rgb[i * 3 + 1] = gf
            rgb[i * 3 + 2] = bf
            r[i] = rf
            g[i] = gf
            b[i] = bf
            l[i] = 0.299 * rf + 0.587 * gf + 0.114 * bf
        }
        items.append(PreparedItemTemplate(
            apiName: entry.apiName,
            rgbBytes: rgb,
            rVec: prepareVec144(r),
            gVec: prepareVec144(g),
            bVec: prepareVec144(b),
            lVec: prepareVec144(l)
        ))
    }

    var traits: [PreparedTraitTemplate] = []
    traits.reserveCapacity(raw.traits.count)
    for entry in raw.traits {
        guard let innerData = Data(base64Encoded: entry.mask), innerData.count == 144 else { continue }
        let tightData: Data
        if let tStr = entry.tightMask, let td = Data(base64Encoded: tStr), td.count == 144 {
            tightData = td
        } else {
            tightData = innerData
        }
        var innerFloats = [Float](repeating: 0, count: 144)
        var tightFloats = [Float](repeating: 0, count: 144)
        for i in 0..<144 {
            innerFloats[i] = Float(innerData[i])
            tightFloats[i] = Float(tightData[i])
        }
        traits.append(PreparedTraitTemplate(
            apiName: entry.apiName,
            innerVec: prepareVec144(innerFloats),
            tightVec: prepareVec144(tightFloats)
        ))
    }

    return PreparedVisionAtlas(items: items, traits: traits)
}

// MARK: - Bilinear Resampling Helpers

@inline(__always)
private func sampleBilinearRGB(_ raw: [UInt8], w: Int, h: Int, fx: Double, fy: Double) -> (Float, Float, Float) {
    let cx = min(Double(w - 1), max(0.0, fx))
    let cy = min(Double(h - 1), max(0.0, fy))
    let x0 = Int(cx)
    let y0 = Int(cy)
    let x1 = min(w - 1, x0 + 1)
    let y1 = min(h - 1, y0 + 1)
    let dx = Float(cx - Double(x0))
    let dy = Float(cy - Double(y0))

    let i00 = (y0 * w + x0) * 4
    let i10 = (y0 * w + x1) * 4
    let i01 = (y1 * w + x0) * 4
    let i11 = (y1 * w + x1) * 4

    let w00 = (1.0 - dx) * (1.0 - dy)
    let w10 = dx * (1.0 - dy)
    let w01 = (1.0 - dx) * dy
    let w11 = dx * dy

    let r = Float(raw[i00]) * w00 + Float(raw[i10]) * w10 + Float(raw[i01]) * w01 + Float(raw[i11]) * w11
    let g = Float(raw[i00 + 1]) * w00 + Float(raw[i10 + 1]) * w10 + Float(raw[i01 + 1]) * w01 + Float(raw[i11 + 1]) * w11
    let b = Float(raw[i00 + 2]) * w00 + Float(raw[i10 + 2]) * w10 + Float(raw[i01 + 2]) * w01 + Float(raw[i11 + 2]) * w11
    return (r, g, b)
}

private struct Patch12RGB {
    let rgb: [Float]
    let rVec: PreparedVector144
    let gVec: PreparedVector144
    let bVec: PreparedVector144
    let lVec: PreparedVector144
    let spatialStd: Float
}

/// Resamples the inner 80% center crop of a candidate item box [boxX .. boxX+boxW, boxY .. boxY+boxH] into 12x12 RGB.
private func extractItemPatch12(_ raw: [UInt8], w: Int, h: Int, boxX: Double, boxY: Double, boxW: Double, boxH: Double) -> Patch12RGB {
    let x0 = boxX + boxW * 0.10
    let y0 = boxY + boxH * 0.10
    let cw = boxW * 0.80
    let ch = boxH * 0.80

    var rgb = [Float](repeating: 0, count: 432)
    var rArr = [Float](repeating: 0, count: 144)
    var gArr = [Float](repeating: 0, count: 144)
    var bArr = [Float](repeating: 0, count: 144)
    var lArr = [Float](repeating: 0, count: 144)

    let cellW = cw / 12.0
    let cellH = ch / 12.0

    for ty in 0..<12 {
        let cyBase = y0 + Double(ty) * cellH
        for tx in 0..<12 {
            let cxBase = x0 + Double(tx) * cellW
            // 2x2 subpixel area average inside each cell
            let (r0, g0, b0) = sampleBilinearRGB(raw, w: w, h: h, fx: cxBase + 0.25 * cellW - 0.5, fy: cyBase + 0.25 * cellH - 0.5)
            let (r1, g1, b1) = sampleBilinearRGB(raw, w: w, h: h, fx: cxBase + 0.75 * cellW - 0.5, fy: cyBase + 0.25 * cellH - 0.5)
            let (r2, g2, b2) = sampleBilinearRGB(raw, w: w, h: h, fx: cxBase + 0.25 * cellW - 0.5, fy: cyBase + 0.75 * cellH - 0.5)
            let (r3, g3, b3) = sampleBilinearRGB(raw, w: w, h: h, fx: cxBase + 0.75 * cellW - 0.5, fy: cyBase + 0.75 * cellH - 0.5)

            let rf = 0.25 * (r0 + r1 + r2 + r3)
            let gf = 0.25 * (g0 + g1 + g2 + g3)
            let bf = 0.25 * (b0 + b1 + b2 + b3)

            let idx = ty * 12 + tx
            rgb[idx * 3] = rf
            rgb[idx * 3 + 1] = gf
            rgb[idx * 3 + 2] = bf
            rArr[idx] = rf
            gArr[idx] = gf
            bArr[idx] = bf
            lArr[idx] = 0.299 * rf + 0.587 * gf + 0.114 * bf
        }
    }

    let rVec = prepareVec144(rArr)
    let gVec = prepareVec144(gArr)
    let bVec = prepareVec144(bArr)
    let lVec = prepareVec144(lArr)

    // norm = sqrt(144) * std => std = (1 / invNorm) / 12
    let rStd = rVec.invNorm > 0 ? (1.0 / (rVec.invNorm * 12.0)) : 0
    let gStd = gVec.invNorm > 0 ? (1.0 / (gVec.invNorm * 12.0)) : 0
    let bStd = bVec.invNorm > 0 ? (1.0 / (bVec.invNorm * 12.0)) : 0
    let spStd = sqrt((rStd * rStd + gStd * gStd + bStd * bStd) / 3.0)

    return Patch12RGB(rgb: rgb, rVec: rVec, gVec: gVec, bVec: bVec, lVec: lVec, spatialStd: spStd)
}

private func matchBestItem(patch: Patch12RGB, templates: [PreparedItemTemplate]) -> (apiName: String, score: Float, zncc: Float, l1Sim: Float)? {
    // Reject flat/smooth arena floor patches before running template comparisons
    guard patch.spatialStd >= 15.5, !templates.isEmpty else { return nil }

    var bestIdx = -1
    var bestScore: Float = -1.0
    var bestZncc: Float = 0.0
    var bestL1: Float = 0.0
    let denomL1: Float = 1.0 / (432.0 * 255.0)
    let pRgb = patch.rgb

    for idx in 0..<templates.count {
        let tpl = templates[idx]
        let zL = znccPrepared(patch.lVec, tpl.lVec)
        if zL < 0.35 { continue } // quick reject
        let zR = znccPrepared(patch.rVec, tpl.rVec)
        let zG = znccPrepared(patch.gVec, tpl.gVec)
        let zB = znccPrepared(patch.bVec, tpl.bVec)
        let zSpatial = 0.25 * (zR + zG + zB + zL)
        if zSpatial < 0.56 { continue }

        var diff: Float = 0
        let tRgb = tpl.rgbBytes
        for k in 0..<432 {
            diff += abs(pRgb[k] - tRgb[k])
        }
        let l1Sim = 1.0 - diff * denomL1
        if l1Sim < 0.70 { continue }

        let combined = 0.65 * zSpatial + 0.35 * l1Sim
        if combined > bestScore {
            bestScore = combined
            bestZncc = zSpatial
            bestL1 = l1Sim
            bestIdx = idx
        }
    }

    guard bestIdx >= 0, bestScore >= 0.71 else { return nil }
    return (templates[bestIdx].apiName, bestScore, bestZncc, bestL1)
}

// MARK: - Arena Unit, Star & Item Detection

struct BarAnchor {
    var x: Int
    var maxX: Int
    var ySum: Int
    var minY: Int
    var maxY: Int
    var hits: Int
}

private struct ItemCandidateHit {
    let centerX: Double
    let size: Double
    let apiName: String
    let score: Float
}

func analyzeArenaUnits(cgImage: CGImage, atlas: PreparedVisionAtlas?) -> (enemyStripes: Int, friendly: [CvUnitObservation], enemy: [CvUnitObservation]) {
    let w = cgImage.width
    let h = cgImage.height
    guard w >= 400, h >= 300 else { return (0, [], []) }

    // Arena board area strictly above bench (y in 0.07..0.70, x in 0.18..0.82)
    let rect = CGRect(
        x: Int(Double(w) * 0.18),
        y: Int(Double(h) * 0.07),
        width: Int(Double(w) * 0.64),
        height: Int(Double(h) * 0.63)
    )
    guard let crop = cgImage.cropping(to: rect) else { return (0, [], []) }

    let cw = crop.width
    let ch = crop.height
    guard ch > 40, cw > 80 else { return (0, [], []) }

    var raw = [UInt8](repeating: 0, count: cw * ch * 4)
    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: &raw,
        width: cw,
        height: ch,
        bitsPerComponent: 8,
        bytesPerRow: cw * 4,
        space: colorSpace,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { return (0, [], []) }

    ctx.draw(crop, in: CGRect(x: 0, y: 0, width: cw, height: ch))

    let scale = max(0.85, Double(h) / 1080.0)
    let minRun = max(12, cw / 95)
    var enemyStripes = 0
    var friendlyAnchors: [BarAnchor] = []
    var enemyAnchors: [BarAnchor] = []

    let mergeDistX = max(42, cw / 24)
    let mergeDistY = max(16, ch / 34)

    func updateOrAddAnchor(_ list: inout [BarAnchor], startX: Int, endX: Int, y: Int, isNewStripe: Bool) {
        for idx in 0..<list.count {
            let centerY = list[idx].ySum / max(1, list[idx].hits)
            if abs(list[idx].x - startX) <= mergeDistX && abs(centerY - y) <= mergeDistY {
                if isNewStripe {
                    list[idx].hits += 1
                    list[idx].ySum += y
                    if y < list[idx].minY { list[idx].minY = y }
                    if y > list[idx].maxY { list[idx].maxY = y }
                    if startX < list[idx].x { list[idx].x = startX }
                }
                if endX > list[idx].maxX { list[idx].maxX = endX }
                return
            }
        }
        if isNewStripe {
            list.append(BarAnchor(x: startX, maxX: endX, ySum: y, minY: y, maxY: y, hits: 1))
        }
    }

    for r in 24..<(ch - 10) {
        var enemyRun = 0
        var enemyStartX = 0
        var friendRun = 0
        var friendStartX = 0

        for c in 28..<(cw - 10) {
            let i = (r * cw + c) * 4
            let R = Int(raw[i])
            let G = Int(raw[i + 1])
            let B = Int(raw[i + 2])

            let d3 = max(2, Int((3.0 * scale).rounded()))
            let d5 = max(4, Int((5.0 * scale).rounded()))
            let d8 = min(r, min(ch - 1 - r, max(6, Int((8.0 * scale).rounded()))))

            let up3 = ((r - min(r, d3)) * cw + c) * 4
            let up5 = ((r - min(r, d5)) * cw + c) * 4
            let up8 = ((r - d8) * cw + c) * 4
            let dn3 = ((r + min(ch - 1 - r, d3)) * cw + c) * 4
            let dn5 = ((r + min(ch - 1 - r, d5)) * cw + c) * 4
            let dn8 = ((r + d8) * cw + c) * 4

            let minUpG = min(Int(raw[up3 + 1]), min(Int(raw[up5 + 1]), Int(raw[up8 + 1])))
            let minDnG = min(Int(raw[dn3 + 1]), min(Int(raw[dn5 + 1]), Int(raw[dn8 + 1])))
            let minUpR = min(Int(raw[up3]), min(Int(raw[up5]), Int(raw[up8])))
            let minDnR = min(Int(raw[dn3]), min(Int(raw[dn5]), Int(raw[dn8])))

            let darkFramedEnemy = minUpG < 62 && minDnG < 65 && minUpR < 85 && minDnR < 85
            let darkFramedFriend = minUpG < 65 && minDnG < 68

            // 1. Enemy Crimson / Red HP bar pixel
            if darkFramedEnemy && R >= 105 && G >= 12 && G <= 92 && B <= 85 && (R - G) >= 48 && (R - B) >= 52 {
                if enemyRun == 0 { enemyStartX = c }
                enemyRun += 1
                if enemyRun == minRun {
                    enemyStripes += 1
                    updateOrAddAnchor(&enemyAnchors, startX: enemyStartX, endX: c, y: r, isNewStripe: true)
                } else if enemyRun > minRun {
                    updateOrAddAnchor(&enemyAnchors, startX: enemyStartX, endX: c, y: r, isNewStripe: false)
                }
            } else {
                enemyRun = 0
            }

            // 2. Friendly Green / Teal HP bar pixel
            if darkFramedFriend && G >= 135 && R <= 125 && (G - R) >= 38 {
                if friendRun == 0 { friendStartX = c }
                friendRun += 1
                if friendRun == minRun {
                    updateOrAddAnchor(&friendlyAnchors, startX: friendStartX, endX: c, y: r, isNewStripe: true)
                } else if friendRun > minRun {
                    updateOrAddAnchor(&friendlyAnchors, startX: friendStartX, endX: c, y: r, isNewStripe: false)
                }
            } else {
                friendRun = 0
            }
        }
    }

    func inspectUnit(anchor: BarAnchor) -> CvUnitObservation {
        if ProcessInfo.processInfo.environment["TFT_CV_DEBUG"] != nil { fputs("anchor x=\(anchor.x + Int(Double(w) * 0.18)) maxX=\(anchor.maxX + Int(Double(w) * 0.18)) minY=\(anchor.minY + Int(Double(h) * 0.07)) maxY=\(anchor.maxY + Int(Double(h) * 0.07)) hits=\(anchor.hits)\n", stderr) }
        let midY = anchor.ySum / max(1, anchor.hits)
        let starPadLeft = max(24, Int((26.0 * scale).rounded()))
        let starPadRight = max(2, Int((3.0 * scale).rounded()))
        let starHalfH = max(7, Int((7.0 * scale).rounded()))

        let sx0 = max(0, anchor.x - starPadLeft)
        let sx1 = max(sx0 + 1, anchor.x - starPadRight)
        let sy0 = max(0, midY - starHalfH)
        let sy1 = min(ch - 1, midY + starHalfH)

        var goldThreeStarPx = 0
        var silverTwoStarPx = 0
        for ry in sy0...sy1 {
            for cx in sx0..<sx1 {
                let p = (ry * cw + cx) * 4
                let R = Int(raw[p]), G = Int(raw[p + 1]), B = Int(raw[p + 2])
                if R >= 200 && G >= 155 && B <= 125 && (R - B) >= 80 {
                    goldThreeStarPx += 1
                } else if R >= 165 && G >= 165 && B >= 140 {
                    silverTwoStarPx += 1
                }
            }
        }
        let star: Int
        if goldThreeStarPx >= 10 {
            star = 3
        } else if silverTwoStarPx >= 8 || goldThreeStarPx >= 4 {
            star = 2
        } else {
            star = 1
        }

        let slotW = max(12, cw / 80)

        // If vision_templates.json is loaded, run multi-scale sliding-window ZNCC + RGB L1 template matching
        // across the item strip directly above the HP bar [anchor.minY - 22*scale .. anchor.minY - 2*scale].
        if let templates = atlas?.items, !templates.isEmpty {
            let baseSlot = Double(slotW)
            let candidateSizes: [Double] = [
                max(12.0, (15.0 * scale).rounded()),
                max(14.0, (17.0 * scale).rounded()),
                max(16.0, (20.0 * scale).rounded())
            ]
            let stripLeft = max(0.0, Double(anchor.x) - 4.0 * scale)
            let barRight = Double(max(anchor.maxX, anchor.x + 3 * slotW))
            let stripRight = min(Double(cw - 1), max(barRight + 6.0 * scale, Double(anchor.x) + 3.0 * baseSlot + 8.0 * scale))
            let stepX = max(2.0, (2.0 * scale).rounded())

            var hits: [ItemCandidateHit] = []

            for sz in candidateSizes {
                let yOffsets: [Double] = [2.0, 4.0, 6.0, 8.0].map { Double(anchor.minY) - sz - $0 * scale }
                var seenY: [Int] = []
                for rawY in yOffsets {
                    let yi = Int(rawY.rounded())
                    if yi < 0 || Double(yi) + sz >= Double(ch) || seenY.contains(yi) { continue }
                    seenY.append(yi)

                    var curX = stripLeft
                    while curX + sz <= stripRight {
                        let patch = extractItemPatch12(raw, w: cw, h: ch, boxX: curX, boxY: Double(yi), boxW: sz, boxH: sz)
                        if let m = matchBestItem(patch: patch, templates: templates) {
                            hits.append(ItemCandidateHit(
                                centerX: curX + sz * 0.5,
                                size: sz,
                                apiName: m.apiName,
                                score: m.score
                            ))
                        }
                        curX += stepX
                    }
                }
            }

            // 1D Non-Maximum Suppression across X, keeping up to 3 distinct item slots ordered left-to-right
            hits.sort { $0.score > $1.score }
            var selected: [ItemCandidateHit] = []
            for cand in hits {
                let minSep = max(11.0 * scale, cand.size * 0.72)
                let overlaps = selected.contains { abs($0.centerX - cand.centerX) < minSep }
                if !overlaps {
                    selected.append(cand)
                    if selected.count == 3 { break }
                }
            }
            selected.sort { $0.centerX < $1.centerX }
            let matchedApis = selected.map { $0.apiName }
            return CvUnitObservation(star: star, itemCount: matchedApis.count, itemApis: matchedApis)
        }

        // Fallback heuristic when vision_templates.json is unavailable
        let iy0 = max(0, anchor.minY - Int((20.0 * scale).rounded()))
        let iy1 = max(iy0 + 1, anchor.minY - Int((4.0 * scale).rounded()))
        var items = 0
        for slot in 0..<3 {
            let ix0 = min(cw - 2, anchor.x + slot * slotW)
            let ix1 = min(cw - 1, ix0 + slotW - 2)
            if ix1 <= ix0 { continue }
            var vibrantPx = 0
            for ry in iy0..<iy1 {
                for cx in ix0..<ix1 {
                    let p = (ry * cw + cx) * 4
                    let R = Int(raw[p]), G = Int(raw[p + 1]), B = Int(raw[p + 2])
                    let maxC = max(R, max(G, B))
                    let minC = min(R, min(G, B))
                    if maxC >= 150 && (maxC - minC) >= 48 {
                        vibrantPx += 1
                    }
                }
            }
            let area = max(1, (iy1 - iy0) * (ix1 - ix0))
            if vibrantPx >= max(6, area / 6) {
                items += 1
            }
        }

        return CvUnitObservation(star: star, itemCount: items, itemApis: nil)
    }

    let maxBarHeight = max(14, Int((14.0 * scale).rounded()))
    let validFriendly = friendlyAnchors
        .filter { $0.hits >= 2 && ($0.maxY - $0.minY) <= maxBarHeight }
        .prefix(11)
        .map(inspectUnit)

    let validEnemy = enemyAnchors
        .filter { $0.hits >= 2 && ($0.maxY - $0.minY) <= maxBarHeight }
        .prefix(11)
        .map(inspectUnit)

    return (enemyStripes, Array(validFriendly), Array(validEnemy))
}

// MARK: - Left-Sidebar Collapsed Trait Icon Detection

private func sampleBilinearFloat(_ vals: [Float], w: Int, h: Int, fx: Double, fy: Double) -> Float {
    if fx < -0.5 || fy < -0.5 || fx > Double(w) - 0.5 || fy > Double(h) - 0.5 {
        return 0
    }
    let cx = min(Double(w - 1), max(0.0, fx))
    let cy = min(Double(h - 1), max(0.0, fy))
    let x0 = Int(cx)
    let y0 = Int(cy)
    let x1 = min(w - 1, x0 + 1)
    let y1 = min(h - 1, y0 + 1)
    let dx = Float(cx - Double(x0))
    let dy = Float(cy - Double(y0))

    let v00 = vals[y0 * w + x0]
    let v10 = vals[y0 * w + x1]
    let v01 = vals[y1 * w + x0]
    let v11 = vals[y1 * w + x1]

    return v00 * (1.0 - dx) * (1.0 - dy)
         + v10 * dx * (1.0 - dy)
         + v01 * (1.0 - dx) * dy
         + v11 * dx * dy
}

private func resampleTraitMask12(_ vals: [Float], w: Int, h: Int, x0: Double, y0: Double, side: Double) -> PreparedVector144 {
    var out = [Float](repeating: 0, count: 144)
    let cell = side / 12.0
    for ty in 0..<12 {
        let cy = y0 + Double(ty) * cell
        for tx in 0..<12 {
            let cx = x0 + Double(tx) * cell
            let v0 = sampleBilinearFloat(vals, w: w, h: h, fx: cx + 0.25 * cell - 0.5, fy: cy + 0.25 * cell - 0.5)
            let v1 = sampleBilinearFloat(vals, w: w, h: h, fx: cx + 0.75 * cell - 0.5, fy: cy + 0.25 * cell - 0.5)
            let v2 = sampleBilinearFloat(vals, w: w, h: h, fx: cx + 0.25 * cell - 0.5, fy: cy + 0.75 * cell - 0.5)
            let v3 = sampleBilinearFloat(vals, w: w, h: h, fx: cx + 0.75 * cell - 0.5, fy: cy + 0.75 * cell - 0.5)
            out[ty * 12 + tx] = 0.25 * (v0 + v1 + v2 + v3)
        }
    }
    return prepareVec144(out)
}

private func classifyBadgePlateStyle(
    _ raw: [UInt8],
    sw: Int,
    sh: Int,
    cx: Double,
    cy: Double,
    span: Double
) -> (style: Int, plateMinChannel: Float) {
    let radius = max(10.0, span * 0.92)
    let rx0 = max(0, Int(floor(cx - radius)))
    let rx1 = min(sw - 1, Int(ceil(cx + radius)))
    let ry0 = max(0, Int(floor(cy - radius)))
    let ry1 = min(sh - 1, Int(ceil(cy + radius)))

    var rSum = 0.0, gSum = 0.0, bSum = 0.0
    var plateCount = 0
    var prismaticVotes = 0
    var darkMinSum = 0.0
    var darkCount = 0
    let rSqMax = radius * radius

    for y in ry0...ry1 {
        let dy = Double(y) - cy
        for x in rx0...rx1 {
            let dx = Double(x) - cx
            if dx * dx + dy * dy > rSqMax { continue }
            let idx = (y * sw + x) * 4
            let R = Int(raw[idx])
            let G = Int(raw[idx + 1])
            let B = Int(raw[idx + 2])
            let maxC = max(R, max(G, B))
            let minC = min(R, min(G, B))

            // Exclude bright white icon glyph pixels
            if minC >= 195 && (maxC - minC) <= 52 { continue }
            // Exclude dark sidebar background / black hex frame border
            if maxC < 64 {
                darkMinSum += Double(minC)
                darkCount += 1
                continue
            }

            rSum += Double(R)
            gSum += Double(G)
            bSum += Double(B)
            plateCount += 1

            if (B - R) >= 14 || ((B - G) >= 24 && B >= 130) || (B >= 165 && G >= 175 && (maxC - minC) >= 36) {
                prismaticVotes += 1
            }
        }
    }

    guard plateCount >= 12 else {
        let bgMin = darkCount > 0 ? Float(darkMinSum / Double(darkCount)) : 30.0
        return (1, min(160.0, bgMin))
    }

    let rMean = rSum / Double(plateCount)
    let gMean = gSum / Double(plateCount)
    let bMean = bSum / Double(plateCount)
    let maxMean = max(rMean, max(gMean, bMean))
    let minMean = min(rMean, min(gMean, bMean))
    let chroma = maxMean - minMean
    let plateMin = Float(min(190.0, minMean))

    // 5 = Prismatic (cyan / sky-blue / violet / magenta / diamond shimmer)
    if Double(prismaticVotes) >= Double(plateCount) * 0.25 || (bMean - rMean) >= 12.0 || ((bMean - gMean) >= 22.0 && bMean >= 125.0) {
        return (5, plateMin)
    }

    // 2 = Silver (low-saturation metallic gray/steel)
    if chroma <= 32.0 || (maxMean > 0 && (chroma / maxMean) <= 0.21) {
        return (2, plateMin)
    }

    // Warm metallic tiers: 4 = Gold, 3 = Unique orange, 1 = Bronze
    let rbDiff = max(1.0, rMean - bMean)
    let gRatio = (gMean - bMean) / rbDiff

    if gRatio >= 0.57 && rMean >= 145.0 && (rMean - bMean) >= 62.0 {
        return (4, plateMin) // Gold
    }
    if rMean >= 175.0 && (rMean - bMean) >= 108.0 && gRatio < 0.57 {
        return (3, plateMin) // Unique orange
    }
    return (1, plateMin) // Bronze
}

private func parseSidebarTraitCount(_ text: String) -> Int? {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    if let exact = Int(trimmed), (1...26).contains(exact) {
        return exact
    }
    if let slashIdx = trimmed.firstIndex(of: "/") {
        let left = trimmed[..<slashIdx].trimmingCharacters(in: .whitespaces)
        if let first = Int(left), (1...26).contains(first) {
            return first
        }
    }
    return nil
}

func analyzeSidebarTraits(cgImage: CGImage, boxes: [OcrBox], atlas: PreparedVisionAtlas?) -> [CvDetectedTrait]? {
    guard let traitTemplates = atlas?.traits, !traitTemplates.isEmpty else {
        return nil
    }
    let w = cgImage.width
    let h = cgImage.height
    guard w >= 400, h >= 300 else { return [] }

    let sx0 = Int(Double(w) * 0.005)
    let sy0 = Int(Double(h) * 0.16)
    let sw = max(16, Int(Double(w) * 0.070))
    let sh = max(32, Int(Double(h) * 0.62))
    guard sx0 + sw <= w, sy0 + sh <= h,
          let crop = cgImage.cropping(to: CGRect(x: sx0, y: sy0, width: sw, height: sh)) else {
        return []
    }

    var raw = [UInt8](repeating: 0, count: sw * sh * 4)
    let space = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: &raw,
        width: sw,
        height: sh,
        bitsPerComponent: 8,
        bytesPerRow: sw * 4,
        space: space,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else { return [] }
    ctx.draw(crop, in: CGRect(x: 0, y: 0, width: sw, height: sh))

    let scale = max(0.85, Double(h) / 1080.0)

    // Pre-extract numeric OCR boxes on the left sidebar (x < 0.12, value in 1..26)
    struct NumericBox {
        let count: Int
        let x: Double
        let yTop: Double
        let yMid: Double
        let xEnd: Double
        let yEnd: Double
    }
    var numericBoxes: [NumericBox] = []
    for b in boxes where b.x < 0.12 {
        if let cnt = parseSidebarTraitCount(b.text) {
            numericBoxes.append(NumericBox(
                count: cnt,
                x: b.x,
                yTop: b.y,
                yMid: b.y + b.height * 0.5,
                xEnd: b.x + b.width,
                yEnd: b.y + b.height
            ))
        }
    }

    // 1. Seed bright white icon pixels (pure white/cream glyph cores)
    var seedMask = [UInt8](repeating: 0, count: sw * sh)
    for y in 0..<sh {
        for x in 0..<sw {
            let i = (y * sw + x) * 4
            let R = Int(raw[i])
            let G = Int(raw[i + 1])
            let B = Int(raw[i + 2])
            let maxC = max(R, max(G, B))
            let minC = min(R, min(G, B))
            if minC >= 190 && (maxC - minC) <= 54 {
                seedMask[y * sw + x] = 1
            }
        }
    }

    // 2. Connected-component BFS with small gap-bridging radius (merges multi-stroke icons without merging stacked badges)
    let bridge = max(3, Int((4.0 * scale).rounded()))
    var visited = [UInt8](repeating: 0, count: sw * sh)

    struct RawBadgeCluster {
        let minX: Int
        let maxX: Int
        let minY: Int
        let maxY: Int
        let pixelCount: Int
    }
    var clusters: [RawBadgeCluster] = []
    var queue: [Int] = []
    queue.reserveCapacity(512)

    let minDim = max(6, Int((7.0 * scale).rounded()))
    let maxDim = max(44, Int((54.0 * scale).rounded()))
    let minPixels = max(12, Int((14.0 * scale * scale).rounded()))

    for y in 0..<sh {
        for x in 0..<sw {
            let start = y * sw + x
            if seedMask[start] == 0 || visited[start] != 0 { continue }

            visited[start] = 1
            queue.removeAll(keepingCapacity: true)
            queue.append(start)
            var head = 0
            var bx0 = x, bx1 = x, by0 = y, by1 = y
            var pxCount = 0

            while head < queue.count {
                let curr = queue[head]
                head += 1
                pxCount += 1
                let cy = curr / sw
                let cx = curr - cy * sw
                if cx < bx0 { bx0 = cx }
                if cx > bx1 { bx1 = cx }
                if cy < by0 { by0 = cy }
                if cy > by1 { by1 = cy }

                let ny0 = max(0, cy - bridge)
                let ny1 = min(sh - 1, cy + bridge)
                let nx0 = max(0, cx - bridge)
                let nx1 = min(sw - 1, cx + bridge)
                for ny in ny0...ny1 {
                    let rowOff = ny * sw
                    for nx in nx0...nx1 {
                        let nIdx = rowOff + nx
                        if seedMask[nIdx] != 0 && visited[nIdx] == 0 {
                            visited[nIdx] = 1
                            queue.append(nIdx)
                        }
                    }
                }
            }

            let bw = bx1 - bx0 + 1
            let bh = by1 - by0 + 1
            if pxCount >= minPixels && bw >= minDim && bh >= minDim && bw <= maxDim && bh <= maxDim {
                let aspect = Double(bw) / Double(max(1, bh))
                if aspect >= 0.38 && aspect <= 2.6 {
                    clusters.append(RawBadgeCluster(minX: bx0, maxX: bx1, minY: by0, maxY: by1, pixelCount: pxCount))
                }
            }
        }
    }

    guard !clusters.isEmpty else { return [] }

    struct ScoredRowCandidate {
        let rowCenterY: Double
        let centerX: Double
        let apiName: String
        let style: Int
        let count: Int?
        let zncc: Float
    }

    var candidates: [ScoredRowCandidate] = []

    for cl in clusters {
        let initW = Double(cl.maxX - cl.minX + 1)
        let initH = Double(cl.maxY - cl.minY + 1)
        let initCx = Double(cl.minX) + initW * 0.5
        let initCy = Double(cl.minY) + initH * 0.5
        let initSpan = max(initW, initH)

        // Skip clusters whose center sits directly inside a recognized right-side OCR numeric text box
        // when there is another cluster to its left on the same row.
        let normCx = (Double(sx0) + initCx) / Double(w)
        let normCy = (Double(sy0) + initCy) / Double(h)
        let hasLeftSibling = clusters.contains {
            $0.minX + 6 < cl.minX && abs(Double($0.minY + $0.maxY) * 0.5 - initCy) < 16.0 * scale
        }
        if hasLeftSibling {
            let insideNumBox = numericBoxes.contains {
                normCx >= ($0.x - 0.004) && normCx <= ($0.xEnd + 0.004) &&
                normCy >= ($0.yTop - 0.006) && normCy <= ($0.yEnd + 0.006)
            }
            if insideNumBox { continue }
        }

        let (style, plateMinC) = classifyBadgePlateStyle(raw, sw: sw, sh: sh, cx: initCx, cy: initCy, span: initSpan)

        // Build continuous foreground whiteness map in a local patch around the badge
        let pad = Int(ceil(initSpan * 0.85)) + 4
        let lx0 = max(0, Int(floor(initCx)) - pad)
        let lx1 = min(sw - 1, Int(ceil(initCx)) + pad)
        let ly0 = max(0, Int(floor(initCy)) - pad)
        let ly1 = min(sh - 1, Int(ceil(initCy)) + pad)
        let lw = lx1 - lx0 + 1
        let lh = ly1 - ly0 + 1
        guard lw >= 8, lh >= 8 else { continue }

        var fg = [Float](repeating: 0, count: lw * lh)
        let denom = max(40.0, 250.0 - plateMinC)
        var gx0 = lw, gx1 = -1, gy0 = lh, gy1 = -1

        for y in 0..<lh {
            let sy = ly0 + y
            for x in 0..<lw {
                let sx = lx0 + x
                let p = (sy * sw + sx) * 4
                let R = Float(raw[p])
                let G = Float(raw[p + 1])
                let B = Float(raw[p + 2])
                let maxC = max(R, max(G, B))
                let minC = min(R, min(G, B))
                let sat = maxC - minC
                let effWhite = minC - max(0.0, sat - 36.0) * 0.55
                let val = min(1.0, max(0.0, (effWhite - plateMinC) / denom)) * 255.0
                fg[y * lw + x] = val

                // Restrict tight glyph bounds refinement to within initSpan * 0.72 of initial cluster center
                if val >= 75.0 &&
                   abs(Double(sx) - initCx) <= initSpan * 0.72 &&
                   abs(Double(sy) - initCy) <= initSpan * 0.72 {
                    if x < gx0 { gx0 = x }
                    if x > gx1 { gx1 = x }
                    if y < gy0 { gy0 = y }
                    if y > gy1 { gy1 = y }
                }
            }
        }

        let gw: Double
        let gh: Double
        let gcx: Double
        let gcy: Double
        if gx1 >= gx0 && gy1 >= gy0 {
            gw = Double(gx1 - gx0 + 1)
            gh = Double(gy1 - gy0 + 1)
            gcx = Double(gx0) + gw * 0.5
            gcy = Double(gy0) + gh * 0.5
        } else {
            gw = initW
            gh = initH
            gcx = initCx - Double(lx0)
            gcy = initCy - Double(ly0)
        }

        let baseSpan = max(6.0, max(gw, gh))
        let tightScales: [Double] = [1.00, 1.08, 1.16]
        var tightSamples: [PreparedVector144] = []
        tightSamples.reserveCapacity(tightScales.count)
        for mult in tightScales {
            let side = baseSpan * mult
            tightSamples.append(resampleTraitMask12(fg, w: lw, h: lh, x0: gcx - side * 0.5, y0: gcy - side * 0.5, side: side))
        }
        let innerSide = baseSpan * 1.04
        let innerSample = resampleTraitMask12(fg, w: lw, h: lh, x0: gcx - innerSide * 0.5, y0: gcy - innerSide * 0.5, side: innerSide)

        var bestApi = ""
        var bestZncc: Float = -1.0
        for tpl in traitTemplates {
            var score = znccPrepared(innerSample, tpl.innerVec)
            for ts in tightSamples {
                let z = znccPrepared(ts, tpl.tightVec)
                if z > score { score = z }
            }
            if score > bestZncc {
                bestZncc = score
                bestApi = tpl.apiName
            }
        }

        guard bestZncc >= 0.58, !bestApi.isEmpty else { continue }

        let fullCy = Double(ly0) + gcy
        let badgeCenterNormY = (Double(sy0) + fullCy) / Double(h)
        let badgeTopNormY = (Double(sy0) + fullCy - baseSpan * 0.5) / Double(h)

        var matchedCount: Int? = nil
        var bestDistY = 1.0
        for nb in numericBoxes {
            let d = min(abs(nb.yTop - badgeCenterNormY), min(abs(nb.yMid - badgeCenterNormY), abs(nb.yTop - badgeTopNormY)))
            if d < 0.028 && d < bestDistY {
                bestDistY = d
                matchedCount = nb.count
            }
        }

        candidates.append(ScoredRowCandidate(
            rowCenterY: fullCy,
            centerX: Double(lx0) + gcx,
            apiName: bestApi,
            style: style,
            count: matchedCount,
            zncc: bestZncc
        ))
    }

    // Row-level NMS (if an icon and an adjacent artifact on the same row both triggered, keep the leftmost / higher-scoring badge)
    candidates.sort {
        if abs($0.rowCenterY - $1.rowCenterY) < 18.0 * scale {
            // Prefer higher ZNCC, with leftmost bias when close
            if abs($0.zncc - $1.zncc) > 0.08 {
                return $0.zncc > $1.zncc
            }
            return $0.centerX < $1.centerX
        }
        return $0.rowCenterY < $1.rowCenterY
    }

    var rowFiltered: [ScoredRowCandidate] = []
    for cand in candidates {
        let sameRow = rowFiltered.contains { abs($0.rowCenterY - cand.rowCenterY) < 18.0 * scale }
        if !sameRow {
            rowFiltered.append(cand)
        }
    }

    // Deduplicate by apiName while preserving top-to-bottom sidebar order
    var bestByApi: [String: (idx: Int, cand: ScoredRowCandidate)] = [:]
    for (idx, cand) in rowFiltered.enumerated() {
        if let existing = bestByApi[cand.apiName] {
            if cand.zncc > existing.cand.zncc {
                bestByApi[cand.apiName] = (existing.idx, cand)
            }
        } else {
            bestByApi[cand.apiName] = (idx, cand)
        }
    }

    let ordered = bestByApi.values.sorted { $0.idx < $1.idx }.map { entry in
        CvDetectedTrait(
            apiName: entry.cand.apiName,
            style: entry.cand.style,
            count: entry.cand.count
        )
    }

    return ordered
}

// MARK: - CLI Entrypoint

guard CommandLine.arguments.count >= 2 else {
    fputs("Usage: tft-ocr <image-path> [optional-vision-templates-json-path]\n", stderr)
    exit(1)
}

let imagePath = CommandLine.arguments[1]
let explicitTemplatesPath: String? = CommandLine.arguments.count >= 3 ? CommandLine.arguments[2] : nil

guard let nsImage = NSImage(contentsOfFile: imagePath),
      let cgImage = nsImage.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    fputs("Failed to load image: \(imagePath)\n", stderr)
    exit(2)
}

let visionAtlas = loadVisionAtlas(explicitArg: explicitTemplatesPath)
let arena = analyzeArenaUnits(cgImage: cgImage, atlas: visionAtlas)

let request = VNRecognizeTextRequest()
request.recognitionLevel = .fast
request.usesLanguageCorrection = false
request.recognitionLanguages = ["en-US"]

let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
do {
    try handler.perform([request])
} catch {
    fputs("Vision OCR error: \(error.localizedDescription)\n", stderr)
    exit(3)
}

var boxes: [OcrBox] = []
if let observations = request.results {
    for obs in observations {
        guard let top = obs.topCandidates(1).first else { continue }
        let bb = obs.boundingBox
        let topY = 1.0 - (bb.origin.y + bb.size.height)
        boxes.append(OcrBox(
            text: top.string,
            x: Double(bb.origin.x),
            y: Double(topY),
            width: Double(bb.size.width),
            height: Double(bb.size.height)
        ))
    }
}

let detectedTraits = analyzeSidebarTraits(cgImage: cgImage, boxes: boxes, atlas: visionAtlas)

let payload = ScanPayload(
    boxes: boxes,
    enemyHpStripes: arena.enemyStripes,
    friendlyUnits: arena.friendly,
    enemyUnits: arena.enemy,
    detectedTraits: detectedTraits
)
if let data = try? JSONEncoder().encode(payload), let json = String(data: data, encoding: .utf8) {
    print(json)
} else {
    print("{\"boxes\":[],\"enemyHpStripes\":0,\"friendlyUnits\":[],\"enemyUnits\":[]}")
}
