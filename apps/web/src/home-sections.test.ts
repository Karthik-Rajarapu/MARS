import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  activeSectionOf,
  HOME_SECTIONS,
  LEGACY_SECTION_ROUTES,
  legacySectionRedirect,
  NAV_LINKS,
  navSectionFor,
  scrollBehaviorFor,
  sectionFromHash,
  sectionHref,
  sectionNumbers,
  type HomeSection,
} from './home-sections.ts';

describe('one-page home (Q-56)', () => {
  it('/log and /progress redirect to their sections on the home page', () => {
    assert.equal(legacySectionRedirect('/log'), '/#log');
    assert.equal(legacySectionRedirect('/progress'), '/#progress');
    assert.equal(legacySectionRedirect('/log/'), '/#log', 'a trailing slash too');
    assert.equal(legacySectionRedirect('/progress/'), '/#progress');
    assert.deepEqual(LEGACY_SECTION_ROUTES, { '/log': '/#log', '/progress': '/#progress' }, 'the routes App.tsx registers');
  });

  it('Quiz, Result and the home page are not redirected', () => {
    for (const path of ['/', '/quiz/q1', '/result/q1', '/logs', '/progress-x', '/auth/callback']) assert.equal(legacySectionRedirect(path), null, path);
  });

  it('sections run hero, readiness, dashboard, log, progress; the nav links are dashboard, log, progress', () => {
    assert.deepEqual([...HOME_SECTIONS], ['top', 'readiness', 'dashboard', 'log', 'progress']);
    assert.deepEqual(
      NAV_LINKS.map((l) => [l.section, l.label]),
      [
        ['dashboard', 'Dashboard'],
        ['log', 'Log learning'],
        ['progress', 'Progress'],
      ],
    );
    assert.equal(sectionHref('progress'), '/#progress');
  });

  it('a hash names a section only when it is one; anything else never scrolls', () => {
    assert.equal(sectionFromHash('#log'), 'log');
    assert.equal(sectionFromHash('#progress'), 'progress');
    assert.equal(sectionFromHash('top'), 'top');
    for (const hash of ['', '#', '#Log', '#quiz', '#log?x', '#__proto__']) assert.equal(sectionFromHash(hash), null, hash);
  });

  it('the hero and readiness underline Dashboard; log and progress their own links', () => {
    const expected: Record<HomeSection, string> = { top: 'dashboard', readiness: 'dashboard', dashboard: 'dashboard', log: 'log', progress: 'progress' };
    for (const s of HOME_SECTIONS) assert.equal(navSectionFor(s), expected[s], s);
  });

  it('the section in view is the first, in page order, of those under the top bar', () => {
    assert.equal(activeSectionOf(new Set()), null);
    assert.equal(activeSectionOf(new Set<HomeSection>(['log'])), 'log');
    assert.equal(activeSectionOf(new Set<HomeSection>(['progress', 'log'])), 'log', 'page order, not insertion order');
    assert.equal(activeSectionOf(new Set<HomeSection>(['dashboard', 'readiness'])), 'readiness');
  });

  it('section tags run in order from 02; without a backlog, Log and Progress follow Retention with no gap', () => {
    assert.deepEqual(sectionNumbers(true), { backlog: '07', log: '08', progress: '09' });
    assert.deepEqual(sectionNumbers(false), { backlog: null, log: '07', progress: '08' });
  });

  it('smooth scrolling, except under prefers-reduced-motion', () => {
    assert.equal(scrollBehaviorFor(false), 'smooth');
    assert.equal(scrollBehaviorFor(true), 'auto');
  });
});
