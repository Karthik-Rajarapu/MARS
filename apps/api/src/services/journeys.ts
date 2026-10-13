/** Journey lookups (MODE-02: at most one active journey per student). */
import type { Kysely } from 'kysely';
import type { JourneySummary } from '@mars/contracts';
import type { Database } from '../db/schema.ts';

export interface JourneyRow {
  readonly id: string;
  readonly user_id: string;
  readonly exam_id: string;
  readonly exam_name: string;
  readonly syllabus_version_id: string;
  readonly attempt_on: string;
  readonly started_on: string;
}

export async function findActiveJourney(db: Kysely<Database>, userId: string): Promise<JourneyRow | null> {
  const row = await db
    .selectFrom('journey')
    .innerJoin('exam', 'exam.id', 'journey.exam_id')
    .select(['journey.id', 'journey.user_id', 'journey.exam_id', 'exam.name as exam_name', 'journey.syllabus_version_id', 'journey.attempt_on', 'journey.started_on'])
    .where('journey.user_id', '=', userId)
    .where('journey.status', '=', 'active')
    .executeTakeFirst();
  return row ?? null;
}

export function toJourneySummary(j: JourneyRow): JourneySummary {
  return { id: j.id, examId: j.exam_id, examName: j.exam_name, syllabusVersionId: j.syllabus_version_id, attemptOn: j.attempt_on, startedOn: j.started_on };
}
