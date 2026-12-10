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

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = true
request.recognitionLanguages = ["vi-VN", "en-US"]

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
        // Convert Vision bottom-left origin to top-left normalized coordinates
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

let encoder = JSONEncoder()
if let data = try? encoder.encode(boxes), let json = String(data: data, encoding: .utf8) {
    print(json)
} else {
    print("[]")
}
