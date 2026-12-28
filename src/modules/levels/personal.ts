// Everyone's own rank card. It is part of their profile on the website and the same in every server.
import { AttachmentBuilder, type GuildMember, type User } from 'discord.js';
import { fetchAvatar } from '../../core/image.ts';
import { definePersonal, type Fields, type Values } from '../../core/module.ts';
import { personOf, type Store } from '../../core/store.ts';
import { CARD, drawRank, STYLES } from './card.ts';

const settings = {
  cardImage: { type: 'image', label: 'Background Image', help: 'Shown behind your name and level.', ...CARD },
  cardStyle: { type: 'choice', cards: true, label: 'Style', help: 'How everything on the card is arranged.', default: 'tide', options: STYLES },
  cardColor: { type: 'color', label: 'Background Color', help: 'Shown where there is no image.', default: '#1f3a47' },
  cardAccent: { type: 'color', label: 'Accent', help: 'For the bar and other details.', default: '#f2b84b' },
} as const satisfies Fields;

type Design = Values<typeof settings>;
type Facts = Pick<Parameters<typeof drawRank>[0], 'name' | 'level' | 'rank' | 'done' | 'needed'>;

async function drawCard(store: Store, { cardImage, cardStyle, cardColor, cardAccent }: Design, user: User, facts: Facts) {
  const png = await drawRank({
    style: cardStyle,
    avatar: await fetchAvatar(user),
    background: store.image(personOf(user.id), cardImage) ?? null,
    backgroundColor: cardColor,
    accent: cardAccent,
    ...facts,
  });
  return new AttachmentBuilder(png, { name: 'rank.png', description: `${facts.name}: level ${facts.level}, rank ${facts.rank}` });
}

export const personal = definePersonal({
  id: 'levels',
  name: 'Rank Card',
  description: 'Shown when someone uses /rank on you. It is the same in every server.',
  look: {
    hue: 125,
    icon: ['M13 19a4 4 0 0 0-8 0', 'M16 10h2', 'M16 14h2', 'M6 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0', 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z'],
  },
  settings,
  // Cards from before there were styles stay as they were.
  upgrade: (saved) => ('cardStyle' in saved ? saved : { ...saved, cardStyle: 'classic' }),
  async preview({ settings, store }, user) {
    const facts = { name: user.displayName, level: 5, rank: 1, done: 500, needed: 1000 };
    return [{ label: 'Rank Card', message: { files: [await drawCard(store, settings, user, facts)] } }];
  },
});

/** A member's card, as they designed it. withImage: whether to show the picture behind it. */
export function memberCard(store: Store, { id, user, displayName: name }: GuildMember, withImage: boolean, facts: Omit<Facts, 'name'>) {
  const design = store.get(personOf(id), personal).settings as unknown as Design;
  return drawCard(store, withImage ? design : { ...design, cardImage: null }, user, { name, ...facts });
}
