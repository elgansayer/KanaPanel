import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cleanExceptions, collectionsOf, errorCode, isNoise, onlyAllowed, safeMessage } from './improveRules';

describe('what may leave the device', () => {
  it('keeps only known facts, and only as short names', () => {
    assert.deepEqual(
      onlyAllowed({
        version: '1.5.0',
        reader_language: 'zh-Hant',
        action: 'create users/progress',
        text_size: 32,
        signed_in: true,
        place: undefined,
        // Not known, so left out whatever they are
        email: 'reader@example.com',
        $current_url: 'https://kanapanel.com/app?comic=secret',
        distinct_id: 'abc',
        // Known, but not a short name
        theme: 'あめだ',
        kind: 'https://example.com/comic',
        what: 'x'.repeat(61),
        code: 'reader@example.com',
      }),
      { version: '1.5.0', reader_language: 'zh-Hant', action: 'create users/progress', text_size: 32, signed_in: true }
    );
  });

  it('tells which kind of data was saved, not whose', () => {
    assert.equal(collectionsOf('users/Ab12xYz/progress/one-piece-1'), 'users/progress');
    assert.equal(collectionsOf('communitySeries'), 'communitySeries');
    assert.equal(collectionsOf(null), '');
  });

  it('keeps the texts of the browser and leaves out all others', () => {
    assert.equal(
      safeMessage('TypeError', "Cannot read properties of undefined (reading 'panels')"),
      "Cannot read properties of undefined (reading 'panels')"
    );
    assert.equal(safeMessage('Error', 'My diary.pdf could not be opened'), '');
    assert.equal(safeMessage('SyntaxError', 'Unexpected token \'あ\', "あ、あめだ。" is not valid JSON'), '');
    assert.equal(safeMessage('TypeError', "Cannot read properties of undefined (reading 'お母さん')"), "Cannot read properties of undefined (reading '...')");
    assert.equal(safeMessage('TypeError', 'Failed to fetch dynamically imported module: https://kanapanel.com/a.js?x=1'), 'Failed to fetch dynamically imported module: [address]');
    for (const text of [
      safeMessage('TypeError', 'bad value reader@example.com'),
      safeMessage('TypeError', 'bad path users/Ab12xYzAb12xYzAb12xYz/progress/secret-comic'),
      safeMessage('TypeError', 'bad id Ab12xYzAb12xYzAb12xYz'),
      safeMessage('TypeError', 'bad text “It is raining”, she said'),
    ]) {
      assert.doesNotMatch(text, /example\.com|Ab12|secret|“/);
    }
  });

  it('takes the account out of an error of the database', () => {
    const account = JSON.stringify({ error: 'Missing permissions', authInfo: { userId: 'Ab12', email: 'reader@example.com' } });
    const [sent] = cleanExceptions(
      [
        {
          type: 'Error',
          value: account,
          stacktrace: {
            type: 'raw',
            frames: [
              { filename: 'https://kanapanel.com/assets/index-3f2a.js', function: 'saveProgress', lineno: 1, colno: 99, platform: 'web:javascript', in_app: true },
              { filename: 'https://kanapanel.com/app/comics?comic=secret', function: 'eval at secret (x)', lineno: 1, colno: 1 },
            ],
          },
        },
      ],
      'sync create users/progress permission-denied'
    );
    assert.equal(sent.value, 'sync create users/progress permission-denied');
    assert.deepEqual(sent.stacktrace?.frames?.map((frame) => [frame.filename, frame.function]), [
      ['index-3f2a.js', 'saveProgress'],
      ['[other]', '?'],
    ]);
    assert.doesNotMatch(JSON.stringify(sent), /reader@|Ab12|secret/);
  });

  it('reads the codes of Firebase and of our server', () => {
    assert.equal(errorCode({ code: 'auth/popup-blocked' }), 'auth/popup-blocked');
    assert.equal(errorCode({ code: 'SERVER_BUSY' }), 'SERVER_BUSY');
    assert.equal(errorCode({ code: 'a sentence with words' }), '');
    assert.equal(errorCode({ code: 8 }), '');
    assert.equal(errorCode(null), '');
  });

  it('does not report what is not a fault of KanaPanel', () => {
    assert.equal(isNoise(new TypeError('Failed to fetch'), false), true);
    assert.equal(isNoise(new TypeError('Failed to fetch'), true), false);
    assert.equal(isNoise({ code: 'unavailable' }, false), true);
    assert.equal(isNoise({ code: 'auth/popup-closed-by-user' }, true), true);
    assert.equal(isNoise({ message: 'x', stack: 'at chrome-extension://abc/a.js:1:1' }, true), true);
    assert.equal(isNoise(new TypeError('x is not a function'), true), false);
    assert.equal(isNoise(undefined, true), false);
  });
});
