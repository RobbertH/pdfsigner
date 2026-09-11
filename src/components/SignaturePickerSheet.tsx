import React from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SavedSignature } from '@/types';
import { colors } from '@/theme';
import { SignatureGlyph } from './SignatureGlyph';

type Props = {
  visible: boolean;
  signatures: SavedSignature[];
  onPick: (signature: SavedSignature) => void;
  onCreate: () => void;
  onManage: () => void;
  onClose: () => void;
};

export function SignaturePickerSheet({ visible, signatures, onPick, onCreate, onManage, onClose }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.header}>
          <Text style={styles.title}>Add signature</Text>
          <Pressable onPress={onManage} hitSlop={8}>
            <Text style={styles.link}>Manage</Text>
          </Pressable>
        </View>
        <FlatList
          data={signatures}
          keyExtractor={(item) => item.id}
          style={styles.list}
          ListEmptyComponent={
            <Text style={styles.empty}>No saved signatures yet. Create one and it will be here for every PDF.</Text>
          }
          renderItem={({ item }) => (
            <Pressable style={styles.item} onPress={() => onPick(item)} accessibilityRole="button">
              <View style={styles.preview}>
                <SignatureGlyph signature={item} width={140} height={56} />
              </View>
              <Text style={styles.itemName} numberOfLines={1}>
                {item.name}
              </Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </Pressable>
          )}
        />
        <Pressable style={styles.createButton} onPress={onCreate} accessibilityRole="button">
          <Ionicons name="add" size={20} color="#fff" />
          <Text style={styles.createText}>New signature</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingTop: 12,
    paddingHorizontal: 16,
    maxHeight: '70%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  link: {
    color: colors.accent,
    fontWeight: '600',
  },
  list: {
    flexGrow: 0,
  },
  empty: {
    color: colors.textMuted,
    paddingVertical: 24,
    textAlign: 'center',
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: 12,
  },
  preview: {
    width: 140,
    height: 56,
    borderRadius: 8,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemName: {
    flex: 1,
    fontSize: 15,
    color: colors.text,
  },
  createButton: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingVertical: 14,
    gap: 6,
  },
  createText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 16,
  },
});
