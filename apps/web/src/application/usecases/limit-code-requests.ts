import type { AttemptCounter } from "../ports/attempt-counter";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/**
 * ADR-0023 §6: 送信は IP ごとに 1 時間 20 回、メールごとに 60 秒 1 回かつ
 * 1 時間 5 回まで。超えたら待つ秒数を返し、送ってよければ null。
 */
export async function limitCodeRequest(
  { email, ip }: { email: string; ip: string },
  counter: AttemptCounter,
  now: number,
): Promise<number | null> {
  const rules = [
    { key: `code:ip:${ip}`, windowMs: HOUR_MS, limit: 20 },
    { key: `code:email-minute:${email}`, windowMs: MINUTE_MS, limit: 1 },
    { key: `code:email-hour:${email}`, windowMs: HOUR_MS, limit: 5 },
  ];
  for (const { key, windowMs, limit } of rules) {
    if ((await counter.hit(key, windowMs, now)) > limit) {
      return windowMs / 1000;
    }
  }
  return null;
}
