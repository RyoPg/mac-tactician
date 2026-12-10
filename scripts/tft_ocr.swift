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

struct ScanPayload: Codable {
    let boxes: [OcrBox]
    let enemyHpStripes: Int
}

/**
 * Counts horizontal enemy health-bar stripes on the TFT arena (x in 0.20..0.80, y in 0.07..0.71).
 * During PvP Planning / Lobby / Augment Select / Post-Game: 0 stripes.
 * During PvP Combat facing an enemy team: 10..40+ stripes (supports both default red & crimson HP bars).
 */
func countEnemyHealthBarStripes(cgImage: CGImage) -> Int {
    let w = cgImage.width
    let h = cgImage.height
    guard w >= 400, h >= 300 else { return 0 }

    let rect = CGRect(
        x: Int(Double(w) * 0.20),
        y: Int(Double(h) * 0.07),
        width: Int(Double(w) * 0.60),
        height: Int(Double(h) * 0.64)
    )
    guard let crop = cgImage.cropping(to: rect) else { return 0 }

    let cw = crop.width
    let ch = crop.height
    guard ch > 10, cw > 30 else { return 0 }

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
    ) else { return 0 }

    ctx.draw(crop, in: CGRect(x: 0, y: 0, width: cw, height: ch))

    let minRun = max(12, cw / 95)
    var bars = 0
    for r in 4..<(ch - 5) {
        var run = 0
        for c in 0..<cw {
            let i = (r * cw + c) * 4
            let R = Int(raw[i])
            let G = Int(raw[i + 1])
            let B = Int(raw[i + 2])
            if R >= 100 && G >= 15 && G <= 90 && B <= 82 && (R - G) >= 48 && (R - B) >= 52 {
                let up = ((r - 3) * cw + c) * 4
                let dn = ((r + 4) * cw + c) * 4
                if Int(raw[up + 1]) < 46 && Int(raw[dn + 1]) < 48 {
                    run += 1
                    if run == minRun {
                        bars += 1
                    }
                } else {
                    run = 0
                }
            } else {
                run = 0
            }
        }
    }
    return bars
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

let enemyHpStripes = countEnemyHealthBarStripes(cgImage: cgImage)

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

let payload = ScanPayload(boxes: boxes, enemyHpStripes: enemyHpStripes)
if let data = try? JSONEncoder().encode(payload), let json = String(data: data, encoding: .utf8) {
    print(json)
} else {
    print("{\"boxes\":[],\"enemyHpStripes\":0}")
}
