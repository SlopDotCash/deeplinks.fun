import CoreGraphics
import Foundation
import ImageIO
import Vision

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(1)
}

func containsCompletePNG(_ data: Data) -> Bool {
    let crcTable: [UInt32] = (0..<256).map { index in
        (0..<8).reduce(UInt32(index)) { crc, _ in
            let remainder: UInt32 = crc & 1 == 0 ? 0 : 0xedb88320
            return (crc >> 1) ^ remainder
        }
    }
    return data.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) in
        let signature: [UInt8] = [137, 80, 78, 71, 13, 10, 26, 10]
        guard bytes.starts(with: signature) else { return false }

        func readWord(_ start: Int) -> UInt32 {
            bytes[start..<start + 4].reduce(0) { (value, byte) in (value << 8) | UInt32(byte) }
        }

        var offset = signature.count
        var hasImageData = false
        while bytes.count - offset >= 12 {
            let length = Int(readWord(offset))
            guard length <= bytes.count - offset - 12 else { return false }
            let kind = readWord(offset + 4)
            let crcOffset = offset + 8 + length
            let crc = bytes[offset + 4..<crcOffset].reduce(UInt32.max) { (value, byte) in
                crcTable[Int((value ^ UInt32(byte)) & 255)] ^ (value >> 8)
            }
            guard ~crc == readWord(crcOffset) else { return false }
            offset = crcOffset + 4

            if kind == 0x49444154 { // IDAT
                hasImageData = true
            }
            if kind == 0x49454e44 { // IEND
                return length == 0 && hasImageData && offset == bytes.count
            }
        }
        return false
    }
}

let url = URL(fileURLWithPath: CommandLine.arguments[1])
// ImageIO can report a complete image for a partially written PNG and pad its
// missing pixels. Require complete chunks before using it to decode the frame.
guard let data = try? Data(contentsOf: url), containsCompletePNG(data),
      let source = CGImageSourceCreateWithData(data as CFData, nil),
      CGImageSourceGetType(source) as String? == "public.png",
      CGImageSourceGetStatus(source) == .statusComplete,
      let image = CGImageSourceCreateImageAtIndex(
        source, 0, [kCGImageSourceShouldCacheImmediately: true] as CFDictionary
      ),
      CGImageSourceGetStatusAtIndex(source, 0) == .statusComplete else {
    fail("Incomplete PNG capture")
}
guard image.width == 1206, image.height == 2622 else {
    fail("Unexpected iPhone 17 display dimensions")
}
guard let pixels = CGContext(
    data: nil, width: image.width, height: image.height, bitsPerComponent: 8,
    bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
) else {
    fail("Could not allocate the decoded image")
}
pixels.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
guard let decoded = pixels.makeImage() else {
    fail("Could not decode the complete image")
}

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
try VNImageRequestHandler(cgImage: decoded).perform([request])
for result in request.results ?? [] {
    if let text = result.topCandidates(1).first?.string {
        print(text)
    }
}
