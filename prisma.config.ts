import "dotenv/config";
import { defineConfig } from "prisma/config";

/**
 * Supabase provides two connection strings:
 *
 * - `DATABASE_URL` — the pooled connection (pgbouncer, port 6543) the app uses
 *   at runtime, so each serverless invocation does not exhaust Postgres slots.
 * - `DIRECT_URL` — the direct/session connection (port 5432) used by migration
 *   and introspection commands, which cannot run through a transaction pooler.
 */
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "prisma/seed.ts",
  },
  datasource: {
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "",
  },
});
