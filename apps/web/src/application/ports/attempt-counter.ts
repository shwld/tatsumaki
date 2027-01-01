export type AttemptCounter = {
  /** 1 回分を数え、今の期間(windowMs)で何回目かを返す。 */
  hit(key: string, windowMs: number, now: number): Promise<number>;
};
