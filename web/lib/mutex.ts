let tail: Promise<void> = Promise.resolve();

/** One signet nonce and one receipt redemption at a time, inside this process. */
export function serialize<T>(task: () => Promise<T>): Promise<T> {
  const run = tail.then(task, task);
  tail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
