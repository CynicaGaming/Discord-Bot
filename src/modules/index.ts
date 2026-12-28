import type { AnyModule } from '../module.ts';
import autorole from './autorole.ts';
import roll from './roll.ts';
import welcome from './welcome.ts';

export const modules: AnyModule[] = [welcome, autorole, roll];
