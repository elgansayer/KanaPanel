import { normalizeDigits } from './identificationModel';

export type PublicationDraft = Partial<Record<'publicationYear' | 'publicationDate', string>>;

export function hasInvalidPublication(draft?: PublicationDraft): boolean {
  const year = draft?.publicationYear?.trim();
  const date = draft?.publicationDate?.trim();
  return Boolean((year && publicationYear(year) === undefined) || (date && publicationDate(date) === undefined));
}

export function publicationFromDraft(draft?: PublicationDraft) {
  return {
    ...(draft?.publicationYear !== undefined && { publicationYear: publicationYear(draft.publicationYear) }),
    ...(draft?.publicationDate !== undefined && { publicationDate: publicationDate(draft.publicationDate) }),
  };
}

export function valuesFromLines(text: string): string[] | undefined {
  const list = [...new Set(text.split(/\r?\n/).map((item) => item.trim().slice(0, 160)).filter(Boolean))].slice(0, 12);
  return list.length ? list : undefined;
}

export function identifiersFromLines(text: string): Record<string, string> | undefined {
  const values = valuesFromLines(text)?.flatMap((item) => {
    const pair = /^([A-Za-z0-9_-]{1,32}):\s*(.{1,110})$/u.exec(item);
    return pair ? [[pair[1], pair[2]]] : [];
  });
  return values?.length ? Object.fromEntries(values) : undefined;
}

export function numberField(value: string, min: number, max: number): number | undefined {
  const digits = normalizeDigits(value.trim());
  if (!/^\d{1,7}$/.test(digits)) return;
  const number = Number(digits);
  return number >= min && number <= max ? number : undefined;
}

export function publicationYear(value: string): number | undefined {
  const year = value.trim();
  return year.length === 4 ? numberField(year, 1400, 2299) : undefined;
}

export function publicationDate(text: string): string | undefined {
  const date = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(normalizeDigits(text.trim()));
  if (!date) return;
  const year = Number(date[1]);
  const month = Number(date[2] ?? 1);
  const day = Number(date[3] ?? 1);
  if (year < 1400 || year > 2299 || month < 1 || month > 12 || day < 1 || day > 31) return;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() === month - 1) return date[0];
}
