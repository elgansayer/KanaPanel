import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildCommunityReportId,
  canDeleteCommunitySeries,
  isPlayStoreModeFlag,
  validateCommunityReportInput,
} from './moderationHelper.ts';

describe('moderationHelper', () => {
  it('authorizes owner or admin to delete community series, never guests or non-owners', () => {
    const communitySeries = { is_community: true, created_by_uid: 'owner_123' };
    const portalSeries = { is_community: false, created_by_uid: 'owner_123' };

    assert.equal(canDeleteCommunitySeries(communitySeries, 'owner_123', false), true);
    assert.equal(canDeleteCommunitySeries(communitySeries, 'other_456', true), true);
    assert.equal(canDeleteCommunitySeries(communitySeries, 'other_456', false), false);
    assert.equal(canDeleteCommunitySeries(communitySeries, null, true), false);
    assert.equal(canDeleteCommunitySeries(portalSeries, 'owner_123', true), false);
  });

  it('validates report inputs and enforces details when reason is other', () => {
    const okCopyright = validateCommunityReportInput({
      seriesId: 'comm-abc-test',
      seriesTitle: 'Test Manga',
      reason: 'copyright',
      details: '',
    });
    assert.equal(okCopyright.ok, true);

    const badOther = validateCommunityReportInput({
      seriesId: 'comm-abc-test',
      seriesTitle: 'Test Manga',
      reason: 'other',
      details: 'hi',
    });
    assert.equal(badOther.ok, false);

    const badReason = validateCommunityReportInput({
      seriesId: 'comm-abc-test',
      seriesTitle: 'Test Manga',
      reason: 'unknown',
      details: 'something',
    });
    assert.equal(badReason.ok, false);
  });

  it('builds deterministic Firestore-safe report IDs and parses Play Store mode flag', () => {
    const id = buildCommunityReportId('uid_1234567890', 'my-series', 1700000000000);
    assert.match(id, /^[a-zA-Z0-9_-]{8,96}$/);

    assert.equal(isPlayStoreModeFlag('true'), true);
    assert.equal(isPlayStoreModeFlag('1'), true);
    assert.equal(isPlayStoreModeFlag('false'), false);
    assert.equal(isPlayStoreModeFlag(undefined), false);
  });
});
