/**
 * Progress across the whole syllabus (RDY-03, DASH-01). Read-only: no journey lock, no day-ledger writes, no
 * catch-up. Every value is a stored fact or the dashboard's own readiness view; there are no new formulas.
 */
import { daysBetween, parseLocalDate, type LuState } from '@mars/core';
import type { JourneyProgress, ProgressUnit, ProgressUnitStatus } from '@mars/contracts';
import type { AppDeps } from '../app.ts';
import { AppError } from '../http/errors.ts';
import type { Student } from '../routes/identity.ts';
import { localDateOf } from '../time.ts';
import { loadCatalog } from './catalog.ts';
import { readinessView } from './commands.ts';
import { findActiveJourney } from './journeys.ts';
import { loadState } from './store.ts';

/** Q-39 coming_soon; never logged = not_started; EXIT-01 exit = locked_in; otherwise in_review. Stored state only. */
export function unitStatus(loggable: boolean, state: LuState | undefined): ProgressUnitStatus {
  if (state === undefined) return loggable ? 'not_started' : 'coming_soon';
  return state.schedule.status === 'exited' ? 'locked_in' : 'in_review';
}

export async function progress(deps: AppDeps, student: Student): Promise<JourneyProgress> {
  const db = deps.database.db;
  const journey = await findActiveJourney(db, student.id);
  if (journey === null) throw new AppError(404, 'no_active_journey', 'Start an exam journey first');
  const catalog = await loadCatalog(db, journey.syllabus_version_id);
  const state = await loadState(db, journey.id, parseLocalDate(journey.started_on));
  const today = localDateOf(deps.clock(), student.timezone);
  const view = await readinessView(db, journey.id, catalog, state.snapshot);
  const byChapter = new Map(view.status === 'assessed' ? view.chapters.map((c) => [c.chapterId, c]) : []);

  const unitView = (id: string): ProgressUnit => {
    const unit = catalog.units.get(id)!;
    const s = state.lus.get(id);
    const status = unitStatus(unit.loggable, s);
    const inReview = status === 'in_review' && s !== undefined;
    return {
      learningUnitId: id,
      title: unit.title,
      status,
      masteryLevel: inReview ? s.mastery.level : null,
      nextDueOn: inReview ? s.schedule.nextDueOn : null,
    };
  };
  const units = [...catalog.units.values()];

  return {
    today,
    examName: journey.exam_name,
    attemptOn: journey.attempt_on,
    daysUntilAttempt: daysBetween(today, parseLocalDate(journey.attempt_on)),
    readiness: view.status === 'assessed' ? { status: 'assessed', overall: view.overall } : { status: 'not_yet_assessed' },
    chapters: catalog.chapters.map((c) => {
      // C-15: a unit that belongs to several topics is listed under each of them.
      const topics = c.topics.map((t) => ({ topicId: t.id, title: t.title, units: units.filter((u) => u.topicIds.includes(t.id)).map((u) => unitView(u.id)) }));
      return {
        chapterId: c.id,
        title: c.title,
        readiness: byChapter.get(c.id) ?? null,
        started: topics.some((t) => t.units.some((u) => state.lus.has(u.learningUnitId))),
        topics,
      };
    }),
  };
}
