/** What a {name} is called on the website, and what it is replaced with. */
export type Placeholder = { label: string; help: string };
/** The {names} a text can hold, by group. */
export type Placeholders = Record<string, Record<string, Placeholder>>;

const shared = {
  user: { label: 'Mention', help: 'Tags the member by name, linked to their profile.' },
  username: { label: 'Display Name', help: "The member's name as it appears in this server." },
  avatar: { label: 'Profile Picture', help: "A link to the member's profile picture." },
  server: { label: 'Server Name', help: 'The name of this server.' },
  count: { label: 'Member Count', help: 'The total number of members in this server.' },
} satisfies Record<string, Placeholder>;

/** The ones that mean the same in every feature. */
export const common = (...names: (keyof typeof shared)[]): Record<string, Placeholder> => Object.fromEntries(names.map((name) => [name, shared[name]]));
