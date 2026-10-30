// The subset of the D1 API used by src/storage, on node:sqlite. batch() is one transaction.
const { DatabaseSync } = require("node:sqlite");
const { readdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");

function fakeD1(db) {
	const statement = (sql, values = []) => ({
		sql, values,
		bind: (...next) => statement(sql, next),
		first: async () => db.prepare(sql).get(...values) ?? null,
		all: async () => ({ results: db.prepare(sql).all(...values) }),
		run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...values).changes) } }),
	});
	return {
		prepare: (sql) => statement(sql),
		batch: async (statements) => {
			db.exec("BEGIN");
			try {
				const results = statements.map(({ sql, values }) => ({ meta: { changes: Number(db.prepare(sql).run(...values).changes) } }));
				db.exec("COMMIT");
				return results;
			} catch (error) { db.exec("ROLLBACK"); throw error; }
		},
	};
}

/** An in-memory database with every migration applied. */
function migratedDatabase() {
	const db = new DatabaseSync(":memory:");
	const migrations = join(__dirname, "../../migrations");
	for (const name of readdirSync(migrations).filter((file) => file.endsWith(".sql")).sort()) {
		db.exec(readFileSync(join(migrations, name), "utf8"));
	}
	return db;
}

module.exports = { fakeD1, migratedDatabase };
