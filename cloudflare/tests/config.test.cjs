const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const ts = require("typescript");

test("unified deployment targets the existing Web Worker/domain and D1 without test credentials", () => {
  const { config, error } = ts.parseConfigFileTextToJson("wrangler.jsonc",
    readFileSync(resolve(__dirname, "../../wrangler.jsonc"), "utf8"));
  assert.equal(error, undefined);
  assert.equal(config.name, "machikane26");
  assert.equal(config.main, "cloudflare/worker.ts");
  assert.deepEqual(config.routes, [{ pattern: "machi26.gdgoc-osaka.jp", custom_domain: true }]);
  const { AR_INTEGRATION_SESSION_ID, ...publicVars } = config.vars;
  assert.match(AR_INTEGRATION_SESSION_ID, /^[A-Za-z0-9_-]{1,64}$/);
  assert.deepEqual(publicVars, { APP_ENV: "production" });
  assert.equal(config.keep_vars, true);
  assert.equal(config.preview_urls, false);
  assert.equal(config.assets.directory, "./apps/web/.open-next/assets");
  assert.ok(config.assets.run_worker_first.includes("/ws"));
  assert.ok(config.assets.run_worker_first.includes("/after-story"));
  assert.ok(config.assets.run_worker_first.includes("/after-story/*"));
  assert.deepEqual(config.services, [{ binding: "WORKER_SELF_REFERENCE", service: config.name }]);
  assert.deepEqual(config.durable_objects.bindings, [
    { name: "GAME_STATE", class_name: "GameState" },
    { name: "DEVICE_MANAGER", class_name: "DeviceManager" },
    { name: "HARDWARE_HUB", class_name: "HardwareHub" },
    { name: "RESERVATION_DESK", class_name: "ReservationDesk" },
  ]);
  assert.deepEqual(config.migrations, [
    { tag: "v1", new_sqlite_classes: ["GameState"] },
    { tag: "v2", new_sqlite_classes: ["DeviceManager"] },
    { tag: "v3", new_sqlite_classes: ["HardwareHub"] },
    { tag: "v4", new_sqlite_classes: ["ReservationDesk"] },
  ]);
  assert.deepEqual(config.d1_databases, [{ binding: "game_server_db", database_name: "game-server-db",
    database_id: "5d5845a7-88e9-4dff-bb9a-03f0847a586a", migrations_dir: "apps/game-server/migrations" }]);
  const scripts = JSON.parse(readFileSync(resolve(__dirname, "../../package.json"), "utf8")).scripts;
  assert.equal(scripts["deploy:cloudflare"].includes("secrets-file"), false);
});
