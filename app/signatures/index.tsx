import React, { useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { SavedSignature } from '@/types';
import { useSignatures } from '@/hooks/useSignatures';
import { SignatureGlyph } from '@/components/SignatureGlyph';
import { PromptModal } from '@/components/PromptModal';
import { colors } from '@/theme';

export default function SignaturesScreen() {
  const router = useRouter();
  const { signatures, remove, rename } = useSignatures();
  const [renaming, setRenaming] = useState<SavedSignature | null>(null);

  const confirmDelete = (signature: SavedSignature) => {
    Alert.alert('Delete signature', `Delete "${signature.name}"? PDFs you already exported are not affected.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => remove(signature.id) },
    ]);
  };

  return (
    <View style={styles.container}>
      <FlatList
        data={signatures}
        keyExtractor={(item) => item.id}
        contentContainerStyle={signatures.length === 0 ? styles.emptyContainer : styles.listContent}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="create-outline" size={64} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>No signatures yet</Text>
            <Text style={styles.emptyText}>Draw your signature once and reuse it in every PDF.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.item}>
            <View style={styles.preview}>
              <SignatureGlyph signature={item} width={200} height={80} />
            </View>
            <View style={styles.itemFooter}>
              <Text style={styles.itemName} numberOfLines={1}>
                {item.name}
              </Text>
              <Pressable onPress={() => setRenaming(item)} hitSlop={8} accessibilityLabel="Rename signature">
                <Ionicons name="pencil-outline" size={20} color={colors.accent} />
              </Pressable>
              <Pressable onPress={() => confirmDelete(item)} hitSlop={8} accessibilityLabel="Delete signature">
                <Ionicons name="trash-outline" size={20} color={colors.danger} />
              </Pressable>
            </View>
          </View>
        )}
      />
      <View style={styles.footer}>
        <Pressable style={styles.primaryButton} onPress={() => router.push('/signatures/new')} accessibilityRole="button">
          <Ionicons name="add" size={20} color="#fff" />
          <Text style={styles.primaryText}>New signature</Text>
        </Pressable>
      </View>
      <PromptModal
        visible={renaming !== null}
        title="Rename signature"
        initialValue={renaming?.name}
        onCancel={() => setRenaming(null)}
        onConfirm={(name) => {
          if (renaming && name) rename(renaming.id, name);
          setRenaming(null);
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
    gap: 10,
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
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  preview: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 90,
    borderRadius: 8,
    backgroundColor: colors.background,
  },
  itemFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  itemName: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  footer: {
    padding: 12,
    paddingBottom: 24,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  primaryButton: {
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
});
