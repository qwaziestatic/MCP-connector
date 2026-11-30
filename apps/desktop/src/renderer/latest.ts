// The same status can be asked for from several places at once: a tab
// opening, a change announced by the main process, a button. Their answers
// can come back in any order, so only the answer to the newest question is
// kept: an older, slower answer can never overwrite a newer one.

/** Wraps `apply` so that only the newest request's value reaches it. */
export function latestOnly<T>(apply: (value: T) => void): (request: Promise<T>) => Promise<void> {
  let newest = 0;
  return async (request) => {
    newest += 1;
    const ticket = newest;
    const value = await request;
    if (ticket === newest) apply(value);
  };
}
