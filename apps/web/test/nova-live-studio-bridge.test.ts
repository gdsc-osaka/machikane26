import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DEFAULT_NOVA_MANIFEST } from "../src/features/nova/cue-manifest.ts";
import {
  buildLiveCuePlayPlan,
  Q03_WARNING_START_DELAY_MS,
  type LiveStudioSceneData,
} from "../src/features/nova/live-studio-bridge.ts";

const scenes = JSON.parse(
  readFileSync(new URL("../public/nova/scenes_manifest.json", import.meta.url), "utf8")
) as LiveStudioSceneData[];

function captions(plan: ReturnType<typeof buildLiveCuePlayPlan>) {
  return plan?.sceneData.chunks.map((c) => c.caption.replace(/\s/g, "")) ?? [];
}

function scene(id: string) {
  const s = scenes.find((sc) => sc.id === id);
  assert.ok(s);
  return s;
}

/** 前の台詞の声が終わってから 0.1 秒後。次の台詞の声の頭より十分手前 */
const Q02_SPLIT = scene("Q02_analysis").chunks[1].speech_end + 0.1;
const Q03_SPLIT = scene("Q03_alert").chunks[6].speech_end + 0.1;

test("音声を分ける切れ目は、次の台詞の声の頭より 0.3 秒以上手前の無音にある", () => {
  for (const [id, next] of [["Q02_analysis", 2], ["Q03_alert", 7], ["Q05_2_transmit", 2]] as const) {
    const c = scene(id).chunks;
    const split = c[next - 1].speech_end + 0.1;
    assert.ok(c[next].start - split >= 0.3, `${id} の切れ目 ${split} が次の声 ${c[next].start} に近い`);
  }
});

test("Q02_ANALYSIS は「外から届く信号に反応しているようです。」で止まる", () => {
  const plan = buildLiveCuePlayPlan(scenes, "Q02_ANALYSIS");
  assert.ok(plan);
  const lines = captions(plan);
  assert.equal(lines.length, 2);
  assert.match(lines[1], /外から届く信号に反応しているようです。/);
  assert.equal(plan.secondSegment, undefined);
  assert.ok(Math.abs(plan.durationSec - Q02_SPLIT) < 0.001);
  assert.ok(plan.sceneData.chunks.every((c) => c.end <= plan.durationSec));
});

test("Q05_SEND_GUIDE はカウントダウンの「3」の手前の無音で止まる", () => {
  const plan = buildLiveCuePlayPlan(scenes, "Q05_SEND_GUIDE");
  assert.ok(plan);
  const c = scene("Q05_2_transmit").chunks;
  assert.ok(Math.abs(plan.durationSec - (c[1].speech_end + 0.1)) < 0.001);
});

test("Q03_WARNING は無言5秒のあと「新しい信号を検出しました。」から喋る", () => {
  const plan = buildLiveCuePlayPlan(scenes, "Q03_WARNING");
  assert.ok(plan);
  assert.equal(plan.startDelayMs, Q03_WARNING_START_DELAY_MS);
  assert.equal(Q03_WARNING_START_DELAY_MS, 5_000);

  const lines = captions(plan);
  assert.match(lines[0], /新しい信号を検出しました。/);
  assert.match(lines[1], /正体の分からない信号を受け取りました。/);
  assert.equal(lines.length, 8);

  // 1つ目は Q02 の音声の後ろ、2つ目は Q03 の音声の頭から流す
  assert.equal(plan.audioUrl, "/nova/audio/Q02_analysis.wav");
  assert.ok(Math.abs(plan.audioStartSec - Q02_SPLIT) < 0.001);
  assert.ok(plan.secondSegment);
  assert.equal(plan.secondSegment.audioUrl, "/nova/audio/Q03_alert.wav");
  const offset = plan.secondSegment.switchAtSec;
  assert.ok(Math.abs(offset - (scene("Q02_analysis").duration - Q02_SPLIT)) < 0.001);

  // Q03 の台詞・演出は Q02 の台詞の長さだけ後ろにずれる
  const chunks = plan.sceneData.chunks;
  assert.ok(chunks[0].end <= offset);
  assert.ok(Math.abs(chunks[1].start - (0.45 + offset)) < 0.01);
  assert.ok(chunks.every((c, i) => c.index === i));
  const glitch = plan.sceneData.events.find((ev) => ev.type === "glitch_light");
  assert.ok(glitch && Math.abs(glitch.start - (0.45 + offset)) < 0.01);
  assert.ok(Math.abs(plan.durationSec - (offset + Q03_SPLIT)) < 0.001);

  // 18分タイマーは「保護機構が作動しました。」で始まる
  const timer = chunks.find((c) => c.monitor_stage === "PRISM_SHUTDOWN_TIMER_18M");
  assert.ok(timer);
  assert.match(timer.caption.replace(/\s/g, ""), /保護機構が作動しました。/);
  assert.ok(Math.abs(timer.start - (20.258 + offset)) < 0.01);
});

test("Q03_REPAIR は Q03_alert の後半のまま変わらない", () => {
  const plan = buildLiveCuePlayPlan(scenes, "Q03_REPAIR");
  assert.ok(plan);
  assert.match(captions(plan)[0], /データベースから/);
  assert.equal(plan.secondSegment, undefined);
  assert.ok(Math.abs(plan.audioStartSec - Q03_SPLIT) < 0.001);
});

test("Q05_COUNTDOWN は送信案内の終わりから始まり、「送信」の声の頭が sendMarkerMs にある", () => {
  const guide = buildLiveCuePlayPlan(scenes, "Q05_SEND_GUIDE");
  const plan = buildLiveCuePlayPlan(scenes, "Q05_COUNTDOWN");
  assert.ok(guide && plan);
  assert.ok(Math.abs(plan.audioStartSec - guide.audioEndSec) < 0.001);
  assert.match(captions(plan)[0], /^「?3」?$/);
  const fire = plan.sceneData.chunks.find((c) => c.monitor_stage === "TRANSMIT_FIRE");
  assert.ok(fire);
  const sendMarkerMs = DEFAULT_NOVA_MANIFEST.cues.find((c) => c.cueId === "Q05_COUNTDOWN")?.sendMarkerMs;
  assert.ok(sendMarkerMs && Math.abs(fire.start * 1000 - sendMarkerMs) < 10, `${fire.start} と ${sendMarkerMs}`);
});
