const turns = new Map<string, Promise<unknown>>();

/** One piece of work at a time for each key, in the order they came. Fails when the work does. */
export function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
  const turn = (turns.get(key) ?? Promise.resolve()).catch(() => {}).then(work);
  turns.set(key, turn);
  const done = () => void (turns.get(key) === turn && turns.delete(key));
  turn.then(done, done);
  return turn;
}
