// Rank cards that members design for themselves. The server's own card is the default.
import { AttachmentBuilder, type GuildMember, type User } from 'discord.js';
import { fetchAvatar } from '../../core/image.ts';
import { definePersonal, type Values } from '../../core/module.ts';
import { personOf, type Store } from '../../core/store.ts';
import { drawRank } from './card.ts';
import { cardFields, type LevelSettings } from './settings.ts';

type Design = Values<typeof cardFields>;
type Facts = Pick<Parameters<typeof drawRank>[0], 'name' | 'level' | 'rank' | 'done' | 'needed'>;

/** owner: whose images the design uses. */
export async function drawCard(store: Store, owner: string, { cardImage, cardColor, cardAccent }: Design, user: User, facts: Facts) {
  const png = await drawRank({
    avatar: await fetchAvatar(user),
    background: store.image(owner, cardImage) ?? null,
    backgroundColor: cardColor,
    accent: cardAccent,
    ...facts,
  });
  return new AttachmentBuilder(png, { name: 'rank.png', description: `${facts.name}: level ${facts.level}, rank ${facts.rank}` });
}

export const personal = definePersonal({
  id: 'levels',
  name: 'Rank Card',
  description: "Your own card for /rank, in every server that allows it. While this is off, each server's card is used.",
  look: {
    hue: 125,
    icon: ['M13 19a4 4 0 0 0-8 0', 'M16 10h2', 'M16 14h2', 'M6 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0', 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z'],
  },
  settings: cardFields,
  async preview({ settings, store }, user) {
    const facts = { name: user.displayName, level: 5, rank: 1, done: 500, needed: 1000 };
    return [{ label: 'Rank Card', message: { files: [await drawCard(store, personOf(user.id), settings, user, facts)] } }];
  },
});

/** Whose design a member's card has in a server, and what it is. */
export function designFor({ settings, store }: { settings: LevelSettings; store: Store }, { guild, id }: GuildMember): [owner: string, Design] {
  const own = store.get(personOf(id), personal);
  if (!own.enabled || settings.custom === 'nothing') return [guild.id, settings];
  const design = own.settings as unknown as Design;
  return [personOf(id), settings.custom === 'colors' ? { ...design, cardImage: null } : design];
}
