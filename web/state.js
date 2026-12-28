// Changes that aren't saved yet. They stay while you look around, so leaving a page never has to ask.
import { byId, server } from './data.js';

/** By server and module: { module, draft, saved }. saved is the draft as it was when it was last saved, as text. */
const drafts = new Map();
const keyOf = (module) => `${server?.id}/${module.id}`;
const text = ({ enabled, settings }) => JSON.stringify({ enabled, settings });

export function draftOf(module) {
  const key = keyOf(module);
  if (!drafts.has(key)) drafts.set(key, { module, draft: structuredClone({ enabled: module.enabled, settings: module.settings }), saved: text(module) });
  return drafts.get(key).draft;
}
const changed = (entry) => !!entry && text(entry.draft) !== entry.saved;
export const isDirty = (module) => changed(drafts.get(keyOf(module)));
export const forget = (module) => drafts.delete(keyOf(module));
export const forgetAll = () => drafts.clear();
/** The modules with changes, on every server that was open. */
export const unsaved = () => [...drafts.values()].filter(changed).map(({ module }) => module);
/** After a server was loaded again: what nobody touched starts from what is saved now. */
export function refreshDrafts() {
  for (const [key, entry] of drafts) if (key.startsWith(`${server.id}/`) && (!changed(entry) || !byId(entry.module.id))) drafts.delete(key);
}

/** The module was saved with `sent`, and this is what the bot made of it. New entries of lists got their ids. */
export function keep(module, sent, updated) {
  Object.assign(module, updated);
  const entry = drafts.get(keyOf(module));
  if (!entry) return;
  adoptIds(sent.settings, updated.settings);
  adoptIds(entry.draft.settings, updated.settings);
  entry.saved = text(sent);
}
/** Turned on or off by itself, while other changes may still wait. */
export function keepSwitch(module, updated) {
  Object.assign(module, updated);
  const entry = drafts.get(keyOf(module));
  if (!entry) return;
  entry.draft.enabled = updated.enabled;
  entry.saved = JSON.stringify({ ...JSON.parse(entry.saved), enabled: updated.enabled });
}
/** Copies the ids of saved list entries into the same entries on screen, at every depth. */
function adoptIds(shown, stored) {
  for (const [key, value] of Object.entries(stored)) {
    if (!Array.isArray(value)) continue;
    value.forEach((entry, i) => {
      const own = shown[key]?.[i];
      if (!entry?.id || !own) return;
      own.id = entry.id;
      adoptIds(own, entry);
    });
  }
}

/** The tab that was open in each module. */
export const openTabs = new Map();
