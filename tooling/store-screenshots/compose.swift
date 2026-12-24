import AppKit
import CoreText
import ImageIO
import UniformTypeIdentifiers

// One request holds a whole device family. The longest line determines the
// type size across the sequence, so a swipe never changes the size of the type.
struct Job: Decodable {
  let platform: String
  let canvas: [Int]
  let screen: [Int]
  let frame: String?
  let font: String
  let shots: [Slide]
  let preview: String?
}

struct Slide: Decodable {
  let id: String
  let lines: [String]
  let native: [Int]
  let input: String
  let output: String
  let width: CGFloat
  let bottom: CGFloat
}

struct Failure: Error, CustomStringConvertible {
  let description: String
  init(_ message: String) { description = message }
}

func load(_ path: String) throws -> CGImage {
  let url = URL(fileURLWithPath: path)
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
    let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
  else {
    throw Failure("Could not open \(path)")
  }
  return image
}

func canvas(_ size: CGSize) throws -> CGContext {
  guard
    let context = CGContext(
      data: nil, width: Int(size.width), height: Int(size.height), bitsPerComponent: 8,
      bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
      bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
    )
  else { throw Failure("Could not create canvas") }
  context.interpolationQuality = .high
  return context
}

func save(_ image: CGImage, to path: String, format: UTType, options: [CFString: Any] = [:]) throws
{
  let url = URL(fileURLWithPath: path)
  guard
    let writer = CGImageDestinationCreateWithURL(
      url as CFURL, format.identifier as CFString, 1, nil)
  else { throw Failure("Could not create \(path)") }
  CGImageDestinationAddImage(writer, image, options as CFDictionary)
  guard CGImageDestinationFinalize(writer) else { throw Failure("Could not save \(path)") }
}

struct Headline {
  struct Line {
    let text: CTLine
    let ink: CGRect
  }
  let lines: [Line]
  let gap: CGFloat

  init(_ copy: [String], _ font: NSFont) {
    gap = font.pointSize * 0.145
    lines = copy.map { text in
      // Stay Retro's lowercase glyphs are caps without the long swashes
      // that would open a gap under some first lines.
      let value = NSAttributedString(
        string: text.lowercased(),
        attributes: [
          .font: font, .foregroundColor: NSColor.white,
        ])
      let line = CTLineCreateWithAttributedString(value)
      return Line(text: line, ink: CTLineGetBoundsWithOptions(line, .useGlyphPathBounds))
    }
  }

  var width: CGFloat { lines.map { $0.ink.width }.max() ?? 0 }
  var height: CGFloat {
    lines.reduce(0) { $0 + $1.ink.height } + gap * CGFloat(max(0, lines.count - 1))
  }

  func draw(in rect: CGRect, on context: CGContext) {
    context.saveGState()
    defer { context.restoreGState() }
    context.setShadow(
      offset: CGSize(width: 0, height: -4), blur: 12,
      color: CGColor(gray: 0, alpha: 0.24))
    // Stay Retro has decorative descenders and uneven side bearings.
    // Center the visible outlines instead of the font's line box.
    var top = rect.midY + height / 2
    for line in lines {
      context.textPosition = CGPoint(x: rect.midX - line.ink.midX, y: top - line.ink.maxY)
      CTLineDraw(line.text, context)
      top -= line.ink.height + gap
    }
  }
}

func fitHeadlines(_ job: Job, width: CGFloat) throws -> NSFont {
  CTFontManagerRegisterFontsForURL(URL(fileURLWithPath: job.font) as CFURL, .process, nil)
  let target = width * (job.platform == "ipados" ? 0.069 : 0.135)
  guard let sample = NSFont(name: "StayRetro-Regular", size: target)
  else { throw Failure("Stay Retro did not load from \(job.font)") }
  var factor: CGFloat = 1
  for slide in job.shots {
    let heading = Headline(slide.lines, sample)
    guard heading.width > 0 else { throw Failure("Missing headline for \(slide.input)") }
    factor = min(factor, width * 0.88 / heading.width)
  }
  guard factor >= 0.8 else {
    throw Failure("Shorten the longest headline to keep the set readable.")
  }
  return NSFont(descriptor: sample.fontDescriptor, size: floor(target * factor))!
}

struct Device {
  let frame: CGImage?
  let landscape: Bool
  let opening: CGRect
  let frameSize: CGSize
  let corner: CGFloat
  let topInset: CGFloat

  init(_ job: Job) throws {
    frame = try job.frame.map(load)
    landscape = job.platform == "ipados"
    let rect = job.screen
    opening = CGRect(x: rect[0], y: rect[1], width: rect[2], height: rect[3])
    if let frame {
      frameSize = CGSize(
        width: landscape ? frame.height : frame.width,
        height: landscape ? frame.width : frame.height)
      // Transparent margins of the Apple marketing bezels, in source pixels.
      topInset = landscape ? 29 : 21
      // Keep all four corners of the still under the opaque rim. The
      // frame's alpha defines the visible curve on both sides of the rim.
      corner = landscape ? 52 : 154
    } else {
      frameSize = CGSize(
        width: opening.width + opening.minX * 2,
        height: opening.height + opening.minY * 2)
      topInset = 4
      corner = 66
    }
  }

  func draw(_ screenshot: CGImage, slide: Slide, bounds: CGRect, on context: CGContext) throws
    -> CGRect
  {
    guard slide.native == [screenshot.width, screenshot.height] else {
      throw Failure("Unexpected native dimensions in \(slide.input)")
    }
    let scale = slide.width * bounds.width / 100 / opening.width
    let x = (bounds.width - frameSize.width * scale) / 2
    let y = slide.bottom * bounds.height / 100
    let top = y + (frameSize.height - topInset) * scale
    guard x >= 0, y >= 0, top < bounds.height else {
      throw Failure("Device outside artwork in \(slide.input)")
    }
    context.saveGState()
    defer { context.restoreGState() }
    context.translateBy(x: x, y: y)
    context.scaleBy(x: scale, y: scale)
    let bezel = CGRect(origin: .zero, size: frameSize)
    let radius = frame == nil ? corner + opening.minX : corner
    let shell = CGPath(
      roundedRect: frame == nil
        ? bezel.insetBy(dx: topInset, dy: topInset) : opening.insetBy(dx: -2, dy: -2),
      cornerWidth: radius, cornerHeight: radius, transform: nil)
    // Cast one shadow from the finished silhouette. A rounded rectangle
    // behind the Apple frame would stick out at its continuous corners.
    context.setShadow(
      offset: CGSize(width: 0, height: -12), blur: 35,
      color: CGColor(gray: 0, alpha: 0.25))
    context.beginTransparencyLayer(auxiliaryInfo: nil)
    defer { context.endTransparencyLayer() }
    context.addPath(shell)
    context.setFillColor(CGColor(gray: 0.08, alpha: 1))
    context.fillPath()

    context.saveGState()
    context.addPath(
      CGPath(roundedRect: opening, cornerWidth: corner, cornerHeight: corner, transform: nil))
    context.clip()
    // Fit the Pro Max still to the same opening without stretching it.
    let fit = max(
      opening.width / CGFloat(screenshot.width), opening.height / CGFloat(screenshot.height))
    let screen = CGSize(
      width: CGFloat(screenshot.width) * fit, height: CGFloat(screenshot.height) * fit)
    context.draw(
      screenshot,
      in: CGRect(
        x: opening.midX - screen.width / 2,
        y: opening.midY - screen.height / 2,
        width: screen.width, height: screen.height))
    context.restoreGState()
    if let frame {
      if landscape {
        context.translateBy(x: bezel.width, y: 0)
        context.rotate(by: .pi / 2)
      }
      context.draw(frame, in: CGRect(x: 0, y: 0, width: frame.width, height: frame.height))
    } else {
      context.setLineWidth(4)
      context.setStrokeColor(CGColor(gray: 0.28, alpha: 1))
      context.addPath(shell)
      context.strokePath()
      context.setFillColor(CGColor(gray: 0, alpha: 1))
      context.fillEllipse(
        in: CGRect(x: opening.midX - 20, y: opening.maxY - 53, width: 40, height: 40))
    }
    return CGRect(x: 0, y: top, width: bounds.width, height: bounds.height - top)
  }
}

func render(_ job: Job) throws {
  let size = CGSize(width: job.canvas[0], height: job.canvas[1])
  let bounds = CGRect(origin: .zero, size: size)
  let device = try Device(job)
  let font = try fitHeadlines(job, width: size.width)
  let colors = [
    CGColor(red: 0.0, green: 0.40, blue: 0.54, alpha: 1),
    CGColor(red: 0.0, green: 0.67, blue: 0.85, alpha: 1),
  ]
  let gradient = CGGradient(
    colorsSpace: CGColorSpace(name: CGColorSpace.sRGB),
    colors: colors as CFArray, locations: nil)!
  print("\(job.platform) · \(font.fontName) · \(Int(font.pointSize)) px")
  for slide in job.shots where job.preview == nil || job.preview == slide.id {
    try autoreleasepool {
      let context = try canvas(size)
      context.drawLinearGradient(
        gradient, start: CGPoint(x: 0, y: bounds.height), end: .zero, options: [])
      let image = try load(slide.input)
      let header = try device.draw(image, slide: slide, bounds: bounds, on: context)
      let title = Headline(slide.lines, font)
      guard title.height < header.height * 0.8 else {
        throw Failure("Reduce the device width or lower it for \(slide.input)")
      }
      title.draw(in: header, on: context)
      guard let artwork = context.makeImage() else {
        throw Failure("Could not finish \(slide.output)")
      }
      if job.preview == nil {
        try save(artwork, to: slide.output, format: .png)
      }

      let width: CGFloat = device.landscape ? 1120 : 600
      let previewSize = CGSize(width: width, height: round(width * size.height / size.width))
      let preview = try canvas(previewSize)
      preview.draw(artwork, in: CGRect(origin: .zero, size: previewSize))
      let jpg = (slide.output as NSString).deletingPathExtension + ".jpg"
      try save(
        preview.makeImage()!, to: jpg, format: .jpeg,
        options: [kCGImageDestinationLossyCompressionQuality: 0.93])
    }
  }
}

do {
  let data = FileHandle.standardInput.readDataToEndOfFile()
  for job in try JSONDecoder().decode([Job].self, from: data) {
    try render(job)
  }
} catch {
  fputs("Could not render artwork. \(error)\n", stderr)
  exit(1)
}
