import assert from "node:assert/strict";
import { test } from "node:test";
import { LiveNovaAudio } from "../src/features/nova/live-audio.ts";

Object.defineProperty(globalThis, "document", { value: { baseURI: "http://localhost/" }, configurable: true });

function harness() {
  const events: string[] = [];
  let position = 0;
  const element = {
    src: "", readyState: 0, seeking: false, muted: true, volume: 0,
    onloadedmetadata: null as (() => void) | null,
    onseeked: null as (() => void) | null,
    onended: null as (() => void) | null,
    onerror: null as (() => void) | null,
    get currentTime() { return position; },
    set currentTime(value: number) { position = value; element.seeking = true; },
    play: () => { events.push("play"); return Promise.resolve(); },
    pause: () => { events.push("pause"); }, load: () => {},
  };
  const player = new LiveNovaAudio();
  const options = { audio: element as unknown as HTMLAudioElement, url: "/repair.wav", startSec: 41.029,
    onStarted: () => { events.push("started"); }, onEnded: () => { events.push("ended"); },
    onBlocked: (reason: string) => { events.push(`blocked:${reason}`); } };
  const metadata = () => { element.readyState = 1; element.onloadedmetadata?.(); };
  const seeked = () => { element.seeking = false; element.onseeked?.(); };
  return { player, element, options, events, metadata, seeked };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

test("ordinary audio waits for metadata and the requested slice seek before speaking", async () => {
  const h = harness();
  h.player.play(h.options);
  assert(!h.events.includes("play"));
  h.metadata();
  assert.equal(h.element.currentTime, 41.029);
  assert(!h.events.includes("play"));
  h.seeked();
  await flush();
  assert(h.player.ready);
  assert.deepEqual(h.events, ["play", "started"]);
  h.element.onended?.();
  assert.equal(h.events.at(-1), "ended");
  assert.equal(h.player.ready, false);
});

test("play rejection reports a blocked cue rather than successful playback", async () => {
  const h = harness();
  h.element.play = () => Promise.reject(new Error("autoplay denied"));
  h.player.play(h.options); h.metadata(); h.seeked();
  await flush();
  assert.equal(h.player.ready, false);
  assert(h.events.includes("blocked:autoplay denied"));
  assert(!h.events.includes("started"));
});

test("STOP invalidates metadata and pending play completion", async () => {
  const h = harness();
  let resolvePlay!: () => void;
  h.element.play = () => new Promise<void>((resolve) => { resolvePlay = resolve; });
  h.player.play(h.options); h.metadata(); h.seeked();
  const oldEnded = h.element.onended;
  h.player.stop(); resolvePlay(); oldEnded?.();
  await flush();
  assert.equal(h.player.ready, false);
  assert(!h.events.includes("started"));
  assert(!h.events.includes("ended"));
  assert.equal(h.element.onloadedmetadata, null);
});

test("an old rejected play cannot block a replacement cue", async () => {
  const h = harness();
  let rejectPlay!: (error: Error) => void;
  h.element.play = () => new Promise<void>((_, reject) => { rejectPlay = reject; });
  h.player.play(h.options); h.metadata(); h.seeked();
  h.element.play = () => Promise.resolve();
  h.player.play({ ...h.options, startSec: 0 }); h.seeked();
  rejectPlay(new Error("obsolete play"));
  await flush();
  assert.equal(h.player.ready, true);
  assert(!h.events.some((event) => event.startsWith("blocked:")));
  assert.equal(h.events.filter((event) => event === "started").length, 1);
});
