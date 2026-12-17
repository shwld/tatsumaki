/**
 * Runs saves in the order the user made them, while the screen already shows
 * their result. A failed save drops the ones queued behind it, which were planned
 * against a state the server never reached. `resync` runs once the queue drains
 * if the screen may no longer match the server. A save queued while a resync is
 * still running asks for another, because starting its drop cancels that fetch.
 */
export function createSerialSaveQueue() {
  let tail: Promise<void> = Promise.resolve();
  let lastTicket = 0;
  let droppedThrough = 0;
  let needsResync = false;
  let resyncing = false;

  return function enqueue(
    save: (isSuperseded: () => boolean) => Promise<boolean>,
    resync: () => void | Promise<unknown>,
  ): Promise<void> {
    lastTicket += 1;
    needsResync ||= resyncing;
    const ticket = lastTicket;
    // A superseded save must not apply its response over newer changes.
    const isSuperseded = () => {
      const superseded = ticket !== lastTicket;
      needsResync ||= superseded;
      return superseded;
    };

    tail = tail.then(async () => {
      if (ticket > droppedThrough) {
        const saved = await save(isSuperseded).catch(() => false);
        if (!saved) {
          droppedThrough = lastTicket;
          needsResync = true;
        }
      }
      if (ticket === lastTicket && needsResync) {
        needsResync = false;
        resyncing = true;
        void Promise.resolve(resync()).finally(() => {
          resyncing = false;
        });
      }
    });
    return tail;
  };
}
