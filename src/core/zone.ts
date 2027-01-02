import type { AnyModule, Fields } from './module.ts';
import type { Store } from './store.ts';

/** Node still knows these cities by an old name. */
const NOW_CALLED: Record<string, string> = { Calcutta: 'Kolkata', Kiev: 'Kyiv', Saigon: 'Ho Chi Minh City', Rangoon: 'Yangon', Katmandu: 'Kathmandu' };

const zones = Intl.supportedValuesOf('timeZone')
  .map((value) => {
    // America/Indiana/Knox is Knox, Indiana.
    const city = value.split('/').slice(1).reverse().join(', ').replaceAll('_', ' ');
    const name = new Intl.DateTimeFormat('en-US', { timeZone: value, timeZoneName: 'longGeneric' }).formatToParts().find((part) => part.type === 'timeZoneName')!.value;
    return { value, label: `${NOW_CALLED[city] ?? city} (${name})` };
  })
  .sort((a, b) => a.label.localeCompare(b.label, 'en'));

/** For every module that reads or writes a date as text. Part of the dashboard's settings. */
export const zoneSettings = {
  timeZone: {
    type: 'choice',
    label: 'Time Zone',
    section: 'General',
    help: 'Used for typed dates, ticket transcripts, support hours, birthdays, events, XP boosts and statistics.',
    default: 'UTC',
    options: [{ value: 'UTC', label: 'UTC' }, ...zones],
  },
} as const satisfies Fields;

/** The dashboard's settings, as far as they are about time. */
const keeper = { id: 'dashboard', settings: zoneSettings } as unknown as AnyModule;

export const zoneOf = (store: Store, guildId: string) => store.get(guildId, keeper).settings.timeZone as string;
export const nameOfZone = (zone: string) => zoneSettings.timeZone.options.find((o) => o.value === zone)?.label ?? zone;

const WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SPANS: Record<string, number[]> = { every: [0, 1, 2, 3, 4, 5, 6], weekdays: [1, 2, 3, 4, 5], weekends: [0, 6] };
/** A choice of days of the week. */
export const dayOptions = [
  { value: 'every', label: 'Every Day' },
  { value: 'weekdays', label: 'Monday to Friday' },
  { value: 'weekends', label: 'Saturday and Sunday' },
  ...[1, 2, 3, 4, 5, 6, 0].map((day) => ({ value: String(day), label: WEEK[day] })),
];
/** Whether one of dayOptions includes a day, counted from Sunday. */
export const includesDay = (days: string, day: number) => (SPANS[days] ?? [Number(days)]).includes(day);
/** What the clocks there show, as if it were UTC. */
export const clockIn = (zone: string, at: number) => new Date(`${new Date(at).toLocaleString('sv', { timeZone: zone })}Z`);

// Swedish writes dates as 2026-12-28.
export const dayIn = (zone: string, at: number) => new Date(at).toLocaleDateString('sv', { timeZone: zone });
export const minuteIn = (zone: string, at: number) => new Date(at).toLocaleString('sv', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' });
/** When the clocks there show what this time is in UTC. */
export function asIfIn(zone: string, utc: number) {
  const ahead = (at: number) => clockIn(zone, at).getTime() - Math.floor(at / 1000) * 1000;
  // Twice, because the clocks may have changed between the two.
  return utc - ahead(utc - ahead(utc));
}
