import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import * as Linking from 'expo-linking';
import { useIncomingShare } from 'expo-sharing';
import { Ionicons } from '@expo/vector-icons';
import type { DocumentMeta } from '@/types';
import { deleteDocument, importPdf, loadLibrary, updateDocument } from '@/storage/documents';
import { PromptModal } from '@/components/PromptModal';
import { colors } from '@/theme';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

function looksLikeFile(url: string | null): url is string {
  return !!url && (url.startsWith('file:') || url.startsWith('content:'));
}

export default function LibraryScreen() {
  const router = useRouter();
  const [documents, setDocuments] = useState<DocumentMeta[]>([]);
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<DocumentMeta | null>(null);
  const handledUrls = useRef(new Set<string>());

  const refresh = useCallback(() => setDocuments(loadLibrary()), []);
  useFocusEffect(refresh);

  const importAndOpen = useCallback(
    async (uri: string, name?: string) => {
      setBusy(true);
      try {
        const meta = await importPdf(uri, name);
        refresh();
        router.push({ pathname: '/viewer/[id]', params: { id: meta.id } });
      } catch (error) {
        Alert.alert('Could not open PDF', error instanceof Error ? error.message : String(error));
      } finally {
        setBusy(false);
      }
    },
    [refresh, router],
  );

  // PDFs opened from other apps ("Open with…") arrive as a file/content URL.
  const incomingUrl = Linking.useURL();
  useEffect(() => {
    if (looksLikeFile(incomingUrl) && !handledUrls.current.has(incomingUrl)) {
      handledUrls.current.add(incomingUrl);
      void importAndOpen(incomingUrl);
    }
  }, [incomingUrl, importAndOpen]);

  // PDFs shared to the app via the Android share sheet.
  const { resolvedSharedPayloads, clearSharedPayloads } = useIncomingShare();
  useEffect(() => {
    const payload = resolvedSharedPayloads.find(
      (p) => p.contentUri && (p.contentMimeType === 'application/pdf' || p.contentUri.toLowerCase().endsWith('.pdf')),
    );
    if (payload?.contentUri) {
      clearSharedPayloads();
      void importAndOpen(payload.contentUri, payload.originalName ?? undefined);
    }
  }, [resolvedSharedPayloads, clearSharedPayloads, importAndOpen]);

  const pickDocument = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (result.canceled || result.assets.length === 0) return;
    const asset = result.assets[0];
    await importAndOpen(asset.uri, asset.name);
  };

  const confirmDelete = (meta: DocumentMeta) => {
    Alert.alert('Delete document', `Remove "${meta.name}" and its annotations from the app?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          deleteDocument(meta.id);
          refresh();
        },
      },
    ]);
  };

  const showActions = (meta: DocumentMeta) => {
    Alert.alert(meta.name, undefined, [
      { text: 'Rename', onPress: () => setRenaming(meta) },
      { text: 'Delete', style: 'destructive', onPress: () => confirmDelete(meta) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  return (
    <View style={styles.container}>
      <FlatList
        data={documents}
        keyExtractor={(item) => item.id}
        contentContainerStyle={documents.length === 0 ? styles.emptyContainer : styles.listContent}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="document-text-outline" size={64} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>No PDFs yet</Text>
            <Text style={styles.emptyText}>Open a PDF to read it, draw on it, highlight and sign it.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
            onPress={() => router.push({ pathname: '/viewer/[id]', params: { id: item.id } })}
            onLongPress={() => showActions(item)}
            accessibilityRole="button"
          >
            <View style={styles.itemIcon}>
              <Ionicons name="document-text" size={26} color={colors.accent} />
            </View>
            <View style={styles.itemBody}>
              <Text style={styles.itemTitle} numberOfLines={1}>
                {item.name}
              </Text>
              <Text style={styles.itemMeta}>
                {item.pageCount > 0 ? `${item.pageCount} page${item.pageCount === 1 ? '' : 's'} · ` : ''}
                {formatSize(item.sizeBytes)} · {formatDate(item.lastOpenedAt)}
              </Text>
            </View>
            <Pressable onPress={() => showActions(item)} hitSlop={10} accessibilityLabel="More actions">
              <Ionicons name="ellipsis-horizontal" size={20} color={colors.textMuted} />
            </Pressable>
          </Pressable>
        )}
      />

      <View style={styles.footer}>
        <Pressable style={styles.secondaryButton} onPress={() => router.push('/signatures')} accessibilityRole="button">
          <Ionicons name="create-outline" size={20} color={colors.accent} />
          <Text style={styles.secondaryText}>Signatures</Text>
        </Pressable>
        <Pressable style={styles.primaryButton} onPress={pickDocument} disabled={busy} accessibilityRole="button">
          {busy ? <ActivityIndicator color="#fff" /> : <Ionicons name="folder-open-outline" size={20} color="#fff" />}
          <Text style={styles.primaryText}>Open PDF</Text>
        </Pressable>
      </View>

      <PromptModal
        visible={renaming !== null}
        title="Rename document"
        initialValue={renaming?.name}
        onCancel={() => setRenaming(null)}
        onConfirm={(name) => {
          if (renaming && name) updateDocument(renaming.id, { name });
          setRenaming(null);
          refresh();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  listContent: {
    padding: 12,
    gap: 8,
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  empty: {
    alignItems: 'center',
    padding: 32,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: colors.text,
  },
  emptyText: {
    textAlign: 'center',
    color: colors.textMuted,
    fontSize: 15,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 12,
    gap: 12,
  },
  itemPressed: {
    opacity: 0.7,
  },
  itemIcon: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemBody: {
    flex: 1,
  },
  itemTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  itemMeta: {
    marginTop: 2,
    fontSize: 13,
    color: colors.textMuted,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    paddingBottom: 24,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  primaryButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingVertical: 14,
  },
  primaryText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.accentSoft,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  secondaryText: {
    color: colors.accent,
    fontSize: 16,
    fontWeight: '600',
  },
});
