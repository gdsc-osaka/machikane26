const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const initialSchema = readFileSync(resolve(__dirname, "../migrations/0000_create_initial_schema.sql"), "utf8");
const migration = readFileSync(resolve(__dirname, "../migrations/0006_create_shared_game_puzzle_configs.sql"), "utf8");
const productionSeed = readFileSync(resolve(__dirname, "../migrations/0007_seed_shared_game_puzzle_config.sql"), "utf8");
const insertAnswer = `INSERT INTO game_puzzle_configs
  (id, correct_observation_yaw, correct_wavelength, correct_sensitivity, correct_ra, correct_dec)
  VALUES (?, ?, ?, ?, ?, ?)`;

function database(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(initialSchema);
  return db;
}

for (const existingAnswers of [null, [1, 90, 450, "Low", 12, 35]]) {
  test(`production seed installs shared answers ${existingAnswers ? "over an existing setup row" : "on an empty table"} and can be reapplied`, (t) => {
    const db = database(t);
    db.exec(migration);
    if (existingAnswers) db.prepare(insertAnswer).run(...existingAnswers);

    db.exec(productionSeed);
    db.exec(productionSeed);

    assert.deepEqual(db.prepare("SELECT * FROM game_puzzle_configs").all().map((row) => ({ ...row })), [{
      id: 1,
      correct_observation_yaw: 210,
      correct_wavelength: 590,
      correct_sensitivity: "High",
      correct_ra: 217,
      correct_dec: -62,
    }]);
  });
}

test("shared config migration preserves legacy answers and requires an explicit shared seed", (t) => {
  const db = database(t);
  db.exec(`INSERT INTO game_sessions VALUES ('old-session', NULL, NULL, '2027-01-01', '2026-10-28', '2026-10-28');
    INSERT INTO session_teams VALUES ('old-session', 'A', '2026-10-28'), ('old-session', 'B', '2026-10-28');
    INSERT INTO team_puzzle_configs VALUES ('old-session', 'A', '590', 'High', 12, 35),
      ('old-session', 'B', '450', 'Low', 13, 36);`);
  const oldAnswers = db.prepare("SELECT * FROM team_puzzle_configs ORDER BY team_id").all();

  db.exec(migration);

  assert.deepEqual(db.prepare("SELECT * FROM team_puzzle_configs ORDER BY team_id").all(), oldAnswers);
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM game_puzzle_configs").get().count, 0);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
});

test("one shared answer works without a session and survives deleting sessions", (t) => {
  const db = database(t);
  db.exec(migration);
  db.prepare(insertAnswer).run(1, 210, 590, "High", 180, -35);
  assert.deepEqual(db.prepare("PRAGMA foreign_key_list(game_puzzle_configs)").all(), []);

  db.exec(`INSERT INTO game_sessions VALUES ('new-session', NULL, NULL, '2027-01-01', '2026-10-28', '2026-10-28');
    INSERT INTO session_teams VALUES ('new-session', 'A', '2026-10-28'), ('new-session', 'B', '2026-10-28');`);
  const matches = db.prepare(`SELECT team_id FROM session_teams
    CROSS JOIN game_puzzle_configs WHERE id = 1 AND correct_ra = 180 AND correct_dec = -35 ORDER BY team_id`).all();
  assert.deepEqual(matches.map((row) => row.team_id), ["A", "B"]);

  db.exec("DELETE FROM session_teams; DELETE FROM game_sessions;");
  assert.equal(db.prepare("SELECT correct_dec FROM game_puzzle_configs WHERE id = 1").get().correct_dec, -35);
  assert.throws(() => db.prepare(insertAnswer).run(2, 210, 590, "High", 180, -35));
  assert.throws(() => db.prepare(insertAnswer).run(1, 210, 590, "High", 180, -35));

  db.exec("UPDATE game_puzzle_configs SET correct_ra = 181 WHERE id = 1");
  assert.equal(db.prepare("SELECT correct_ra FROM game_puzzle_configs WHERE id = 1").get().correct_ra, 181);
});

test("shared answers enforce signed integer degrees and valid puzzle choices", (t) => {
  const db = database(t);
  db.exec(migration);
  const insert = db.prepare(insertAnswer);
  for (const [yaw, ra, dec] of [[0, 0, -90], [360, 359, 90]]) {
    insert.run(1, yaw, 590, "High", ra, dec);
    db.exec("DELETE FROM game_puzzle_configs");
  }
  for (const values of [
    [1, -1, 590, "High", 180, -35],
    [1, 361, 590, "High", 180, -35],
    [1, 210, 591, "High", 180, -35],
    [1, 210, 590, "Unknown", 180, -35],
    [1, 210, 590, "High", -1, -35],
    [1, 210, 590, "High", 360, -35],
    [1, 210, 590, "High", 180, -91],
    [1, 210, 590, "High", 180, 91],
    [1, 210.5, 590, "High", 180, -35],
    [1, 210, 590, "High", 180.5, -35],
    [1, 210, 590, "High", 180, -35.5],
    [1, 210, 590, "High", null, -35],
    [1, 210, 590, "High", 180, null],
  ]) {
    assert.throws(() => insert.run(...values));
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM game_puzzle_configs").get().count, 0);
});
