import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import type { DocumentMeta, InkTool, Point, Rect, SavedSignature } from '@/types';
import { PdfRenderSession } from '@/pdf/renderer';
import { buildExport, saveExportToFolder, saveExportToLibrary, shareExport } from '@/pdf/exportDocument';
import { documentFile, getDocument, updateDocument } from '@/storage/documents';
import { distanceToPolyline, rectContains } from '@/geometry/strokes';
import { useAnnotationHistory } from '@/hooks/useAnnotationHistory';
import { useSignatures } from '@/hooks/useSignatures';
import { PdfViewer, type PdfViewerHandle } from '@/components/PdfViewer';
import type { InkStyle, Tool } from '@/components/PdfPageView';
import { BottomToolbar, TopToolbar } from '@/components/ViewerToolbars';
import { SignaturePickerSheet } from '@/components/SignaturePickerSheet';
import { HIGHLIGHTER_OPACITY, colors, highlighterColors, highlighterWidths, penColors, penWidths } from '@/theme';

/** Eraser hit radius in page points. */
const ERASER_RADIUS = 8;

export default function ViewerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [meta, setMeta] = useState<DocumentMeta | undefined>(() => (id ? getDocument(id) : undefined));
  const [session, setSession] = useState<PdfRenderSession | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!id || !meta) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>Document not found.</Text>
      </View>
    );
  }

  return (
    <ViewerBody
      meta={meta}
      setMeta={setMeta}
      session={session}
      setSession={setSession}
      error={error}
      setError={setError}
      onBack={() => router.back()}
    />
  );
}

type BodyProps = {
  meta: DocumentMeta;
  setMeta: (meta: DocumentMeta) => void;
  session: PdfRenderSession | null;
  setSession: (session: PdfRenderSession | null) => void;
  error: string | null;
  setError: (error: string | null) => void;
  onBack: () => void;
};

function ViewerBody({ meta, setMeta, session, setSession, error, setError, onBack }: BodyProps) {
  const router = useRouter();
  const { signatures, byId } = useSignatures();
  const history = useAnnotationHistory(meta.id);
  const viewerRef = useRef<PdfViewerHandle>(null);

  const [tool, setTool] = useState<Tool>('hand');
  const [penColor, setPenColor] = useState(penColors[0]);
  const [penWidth, setPenWidth] = useState(penWidths[1]);
  const [highlighterColor, setHighlighterColor] = useState(highlighterColors[0]);
  const [highlighterWidth, setHighlighterWidth] = useState(highlighterWidths[1]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(0);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  // Open the document with the native renderer; close it when leaving.
  useEffect(() => {
    let active = true;
    let opened: PdfRenderSession | null = null;
    PdfRenderSession.open(meta.id, documentFile(meta).uri)
      .then((s) => {
        if (!active) {
          void s.close();
          return;
        }
        opened = s;
        setSession(s);
        const updated = updateDocument(meta.id, { pageCount: s.pageCount, lastOpenedAt: Date.now() });
        if (updated) setMeta(updated);
      })
      .catch((e: unknown) => {
        if (active) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      active = false;
      if (opened) void opened.close();
      setSession(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta.id]);

  const inkStyle = useMemo<InkStyle>(
    () =>
      tool === 'highlighter'
        ? { color: highlighterColor, width: highlighterWidth, opacity: HIGHLIGHTER_OPACITY }
        : { color: penColor, width: penWidth, opacity: 1 },
    [tool, penColor, penWidth, highlighterColor, highlighterWidth],
  );

  const onStroke = useCallback(
    (pageIndex: number, inkTool: InkTool, style: InkStyle, points: Point[]) => {
      history.add({
        id: Crypto.randomUUID(),
        type: 'ink',
        page: pageIndex,
        tool: inkTool,
        color: style.color,
        opacity: style.opacity,
        width: style.width,
        points,
      });
    },
    [history],
  );

  const annotationsRef = useRef(history.annotations);
  annotationsRef.current = history.annotations;

  const onErase = useCallback(
    (pageIndex: number, point: Point) => {
      const hit = annotationsRef.current.find((a) => {
        if (a.page !== pageIndex) return false;
        if (a.type === 'ink') return distanceToPolyline(point, a.points) <= Math.max(a.width / 2, ERASER_RADIUS);
        return rectContains(a.rect, point);
      });
      if (hit) {
        history.remove(hit.id);
        void Haptics.selectionAsync();
      }
    },
    [history],
  );

  const onSignatureChange = useCallback(
    (annotationId: string, rect: Rect, commit: boolean) => history.update(annotationId, { rect }, commit),
    [history],
  );

  const onSignatureDelete = useCallback(
    (annotationId: string) => {
      history.remove(annotationId);
      setSelectedId(null);
    },
    [history],
  );

  const changeTool = useCallback((next: Tool) => {
    setTool(next);
    setSelectedId(null);
  }, []);

  const placeSignature = useCallback(
    (signature: SavedSignature) => {
      if (!session) return;
      const pageIndex = viewerRef.current?.currentPage() ?? currentPage;
      const page = session.pages[pageIndex];
      const width = Math.min(page.width * 0.4, 220);
      const height = width * (signature.height / Math.max(signature.width, 1));
      const annotationId = Crypto.randomUUID();
      history.add({
        id: annotationId,
        type: 'signature',
        page: pageIndex,
        signatureId: signature.id,
        rect: { x: (page.width - width) / 2, y: (page.height - height) / 2, width, height },
      });
      setPickerVisible(false);
      setTool('hand');
      setSelectedId(annotationId);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    },
    [session, currentPage, history],
  );

  const runExport = useCallback(
    async (action: 'share' | 'folder' | 'library') => {
      setBusy(true);
      try {
        const exported = await buildExport(meta, history.annotations, byId);
        if (action === 'share') {
          await shareExport(exported);
        } else if (action === 'folder') {
          const saved = await saveExportToFolder(exported);
          if (saved) Alert.alert('Saved', `${exported.name} was saved to the selected folder.`);
        } else {
          await saveExportToLibrary(exported);
          Alert.alert('Saved', `${exported.name} was added to your library.`);
        }
      } catch (e) {
        Alert.alert('Export failed', e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [meta, history.annotations, byId],
  );

  const onExport = useCallback(() => {
    setSelectedId(null);
    const buttons = [
      { text: 'Share…', onPress: () => void runExport('share') },
      { text: Platform.OS === 'ios' ? 'Save to Files…' : 'Save to folder…', onPress: () => void runExport('folder') },
      { text: 'Save copy in library', onPress: () => void runExport('library') },
      { text: 'Cancel', style: 'cancel' as const },
    ];
    Alert.alert('Export signed PDF', 'The drawings, highlights and signatures are flattened into a new PDF.', buttons);
  }, [runExport]);

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{error}</Text>
        <Text style={styles.link} onPress={onBack}>
          Go back
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <TopToolbar
        title={meta.name}
        pageLabel={session ? `Page ${currentPage + 1} of ${session.pageCount}` : 'Opening…'}
        canUndo={history.canUndo}
        canRedo={history.canRedo}
        busy={busy || !session}
        onBack={onBack}
        onUndo={() => {
          setSelectedId(null);
          history.undo();
        }}
        onRedo={() => {
          setSelectedId(null);
          history.redo();
        }}
        onSign={() => setPickerVisible(true)}
        onExport={onExport}
      />

      {session ? (
        <PdfViewer
          ref={viewerRef}
          session={session}
          annotations={history.annotations}
          signatures={byId}
          tool={tool}
          inkStyle={inkStyle}
          selectedId={selectedId}
          onSelect={setSelectedId}
          onStroke={onStroke}
          onErase={onErase}
          onSignatureChange={onSignatureChange}
          onSignatureDelete={onSignatureDelete}
          onVisiblePageChange={setCurrentPage}
        />
      ) : (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      )}

      {busy && (
        <View style={styles.busyOverlay} pointerEvents="none">
          <ActivityIndicator size="large" color="#fff" />
          <Text style={styles.busyText}>Preparing PDF…</Text>
        </View>
      )}

      <BottomToolbar
        tool={tool}
        onToolChange={changeTool}
        penColor={penColor}
        penWidth={penWidth}
        highlighterColor={highlighterColor}
        highlighterWidth={highlighterWidth}
        onPenColor={setPenColor}
        onPenWidth={setPenWidth}
        onHighlighterColor={setHighlighterColor}
        onHighlighterWidth={setHighlighterWidth}
      />

      <SignaturePickerSheet
        visible={pickerVisible}
        signatures={signatures}
        onPick={placeSignature}
        onCreate={() => {
          setPickerVisible(false);
          router.push('/signatures/new');
        }}
        onManage={() => {
          setPickerVisible(false);
          router.push('/signatures');
        }}
        onClose={() => setPickerVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  errorText: {
    color: colors.danger,
    fontSize: 16,
    textAlign: 'center',
  },
  link: {
    color: colors.accent,
    fontSize: 16,
    fontWeight: '600',
  },
  busyOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  busyText: {
    color: '#fff',
    fontSize: 16,
  },
});
