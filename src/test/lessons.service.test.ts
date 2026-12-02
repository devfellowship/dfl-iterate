import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  advanceLessonProgress,
  getLessonProgress,
  getLessonProgressData,
} from '@/services/lessons.service';

// O service fala com o Supabase; aqui o client é trocado por um fake para o teste
// não depender de rede nem mexer no banco compartilhado da turma.
const { fromMock } = vi.hoisted(() => ({ fromMock: vi.fn() }));

vi.mock('@/lib/supabase', () => ({ supabase: { from: fromMock } }));

type QueryResult = { data: unknown; error: { message: string } | null };

/** Imita a query encadeada do supabase-js (`select().eq()...`) devolvendo `result`. */
function fakeQuery(result: QueryResult) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    update: vi.fn(() => query),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    then: (
      onFulfilled: (value: QueryResult) => unknown,
      onRejected?: (reason: unknown) => unknown,
    ) => Promise.resolve(result).then(onFulfilled, onRejected),
  };
  return query;
}

const progressRow = (completed: number, total = 17) => ({
  lesson_id: 'lesson-1',
  completed_activities: completed,
  total_activities: total,
});

beforeEach(() => {
  fromMock.mockReset();
});

describe('lesson progress service', () => {
  it('advances progress and recalculates the percent', async () => {
    const read = fakeQuery({ data: progressRow(5), error: null });
    const write = fakeQuery({ data: progressRow(6), error: null });
    fromMock.mockReturnValueOnce(read).mockReturnValueOnce(write);

    await expect(advanceLessonProgress('lesson-1')).resolves.toEqual({
      lessonId: 'lesson-1',
      completedActivities: 6,
      totalActivities: 17,
      percent: 35,
    });
    expect(fromMock).toHaveBeenCalledWith('lesson_progress');
    expect(write.update).toHaveBeenCalledWith({ completed_activities: 6 });
    expect(write.eq).toHaveBeenCalledWith('completed_activities', 5);
  });

  it('returns the progress of one lesson with the percent', async () => {
    fromMock.mockReturnValueOnce(fakeQuery({ data: progressRow(5), error: null }));

    await expect(getLessonProgress('lesson-1')).resolves.toEqual({
      lessonId: 'lesson-1',
      completedActivities: 5,
      totalActivities: 17,
      percent: 29,
    });
  });

  it('lists all progress without calculating the percent', async () => {
    fromMock.mockReturnValueOnce(
      fakeQuery({ data: [progressRow(5), { ...progressRow(3, 10), lesson_id: 'lesson-2' }], error: null }),
    );

    await expect(getLessonProgressData()).resolves.toEqual([
      { lessonId: 'lesson-1', completedActivities: 5, totalActivities: 17, percent: null },
      { lessonId: 'lesson-2', completedActivities: 3, totalActivities: 10, percent: null },
    ]);
  });

  it('fails clearly when progress is already complete', async () => {
    fromMock.mockReturnValueOnce(fakeQuery({ data: progressRow(17), error: null }));

    await expect(advanceLessonProgress('lesson-1')).rejects.toThrow(
      'Lesson progress is already complete',
    );
    expect(fromMock).toHaveBeenCalledTimes(1);
  });

  it('fails when the lesson has no progress row', async () => {
    fromMock.mockReturnValueOnce(fakeQuery({ data: null, error: null }));

    await expect(getLessonProgress('lesson-x')).rejects.toThrow(
      'Lesson progress not found: lesson-x',
    );
  });

  it('fails when the update changes no row', async () => {
    fromMock
      .mockReturnValueOnce(fakeQuery({ data: progressRow(5), error: null }))
      .mockReturnValueOnce(fakeQuery({ data: null, error: null }));

    await expect(advanceLessonProgress('lesson-1')).rejects.toThrow(
      'Lesson progress was not updated: lesson-1',
    );
  });

  it('turns a Supabase error into a thrown Error', async () => {
    fromMock.mockReturnValueOnce(fakeQuery({ data: null, error: { message: 'boom' } }));

    await expect(getLessonProgress('lesson-1')).rejects.toThrow(
      'Failed to load lesson progress: boom',
    );
  });
});
