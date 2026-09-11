import {
  PDFDocument,
  PDFName,
  PDFOperator,
  LineCapStyle,
  LineJoinStyle,
  appendBezierCurve,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  setGraphicsState,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingColor,
  stroke,
  rgb,
} from 'pdf-lib';
import type { Annotation, InkAnnotation, Point, SavedSignature, SignatureAnnotation } from '@/types';
import { makeToUserSpace, normalizeRotation, type PageGeometry } from '@/geometry/pageTransform';
import { strokeToSegments } from '@/geometry/strokes';

export type ExportInput = {
  /** The original PDF bytes. */
  pdfBytes: Uint8Array;
  annotations: Annotation[];
  /** Saved signatures referenced by signature annotations, keyed by id. */
  signatures: Record<string, SavedSignature>;
};

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const value = parseInt(full.slice(0, 6), 16);
  if (Number.isNaN(value)) return { r: 0, g: 0, b: 0 };
  return { r: ((value >> 16) & 255) / 255, g: ((value >> 8) & 255) / 255, b: (value & 255) / 255 };
}

let graphicsStateCounter = 0;

/**
 * Emits the operators that stroke a smooth path through `points` (already in
 * user space).
 */
function strokeOperators(points: Point[], toUser: (p: Point) => Point): PDFOperator[] {
  const ops: PDFOperator[] = [];
  const segments = strokeToSegments(points);
  let current: Point | null = null;
  for (const segment of segments) {
    switch (segment.kind) {
      case 'move': {
        current = toUser(segment.to);
        ops.push(moveTo(current.x, current.y));
        break;
      }
      case 'line': {
        current = toUser(segment.to);
        ops.push(lineTo(current.x, current.y));
        break;
      }
      case 'quad': {
        // PDF only has cubic Béziers; lift the quadratic curve exactly.
        const start = current ?? toUser(segment.to);
        const control = toUser(segment.control);
        const end = toUser(segment.to);
        const c1 = { x: start.x + (2 / 3) * (control.x - start.x), y: start.y + (2 / 3) * (control.y - start.y) };
        const c2 = { x: end.x + (2 / 3) * (control.x - end.x), y: end.y + (2 / 3) * (control.y - end.y) };
        ops.push(appendBezierCurve(c1.x, c1.y, c2.x, c2.y, end.x, end.y));
        current = end;
        break;
      }
    }
  }
  return ops;
}

function drawInk(pdfDoc: PDFDocument, pageIndex: number, annotation: InkAnnotation, toUser: (p: Point) => Point) {
  const page = pdfDoc.getPage(pageIndex);
  const { r, g, b } = hexToRgb(annotation.color);
  const ops: PDFOperator[] = [pushGraphicsState()];

  const needsGraphicsState = annotation.opacity < 1 || annotation.tool === 'highlighter';
  if (needsGraphicsState) {
    graphicsStateCounter += 1;
    const key = `GSpdfsigner${graphicsStateCounter}`;
    const extGState = pdfDoc.context.obj({
      Type: 'ExtGState',
      CA: annotation.opacity,
      ca: annotation.opacity,
      // Multiply keeps text readable under highlighter strokes, just like a real marker.
      BM: annotation.tool === 'highlighter' ? 'Multiply' : 'Normal',
    });
    page.node.setExtGState(PDFName.of(key), pdfDoc.context.register(extGState));
    ops.push(setGraphicsState(key));
  }

  ops.push(
    setStrokingColor(rgb(r, g, b)),
    setLineWidth(annotation.width),
    setLineCap(LineCapStyle.Round),
    setLineJoin(LineJoinStyle.Round),
    ...strokeOperators(annotation.points, toUser),
    stroke(),
    popGraphicsState(),
  );
  page.pushOperators(...ops);
}

function drawSignature(
  pdfDoc: PDFDocument,
  pageIndex: number,
  annotation: SignatureAnnotation,
  signature: SavedSignature,
  toUser: (p: Point) => Point,
) {
  const page = pdfDoc.getPage(pageIndex);
  const { rect } = annotation;
  const scale = signature.width > 0 ? rect.width / signature.width : 1;
  const { r, g, b } = hexToRgb(signature.color);
  const toPage = (p: Point): Point => ({ x: rect.x + p.x * scale, y: rect.y + p.y * scale });

  const ops: PDFOperator[] = [
    pushGraphicsState(),
    setStrokingColor(rgb(r, g, b)),
    setLineCap(LineCapStyle.Round),
    setLineJoin(LineJoinStyle.Round),
  ];
  for (const sigStroke of signature.strokes) {
    ops.push(setLineWidth(sigStroke.width * scale));
    ops.push(...strokeOperators(sigStroke.points, (p) => toUser(toPage(p))));
    ops.push(stroke());
  }
  ops.push(popGraphicsState());
  page.pushOperators(...ops);
}

/** Reads the geometry pdf-lib sees for a page. */
export function pageGeometry(pdfDoc: PDFDocument, pageIndex: number): PageGeometry {
  const page = pdfDoc.getPage(pageIndex);
  const crop = page.getCropBox();
  return {
    rotation: normalizeRotation(page.getRotation().angle),
    cropBox: { x: crop.x, y: crop.y, width: crop.width, height: crop.height },
  };
}

/**
 * Burns all annotations into a copy of the PDF and returns the new bytes.
 * Ink and signatures are written as vector graphics, so they stay crisp at
 * any zoom level and the file stays small.
 */
export async function exportAnnotatedPdf(input: ExportInput): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(input.pdfBytes, { ignoreEncryption: false, updateMetadata: false });
  const pageCount = pdfDoc.getPageCount();
  const transforms = new Map<number, (p: Point) => Point>();

  const transformFor = (pageIndex: number) => {
    let t = transforms.get(pageIndex);
    if (!t) {
      t = makeToUserSpace(pageGeometry(pdfDoc, pageIndex));
      transforms.set(pageIndex, t);
    }
    return t;
  };

  for (const annotation of input.annotations) {
    if (annotation.page < 0 || annotation.page >= pageCount) continue;
    const toUser = transformFor(annotation.page);
    if (annotation.type === 'ink') {
      if (annotation.points.length === 0) continue;
      drawInk(pdfDoc, annotation.page, annotation, toUser);
    } else if (annotation.type === 'signature') {
      const signature = input.signatures[annotation.signatureId];
      if (!signature) continue;
      drawSignature(pdfDoc, annotation.page, annotation, signature, toUser);
    }
  }

  return pdfDoc.save({ useObjectStreams: false });
}
