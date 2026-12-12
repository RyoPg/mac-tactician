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
    let star: Int      // 1, 2, or 3
    let itemCount: Int // 0..3
}

struct ScanPayload: Codable {
    let boxes: [OcrBox]
    let enemyHpStripes: Int
    let friendlyUnits: [CvUnitObservation]
    let enemyUnits: [CvUnitObservation]
}

struct BarAnchor {
    var x: Int
    var ySum: Int
    var minY: Int
    var maxY: Int
    var hits: Int
}

func analyzeArenaUnits(cgImage: CGImage) -> (enemyStripes: Int, friendly: [CvUnitObservation], enemy: [CvUnitObservation]) {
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

    let minRun = max(12, cw / 95)
    var enemyStripes = 0
    var friendlyAnchors: [BarAnchor] = []
    var enemyAnchors: [BarAnchor] = []

    let mergeDistX = max(42, cw / 24)
    let mergeDistY = max(16, ch / 34)

    func addAnchor(_ list: inout [BarAnchor], x: Int, y: Int) {
        for idx in 0..<list.count {
            let centerY = list[idx].ySum / max(1, list[idx].hits)
            if abs(list[idx].x - x) <= mergeDistX && abs(centerY - y) <= mergeDistY {
                list[idx].hits += 1
                list[idx].ySum += y
                if y < list[idx].minY { list[idx].minY = y }
                if y > list[idx].maxY { list[idx].maxY = y }
                if x < list[idx].x { list[idx].x = x }
                return
            }
        }
        list.append(BarAnchor(x: x, ySum: y, minY: y, maxY: y, hits: 1))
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

            // Check dark HP bar frame within 3..8px above AND 3..8px below so every scanline inside a 4..9px HP bar matches,
            // while rejecting >16px tall spell VFX or arena ground blobs!
            let up3 = ((r - 3) * cw + c) * 4
            let up5 = ((r - 5) * cw + c) * 4
            let up8 = ((r - 8) * cw + c) * 4
            let dn3 = ((r + 3) * cw + c) * 4
            let dn5 = ((r + 5) * cw + c) * 4
            let dn8 = ((r + 8) * cw + c) * 4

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
                    addAnchor(&enemyAnchors, x: enemyStartX, y: r)
                }
            } else {
                enemyRun = 0
            }

            // 2. Friendly Green / Teal HP bar pixel
            if darkFramedFriend && G >= 135 && R <= 125 && (G - R) >= 38 {
                if friendRun == 0 { friendStartX = c }
                friendRun += 1
                if friendRun == minRun {
                    addAnchor(&friendlyAnchors, x: friendStartX, y: r)
                }
            } else {
                friendRun = 0
            }
        }
    }

    func inspectUnit(anchor: BarAnchor) -> CvUnitObservation {
        let midY = anchor.ySum / max(1, anchor.hits)
        // 1. Star badge sits immediately to the left of the HP bar: [x - 26 .. x - 3, midY - 7 .. midY + 7]
        let sx0 = max(0, anchor.x - 26)
        let sx1 = max(sx0 + 1, anchor.x - 3)
        let sy0 = max(0, midY - 7)
        let sy1 = min(ch - 1, midY + 7)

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

        // 2. Equipped Item icons sit right above the HP bar top edge: [anchor.minY - 20 .. anchor.minY - 4]
        let iy0 = max(0, anchor.minY - 20)
        let iy1 = max(iy0 + 1, anchor.minY - 4)
        let slotW = max(12, cw / 80)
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
            if vibrantPx >= max(8, area / 5) {
                items += 1
            }
        }

        return CvUnitObservation(star: star, itemCount: items)
    }

    let validFriendly = friendlyAnchors
        .filter { $0.hits >= 2 && ($0.maxY - $0.minY) <= 14 }
        .prefix(11)
        .map(inspectUnit)

    let validEnemy = enemyAnchors
        .filter { $0.hits >= 2 && ($0.maxY - $0.minY) <= 14 }
        .prefix(11)
        .map(inspectUnit)

    return (enemyStripes, Array(validFriendly), Array(validEnemy))
}

guard CommandLine.arguments.count >= 2 else {
    fputs("Usage: tft-ocr <image-path>\n", stderr)
    exit(1)
}

let imagePath = CommandLine.arguments[1]
guard let nsImage = NSImage(contentsOfFile: imagePath),
      let cgImage = nsImage.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
    fputs("Failed to load image: \(imagePath)\n", stderr)
    exit(2)
}

let arena = analyzeArenaUnits(cgImage: cgImage)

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

let payload = ScanPayload(
    boxes: boxes,
    enemyHpStripes: arena.enemyStripes,
    friendlyUnits: arena.friendly,
    enemyUnits: arena.enemy
)
if let data = try? JSONEncoder().encode(payload), let json = String(data: data, encoding: .utf8) {
    print(json)
} else {
    print("{\"boxes\":[],\"enemyHpStripes\":0,\"friendlyUnits\":[],\"enemyUnits\":[]}")
}
