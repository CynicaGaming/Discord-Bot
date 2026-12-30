import { randomBytes } from 'node:crypto';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  FileUploadBuilder,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type GuildMember,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js';
import { notice } from '../../core/embed.ts';
import { fill } from '../../core/fill.ts';
import { denied, FormError } from '../../core/form.ts';
import { success } from '../../core/interactions.ts';
import { isAllowed } from '../../core/roles.ts';
import { DAY } from '../../core/time.ts';
import { header, isStaff, names, note, overwrites, type Desk } from './channel.ts';
import { contents } from './content.ts';
import { tickets } from './data.ts';
import { awayUntil } from './hours.ts';
import { typeById, type Question, type TicketType } from './settings.ts';

const PER_STEP = 5;

interface Answer {
  label: string;
  text: string;
  files: { attachment: string; name: string }[];
}
interface Draft {
  guildId: string;
  typeId: string;
  /** Who the ticket is for, and who is filling in the form. They differ when staff open one for a member. */
  memberId: string;
  byId: string;
  answers: Map<string, Answer>;
  expires: number;
}

// shortcut: half-finished forms live in memory, so a restart means starting the form again.
const drafts = new Map<string, Draft>();
/** Members whose ticket is being created right now, so a double click can't open two. */
const opening = new Set<string>();

const wait = (ms: number) => `<t:${Math.ceil((Date.now() + ms) / 1000)}:R>`;

export const awayText = ({ settings, guild }: Desk, member: GuildMember, back: number) =>
  fill(settings.awayMessage, { user: `${member}`, username: member.user.displayName, server: guild.name, opens: `<t:${Math.floor(back / 1000)}:R>` });

/** Why this member can't open a ticket now, as a message for them. */
export function refusal({ settings, store, guild }: Desk, member: GuildMember): string | null {
  const data = tickets(store);
  if (!isAllowed({ allowedRoles: settings.allowedRoles, ignoredRoles: settings.blockedRoles }, member)) {
    return denied('open tickets').message;
  }
  const mine = data.ofMember(guild.id, member.id);
  const open = mine.filter((t) => t.status === 'open' && t.channel_id);
  if (settings.maxOpen && open.length >= settings.maxOpen) return `You already have ${open.length === 1 ? 'a ticket' : 'tickets'} open: ${open.map((t) => `<#${t.channel_id}>`).join(' ')}`;

  const back = settings.awayTickets === 'closed' ? awayUntil({ settings, store, guild }) : null;
  if (back) return awayText({ settings, store, guild }, member, back);

  if (!settings.spam) return null;
  const now = Date.now();
  const accountLeft = member.user.createdTimestamp + settings.accountAge * DAY - now;
  if (settings.accountAge && accountLeft > 0) return `Your account is too new. You can open a ticket ${wait(accountLeft)}.`;
  const memberLeft = (member.joinedTimestamp ?? now) + settings.memberAge * DAY - now;
  if (settings.memberAge && memberLeft > 0) return `You joined too recently. You can open a ticket ${wait(memberLeft)}.`;
  const cooldownLeft = (mine[0]?.opened_at ?? 0) + settings.cooldown * 60_000 - now;
  if (settings.cooldown && cooldownLeft > 0) return `You can open another ticket ${wait(cooldownLeft)}.`;
  return null;
}

/** The next questions to ask, given the answers so far. Empty when the form is done. */
export function nextQuestions(questions: Question[], answers: Map<string, { text: string }>): Question[] {
  const step: Question[] = [];
  for (const question of questions) {
    if (answers.has(question.id)) continue;
    if (question.conditional) {
      const earlier = questions[question.ifQuestion - 1];
      // The answer is on this same page, so this question has to wait for the next one.
      if (earlier && step.includes(earlier)) break;
      const given = earlier && answers.get(earlier.id)?.text;
      if (given?.trim().toLowerCase() !== question.ifAnswer.toLowerCase()) continue;
    }
    step.push(question);
    if (step.length === PER_STEP) break;
  }
  return step;
}

const choices = (question: Question) =>
  [...new Set(question.options.split('\n').map((o) => o.trim().slice(0, 100)).filter(Boolean))].slice(0, 25);

function form(type: TicketType, draftId: string, step: Question[]) {
  return new ModalBuilder()
    .setCustomId(`tickets:form:${draftId}`)
    .setTitle(type.name.slice(0, 45))
    .addLabelComponents(
      step.map((question) => {
        const label = new LabelBuilder().setLabel(question.label);
        if (question.hint) label.setDescription(question.hint);
        const { id, required } = question;
        if (question.kind === 'files') {
          return label.setFileUploadComponent(new FileUploadBuilder().setCustomId(id).setMinValues(required ? 1 : 0).setMaxValues(5).setRequired(required));
        }
        const options = question.kind === 'choice' ? choices(question) : [];
        if (options.length) {
          return label.setStringSelectMenuComponent(
            new StringSelectMenuBuilder().setCustomId(id).setRequired(required).addOptions(options.map((o) => ({ label: o, value: o }))),
          );
        }
        const long = question.kind === 'long';
        return label.setTextInputComponent(
          new TextInputBuilder()
            .setCustomId(id)
            .setStyle(long ? TextInputStyle.Paragraph : TextInputStyle.Short)
            .setMaxLength(long ? 1000 : 200)
            .setRequired(required),
        );
      }),
    );
}

type Starter = ButtonInteraction | StringSelectMenuInteraction | ChatInputCommandInteraction;

/** Someone picked a kind of ticket: checks they may, then asks the questions or opens it. */
export async function start(desk: Desk, interaction: Starter, typeId: string, member: GuildMember, byStaff = false) {
  const type = typeById(desk.settings, typeId);
  if (!type) throw new FormError('This ticket type was removed. Select another one.', 'No Longer Available');
  const problem = byStaff ? null : refusal(desk, member);
  if (problem) throw new FormError(problem, "Can't Open a Ticket");

  const now = Date.now();
  for (const [id, draft] of drafts) if (draft.expires < now) drafts.delete(id);
  const draft: Draft = {
    guildId: desk.guild.id,
    typeId,
    memberId: member.id,
    byId: interaction.user.id,
    answers: new Map(),
    // Discord accepts answers to a message for 15 minutes, and each step sends a new one.
    expires: now + 60 * 60_000,
  };
  const step = nextQuestions(type.questions, draft.answers);
  if (step.length) {
    const id = randomBytes(9).toString('hex');
    drafts.set(id, draft);
    return interaction.showModal(form(type, id, step));
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const channel = await create(desk, type, member, []);
  await interaction.editReply(success('Ticket Opened', `Continue in <#${channel.id}>.`));
}

function findDraft(desk: Desk, draftId: string, userId: string) {
  const draft = drafts.get(draftId);
  const type = draft && typeById(desk.settings, draft.typeId);
  if (!draft || !type || draft.byId !== userId || draft.guildId !== desk.guild.id || draft.expires < Date.now()) {
    throw new FormError('This form is no longer valid. Start a new ticket.', 'Form Expired');
  }
  return { draft, type };
}

/** Discord can't show a form right after a form, so a button sits between the steps. */
export async function continueForm(desk: Desk, interaction: ButtonInteraction, draftId: string) {
  const { draft, type } = findDraft(desk, draftId, interaction.user.id);
  const step = nextQuestions(type.questions, draft.answers);
  if (!step.length) throw new FormError('Your answers were already sent.', 'Already Submitted');
  await interaction.showModal(form(type, draftId, step));
}

export async function submitForm(desk: Desk, interaction: ModalSubmitInteraction, draftId: string) {
  const { draft, type } = findDraft(desk, draftId, interaction.user.id);
  const { fields } = interaction;
  // Only questions that were on the form, whatever was sent.
  for (const question of nextQuestions(type.questions, draft.answers)) {
    const answer: Answer = { label: question.label, text: '', files: [] };
    if (!fields.fields.has(question.id)) throw new FormError('The questions changed while you were answering. Start a new ticket.', 'Form Changed');
    if (question.kind === 'files') {
      answer.files = [...(fields.getUploadedFiles(question.id)?.values() ?? [])].map((f) => ({ attachment: f.url, name: f.name }));
    } else if (question.kind === 'choice' && choices(question).length) {
      answer.text = fields.getStringSelectValues(question.id)[0] ?? '';
    } else {
      answer.text = fields.getTextInputValue(question.id).trim();
    }
    draft.answers.set(question.id, answer);
  }
  const fromMessage = interaction.isFromMessage() && interaction.message.flags.has(MessageFlags.Ephemeral);
  if (nextQuestions(type.questions, draft.answers).length) {
    const next = new ButtonBuilder().setCustomId(`tickets:next:${draftId}`).setLabel('Continue').setStyle(ButtonStyle.Primary);
    const message = { ...notice(desk.store, desk.guild.id, 'Continue to the remaining questions.', { title: 'More Questions' }), components: [new ActionRowBuilder<ButtonBuilder>().addComponents(next)] };
    if (fromMessage) await interaction.update(message);
    else await interaction.reply({ ...message, flags: MessageFlags.Ephemeral });
    return;
  }

  drafts.delete(draftId);
  if (fromMessage) await interaction.deferUpdate();
  else await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const member = await desk.guild.members.fetch(draft.memberId).catch(() => null);
  if (!member) throw new FormError('This member left the server.', 'Member Not Found');
  // Checked again: the limits may have been reached while the form was open.
  const problem = draft.byId === draft.memberId ? refusal(desk, member) : null;
  if (problem) throw new FormError(problem, "Can't Open a Ticket");
  const channel = await create(desk, type, member, [...draft.answers.values()]);
  await interaction.editReply(success('Ticket Opened', `Continue in <#${channel.id}>.`));
}

/** Answers as messages, split so that none is too long for Discord. */
export function answerMessages(answers: Pick<Answer, 'label' | 'text'>[]) {
  const pages: string[] = [];
  for (const { label, text } of answers) {
    if (!text) continue;
    const block = `**${label}**\n${text.split('\n').map((line) => `> ${line}`).join('\n')}`.slice(0, 1990);
    const last = pages.at(-1);
    if (last && last.length + block.length < 1990) pages[pages.length - 1] = `${last}\n${block}`;
    else pages.push(block);
  }
  return pages;
}

async function create(desk: Desk, type: TicketType, member: GuildMember, answers: Answer[]) {
  const { store, guild } = desk;
  const key = `${guild.id}:${member.id}`;
  if (opening.has(key)) throw new FormError('Your ticket is being created. This takes a few seconds.', 'One Moment');
  opening.add(key);
  const data = tickets(store);
  const ticket = data.create(guild.id, type, { id: member.id, name: member.user.displayName });
  try {
    const name = fill(type.channelName, { ...names(guild, ticket), type: type.name }, 100);
    const parent = guild.channels.cache.get(type.category ?? '');
    const options = {
      name: name || `ticket-${ticket.number}`,
      type: ChannelType.GuildText,
      permissionOverwrites: overwrites(guild, type, ticket),
      reason: `Ticket opened by ${member.user.username}`,
    } as const;
    const inCategory = parent?.type === ChannelType.GuildCategory;
    const channel = await guild.channels.create({ ...options, ...(inCategory && { parent: parent.id }) }).catch((error) => {
      // A category holds 50 channels. A ticket outside it beats no ticket.
      if (!inCategory) throw error;
      return guild.channels.create(options);
    });
    data.update(ticket, { channel_id: channel.id });
    ticket.channel_id = channel.id;
    if (desk.settings.content && answers.length) contents(store).saveAnswers(ticket, answers.map((a) => ({ question: a.label, answer: [a.text, ...a.files.map((f) => `[File: ${f.name}]`)].filter(Boolean).join('\n') })));
    note(desk, ticket, 'Opened', member.id);

    const staff = type.ping ? type.staff.filter((id) => guild.roles.cache.has(id)) : [];
    const pings = [`<@${member.id}>`, ...staff.map((id) => `<@&${id}>`)].join(' ');
    const sent = await channel.send({ content: pings, ...header(type, ticket), allowedMentions: { users: [member.id], roles: staff } });
    data.update(ticket, { header_id: sent.id });

    for (const content of answerMessages(answers)) await channel.send(content);
    const files = answers.flatMap((a) => a.files);
    for (let i = 0; i < files.length; i += 10) {
      // Someone's oversized upload shouldn't cost them the ticket.
      await channel.send({ files: files.slice(i, i + 10) }).catch(() => channel.send(notice(store, guild.id, "Some files couldn't be added. Upload them here.", { title: 'Files Missing' })));
    }
    await channel.send(notice(store, guild.id, fill(type.opening, names(guild, ticket))));
    const back = awayUntil(desk);
    if (back) await channel.send(notice(store, guild.id, awayText(desk, member, back)));
    return channel;
  } catch (error) {
    // Without a channel there is no ticket. With one, it stays and staff can still use it.
    if (!ticket.channel_id) data.discard(ticket);
    throw error;
  } finally {
    opening.delete(key);
  }
}

/** Staff may open a ticket for someone else. */
export function requireStaffFor(type: TicketType | undefined, by: GuildMember) {
  if (!type || !isStaff(by, type)) throw new FormError('Only administrators for this ticket type can open one for another member.', 'Administrators Only');
}
