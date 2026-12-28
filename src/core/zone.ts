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
    help: "For dates that people type, and in ticket transcripts. Discord shows all others in each reader's own time zone.",
    default: 'UTC',
    options: [{ value: 'UTC', label: 'UTC' }, ...zones],
  },
} as const satisfies Fields;

/** The dashboard's settings, as far as they are about time. */
const keeper = { id: 'dashboard', settings: zoneSettings } as unknown as AnyModule;

export const zoneOf = (store: Store, guildId: string) => store.get(guildId, keeper).settings.timeZone as string;
export const nameOfZone = (zone: string) => zoneSettings.timeZone.options.find((o) => o.value === zone)?.label ?? zone;

// Swedish writes dates as 2026-12-28.
export const dayIn = (zone: string, at: number) => new Date(at).toLocaleDateString('sv', { timeZone: zone });
export const minuteIn = (zone: string, at: number) => new Date(at).toLocaleString('sv', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' });
/** When the clocks there show what this time is in UTC. */
export const asIfIn = (zone: string, utc: number) => 2 * utc - Date.parse(`${new Date(utc).toLocaleString('sv', { timeZone: zone })}Z`);
