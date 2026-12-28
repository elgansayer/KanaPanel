/**
 * Reads the problem reports, errors and usage counts from PostHog and prints them as short plain sentences:
 * `npm run reports` for the last 7 days, or `npm run reports -- 30` for the last 30.
 *
 * It only reads. The key in ~/.config/kanapanel/posthog.key is a personal API key with the one permission "Query: Read".
 * GitHub issues are public, so never copy a reader's own words into one.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const days = Number(process.argv[2] ?? 7);
if (!Number.isInteger(days) || days < 1) throw new Error('Give a number of days, such as: npm run reports -- 30');
const key = fs.readFileSync(path.join(os.homedir(), '.config/kanapanel/posthog.key'), 'utf8').trim();

type Cell = string | number | null;

/** Rows of events since then. `what` and `where` are ours, never text from a report. */
async function rows(what: string, where: string, rest = ''): Promise<Cell[][]> {
  const res = await fetch('https://eu.posthog.com/api/environments/@current/query/', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      // Not an older answer that PostHog kept
      refresh: 'force_blocking',
      query: { kind: 'HogQLQuery', query: `select ${what} from events where timestamp > now() - interval ${days} day and ${where} ${rest}` },
    }),
  });
  const answer = (await res.json()) as { results?: Cell[][]; detail?: string };
  if (!res.ok || !answer.results) throw new Error(`PostHog: ${answer.detail ?? res.status}`);
  return answer.results;
}

const times = (n: Cell) => (Number(n) === 1 ? 'once' : `${n} times`);
const day = (value: Cell) => new Date(String(value)).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' });
const list = (value: Cell) => (Array.isArray(value) ? value.filter(Boolean).join(', ') : String(value ?? ''));

/** How often each value of a property was counted, the most common first. */
async function shares(title: string, event: string, ...properties: string[]): Promise<string> {
  const names = properties.map((name) => `toString(properties.${name})`).join(', ');
  const found = await rows(`${names}, count() as n`, `event = '${event}'`, `group by ${names} order by n desc limit 12`);
  return found.length === 0 ? '' : `${title}: ${found.map((row) => `${row.slice(0, -1).filter(Boolean).join(' ')} ${row.at(-1)}`).join(', ')}.`;
}

const [reports, errors, ...counts] = await Promise.all([
  rows('timestamp, properties.report, properties.details', "event = 'problem reported'", 'order by timestamp desc limit 50'),
  rows(
    `count() as n, max(timestamp), any(properties.$exception_types), any(properties.$exception_values), any(properties.place),
     any(properties.action), any(properties.code), groupUniqArray(toString(properties.version)),
     groupUniqArray(toString(properties.edition)), groupUniqArray(concat(toString(properties.browser), ' on ', toString(properties.os)))`,
    "event = '$exception'",
    'group by properties.$exception_issue_id order by n desc limit 30'
  ),
  shares('Comics opened', 'comic opened', 'kind', 'comic_language'),
  shares('Conversions', 'conversion ended', 'what', 'result', 'code'),
  shares('Sign-ins', 'sign-in ended', 'result', 'code'),
  shares('Features used', 'feature used', 'feature'),
  shares('Languages of the menus', 'settings', 'menu_language'),
  shares('Languages of the readers', 'settings', 'reader_language'),
  shares('Colours', 'settings', 'theme'),
  shares('Text sizes', 'settings', 'text_size'),
  shares('Letters', 'settings', 'letters'),
  shares('Website or app', 'settings', 'edition'),
]);

const parsed = (value: Cell): Cell => {
  try {
    return typeof value === 'string' && value.startsWith('[') ? JSON.parse(value) : value;
  } catch {
    return value;
  }
};

console.log(`KanaPanel, the last ${days === 1 ? 'day' : `${days} days`}.\n`);
console.log(reports.length === 0 ? 'No reader reported a problem.' : `Problem reports from readers: ${reports.length}.`);
for (const [at, text, details] of reports) {
  console.log(`\n${day(at)}. The reader wrote: ${text}`);
  const shown = list(parsed(details));
  if (shown) console.log(`Details: ${shown}`);
}
console.log(errors.length === 0 ? '\nNo errors.' : `\nDifferent errors: ${errors.length}.`);
for (const [n, last, types, values, place, action, code, versions, editions, browsers] of errors) {
  const what = [list(parsed(types)), list(parsed(values))].filter(Boolean).join(': ');
  const where = [place, action, code].filter(Boolean).join(', ');
  console.log(`\n${what}. Where: ${where}. It happened ${times(n)}, last on ${day(last)}.`);
  console.log(`Version ${list(versions)}, ${list(editions)}, ${list(browsers)}.`);
}
const said = counts.filter(Boolean);
console.log(said.length === 0 ? '\nNothing was counted.' : `\nUsage, only from readers who said yes.\n${said.join('\n')}`);
