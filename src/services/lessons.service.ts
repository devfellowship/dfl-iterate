import { supabase } from '@/lib/supabase';
import { lessonsData } from '@/test-utils/lessons.dummy';
import type { LessonProgress } from '@/types/LessonProgress';
import type { Lesson } from '@/types';

/**
 * Camada de dados das lições.
 *
 * Lições: ainda leem do dummy local com latência simulada.
 * Progresso das lições: Supabase (tabela `lesson_progress`).
 *
 * Regras desta camada (padrão do projeto):
 * - Funções assíncronas (`async`), sempre retornam Promise.
 * - Sem React aqui (nada de hooks, JSX, useState).
 * - Erro semântico (recurso não existe) é `throw new Error(...)`. O React Query
 *   transforma isso em estado `isError`, que a UI trata.
 */

const SIMULATED_LATENCY_MS = 300;

const simulateNetworkDelay = () =>
  new Promise<void>((resolve) => setTimeout(resolve, SIMULATED_LATENCY_MS));

export async function getLessons(): Promise<Lesson[]> {
  await simulateNetworkDelay();
  return lessonsData;
}

export async function getLessonById(id: string): Promise<Lesson> {
  await simulateNetworkDelay();
  const lesson = lessonsData.find((l) => l.id === id);
  if (!lesson) {
    throw new Error(`Lesson not found: ${id}`);
  }
  return lesson;
}

// --- Progresso das lições (Supabase: tabela `lesson_progress`) ---

/** Mesmo id do seed / dummies — sandbox sem auth. */
const DEMO_USER_ID = 'user-1';

const LESSON_PROGRESS_COLUMNS = 'lesson_id, completed_activities, total_activities';

/** Formato que o Postgres devolve (snake_case). */
type LessonProgressRow = {
  lesson_id: string;
  completed_activities: number;
  total_activities: number;
};

function calculatePercent(completed: number, total: number): number {
  return Math.round((completed / total) * 100);
}

function mapRowToLessonProgress(
  row: LessonProgressRow,
  percent: number | null,
): LessonProgress {
  return {
    lessonId: row.lesson_id,
    completedActivities: row.completed_activities,
    totalActivities: row.total_activities,
    percent,
  };
}

async function fetchLessonProgressRow(lessonId: string): Promise<LessonProgressRow> {
  const { data, error } = await supabase
    .from('lesson_progress')
    .select(LESSON_PROGRESS_COLUMNS)
    .eq('user_id', DEMO_USER_ID)
    .eq('lesson_id', lessonId)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load lesson progress: ${error.message}`);
  }

  if (!data) {
    throw new Error(`Lesson progress not found: ${lessonId}`);
  }

  return data;
}

export async function getLessonProgressData(): Promise<LessonProgress[]> {
  const { data, error } = await supabase
    .from('lesson_progress')
    .select(LESSON_PROGRESS_COLUMNS)
    .eq('user_id', DEMO_USER_ID);

  if (error) {
    throw new Error(`Failed to load lessons progress: ${error.message}`);
  }

  if (!data) {
    throw new Error('Progress not found');
  }

  return data.map((row) => mapRowToLessonProgress(row, null));
}

export async function getLessonProgress(lessonId: string): Promise<LessonProgress> {
  const row = await fetchLessonProgressRow(lessonId);

  return mapRowToLessonProgress(
    row,
    calculatePercent(row.completed_activities, row.total_activities),
  );
}

/** Advances one activity; throws when the lesson is already complete. */
export async function advanceLessonProgress(lessonId: string): Promise<LessonProgress> {
  const current = await fetchLessonProgressRow(lessonId);

  if (current.completed_activities >= current.total_activities) {
    throw new Error('Lesson progress is already complete');
  }

  // O filtro em `completed_activities` evita somar duas vezes quando dois cliques
  // (ou dois fellows no banco compartilhado) avançam a mesma lição ao mesmo tempo.
  const { data, error } = await supabase
    .from('lesson_progress')
    .update({ completed_activities: current.completed_activities + 1 })
    .eq('user_id', DEMO_USER_ID)
    .eq('lesson_id', lessonId)
    .eq('completed_activities', current.completed_activities)
    .select(LESSON_PROGRESS_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to advance lesson progress: ${error.message}`);
  }

  if (!data) {
    // 0 linhas: o progresso mudou entre a leitura e o update, ou o RLS bloqueou a escrita.
    throw new Error(`Lesson progress was not updated: ${lessonId}`);
  }

  return mapRowToLessonProgress(
    data,
    calculatePercent(data.completed_activities, data.total_activities),
  );
}