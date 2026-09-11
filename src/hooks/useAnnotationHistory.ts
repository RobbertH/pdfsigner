import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import type { Annotation } from '@/types';
import { loadAnnotations, saveAnnotations } from '@/storage/annotations';

type State = {
  past: Annotation[][];
  present: Annotation[];
  future: Annotation[][];
  /** Snapshot taken before the first transient update of a gesture. */
  transientBase: Annotation[] | null;
};

type Action =
  | { type: 'add'; annotation: Annotation }
  | { type: 'update'; id: string; patch: Partial<Annotation>; commit: boolean }
  | { type: 'remove'; id: string }
  | { type: 'clearPage'; page: number }
  | { type: 'undo' }
  | { type: 'redo' };

const MAX_HISTORY = 100;

function push(state: State, present: Annotation[], before: Annotation[] = state.present): State {
  return {
    past: [...state.past.slice(-MAX_HISTORY + 1), before],
    present,
    future: [],
    transientBase: null,
  };
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'add':
      return push(state, [...state.present, action.annotation]);
    case 'update': {
      const present = state.present.map((a) => (a.id === action.id ? ({ ...a, ...action.patch } as Annotation) : a));
      if (!action.commit) {
        return { ...state, present, transientBase: state.transientBase ?? state.present };
      }
      const before = state.transientBase ?? state.present;
      // A gesture that never moved anything should not leave an empty undo step.
      if (JSON.stringify(before) === JSON.stringify(present)) {
        return { ...state, present, transientBase: null };
      }
      return push(state, present, before);
    }
    case 'remove':
      if (!state.present.some((a) => a.id === action.id)) return state;
      return push(state, state.present.filter((a) => a.id !== action.id));
    case 'clearPage':
      if (!state.present.some((a) => a.page === action.page)) return state;
      return push(state, state.present.filter((a) => a.page !== action.page));
    case 'undo': {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future],
        transientBase: null,
      };
    }
    case 'redo': {
      if (state.future.length === 0) return state;
      const [next, ...rest] = state.future;
      return { past: [...state.past, state.present], present: next, future: rest, transientBase: null };
    }
  }
}

/**
 * Annotation list with undo/redo and debounced persistence to disk.
 *
 * Transient updates (dragging a signature around) modify the present state
 * without creating history entries; the gesture end commits a single entry.
 */
export function useAnnotationHistory(documentId: string) {
  const [state, dispatch] = useReducer(reducer, documentId, (id) => ({
    past: [],
    present: loadAnnotations(id),
    future: [],
    transientBase: null,
  }));
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(state.present);
  latest.current = state.present;

  // Debounced autosave.
  useEffect(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => saveAnnotations(documentId, state.present), 400);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [documentId, state.present]);

  // Flush on unmount.
  useEffect(() => {
    return () => saveAnnotations(documentId, latest.current);
  }, [documentId]);

  const add = useCallback((annotation: Annotation) => dispatch({ type: 'add', annotation }), []);
  const remove = useCallback((id: string) => dispatch({ type: 'remove', id }), []);
  const clearPage = useCallback((page: number) => dispatch({ type: 'clearPage', page }), []);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);

  /**
   * `commit: false` applies the patch without touching history (use while a
   * gesture is in progress); `commit: true` finalises it as one undo step.
   */
  const update = useCallback((id: string, patch: Partial<Annotation>, commit: boolean) => {
    dispatch({ type: 'update', id, patch, commit });
  }, []);

  return useMemo(
    () => ({
      annotations: state.present,
      canUndo: state.past.length > 0,
      canRedo: state.future.length > 0,
      add,
      update,
      remove,
      clearPage,
      undo,
      redo,
    }),
    [state, add, update, remove, clearPage, undo, redo],
  );
}
