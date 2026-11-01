import { test, expect } from "@playwright/test";

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    window.novaTestAudios = [];
    const OriginalAudio = window.Audio;
    window.Audio = new Proxy(OriginalAudio, {
      construct(target, args) {
        const audio = Reflect.construct(target, args);
        window.novaTestAudios.push(audio);
        const play = audio.play.bind(audio);
        audio.play = () => {
          const result = play();
          if (!window.holdNovaUnlock || !audio.src.startsWith("data:")) {
            return result;
          }
          // Media play() resolves asynchronously. Hold its completion until
          // the operator has started the next cue in the other window.
          return result.then(() => new Promise((resolve) => {
            window.releaseNovaUnlock = resolve;
          }));
        };
        return audio;
      },
    });
  });
});

async function openPlayer(context, page) {
  const output = await context.newPage();
  await output.goto("/staff/nova/output");
  await page.goto("/staff/nova/control");
  await expect(page.getByTestId("assets-ready-badge")).toContainText("READY");
  await expect(page.getByTestId("output-connection-badge")).toContainText("接続中");
  return output;
}

async function expectVoicedPlayback(output, filename) {
  await expect.poll(() => output.evaluate((name) => {
    const audio = window.novaTestAudios.find((a) => a.src.endsWith(name));
    return Boolean(audio && !audio.paused && !audio.ended && audio.currentTime > 0.1);
  }, filename)).toBe(true);
}

async function finishEnding(page, output) {
  await page.getByTestId("play-row-btn-Q06_ENDING").click();
  await expectVoicedPlayback(output, "Q06_ending.wav");
  await output.evaluate(() => {
    const audio = window.novaTestAudios.find((a) => a.src.endsWith("Q06_ending.wav"));
    audio.currentTime = audio.duration - 0.15;
  });
  await expect(page.getByTestId("control-media-state")).toHaveText("IDLE");
}

test("ending → pending audio unlock → next cue keeps playing when unlock completes", async ({ context, page }) => {
  const output = await openPlayer(context, page);
  await finishEnding(page, output);
  await output.getByTestId("open-output-setup-btn").click();
  await output.evaluate(() => { window.holdNovaUnlock = true; });
  await output.getByTestId("output-audio-unlock-btn").click();
  await expect.poll(() => output.evaluate(() => Boolean(window.releaseNovaUnlock))).toBe(true);

  await page.getByTestId("play-row-btn-Q01_INTRO").click();
  await expectVoicedPlayback(output, "Q01_1_intro.wav");
  await output.evaluate(() => window.releaseNovaUnlock());
  // Let the old unlock continuation (including its test chime) finish.
  await output.waitForTimeout(600);
  await expectVoicedPlayback(output, "Q01_1_intro.wav");
  await expect(page.getByTestId("control-media-state")).toHaveText("PLAYING");
});

test("audio unlock during preparation preserves the cue source and its start callback", async ({ context, page }) => {
  const output = await openPlayer(context, page);
  await finishEnding(page, output);
  await output.getByTestId("open-output-setup-btn").click();
  let releaseRequest;
  const requestGate = new Promise((resolve) => { releaseRequest = resolve; });
  await output.route("**/nova/audio/Q01_1_intro.wav", async (route) => {
    await requestGate;
    await route.continue();
  });
  await page.getByTestId("play-row-btn-Q01_INTRO").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("PREPARING");
  await output.getByTestId("output-audio-unlock-btn").click();
  // An active cue must never be replaced by the silent unlock WAV.
  expect(await output.evaluate(() => window.novaTestAudios[0].src)).toContain("Q01_1_intro.wav");
  releaseRequest();
  await expectVoicedPlayback(output, "Q01_1_intro.wav");
  await expect(page.getByTestId("control-media-state")).toHaveText("PLAYING");
});

test("ending can replay, pause, resume and return to the intro without losing audio", async ({ context, page }) => {
  const output = await openPlayer(context, page);
  await finishEnding(page, output);
  await page.getByTestId("play-row-btn-Q06_ENDING").click();
  await expectVoicedPlayback(output, "Q06_ending.wav");
  await page.getByTestId("pause-btn").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("PAUSED");
  await output.getByTestId("open-output-setup-btn").click();
  await output.getByTestId("output-audio-unlock-btn").click();
  await output.waitForTimeout(500);
  expect(await output.evaluate(() => {
    const audio = window.novaTestAudios[0];
    return { filename: audio.src.split("/").pop(), paused: audio.paused };
  })).toEqual({ filename: "Q06_ending.wav", paused: true });

  await page.getByTestId("resume-btn").click();
  await expectVoicedPlayback(output, "Q06_ending.wav");
  await page.getByTestId("stop-to-idle-btn").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("IDLE");
  await page.getByTestId("play-row-btn-Q01_INTRO").click();
  await expectVoicedPlayback(output, "Q01_1_intro.wav");
});
