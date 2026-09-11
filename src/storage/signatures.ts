import { File } from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import type { SavedSignature } from '@/types';
import { dirs, readJson, writeJson } from './paths';

type SignaturesFile = { version: 1; signatures: SavedSignature[] };

const signaturesFile = () => new File(dirs.data(), 'signatures.json');

export function loadSignatures(): SavedSignature[] {
  return readJson<SignaturesFile>(signaturesFile(), { version: 1, signatures: [] }).signatures;
}

function save(signatures: SavedSignature[]) {
  writeJson(signaturesFile(), { version: 1, signatures } satisfies SignaturesFile);
}

export function addSignature(input: Omit<SavedSignature, 'id' | 'createdAt'>): SavedSignature {
  const signature: SavedSignature = { ...input, id: Crypto.randomUUID(), createdAt: Date.now() };
  save([signature, ...loadSignatures()]);
  return signature;
}

export function renameSignature(id: string, name: string): void {
  save(loadSignatures().map((s) => (s.id === id ? { ...s, name } : s)));
}

export function deleteSignature(id: string): void {
  save(loadSignatures().filter((s) => s.id !== id));
}

export function signaturesById(signatures: SavedSignature[]): Record<string, SavedSignature> {
  return Object.fromEntries(signatures.map((s) => [s.id, s]));
}
