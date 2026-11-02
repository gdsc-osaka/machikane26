import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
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

test("Q02_ANALYSIS は「外から届く信号に反応しているようです。」で止まる", () => {
  const plan = buildLiveCuePlayPlan(scenes, "Q02_ANALYSIS");
  assert.ok(plan);
  const lines = captions(plan);
  assert.equal(lines.length, 2);
  assert.match(lines[1], /外から届く信号に反応しているようです。/);
  assert.equal(plan.secondSegment, undefined);
  assert.ok(Math.abs(plan.durationSec - 17.461) < 0.01);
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
  assert.ok(Math.abs(plan.audioStartSec - 17.461) < 0.01);
  assert.ok(plan.secondSegment);
  assert.equal(plan.secondSegment.audioUrl, "/nova/audio/Q03_alert.wav");
  const offset = plan.secondSegment.switchAtSec;
  assert.ok(Math.abs(offset - (20.753 - 17.461)) < 0.01);

  // Q03 の台詞・演出は Q02 の台詞の長さだけ後ろにずれる
  const chunks = plan.sceneData.chunks;
  assert.ok(chunks[0].end <= offset);
  assert.ok(Math.abs(chunks[1].start - (0.45 + offset)) < 0.01);
  assert.ok(chunks.every((c, i) => c.index === i));
  const glitch = plan.sceneData.events.find((ev) => ev.type === "glitch_light");
  assert.ok(glitch && Math.abs(glitch.start - (0.45 + offset)) < 0.01);
  assert.ok(Math.abs(plan.durationSec - (offset + 41.029)) < 0.01);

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
});
