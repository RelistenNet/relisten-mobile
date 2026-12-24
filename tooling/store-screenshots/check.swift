import AppKit
import Vision

// capture.py retries motion and can page through a shuffled queue.
let screenMoving: Int32 = 2
let queueTracksMissing: Int32 = 3

func fail(_ message: String, _ status: Int32 = 1) -> Never {
  fputs("\(message)\n", stderr)
  exit(status)
}

func readImage(_ path: String) -> CGImage {
  let url = URL(fileURLWithPath: path)
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
    let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
  else { fail("Could not read \(path)") }
  return image
}

// Compare enough detail to catch a moving sheet or scrolling list while allowing
// the playhead, elapsed time and status clock to advance between stills.
func pixels(_ image: CGImage) -> [UInt8] {
  let width = 320
  let height = width * image.height / image.width
  var samples = [UInt8](repeating: 0, count: width * height)
  samples.withUnsafeMutableBytes { data in
    guard
      let context = CGContext(
        data: data.baseAddress, width: width, height: height, bitsPerComponent: 8,
        bytesPerRow: width,
        space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue
      )
    else { fail("Could not compare stills") }
    context.interpolationQuality = .high
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
  }
  return samples
}

let args = Array(CommandLine.arguments.dropFirst())
let image = readImage(args[0])
guard image.width == Int(args[1]), image.height == Int(args[2]) else {
  fail(
    "Expected \(args[1]) × \(args[2]), got \(image.width) × \(image.height). Check device and rotation."
  )
}

if args[3] == "--switch" {
  // The switch has no accessibility label. Check the left side of the
  // control before tapping so an interrupted run doesn't turn offline mode off.
  let bitmap = NSBitmapImageRep(cgImage: image)
  guard let color = bitmap.colorAt(x: Int(args[4])!, y: Int(args[5])!)?.usingColorSpace(.sRGB)
  else {
    fail("Couldn't read the Always Offline Mode switch.")
  }
  if color.blueComponent - color.redComponent > 0.5 && color.greenComponent > 0.5 {
    print("on")
  } else if color.redComponent > 0.7 && color.blueComponent > 0.7 {
    print("off")
  } else {
    fail("Check the position of Always Offline Mode in Settings.")
  }
  exit(0)
}

let previous = readImage(args[3])
if previous.width != image.width || previous.height != image.height {
  fail("Device rotated between stills. Retrying.", screenMoving)
}
let current = pixels(image)
let changes = zip(current, pixels(previous)).filter { abs(Int($0) - Int($1)) > 15 }
if changes.count * 100 > current.count { fail("Screen still moving.", screenMoving) }

let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
try VNImageRequestHandler(cgImage: image, options: [:]).perform([request])
func readText(where visible: (CGRect) -> Bool = { _ in true }) -> String {
  let lines = (request.results ?? []).filter { visible($0.boundingBox) }
  return lines.compactMap { $0.topCandidates(1).first?.string }.joined(separator: " ").lowercased()
}

let text = readText()
// The published mix credits the only account shown in the gallery.
let filtered = text.replacingOccurrences(
  of: #"\bby\s+@alecgorge\b"#, with: "", options: .regularExpression
)
if filtered.contains("@")
  || ["debug menu", "sign in to relisten", "password", "developer menu"].contains(
    where: text.contains)
{
  fail("Check for private or debug information.")
}
let queue = args[4] == "06-queue"
let tablet = image.width > image.height
if tablet {
  // The 1376 pt landscape layout has a 260 pt library and a 360 pt player.
  let library = readText { $0.midX < 260.0 / 1376 }
  guard library.contains("favorite artists"), library.contains("recently played") else {
    fail("Show the full iPad library, including Favorite Artists and Recently Played.")
  }
}

// The center playlist can show the same songs in a different order. Only
// the expanded player tells us which tracks really stayed together on shuffle.
let subject = tablet && queue ? readText { $0.midX > 1016.0 / 1376 } : text
let missing = args.dropFirst(5).filter { !subject.contains($0.lowercased()) }
if !missing.isEmpty {
  let canScroll = queue && subject.contains("queue")
  fail("Couldn't find \(missing.joined(separator: ", ")).", canScroll ? queueTracksMissing : 1)
}
