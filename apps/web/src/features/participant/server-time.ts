import { serverClock } from "@/lib/game-server";

/**
 * Server の時計に合わせた今の時刻（epoch ms）。Server が決めた締切・開始時刻と比べるときは
 * Date.now() ではなくこれを使う。モックでは測定が無いので、端末の時計と同じになる。
 */
export function serverNow(): number {
  return serverClock.now();
}
