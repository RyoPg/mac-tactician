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
    var y: Int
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
    guard ch > 30, cw > 60 else { return (0, [], []) }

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
            if abs(list[idx].x - x) <= mergeDistX && abs(list[idx].y - y) <= mergeDistY {
                list[idx].hits += 1
                if x < list[idx].x { list[idx].x = x }
                return
            }
        }
        list.append(BarAnchor(x: x, y: y, hits: 1))
    }

    for r in 22..<(ch - 6) {
        var enemyRun = 0
        var enemyStartX = 0
        var friendRun = 0
        var friendStartX = 0

        for c in 28..<(cw - 10) {
            let i = (r * cw + c) * 4
            let R = Int(raw[i])
            let G = Int(raw[i + 1])
            let B = Int(raw[i + 2])
            let up = ((r - 3) * cw + c) * 4
            let dn = ((r + 4) * cw + c) * 4
            let darkFramed = Int(raw[up + 1]) < 52 && Int(raw[dn + 1]) < 55

            // 1. Enemy Crimson / Red HP bar pixel
            if darkFramed && R >= 100 && G >= 15 && G <= 90 && B <= 82 && (R - G) >= 48 && (R - B) >= 52 {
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
            if darkFramed && G >= 135 && R <= 125 && (G - R) >= 38 {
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
        // 1. Star badge sits immediately to the left of the HP bar: [x - 26 .. x - 3, y - 6 .. y + 8]
        let sx0 = max(0, anchor.x - 26)
        let sx1 = max(sx0 + 1, anchor.x - 3)
        let sy0 = max(0, anchor.y - 6)
        let sy1 = min(ch - 1, anchor.y + 8)

        var goldThreeStarPx = 0
        var silverTwoStarPx = 0
        for ry in sy0...sy1 {
            for cx in sx0..<sx1 {
                let p = (ry * cw + cx) * 4
                let R = Int(raw[p]), G = Int(raw[p + 1]), B = Int(raw[p + 2])
                if R >= 200 && G >= 160 && B <= 125 && (R - B) >= 80 {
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

        // 2. Equipped Item icons sit in up to 3 slots (each ~16px wide) right above the HP bar: [y - 20 .. y - 5]
        let iy0 = max(0, anchor.y - 20)
        let iy1 = max(iy0 + 1, anchor.y - 5)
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
                    // Item icons are bright & colorful compared to desaturated arena ground
                    if maxC >= 155 && (maxC - minC) >= 52 {
                        vibrantPx += 1
                    }
                }
            }
            let area = max(1, (iy1 - iy0) * (ix1 - ix0))
            if vibrantPx >= max(10, area / 4) {
                items += 1
            }
        }

        return CvUnitObservation(star: star, itemCount: items)
    }

    let validFriendly = friendlyAnchors
        .filter { $0.hits >= 2 }
        .prefix(11)
        .map(inspectUnit)

    let validEnemy = enemyAnchors
        .filter { $0.hits >= 2 }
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
