import { requireNativeModule } from 'expo';

export type NativePageInfo = {
  /** Page width in PDF points, after the page's /Rotate has been applied. */
  width: number;
  /** Page height in PDF points, after the page's /Rotate has been applied. */
  height: number;
};

export type NativeOpenResult = {
  id: string;
  pageCount: number;
  pages: NativePageInfo[];
};

export type NativeRenderResult = {
  uri: string;
  width: number;
  height: number;
};

type PdfRendererNativeModule = {
  openDocument(uri: string): Promise<NativeOpenResult>;
  renderPage(id: string, pageIndex: number, width: number, outputPath: string): Promise<NativeRenderResult>;
  closeDocument(id: string): Promise<void>;
};

const native = requireNativeModule<PdfRendererNativeModule>('PdfRenderer');

/** Opens a PDF from a file:// URI and returns the page sizes (in points, rotation applied). */
export function openDocument(uri: string): Promise<NativeOpenResult> {
  return native.openDocument(uri);
}

/**
 * Renders a page to a PNG file at `outputPath` (absolute file path, no scheme).
 * `width` is the wanted bitmap width in pixels; the height follows the page aspect ratio.
 */
export function renderPage(
  id: string,
  pageIndex: number,
  width: number,
  outputPath: string,
): Promise<NativeRenderResult> {
  return native.renderPage(id, pageIndex, width, outputPath);
}

export function closeDocument(id: string): Promise<void> {
  return native.closeDocument(id);
}
