import type { Quiz, Student } from '../types/gradebook';

const PREVIEW_STORAGE_KEY = 'jianji_gradebook_preview_v1';

interface StoredPreviewState {
  students: Student[];
  quizzes: Quiz[];
}

export function loadPreviewGradebook(): StoredPreviewState {
  try {
    const raw = window.localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (!raw) return { students: [], quizzes: [] };
    const parsed = JSON.parse(raw) as Partial<StoredPreviewState>;
    const students = Array.isArray(parsed.students) ? parsed.students : [];
    const quizzes = Array.isArray(parsed.quizzes) ? parsed.quizzes : [];
    return { students, quizzes };
  } catch {
    return { students: [], quizzes: [] };
  }
}

export function savePreviewGradebook(students: Student[], quizzes: Quiz[]): void {
  try {
    const payload: StoredPreviewState = { students, quizzes };
    window.localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors in restricted browser contexts
  }
}
