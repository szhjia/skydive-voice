// Render the same vector for Finder, the Dock and a transparent menu-bar template.
import AppKit

let folder = URL(fileURLWithPath: "src/desktop/icons", isDirectory: true)
let set = folder.appendingPathComponent("icon.iconset")
try FileManager.default.createDirectory(at: set, withIntermediateDirectories: true)
let logo = NSImage(contentsOfFile: "src/frontend/sv.svg")!
logo.isTemplate = false

func render(_ size: Int, template: Bool = false) -> NSBitmapImageRep {
    let image = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size,
                                 bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true,
                                 isPlanar: false, colorSpaceName: .deviceRGB,
                                 bytesPerRow: size * 4, bitsPerPixel: 32)!
    NSGraphicsContext.saveGraphicsState()
    defer { NSGraphicsContext.restoreGraphicsState() }
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: image)!
    let context = NSGraphicsContext.current!.cgContext
    let side = CGFloat(size)
    context.clear(CGRect(x: 0, y: 0, width: side, height: side))
    context.scaleBy(x: side / 1024, y: side / 1024)
    if !template {
        let base = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824),
                                xRadius: 186, yRadius: 186)
        NSGradient(starting: NSColor(white: 0.23, alpha: 1), ending: NSColor(white: 0.035, alpha: 1))!
            .draw(in: base, angle: -90)
        NSColor(white: 1, alpha: 0.18).setStroke()
        base.lineWidth = 4
        base.stroke()
    }
    let width: CGFloat = template ? 1024 : 638
    let rect = NSRect(x: 512 - width / 2, y: 512 - width * 0.38, width: width, height: width * 0.76)
    context.beginTransparencyLayer(auxiliaryInfo: nil)
    logo.draw(in: rect)
    if !template {
        context.setBlendMode(.sourceIn)
        context.setFillColor(NSColor.white.cgColor)
        context.fill(rect)
    }
    context.endTransparencyLayer()
    return image
}

for points in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let suffix = scale == 2 ? "@2x" : ""
        let data = render(points * scale).representation(using: .png, properties: [:])!
        try data.write(to: set.appendingPathComponent("icon_\(points)x\(points)\(suffix).png"))
        if points == 128 && scale == 1 { try data.write(to: folder.appendingPathComponent("icon.png")) }
    }
}
let tray = render(36, template: true)
try Data(bytes: tray.bitmapData!, count: tray.bytesPerRow * 36)
    .write(to: folder.appendingPathComponent("tray.rgba"))
