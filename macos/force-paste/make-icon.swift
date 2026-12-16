// Draws Force Paste's icon, a ⌘V keycap, as a 1024-pixel PNG.
// Usage: swift make-icon.swift <out.png>

import AppKit

let size = 1024
guard CommandLine.arguments.count == 2,
      let bitmap = NSBitmapImageRep(
          bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8,
          samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
          bytesPerRow: 0, bitsPerPixel: 0)
else { fatalError("usage: swift make-icon.swift <out.png>") }

NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)

// The rounded square of the macOS icon grid: 824 of 1024 pixels.
let tile = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 185, yRadius: 185)
NSGraphicsContext.saveGraphicsState()
let shadow = NSShadow()
shadow.shadowColor = NSColor(white: 0, alpha: 0.3)
shadow.shadowOffset = NSSize(width: 0, height: -12)
shadow.shadowBlurRadius = 24
shadow.set()
NSColor.black.setFill()
tile.fill()
NSGraphicsContext.restoreGraphicsState()
NSGradient(
    starting: NSColor(srgbRed: 0.36, green: 0.60, blue: 1.00, alpha: 1),
    ending: NSColor(srgbRed: 0.12, green: 0.33, blue: 0.86, alpha: 1)
)!.draw(in: tile, angle: -90)

// A keycap: a darker base under a white top.
let cap = NSRect(x: 252, y: 330, width: 520, height: 420)
NSColor(srgbRed: 0.78, green: 0.84, blue: 0.95, alpha: 1).setFill()
NSBezierPath(roundedRect: cap.offsetBy(dx: 0, dy: -44), xRadius: 96, yRadius: 96).fill()
NSColor.white.setFill()
NSBezierPath(roundedRect: cap, xRadius: 96, yRadius: 96).fill()

let label = "⌘V" as NSString
let attributes: [NSAttributedString.Key: Any] = [
    .font: NSFont.systemFont(ofSize: 220, weight: .bold),
    .foregroundColor: NSColor(srgbRed: 0.12, green: 0.33, blue: 0.86, alpha: 1),
]
let labelSize = label.size(withAttributes: attributes)
label.draw(at: NSPoint(x: cap.midX - labelSize.width / 2, y: cap.midY - labelSize.height / 2), withAttributes: attributes)

NSGraphicsContext.restoreGraphicsState()
try! bitmap.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
