import type { CommunityReportReason, SeriesEntry } from '../types/reader';
import { msg } from '../i18n/messages';

export interface ReportReasonOption {
  id: CommunityReportReason;
  label: string;
  description: string;
}

export const COMMUNITY_REPORT_REASONS: readonly ReportReasonOption[] = [
  {
    id: 'copyright',
    label: msg('Copyright / DMCA Takedown'),
    description: msg('Unauthorized copyrighted work or missing creator permission.'),
  },
  {
    id: 'inappropriate',
    label: msg('Inappropriate or Unsafe Content'),
    description: msg('NSFW, graphic violence, hate speech, or violates community standards.'),
  },
  {
    id: 'spam',
    label: msg('Spam or Broken Upload'),
    description: msg('Duplicate upload, unreadable/corrupted images, or misleading title.'),
  },
  {
    id: 'wrong-attribution',
    label: msg('Wrong Author or Source Credit'),
    description: msg('Incorrect creator name, publisher, or broken official source link.'),
  },
  {
    id: 'other',
    label: msg('Other Issue'),
    description: msg('Another moderation or safety concern.'),
  },
] as const;

const VALID_REASON_SET = new Set<string>(COMMUNITY_REPORT_REASONS.map((r) => r.id));

export function isValidReportReason(val: string): val is CommunityReportReason {
  return VALID_REASON_SET.has(val);
}

export function canDeleteCommunitySeries(
  series: Pick<SeriesEntry, 'is_community' | 'created_by_uid'>,
  currentUid: string | null | undefined,
  isAdmin: boolean
): boolean {
  if (!series.is_community || !currentUid) return false;
  if (isAdmin) return true;
  return Boolean(series.created_by_uid && series.created_by_uid === currentUid);
}

export function buildCommunityReportId(reporterUid: string, seriesId: string, nowMs = Date.now()): string {
  const safeUid = reporterUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12) || 'user';
  const safeSeries = seriesId.replace(/[^a-z0-9-]/g, '').slice(0, 36) || 'series';
  const ts = Math.max(0, Math.floor(nowMs)).toString(36);
  return `rpt_${safeSeries}_${safeUid}_${ts}`.slice(0, 96);
}

export function validateCommunityReportInput(input: {
  seriesId: string;
  seriesTitle: string;
  reason: string;
  details: string;
}): { ok: true; reason: CommunityReportReason; details: string; seriesTitle: string } | { ok: false; error: string } {
  const seriesId = input.seriesId.trim();
  if (!/^[a-z0-9-]{2,80}$/.test(seriesId)) {
    return { ok: false, error: 'Invalid series identifier.' };
  }
  if (!isValidReportReason(input.reason)) {
    return { ok: false, error: 'Please select a valid report reason.' };
  }
  const details = input.details.trim().slice(0, 1000);
  if (input.reason === 'other' && details.length < 5) {
    return { ok: false, error: 'Please provide a brief description (at least 5 characters).' };
  }
  const seriesTitle = (input.seriesTitle.trim() || seriesId).slice(0, 160);
  return {
    ok: true,
    reason: input.reason,
    details,
    seriesTitle,
  };
}

export function isPlayStoreModeFlag(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const norm = value.trim().toLowerCase();
  return norm === 'true' || norm === '1' || norm === 'yes';
}
