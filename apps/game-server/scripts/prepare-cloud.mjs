import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";

const directory = new URL("../.wrangler/", import.meta.url);
const target = new URL("game-server.secrets.json", directory);
const legacy = new URL("ar-integration.secrets.json", directory);
function validate(secrets) {
  if (Object.keys(secrets).length !== 1 || !/^[a-f0-9]{64}$/.test(secrets.AR_DEVICE_TOKEN ?? "")) {
    throw new Error("Existing secret file has an unexpected format. It was not overwritten.");
  }
  return secrets;
}
await mkdir(directory, { recursive: true });
let secrets;
try { secrets = validate(JSON.parse(await readFile(legacy, "utf8"))); }
catch (error) {
  if (error.code !== "ENOENT") throw error;
  secrets = { AR_DEVICE_TOKEN: randomBytes(32).toString("hex") };
}
try {
  await writeFile(target, JSON.stringify(secrets, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  console.log("Prepared .wrangler/game-server.secrets.json (Git-ignored). Existing legacy token is reused when available; share it privately.");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  validate(JSON.parse(await readFile(target, "utf8")));
  console.log("Keeping the existing game-server secret; no token rotation was performed.");
}
