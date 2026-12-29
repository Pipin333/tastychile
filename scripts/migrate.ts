import { runMigrations } from "../src/lib/migrations";
import { closePool } from "../src/lib/db";

async function main() {
  console.log("[migrate] Ejecutando migraciones versionadas de Selva Alta...");
  const result = await runMigrations();
  if (result.applied.length === 0) {
    console.log(
      `[migrate] Base de datos actualizada (${result.alreadyApplied.length} migraciones ya aplicadas).`
    );
  } else {
    console.log("[migrate] Migraciones aplicadas:");
    for (const file of result.applied) {
      console.log(`  - ${file}`);
    }
  }
}

main()
  .catch((err) => {
    console.error("[migrate] Error:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
