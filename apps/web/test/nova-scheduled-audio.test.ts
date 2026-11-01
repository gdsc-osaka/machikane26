import assert from "node:assert/strict";
import { test } from "node:test";
import { ScheduledNovaAudio } from "../src/features/nova/scheduled-audio.ts";

function audioHarness() {
  let now = 100_000;
  const starts: number[][] = [];
  const sources: Array<{ onended: (() => void) | null; stopped: boolean }> = [];
  const context = {
    state: "running", currentTime: 50, destination: {}, onstatechange: null as (() => void) | null,
    resume: async () => { context.state = "running"; },
    close: async () => { context.state = "closed"; },
    decodeAudioData: async () => ({ duration: 15.041 }),
    createBufferSource: () => {
      const source = { buffer: null, onended: null as (() => void) | null, stopped: false,
        connect() {}, disconnect() {}, start: (...args: number[]) => starts.push(args), stop() { source.stopped = true; } };
      sources.push(source);
      return source;
    },
  };
  const audio = new ScheduledNovaAudio({ now: () => now, createContext: () => context as unknown as AudioContext,
    fetchAudio: async () => new ArrayBuffer(0) });
  const params = { url: "/nova/audio/Q05_2_transmit.wav", startAtMs: 101_091,
    audioStartSec: 10.356, durationSec: 4.685, onEnded() {}, onInterrupted() {} };
  return { audio, context, starts, sources, params, setNow: (value: number) => { now = value; } };
}

test("audio clock schedules the slice so the send marker coincides with the shared server time", async () => {
  const h = audioHarness();
  assert.equal(await h.audio.play(h.params), true);
  assert.deepEqual(h.starts, [[51.091, 10.356, 4.685]]);
  assert.equal(h.audio.positionSec(), 0);
  h.context.currentTime = 54; // Four seconds later, regardless of animation/timer callbacks.
  assert(Math.abs(h.audio.positionSec()! - 2.909) < 0.0001);
  assert(Math.abs(h.starts[0][0] + 2.909 - 54) < 0.0001);
});

test("STOP invalidates asynchronous loading before it can start audio", async () => {
  let resolveData!: (data: ArrayBuffer) => void;
  const h = audioHarness();
  const audio = new ScheduledNovaAudio({ now: () => 100000,
    createContext: () => h.context as unknown as AudioContext,
    fetchAudio: () => new Promise((resolve) => { resolveData = resolve; }) });
  const pending = audio.play(h.params);
  audio.stop();
  resolveData(new ArrayBuffer(0));
  assert.equal(await pending, false);
  assert.equal(h.starts.length, 0);
});

test("late or locked audio fails visibly instead of issuing a delayed countdown", async () => {
  const h = audioHarness();
  h.setNow(101_500);
  await assert.rejects(h.audio.play(h.params), /開始時刻に間に合いません/);
  h.context.state = "suspended";
  await assert.rejects(h.audio.play(h.params), /音声を有効/);
  assert.equal(h.starts.length, 0);
});

test("STOP and suspended output cancel the source without reporting a normal completion", async () => {
  const h = audioHarness();
  let completed = 0;
  let interrupted = 0;
  await h.audio.play({ ...h.params, onEnded: () => completed++, onInterrupted: () => interrupted++ });
  h.audio.stop();
  assert.equal(h.sources[0].onended, null);
  assert(h.sources[0].stopped);
  assert.equal(completed, 0);
  await h.audio.play({ ...h.params, onEnded: () => completed++, onInterrupted: () => interrupted++ });
  h.context.state = "suspended";
  h.context.onstatechange?.();
  assert(h.sources[1].stopped);
  assert.equal(completed, 0);
  assert.equal(interrupted, 1);
});
