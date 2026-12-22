/* Deletes the local development database (.data/). Does nothing to a DATABASE_URL (Neon) database. */
import fs from "node:fs";
import path from "node:path";
import { ROOT, config } from "./config.js";

if (config.databaseUrl) {
  console.log("DATABASE_URL is set. Refusing to touch a remote database. Reset it from the Neon console instead.");
  process.exit(1);
}
fs.rmSync(path.join(ROOT, ".data"), { recursive: true, force: true });
console.log("Local database removed. It will be recreated and re-seeded on the next start.");
