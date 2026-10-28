const test = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { readdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

test("degree migration preserves and isolates legacy values, while new sessions support signed degrees", () => {
  const db = new DatabaseSync(":memory:");
  try {
    const migrations = join(__dirname, "../migrations");
    // Every migration before 0004, whichever exist on this branch.
    for (const name of readdirSync(migrations).filter((file) => file.endsWith(".sql") && file < "0004").sort()) {
      db.exec(readFileSync(join(migrations, name), "utf8"));
    }
    const createSession = (id) => {
      db.prepare("INSERT INTO game_sessions VALUES (?, NULL, NULL, '2099', 'now', 'now')").run(id);
      db.prepare("INSERT INTO session_teams VALUES (?, 'A', 'now')").run(id);
    };
    createSession("old");
    const insert = db.prepare("INSERT INTO team_puzzle_configs (session_id, team_id, correct_wavelength, correct_sensitivity, correct_ra, correct_dec, correct_observation_yaw) VALUES (?, 'A', '590', 'High', ?, ?, 210)");
    insert.run("old", 12, 35);
    db.exec(readFileSync(join(migrations, "0004_coordinate_degrees.sql"), "utf8"));
    const old = db.prepare("SELECT correct_ra, correct_dec, coordinate_format FROM team_puzzle_configs WHERE session_id = ?").get("old");
    assert.deepEqual({ ...old }, { correct_ra: 12, correct_dec: 35, coordinate_format: "legacy" });
    createSession("new");
    db.prepare("INSERT INTO team_puzzle_configs (session_id, team_id, correct_wavelength, correct_sensitivity, correct_ra, correct_dec) VALUES (?, 'A', '590', 'High', ?, ?)").run("new", 200, -25);
    assert.equal(db.prepare("SELECT coordinate_format FROM team_puzzle_configs WHERE session_id = 'new'").get().coordinate_format, "degrees");
    const update = db.prepare("UPDATE team_puzzle_configs SET correct_ra=?, correct_dec=? WHERE session_id='new'");
    for (const [ra, dec] of [[-1, 0], [360, 0], [0, -91], [0, 91]]) assert.throws(() => update.run(ra, dec));
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});
