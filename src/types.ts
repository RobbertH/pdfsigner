/**
 * Shared data model.
 *
 * All annotation coordinates are stored in "page points": PDF points (1/72 inch)
 * measured on the page *as displayed* (rotation applied), with the origin in the
 * top-left corner and y growing downwards. That makes them independent of the
 * zoom level and of the pixel density of the rendered page bitmap.
 */

export type Point = { x: number; y: number };

export type Rect = { x: number; y: number; width: number; height: number };

export type PageInfo = {
  /** Displayed page width in points. */
  width: number;
  /** Displayed page height in points. */
  height: number;
};

export type InkTool = 'pen' | 'highlighter';

export type InkAnnotation = {
  id: string;
  type: 'ink';
  page: number;
  tool: InkTool;
  /** Hex colour, e.g. "#ff0000". */
  color: string;
  /** 0..1 */
  opacity: number;
  /** Stroke width in page points. */
  width: number;
  points: Point[];
};

export type SignatureAnnotation = {
  id: string;
  type: 'signature';
  page: number;
  signatureId: string;
  /** Placement rectangle in page points. Aspect ratio always matches the signature. */
  rect: Rect;
};

export type Annotation = InkAnnotation | SignatureAnnotation;

/** What a finger does on the document: move it around, draw, or erase. */
export type Tool = 'hand' | 'pen' | 'highlighter' | 'eraser';

/** Colour, width (page points) and opacity of the stroke being drawn. */
export type InkStyle = { color: string; width: number; opacity: number };

export type SignatureStroke = {
  points: Point[];
  width: number;
};

/**
 * A reusable, saved signature. Strokes are stored in a local coordinate space of
 * `width` x `height` units; when placed the whole thing is scaled uniformly.
 */
export type SavedSignature = {
  id: string;
  name: string;
  createdAt: number;
  color: string;
  width: number;
  height: number;
  strokes: SignatureStroke[];
};

export type DocumentMeta = {
  id: string;
  name: string;
  /** File name inside the app's documents/pdfs directory. */
  fileName: string;
  pageCount: number;
  sizeBytes: number;
  addedAt: number;
  lastOpenedAt: number;
};
