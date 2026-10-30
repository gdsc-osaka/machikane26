const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const ts = require("typescript");

test("standalone local config preserves bindings; deployment delegates to the unified Worker", () => {
  const { config, error } = ts.parseConfigFileTextToJson("wrangler.jsonc", readFileSync(resolve(__dirname, "../wrangler.jsonc"), "utf8"));
  assert.equal(error, undefined);
  assert.equal(config.env, undefined);
  assert.equal(config.name, "machikane26-game-server");
  assert.equal(config.main, "src/index.ts");
  assert.equal(config.workers_dev, true);
  assert.equal(config.preview_urls, false);
  assert.deepEqual(config.routes, []);
  assert.deepEqual(config.d1_databases, [{ binding: "game_server_db", database_name: "game-server-db", database_id: "5d5845a7-88e9-4dff-bb9a-03f0847a586a" }]);
  assert.equal(Object.hasOwn(config.vars, "TEST_SIGNAL_ENABLED"), false);
  assert.equal(config.vars.APP_ENV, "production");
  assert.equal(Object.hasOwn(config.vars, "AR_DEVICE_TOKEN"), false);
  assert.deepEqual(config.durable_objects.bindings, [
    { name: "GAME_STATE", class_name: "GameState" },
    { name: "DEVICE_MANAGER", class_name: "DeviceManager" },
    { name: "HARDWARE_HUB", class_name: "HardwareHub" },
    { name: "RESERVATION_DESK", class_name: "ReservationDesk" },
  ]);
  assert.deepEqual(config.migrations, [
    { new_sqlite_classes: ["GameState"], tag: "v1" },
    { new_sqlite_classes: ["DeviceManager"], tag: "v2" },
    { new_sqlite_classes: ["HardwareHub"], tag: "v3" },
    { new_sqlite_classes: ["ReservationDesk"], tag: "v4" },
  ]);
  const scripts = JSON.parse(readFileSync(resolve(__dirname, "../package.json"), "utf8")).scripts;
  assert.equal(scripts.deploy, "npm --prefix ../.. run deploy:cloudflare");
  assert.equal(Object.hasOwn(scripts, "prepare:cloud"), false);
  const fixture = ts.parseConfigFileTextToJson("tests/wrangler.jsonc", readFileSync(resolve(__dirname, "wrangler.jsonc"), "utf8"));
  assert.equal(fixture.error, undefined);
  assert.equal(fixture.config.main, "worker-entry.ts");
  assert.equal(fixture.config.workers_dev, false);
  assert.equal(fixture.config.preview_urls, false);
  assert.deepEqual(fixture.config.routes, []);
  assert.deepEqual(fixture.config.durable_objects.bindings, [
    { name: "GAME_STATE", class_name: "GameState" },
    { name: "DEVICE_MANAGER", class_name: "DeviceManager" },
    { name: "HARDWARE_HUB", class_name: "HardwareHub" },
    { name: "RESERVATION_DESK", class_name: "ReservationDesk" },
  ]);
  assert.deepEqual(fixture.config.migrations, [
    { new_sqlite_classes: ["GameState"], tag: "v1" },
    { new_sqlite_classes: ["DeviceManager"], tag: "v2" },
    { new_sqlite_classes: ["HardwareHub"], tag: "v3" },
    { new_sqlite_classes: ["ReservationDesk"], tag: "v4" },
  ]);
  assert.notEqual(config.main, fixture.config.main);
});
