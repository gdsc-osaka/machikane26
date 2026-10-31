import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
const load = createRequire(import.meta.url);
const { startHardwareSettingsDraft, syncHardwareSettingsDraft, hardwareSettingsConflict } = load("../src/features/staff/components/hardware-settings.ts");

test("an untouched Hardware form follows another Staff update", () => {
  const initial = { soundClientId: "sound", ledClientId: "led" };
  const latest = { ...initial, ledClientId: "new-led" };
  const result = syncHardwareSettingsDraft(startHardwareSettingsDraft(initial), latest);
  assert.deepEqual(result.configuration, latest);
  assert.deepEqual(result.expectedConfiguration, latest);
  assert.equal(hardwareSettingsConflict(result, latest), false);
});

test("an edited Hardware form retains its input and original comparison value until explicitly reloaded", () => {
  const initial = { soundClientId: "sound", ledClientId: "led" };
  const editing = { ...startHardwareSettingsDraft(initial), configuration: { ...initial, soundClientId: "draft-sound" } };
  const latest = { ...initial, ledClientId: "new-led" };
  assert.equal(syncHardwareSettingsDraft(editing, latest), editing);
  assert.equal(hardwareSettingsConflict(editing, latest), true);
  assert.deepEqual(editing.configuration, { soundClientId: "draft-sound", ledClientId: "led" });
  const reloaded = startHardwareSettingsDraft(latest);
  assert.equal(hardwareSettingsConflict(reloaded, latest), false);
  assert.deepEqual(reloaded.configuration, latest);
});
