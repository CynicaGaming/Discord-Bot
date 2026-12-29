import { readdirSync } from 'node:fs';
import type { AnyModule } from './module.ts';
import { fail, names } from './output.ts';

const folder = new URL('../modules/', import.meta.url);

/** Every folder in src/modules is a feature. Adding or deleting the folder is all it takes. */
export const modules: AnyModule[] = [];
/** Features that couldn't load. The rest of the bot runs without them. */
export const broken: { id: string; error: unknown }[] = [];

for (const entry of readdirSync(folder, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  try {
    const module: AnyModule = (await import(new URL(`${entry.name}/index.ts`, folder).href)).default;
    if (module?.id !== entry.name) throw new Error(`Its id must be "${entry.name}", like its folder.`);
    modules.push(module);
    names.set(module.id, module.name);
  } catch (error) {
    broken.push({ id: entry.name, error });
    fail(entry.name, "Off, because it can't load", error);
  }
}
modules.sort((a, b) => a.name.localeCompare(b.name));
