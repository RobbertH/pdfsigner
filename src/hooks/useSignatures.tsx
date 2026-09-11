import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { SavedSignature } from '@/types';
import {
  addSignature as addSignatureToDisk,
  deleteSignature as deleteSignatureFromDisk,
  loadSignatures,
  renameSignature as renameSignatureOnDisk,
} from '@/storage/signatures';

type SignaturesContextValue = {
  signatures: SavedSignature[];
  byId: Record<string, SavedSignature>;
  add: (input: Omit<SavedSignature, 'id' | 'createdAt'>) => SavedSignature;
  remove: (id: string) => void;
  rename: (id: string, name: string) => void;
};

const SignaturesContext = createContext<SignaturesContextValue | null>(null);

export function SignaturesProvider({ children }: { children: React.ReactNode }) {
  const [signatures, setSignatures] = useState<SavedSignature[]>(() => loadSignatures());

  const add = useCallback((input: Omit<SavedSignature, 'id' | 'createdAt'>) => {
    const signature = addSignatureToDisk(input);
    setSignatures(loadSignatures());
    return signature;
  }, []);

  const remove = useCallback((id: string) => {
    deleteSignatureFromDisk(id);
    setSignatures(loadSignatures());
  }, []);

  const rename = useCallback((id: string, name: string) => {
    renameSignatureOnDisk(id, name);
    setSignatures(loadSignatures());
  }, []);

  const value = useMemo<SignaturesContextValue>(
    () => ({
      signatures,
      byId: Object.fromEntries(signatures.map((s) => [s.id, s])),
      add,
      remove,
      rename,
    }),
    [signatures, add, remove, rename],
  );

  return <SignaturesContext.Provider value={value}>{children}</SignaturesContext.Provider>;
}

export function useSignatures(): SignaturesContextValue {
  const value = useContext(SignaturesContext);
  if (!value) throw new Error('useSignatures must be used inside SignaturesProvider');
  return value;
}
