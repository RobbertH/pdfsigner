import CoreGraphics
import ExpoModulesCore
import UIKit

/// Renders PDF pages with CoreGraphics. Pages are rendered with their /Rotate and
/// CropBox applied, so what JS gets back is exactly what a viewer would display.
public class PdfRendererModule: Module {
  private var documents: [String: CGPDFDocument] = [:]
  private let lock = NSLock()
  private var nextId = 0

  public func definition() -> ModuleDefinition {
    Name("PdfRenderer")

    AsyncFunction("openDocument") { (uri: String) -> [String: Any] in
      guard let url = Self.fileURL(from: uri) else {
        throw PdfOpenException(uri)
      }
      guard let document = CGPDFDocument(url as CFURL) else {
        throw PdfOpenException(uri)
      }
      if document.isEncrypted && !document.isUnlocked {
        throw PdfEncryptedException()
      }

      var pages: [[String: Any]] = []
      for index in 1...max(document.numberOfPages, 1) {
        guard let page = document.page(at: index) else { continue }
        let size = Self.displaySize(of: page)
        pages.append(["width": Double(size.width), "height": Double(size.height)])
      }

      let id = self.store(document)
      return ["id": id, "pageCount": document.numberOfPages, "pages": pages]
    }

    AsyncFunction("renderPage") { (id: String, pageIndex: Int, width: Int, outputPath: String) -> [String: Any] in
      guard let document = self.document(for: id) else {
        throw PdfNotOpenException(id)
      }
      guard width > 0, let page = document.page(at: pageIndex + 1) else {
        throw PdfPageException(pageIndex)
      }

      let pageSize = Self.displaySize(of: page)
      let scale = CGFloat(width) / pageSize.width
      let outputSize = CGSize(width: CGFloat(width), height: max(1, (pageSize.height * scale).rounded()))

      let format = UIGraphicsImageRendererFormat()
      format.scale = 1
      format.opaque = true
      let renderer = UIGraphicsImageRenderer(size: outputSize, format: format)
      let image = renderer.image { context in
        let cg = context.cgContext
        cg.setFillColor(UIColor.white.cgColor)
        cg.fill(CGRect(origin: .zero, size: outputSize))
        cg.saveGState()
        // UIKit has a top-left origin, PDF a bottom-left one.
        cg.translateBy(x: 0, y: outputSize.height)
        cg.scaleBy(x: 1, y: -1)
        // Page points to bitmap pixels. This is done here because the drawing
        // transform below only ever shrinks a page to fit a rectangle, it does
        // not enlarge one: asked to fill the bitmap, it would draw the page at
        // its point size in the middle of it.
        cg.scaleBy(x: scale, y: scale)
        cg.interpolationQuality = .high
        cg.setRenderingIntent(.defaultIntent)
        // Applies the page rotation and moves the crop box to the origin.
        let transform = page.getDrawingTransform(
          .cropBox,
          rect: CGRect(origin: .zero, size: pageSize),
          rotate: 0,
          preserveAspectRatio: true
        )
        cg.concatenate(transform)
        cg.drawPDFPage(page)
        cg.restoreGState()
      }

      guard let data = image.pngData() else {
        throw PdfRenderException(pageIndex)
      }
      let outputURL = URL(fileURLWithPath: outputPath)
      try FileManager.default.createDirectory(
        at: outputURL.deletingLastPathComponent(),
        withIntermediateDirectories: true
      )
      try data.write(to: outputURL, options: .atomic)

      return [
        "uri": outputURL.absoluteString,
        "width": Int(outputSize.width),
        "height": Int(outputSize.height),
      ]
    }

    AsyncFunction("closeDocument") { (id: String) in
      self.lock.lock()
      self.documents.removeValue(forKey: id)
      self.lock.unlock()
    }
  }

  // MARK: - Helpers

  private func store(_ document: CGPDFDocument) -> String {
    lock.lock()
    defer { lock.unlock() }
    nextId += 1
    let id = "doc-\(nextId)"
    documents[id] = document
    return id
  }

  private func document(for id: String) -> CGPDFDocument? {
    lock.lock()
    defer { lock.unlock() }
    return documents[id]
  }

  private static func fileURL(from uri: String) -> URL? {
    if let url = URL(string: uri), url.scheme != nil {
      return url
    }
    return URL(fileURLWithPath: uri)
  }

  /// Size of the page as displayed: crop box with the page rotation applied.
  private static func displaySize(of page: CGPDFPage) -> CGSize {
    let box = page.getBoxRect(.cropBox)
    let rotation = ((page.rotationAngle % 360) + 360) % 360
    if rotation == 90 || rotation == 270 {
      return CGSize(width: box.height, height: box.width)
    }
    return CGSize(width: box.width, height: box.height)
  }
}

internal final class PdfOpenException: GenericException<String> {
  override var reason: String {
    "Could not open PDF at '\(param)'"
  }
}

internal final class PdfEncryptedException: Exception {
  override var reason: String {
    "The PDF is password protected"
  }
}

internal final class PdfNotOpenException: GenericException<String> {
  override var reason: String {
    "No open PDF document with id '\(param)'"
  }
}

internal final class PdfPageException: GenericException<Int> {
  override var reason: String {
    "Page \(param) does not exist"
  }
}

internal final class PdfRenderException: GenericException<Int> {
  override var reason: String {
    "Failed to render page \(param)"
  }
}
