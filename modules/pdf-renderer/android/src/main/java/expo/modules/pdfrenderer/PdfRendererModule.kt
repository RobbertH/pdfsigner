package expo.modules.pdfrenderer

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream

/**
 * Renders PDF pages with the platform PdfRenderer (pdfium). Page sizes and bitmaps
 * have the page rotation applied, matching what any viewer would display.
 */
class PdfRendererModule : Module() {
  private class OpenDocument(val descriptor: ParcelFileDescriptor, val renderer: PdfRenderer)

  private val documents = HashMap<String, OpenDocument>()
  private val lock = Any()
  private var nextId = 0

  override fun definition() = ModuleDefinition {
    Name("PdfRenderer")

    AsyncFunction("openDocument") { uri: String ->
      val file = fileFromUri(uri)
      if (!file.exists()) {
        throw PdfOpenException(uri)
      }
      val descriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
      val renderer = try {
        PdfRenderer(descriptor)
      } catch (e: SecurityException) {
        descriptor.close()
        throw PdfEncryptedException()
      } catch (e: Exception) {
        descriptor.close()
        throw PdfOpenException(uri)
      }

      val pages = ArrayList<Map<String, Any>>()
      for (index in 0 until renderer.pageCount) {
        renderer.openPage(index).use { page ->
          pages.add(mapOf("width" to page.width.toDouble(), "height" to page.height.toDouble()))
        }
      }

      val id = synchronized(lock) {
        nextId += 1
        "doc-$nextId".also { documents[it] = OpenDocument(descriptor, renderer) }
      }
      mapOf("id" to id, "pageCount" to renderer.pageCount, "pages" to pages)
    }

    AsyncFunction("renderPage") { id: String, pageIndex: Int, width: Int, outputPath: String ->
      val document = synchronized(lock) { documents[id] } ?: throw PdfNotOpenException(id)
      if (width <= 0 || pageIndex < 0 || pageIndex >= document.renderer.pageCount) {
        throw PdfPageException(pageIndex)
      }

      val outputFile = File(outputPath)
      outputFile.parentFile?.mkdirs()

      // PdfRenderer is not thread safe and allows one open page at a time.
      val (bitmapWidth, bitmapHeight) = synchronized(document) {
        document.renderer.openPage(pageIndex).use { page ->
          val scale = width.toFloat() / page.width.toFloat()
          val height = Math.max(1, Math.round(page.height * scale))
          val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
          bitmap.eraseColor(Color.WHITE)
          page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
          FileOutputStream(outputFile).use { stream ->
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, stream)
          }
          bitmap.recycle()
          Pair(width, height)
        }
      }

      mapOf(
        "uri" to Uri.fromFile(outputFile).toString(),
        "width" to bitmapWidth,
        "height" to bitmapHeight
      )
    }

    AsyncFunction("closeDocument") { id: String ->
      val document = synchronized(lock) { documents.remove(id) }
      document?.let {
        synchronized(it) {
          it.renderer.close()
          it.descriptor.close()
        }
      }
    }

    OnDestroy {
      synchronized(lock) {
        documents.values.forEach {
          try {
            it.renderer.close()
            it.descriptor.close()
          } catch (_: Exception) {
          }
        }
        documents.clear()
      }
    }
  }

  private fun fileFromUri(uri: String): File {
    val parsed = Uri.parse(uri)
    return if (parsed.scheme == "file" && parsed.path != null) {
      File(parsed.path!!)
    } else if (parsed.scheme == null) {
      File(uri)
    } else {
      throw PdfOpenException(uri)
    }
  }
}

class PdfOpenException(uri: String) : CodedException("Could not open PDF at '$uri'")
class PdfEncryptedException : CodedException("The PDF is password protected")
class PdfNotOpenException(id: String) : CodedException("No open PDF document with id '$id'")
class PdfPageException(index: Int) : CodedException("Page $index does not exist")
