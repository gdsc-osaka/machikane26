const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const ts = require("typescript");

test("development and production use one Worker with the existing D1 binding and no public test HTTP trigger", () => {
  const { config, error } = ts.parseConfigFileTextToJson("wrangler.jsonc", readFileSync(resolve(__dirname, "../wrangler.jsonc"), "utf8"));
  assert.equal(error, undefined);
  assert.equal(config.env, undefined);
  assert.equal(config.name, "machikane26-game-server");
  assert.equal(config.main, "src/index.ts");
  assert.equal(config.workers_dev, true);
  assert.equal(config.preview_urls, false);
  assert.deepEqual(config.routes, []);
  assert.deepEqual(config.d1_databases, [{ binding: "game_server_db", database_name: "game-server-db", database_id: "5d5845a7-88e9-4dff-bb9a-03f0847a586a" }]);
  assert.equal(config.vars.TEST_SIGNAL_ENABLED, "false");
  assert.equal(config.vars.APP_ENV, "production");
  assert.equal(Object.hasOwn(config.vars, "AR_DEVICE_TOKEN"), false);
  assert.deepEqual(config.durable_objects.bindings, [{ name: "GAME_STATE", class_name: "GameState" }]);
  assert.deepEqual(config.migrations, [{ new_sqlite_classes: ["GameState"], tag: "v1" }]);
  const scripts = JSON.parse(readFileSync(resolve(__dirname, "../package.json"), "utf8")).scripts;
  assert.equal(scripts.deploy, "wrangler deploy --secrets-file .wrangler/game-server.secrets.json");
  assert.equal(scripts["deploy:ar-cloud"], undefined);
});
