/** What a {name} is called on the website, and what it is replaced with. */
export type Placeholder = { label: string; help: string };
/** The {names} a text can hold, by group. */
export type Placeholders = Record<string, Record<string, Placeholder>>;

const shared = {
  user: { label: 'Mention', help: '' },
  username: { label: 'Display Name', help: 'Name shown in this server.' },
  avatar: { label: 'Profile Picture', help: "Link to the member's profile picture." },
  server: { label: 'Server Name', help: '' },
  count: { label: 'Member Count', help: '' },
} satisfies Record<string, Placeholder>;

/** The ones that mean the same in every feature. */
export const common = (...names: (keyof typeof shared)[]): Record<string, Placeholder> => Object.fromEntries(names.map((name) => [name, shared[name]]));
