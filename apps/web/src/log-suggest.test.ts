import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { suggestionNotice, suggestionSubmission, toggleSuggestion } from './log-picker.ts';

const s = (unitId: string, loggable: boolean, topicIds: string[]) => ({ unitId, title: unitId, chapterTitle: 'c', topicIds, topicTitles: topicIds, loggable, matched: [] });
const list = [s('a', true, ['t1']), s('b', false, ['t2']), s('c', true, ['t1', 't3'])];

describe('Q-41 suggestion selection', () => {
  it('toggles a loggable suggestion on and off', () => {
    assert.deepEqual(toggleSuggestion([], list[0]!), ['a']);
    assert.deepEqual(toggleSuggestion(['a'], list[0]!), []);
  });
  it('never selects a non-loggable suggestion (Q-39)', () => {
    assert.deepEqual(toggleSuggestion(['a'], list[1]!), ['a']);
  });
  it('submits only loggable, listed units with the deduplicated union of their topics', () => {
    assert.deepEqual(suggestionSubmission(list, ['c', 'a', 'b', 'gone']), { topicIds: ['t1', 't3'], learningUnitIds: ['a', 'c'] });
  });
  it('submits nothing when nothing is selected', () => {
    assert.deepEqual(suggestionSubmission(list, []), { topicIds: [], learningUnitIds: [] });
  });
});

describe('Q-41 / D-18 suggestion source notice', () => {
  it('shows the one-line Google notice only for Gemini suggestions', () => {
    assert.equal(suggestionNotice('gemini'), 'Suggestions by Google Gemini: your text is sent to Google.');
    assert.equal(suggestionNotice('keywords'), null);
    assert.equal(suggestionNotice(null), null);
  });
});
