import { defineConfig } from 'drizzle-kit';

/** Migrations for the SQLite store. A different dialect would get its own config and folder. */
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/infra/db/sqlite/schema/index.ts',
  out: './drizzle/sqlite',
  dbCredentials: { url: process.env.DATABASE_PATH ?? './data/hunts.db' },
});
