import fs from "node:fs";
import path from "node:path";

const migrationsDir = path.join(process.cwd(), "supabase", "migrations");
if (!fs.existsSync(migrationsDir)) {
  console.error("Missing supabase/migrations directory");
  process.exit(1);
}

const files = fs
  .readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql"))
  .sort();

if (files.length === 0) {
  console.error("No SQL migration files found");
  process.exit(1);
}

const seenPrefixes = new Set();
let prevPrefix = "";

for (const file of files) {
  const match = /^(\d{14})_[a-z0-9_]+\.sql$/.exec(file);
  if (!match) {
    console.error(`Invalid migration filename format: ${file} (expected YYYYMMDDHHMMSS_name.sql)`);
    process.exit(1);
  }
  const prefix = match[1];
  if (seenPrefixes.has(prefix) || prefix <= prevPrefix) {
    console.error(`Non-sequential or duplicate migration timestamp: ${file}`);
    process.exit(1);
  }
  seenPrefixes.add(prefix);
  prevPrefix = prefix;
}

console.log(`Validated ${files.length} sequential SQL migrations.`);
