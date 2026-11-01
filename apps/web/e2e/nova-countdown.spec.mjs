import { test, expect } from "@playwright/test";
import { connectClient } from "../../game-server/tests/support/websocket-client.mjs";

const server = process.env.NOVA_TEST_SERVER_URL ?? "http://127.0.0.1:8792";
const scenarioConnections = new WeakMap();
test.afterEach(async ({ context }) => {
  const clients = scenarioConnections.get(context) ?? [];
  for (const client of clients) client.socket.terminate();
  await Promise.all(clients.map((client) => client.closed));
});
const priorCues = ["Q01_INTRO", "Q01_FILTER", "Q01_POSITION", "Q01_REPORT", "Q02_ANALYSIS",
  "Q03_WARNING", "Q03_REPAIR", "Q04_TRACE", "Q05_SOURCE", "Q05_SEND_GUIDE"];

async function openScenario(context, control, baseURL) {
  for (const url of [baseURL, server]) expect(["localhost", "127.0.0.1"]).toContain(new URL(url).hostname);
  async function post(path, data) {
    const response = await context.request.post(`${baseURL}${path}`, { headers: { Origin: baseURL }, data });
    expect(response.ok(), `${path}: ${response.status()} ${await response.text()}`).toBeTruthy();
    return response.json();
  }
  const clients = [];
  scenarioConnections.set(context, clients);
  async function client(query = "", headers = {}, path = "/ws") {
    const connection = await connectClient(server, query, headers, path);
    clients.push(connection);
    return connection;
  }
  async function request(connection, type, payload = {}, sessionId = null) {
    const requestId = crypto.randomUUID();
    connection.socket.send(JSON.stringify({ protocolVersion: "0.1", type, requestId,
      sessionId, teamId: null, timestamp: new Date().toISOString(), payload }));
    const reply = await connection.wait((message) => message.requestId === requestId);
    expect(reply.type, `${type}: ${JSON.stringify(reply.payload)}`).not.toBe("ERROR");
    return reply;
  }
  await post("/api/auth/staff/login", { password: "local-staff-password" });
  // Satisfy main's real connected-team start gate with one local AR client and
  // an authenticated participant. No state-injection or admin API mocking.
  const clientId = `nova-browser-${crypto.randomUUID()}`;
  const { credential } = await post("/api/admin/devices", { clientId, teamSlot: "A" });
  const device = await client("", {}, "/ws/device-control");
  const hello = { role: "AR", clientId, clientVersion: "nova-browser-test", deviceToken: credential };
  await request(device, "CLIENT_HELLO", hello);
  const { preparation } = await post("/api/admin/sessions/next", { requestId: crypto.randomUUID() });
  const sessionId = preparation.sessionId;
  const { deviceSwitch } = await post("/api/admin/device-switches", { requestId: crypto.randomUUID(), targetSessionId: sessionId });
  const assignment = await device.wait("AR_SESSION_ASSIGNMENT_SET");
  expect(assignment.payload.sessionId).toBe(sessionId);
  const ar = await client(`sessionId=${sessionId}&teamId=A`);
  await request(ar, "CLIENT_HELLO", hello);
  await ar.wait("STATE_SYNC");
  const cookie = async () => (await context.cookies(baseURL)).map(({ name, value }) => `${name}=${value}`).join("; ");
  const staff = await client(`role=STAFF_WEB&sessionId=${sessionId}`, { Origin: baseURL, Cookie: await cookie() });
  await staff.wait("STATE_SYNC");
  const switchStatus = (status, issueRequestId = null) => request(device, "AR_SESSION_SWITCH_STATUS", {
    switchId: deviceSwitch.switchId, assignmentVersion: assignment.payload.assignmentVersion, status, issueRequestId,
  });
  await switchStatus("CONNECTED");
  await request(staff, "PARTICIPANT_JOIN_QR_REQUESTED", { teamId: "A" }, sessionId);
  const qr = await ar.wait("PARTICIPANT_JOIN_QR_SET");
  await switchStatus("READY", qr.payload.issueRequestId);
  await post("/api/auth/participant/join", { joinCode: new URL(qr.payload.joinUrl).searchParams.get("code") });
  const participant = await client("role=PARTICIPANT_WEB", { Origin: baseURL, Cookie: await cookie() });
  await participant.wait("STATE_SYNC");
  for (const type of ["GAME_START_REQUESTED", "ANALYSIS_START_REQUESTED", "INTERFERENCE_START_REQUESTED", "FINAL_TRANSMISSION_REQUESTED"]) {
    const reply = await request(staff, type, {}, sessionId);
    expect(reply.payload.ok, `${type}: ${JSON.stringify(reply.payload)}`).toBe(true);
  }

  await context.addInitScript(({ sessionId, priorCues }) => {
    localStorage.setItem("machikane26:nova:active-session:v1", sessionId);
    localStorage.setItem(`machikane26:nova:run:v1:${sessionId}`, JSON.stringify({
      formatVersion: 1, runId: `${sessionId}:browser-countdown`, sessionId, manifestVersion: "2026-10-30-v1",
      revision: 1, selectedCueId: "Q05_SEND_GUIDE", localShowStartedAt: Date.now() - 60_000,
      entries: priorCues.map((cueId) => ({ cueId, playbackId: cueId, cause: "MANUAL", status: "COMPLETED",
        startedAt: Date.now() - 2000, endedAt: Date.now() - 1000 })),
    }));
    window.novaAudioStarts = [];
    window.novaMediaElements = [];
    window.Audio = new Proxy(window.Audio, { construct(target, args) {
      const audio = Reflect.construct(target, args);
      window.novaMediaElements.push(audio);
      const play = audio.play.bind(audio);
      audio.play = () => window.novaRejectMediaPlay
        ? Promise.reject(new DOMException("Browser autoplay blocked for regression test", "NotAllowedError"))
        : play();
      return audio;
    } });
    const requestFrame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => requestFrame((time) => {
      if (!window.novaFreezeRendering) callback(time);
    });
    const OriginalContext = window.AudioContext;
    window.AudioContext = new Proxy(OriginalContext, { construct(target, args) {
      const context = Reflect.construct(target, args);
      const createSource = context.createBufferSource.bind(context);
      context.createBufferSource = () => {
        const source = createSource();
        const analyser = context.createAnalyser();
        const silent = context.createGain();
        silent.gain.value = 0;
        source.connect(analyser); analyser.connect(silent); silent.connect(context.destination);
        const start = source.start.bind(source);
        source.start = (when, offset, duration) => {
          const samples = new Float32Array(analyser.fftSize);
          const record = { wallStartMs: Date.now() + (when - context.currentTime) * 1000, offset, duration,
            rms: () => { analyser.getFloatTimeDomainData(samples); return Math.sqrt(samples.reduce((sum, n) => sum + n*n, 0) / samples.length); } };
          window.novaAudioStarts.push(record);
          return start(when, offset, duration);
        };
        return source;
      };
      return context;
    } });
    const OriginalChannel = window.BroadcastChannel;
    window.BroadcastChannel = new Proxy(OriginalChannel, { construct(target, args) {
      const channel = Reflect.construct(target, args);
      const send = channel.postMessage.bind(channel);
      channel.postMessage = (message) => {
        if (message.type === "PLAYER_STATE") window.novaPlayerState = message.state;
        return send(message);
      };
      return channel;
    } });
  }, { sessionId, priorCues });
  const output = await context.newPage();
  await output.goto("/staff/nova/output");
  await control.goto("/staff/nova/control");
  await expect(control.getByTestId("assets-ready-badge")).toContainText("READY");
  await expect(control.getByTestId("output-connection-badge")).toContainText("接続中");
  await expect(control.getByTestId("control-session-id")).toContainText(sessionId);
  await output.getByTestId("open-output-setup-btn").click();
  await output.getByTestId("output-audio-unlock-btn").click();
  await expect.poll(() => output.evaluate(() => window.novaPlayerState?.audioUnlocked)).toBe(true);
  await output.keyboard.press("Shift+S");
  const progress = await context.newPage();
  await progress.goto("/staff/cue");
  await expect(progress.getByRole("button", { name: /^停止波演出/ }).first()).toBeEnabled();
  return { output, progress, sessionId };
}

async function startWave(progress) {
  await progress.getByRole("button", { name: /^停止波演出/ }).first().click();
  await progress.getByRole("button", { name: /^もう一度押すと実行/ }).click();
}

test("real stop-wave operation plays voiced countdown at the server's shared start time", async ({ context, page, baseURL }, testInfo) => {
  const { output, progress } = await openScenario(context, page, baseURL);
  await startWave(progress);
  await expect.poll(() => output.evaluate(() => window.novaAudioStarts.length)).toBe(1);
  const timing = await output.evaluate(() => ({ audio: {
    startMs: window.novaAudioStarts[0].wallStartMs, offset: window.novaAudioStarts[0].offset,
    duration: window.novaAudioStarts[0].duration },
    sendMs: Date.parse(window.novaPlayerState.snapshot.stopWaveEffectStartedAt) }));
  expect(timing.audio.offset).toBeCloseTo(10.356, 3);
  expect(Math.abs(timing.audio.startMs + 2909 - timing.sendMs)).toBeLessThan(150);
  await testInfo.attach("countdown-timing", { body: JSON.stringify(timing), contentType: "application/json" });
  await progress.bringToFront(); // Keep the projection behind the control window.
  await expect.poll(() => output.evaluate(() => window.novaAudioStarts[0].rms())).toBeGreaterThan(0.005);
  await output.screenshot({ path: testInfo.outputPath("countdown-output.png") });
  await expect.poll(() => output.evaluate(() => window.novaPlayerState.run.entries.filter(
    (entry) => entry.cueId === "Q05_COUNTDOWN" && entry.status === "COMPLETED").length)).toBe(1);
  expect(await output.evaluate(() => window.novaAudioStarts.length)).toBe(1);
});

test("stopping a countdown reservation cancels audio without cancelling the server's effect", async ({ context, page, baseURL }) => {
  const { output, progress } = await openScenario(context, page, baseURL);
  await startWave(progress);
  await expect.poll(() => output.evaluate(() => window.novaAudioStarts.length)).toBe(1);
  await page.getByTestId("stop-to-idle-btn").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("IDLE");
  await output.waitForTimeout(4500);
  expect(await output.evaluate(() => window.novaAudioStarts[0].rms())).toBeLessThan(0.0001);
  expect(await output.evaluate(() => window.novaAudioStarts.length)).toBe(1);
});

test("normal session selection enables introductory WAV playback", async ({ context, page, baseURL }) => {
  const { output } = await openScenario(context, page, baseURL);
  await page.getByTestId("play-row-btn-Q01_INTRO").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("PLAYING");
  await expect.poll(() => output.evaluate(() => window.novaMediaElements.some((audio) =>
    audio.src.endsWith("Q01_1_intro.wav") && !audio.paused && !audio.muted && audio.volume > 0 && audio.currentTime > 0.2
  ))).toBe(true);
  await page.getByTestId("stop-to-idle-btn").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("IDLE");
});

test("an ending cue finishes behind a frozen renderer and the next intro has real audio", async ({ context, page, baseURL }) => {
  const { output } = await openScenario(context, page, baseURL);
  await page.getByTestId("play-row-btn-Q06_ENDING").click();
  await expect.poll(() => output.evaluate(() => window.novaMediaElements.some((audio) =>
    audio.src.endsWith("Q06_ending.wav") && !audio.paused && audio.currentTime > 0.1))).toBe(true);
  await output.evaluate(() => {
    window.novaFreezeRendering = true;
    const audio = window.novaMediaElements.find((audio) => audio.src.endsWith("Q06_ending.wav"));
    audio.currentTime = audio.duration - 0.1;
  });
  await expect(page.getByTestId("control-media-state")).toHaveText("IDLE", { timeout: 3000 });
  await page.getByTestId("play-row-btn-Q01_INTRO").click();
  await expect.poll(() => output.evaluate(() => window.novaMediaElements.some((audio) =>
    audio.src.endsWith("Q01_1_intro.wav") && !audio.paused && audio.currentTime > 0.1))).toBe(true);
});

test("autoplay rejection is reported as BLOCKED and a retry can speak", async ({ context, page, baseURL }) => {
  const { output } = await openScenario(context, page, baseURL);
  await output.evaluate(() => { window.novaRejectMediaPlay = true; });
  await page.getByTestId("play-row-btn-Q01_INTRO").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("BLOCKED", { timeout: 3000 });
  await expect(page.getByTestId("blocked-banner")).toContainText("Browser autoplay blocked");
  await output.evaluate(() => { window.novaRejectMediaPlay = false; });
  await page.getByTestId("play-row-btn-Q01_INTRO").click();
  await expect.poll(() => output.evaluate(() => window.novaMediaElements.some((audio) =>
    audio.src.endsWith("Q01_1_intro.wav") && !audio.paused && audio.currentTime > 0.1))).toBe(true);
});

test("combined filter audio changes segments while rendering is suspended", async ({ context, page, baseURL }) => {
  const { output } = await openScenario(context, page, baseURL);
  await page.getByTestId("play-row-btn-Q01_FILTER").click();
  await expect.poll(() => output.evaluate(() => window.novaMediaElements.some((audio) =>
    audio.src.endsWith("Q01_2a_filter_select.wav") && !audio.paused && audio.currentTime > 0.1))).toBe(true);
  await output.evaluate(() => {
    window.novaFreezeRendering = true;
    const audio = window.novaMediaElements.find((audio) => audio.src.endsWith("Q01_2a_filter_select.wav"));
    audio.currentTime = audio.duration - 0.1;
  });
  await expect.poll(() => output.evaluate(() => window.novaMediaElements.some((audio) =>
    audio.src.endsWith("Q01_2b_filter_confirm.wav") && !audio.paused && audio.currentTime > 0.1)), { timeout: 3000 }).toBe(true);
});

test("ordinary audio pauses, resumes and stays stopped after cancellation", async ({ context, page, baseURL }) => {
  const { output } = await openScenario(context, page, baseURL);
  await page.getByTestId("play-row-btn-Q01_INTRO").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("PLAYING");
  await page.getByTestId("pause-btn").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("PAUSED");
  const paused = await output.evaluate(() => window.novaMediaElements.at(-1).currentTime);
  await output.waitForTimeout(300);
  expect(await output.evaluate(() => window.novaMediaElements.at(-1).currentTime)).toBeCloseTo(paused, 2);
  await page.getByTestId("resume-btn").click();
  await expect.poll(() => output.evaluate(() => window.novaMediaElements.at(-1).currentTime)).toBeGreaterThan(paused + 0.1);
  await page.getByTestId("stop-to-idle-btn").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("IDLE");
  expect(await output.evaluate(() => window.novaMediaElements.every((audio) => audio.paused))).toBe(true);
});

test("missing audio reports a failure and can be retried after the asset recovers", async ({ context, page, baseURL }) => {
  const { output } = await openScenario(context, page, baseURL);
  await output.route("**/nova/audio/Q01_1_intro.wav", (route) => route.abort());
  await page.getByTestId("play-row-btn-Q01_INTRO").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("BLOCKED");
  await output.unroute("**/nova/audio/Q01_1_intro.wav");
  await page.getByTestId("play-row-btn-Q01_INTRO").click();
  await expect.poll(() => output.evaluate(() => window.novaMediaElements.at(-1).currentTime)).toBeGreaterThan(0.1);
});

test("every ordinary voiced cue can finish and the next cue can speak", async ({ context, page, baseURL }) => {
  const { output } = await openScenario(context, page, baseURL);
  const scenes = await output.evaluate(async () => (await fetch("/nova/scenes_manifest.json")).json());
  // Complete the same venue checks required of a human operator.
  for (const gate of ["q05VenueReadyConfirmed", "q05SuccessDeviceStableConfirmed", "q05ManualSuccessWithoutServerConfirmed"]) {
    await page.getByTestId(`section5-gate-${gate}`).click();
    await expect.poll(() => output.evaluate((gate) => window.novaPlayerState.localGates[gate], gate)).toBe(true);
  }
  const alert = scenes.find((scene) => scene.id === "Q03_alert");
  const transmit = scenes.find((scene) => scene.id === "Q05_2_transmit");
  const cues = [
    ["Q01_INTRO", "Q01_1_intro"], ["Q01_POSITION", "Q01_3_position"],
    ["Q01_REPORT", "Q01_4_register"], ["Q02_ANALYSIS", "Q02_analysis"],
    ["Q03_WARNING", "Q03_alert", 0, alert.chunks[7].start],
    ["Q03_REPAIR", "Q03_alert", alert.chunks[7].start],
    ["Q04_TRACE", "Q04_trace"], ["Q05_SOURCE", "Q05_1_discovery"],
    ["Q05_SEND_GUIDE", "Q05_2_transmit", 0, transmit.chunks[2].start],
    ["Q05_SUCCESS", "Q05_3_complete"], ["Q06_ENDING", "Q06_ending"],
    ["Q01_INTRO", "Q01_1_intro"],
  ];
  for (const [cueId, sceneId, start = 0, end] of cues) {
    const scene = scenes.find((scene) => scene.id === sceneId);
    await page.getByTestId(`play-row-btn-${cueId}`).click();
    await expect(page.getByTestId("control-media-state"), `cue ${cueId}`).toHaveText("PLAYING");
    await expect.poll(() => output.evaluate(({ filename, start }) => {
      const audio = window.novaMediaElements.at(-1);
      return audio.src.endsWith(filename) && !audio.paused && audio.currentTime >= start && audio.currentTime < start + 3;
    }, { filename: scene.audio, start })).toBe(true);
    await output.evaluate((end) => { window.novaMediaElements.at(-1).currentTime = end - 0.08; }, end ?? scene.duration);
    await expect(page.getByTestId("control-media-state")).toHaveText("IDLE");
  }
});

test("silent effect finishes without rendering and ordinary voice still plays", async ({ context, page, baseURL }) => {
  const { output } = await openScenario(context, page, baseURL);
  await output.evaluate(() => { window.novaFreezeRendering = true; });
  await page.getByTestId("play-row-btn-Q05_EFFECT").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("PLAYING");
  await expect(page.getByTestId("control-media-state")).toHaveText("IDLE", { timeout: 20_000 });
  await page.getByTestId("play-row-btn-Q01_INTRO").click();
  await expect.poll(() => output.evaluate(() => window.novaMediaElements.at(-1)?.currentTime)).toBeGreaterThan(0.1);
});

test("warning lead-in is preserved and cancelled preparation cannot replace a new cue", async ({ context, page, baseURL }) => {
  const { output } = await openScenario(context, page, baseURL);
  const requestedAt = Date.now();
  await page.getByTestId("play-row-btn-Q03_WARNING").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("PREPARING");
  expect(await output.evaluate(() => window.novaMediaElements.every((audio) => audio.paused))).toBe(true);
  await expect(page.getByTestId("control-media-state")).toHaveText("PLAYING");
  expect(Date.now() - requestedAt).toBeGreaterThanOrEqual(2800);
  await page.getByTestId("stop-to-idle-btn").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("IDLE");
  await page.getByTestId("play-row-btn-Q03_WARNING").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("PREPARING");
  await page.getByTestId("stop-to-idle-btn").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("IDLE");
  await page.getByTestId("play-row-btn-Q01_INTRO").click();
  await expect(page.getByTestId("control-media-state")).toHaveText("PLAYING");
  await output.waitForTimeout(3300);
  expect(await output.evaluate(() => {
    const audio = window.novaMediaElements.at(-1);
    return window.novaPlayerState.activeCueId === "Q01_INTRO" && audio.src.endsWith("Q01_1_intro.wav") && !audio.paused;
  })).toBe(true);
});
