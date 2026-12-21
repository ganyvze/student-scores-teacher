import type { GradeClass, Quiz, Student } from '../types/gradebook';
import { DEFAULT_CLASS_NAME, sortClassesByName } from '../utils/gradebookLogic';

const PREVIEW_STORAGE_KEY = 'jianji_gradebook_preview_v1';
const ACTIVE_CLASS_STORAGE_KEY = 'jianji_active_class_id_v1';
export const DEFAULT_LOCAL_CLASS_ID = 'local_cls_1';

interface StoredPreviewState {
  classes?: GradeClass[];
  activeClassId?: string | null;
  students: Student[];
  quizzes: Quiz[];
}

export function loadActiveClassId(): string | null {
  try {
    const raw = window.localStorage.getItem(ACTIVE_CLASS_STORAGE_KEY);
    const trimmed = raw?.trim();
    return trimmed ? trimmed : null;
  } catch {
    return null;
  }
}

export function saveActiveClassId(classId: string | null): void {
  try {
    if (!classId) {
      window.localStorage.removeItem(ACTIVE_CLASS_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(ACTIVE_CLASS_STORAGE_KEY, classId);
  } catch {
    // Ignore storage quota errors in restricted browser contexts
  }
}

export function loadPreviewGradebook(): {
  classes: GradeClass[];
  activeClassId: string;
  students: Student[];
  quizzes: Quiz[];
} {
  const defaultClass: GradeClass = {
    id: DEFAULT_LOCAL_CLASS_ID,
    name: DEFAULT_CLASS_NAME,
    createdAtMs: Date.now(),
  };

  try {
    const raw = window.localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (!raw) {
      return {
        classes: [defaultClass],
        activeClassId: defaultClass.id,
        students: [],
        quizzes: [],
      };
    }

    const parsed = JSON.parse(raw) as Partial<StoredPreviewState>;
    const rawClasses = Array.isArray(parsed.classes)
      ? parsed.classes.filter(
          (c): c is GradeClass =>
            Boolean(c) &&
            typeof c.id === 'string' &&
            c.id.trim().length > 0 &&
            typeof c.name === 'string' &&
            c.name.trim().length > 0,
        )
      : [];

    const classes = sortClassesByName(rawClasses.length > 0 ? rawClasses : [defaultClass]);
    const fallbackClassId = classes[0].id;
    const validClassIds = new Set(classes.map((c) => c.id));

    const students = (Array.isArray(parsed.students) ? parsed.students : []).map((s) => ({
      ...s,
      classId: s.classId && validClassIds.has(s.classId) ? s.classId : fallbackClassId,
    }));

    const quizzes = (Array.isArray(parsed.quizzes) ? parsed.quizzes : []).map((q) => ({
      ...q,
      classId: q.classId && validClassIds.has(q.classId) ? q.classId : fallbackClassId,
    }));

    const preferredId = loadActiveClassId() ?? parsed.activeClassId ?? null;
    const activeClassId =
      preferredId && validClassIds.has(preferredId) ? preferredId : fallbackClassId;

    return { classes, activeClassId, students, quizzes };
  } catch {
    return {
      classes: [defaultClass],
      activeClassId: defaultClass.id,
      students: [],
      quizzes: [],
    };
  }
}

export function savePreviewGradebook(
  classes: GradeClass[],
  students: Student[],
  quizzes: Quiz[],
  activeClassId?: string | null,
): void {
  try {
    const payload: StoredPreviewState = {
      classes,
      activeClassId: activeClassId ?? undefined,
      students,
      quizzes,
    };
    window.localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors in restricted browser contexts
  }
}
