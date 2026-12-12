/** P1-4: quiz answers survive a reload and an expired sign-in; a 401 returns the student to the same page. */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, createApi } from './api.ts';
import { clearDraft, draftKey, loadDraft, saveDraft, submitQuiz } from './quiz-draft.ts';
import { rememberReturnPath, RETURN_TO_KEY, safeReturnPath, SESSION_EXPIRED_MESSAGE, takeReturnPath, type KeyValueStore } from './session.ts';

/** An in-memory stand-in for localStorage or sessionStorage. A "reload" keeps the same store. */
function memoryStore(): KeyValueStore & { readonly data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, String(value)),
    removeItem: (key) => void data.delete(key),
  };
}

const QUIZ = {
  quizId: 'quiz-1',
  questions: [
    { questionId: 'q1', options: ['a', 'b', 'c', 'd'] },
    { questionId: 'q2', options: ['a', 'b'] },
    { questionId: 'q3', options: ['a', 'b', 'c'] },
  ],
};

type Sent = { url: string; init: RequestInit };

/** A fake fetch answering each call with the next status, recording what was sent. */
function fakeFetch(statuses: number[], sent: Sent[]): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    const status = statuses.shift() ?? 200;
    const body = status === 401 ? { error: 'unauthorized', message: 'Invalid or expired access token' } : status === 200 ? { ok: true } : { error: 'x', message: 'boom' };
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
}

describe('P1-4: quiz drafts', () => {
  it('P1-4: answers survive a reload', () => {
    const local = memoryStore();
    saveDraft(local, 'student-a', QUIZ.quizId, { q1: 2, q3: 0 });
    // Reload: the page starts empty and restores from the same localStorage.
    assert.deepEqual(loadDraft(local, 'student-a', QUIZ), { q1: 2, q3: 0 });
  });

  it('P1-4: drafts are keyed by student and quiz', () => {
    const local = memoryStore();
    saveDraft(local, 'student-a', QUIZ.quizId, { q1: 1 });
    assert.ok(local.data.has(draftKey('student-a', 'quiz-1')));
    assert.deepEqual(loadDraft(local, 'student-b', QUIZ), {}, 'another student sees nothing');
    assert.deepEqual(loadDraft(local, 'student-a', { ...QUIZ, quizId: 'quiz-2' }), {}, 'another quiz sees nothing');
  });

  it('P1-4: keeps only answers that fit the quiz, and ignores a corrupt draft', () => {
    const local = memoryStore();
    local.setItem(draftKey('s', QUIZ.quizId), JSON.stringify({ q1: 3, q2: 2, q3: -1, q9: 0, q4: 'x' }));
    assert.deepEqual(loadDraft(local, 's', QUIZ), { q1: 3 });
    local.setItem(draftKey('s', QUIZ.quizId), '{not json');
    assert.deepEqual(loadDraft(local, 's', QUIZ), {});
    clearDraft(local, 's', QUIZ.quizId);
    assert.equal(local.data.size, 0);
  });

  it('P1-4: a failing store never breaks the quiz', () => {
    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    saveDraft(broken, 's', QUIZ.quizId, { q1: 1 });
    assert.deepEqual(loadDraft(broken, 's', QUIZ), {});
    clearDraft(broken, 's', QUIZ.quizId);
  });
});

describe('P1-4: expired sign-in', () => {
  it('P1-4: a 401 during submission keeps the answers and returns to the quiz after sign-in', async () => {
    const local = memoryStore();
    const session = memoryStore();
    const answers = { q1: 0, q2: 1 };
    saveDraft(local, 'student-a', QUIZ.quizId, answers);

    // The session has expired: the server refuses the submission.
    let unauthorized = 0;
    const sent: Sent[] = [];
    const expired = createApi(async () => 'stale-token', {
      fetch: fakeFetch([401], sent),
      onUnauthorized: () => {
        unauthorized += 1;
        rememberReturnPath(session, '/quiz/quiz-1'); // what auth.tsx does with window.location
      },
    });
    await assert.rejects(submitQuiz(expired, local, 'student-a', QUIZ, answers), (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 401);
      assert.equal(error.message, SESSION_EXPIRED_MESSAGE, 'no raw token message');
      assert.doesNotMatch(error.message, /Invalid or expired access token/);
      return true;
    });
    assert.equal(unauthorized, 1);
    assert.deepEqual(loadDraft(local, 'student-a', QUIZ), answers, 'the answers are kept');

    // Sign-in again: back to the quiz, with the answers restored.
    assert.equal(takeReturnPath(session), '/quiz/quiz-1');
    assert.equal(takeReturnPath(session), null, 'the return path is used once');
    assert.deepEqual(loadDraft(local, 'student-a', QUIZ), answers);

    // The submission now succeeds with the restored answers, and the draft is cleared.
    const fresh: Sent[] = [];
    const signedIn = createApi(async () => 'new-token', { fetch: fakeFetch([200], fresh) });
    await submitQuiz(signedIn, local, 'student-a', QUIZ, loadDraft(local, 'student-a', QUIZ));
    assert.equal(fresh[0]!.url, '/api/journey/quizzes/quiz-1/submission');
    assert.deepEqual(JSON.parse(String(fresh[0]!.init.body)), {
      answers: [
        { questionId: 'q1', selectedOption: 0 },
        { questionId: 'q2', selectedOption: 1 },
        { questionId: 'q3', selectedOption: null },
      ],
    });
    assert.equal(local.data.size, 0, 'cleared after a successful submission');
  });

  it('P1-4: any other failure keeps the draft and the server message, without signing out', async () => {
    const local = memoryStore();
    saveDraft(local, 's', QUIZ.quizId, { q1: 1 });
    let unauthorized = 0;
    const api = createApi(async () => 't', { fetch: fakeFetch([500], []), onUnauthorized: () => (unauthorized += 1) });
    await assert.rejects(submitQuiz(api, local, 's', QUIZ, { q1: 1 }), /boom/);
    assert.equal(unauthorized, 0);
    assert.deepEqual(loadDraft(local, 's', QUIZ), { q1: 1 });
  });

  it('P1-4: only in-app paths are remembered', () => {
    assert.equal(safeReturnPath('/quiz/abc'), '/quiz/abc');
    assert.equal(safeReturnPath('/progress?x=1'), '/progress?x=1');
    for (const bad of ['//evil.example.com', '/\\evil.example.com', 'https://evil.example.com', 'quiz/abc', '/auth/callback', '/auth/callback?code=1', null]) {
      assert.equal(safeReturnPath(bad), null, String(bad));
    }
    const session = memoryStore();
    rememberReturnPath(session, '//evil.example.com');
    assert.equal(session.getItem(RETURN_TO_KEY), null);
    session.setItem(RETURN_TO_KEY, 'https://evil.example.com');
    assert.equal(takeReturnPath(session), null);
  });

  it('P1-4, Q-56: a home section ("/#progress") passes the same check and comes back once after sign-in', () => {
    assert.equal(safeReturnPath('/#progress'), '/#progress');
    assert.equal(safeReturnPath('/?x=1#log'), '/?x=1#log');
    assert.equal(safeReturnPath('//#progress'), null, 'still never another origin');
    const session = memoryStore();
    rememberReturnPath(session, '/#progress'); // pathname + search + hash, as auth.tsx records it
    assert.equal(takeReturnPath(session), '/#progress');
    assert.equal(takeReturnPath(session), null, 'the return path is used once');
  });
});
