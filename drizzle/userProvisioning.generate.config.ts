import { defineConfig } from 'drizzle-kit';
// The global journal predates manually additive migrations. Scope generation to
// these two existing tables; baseline CREATE is never applied to the database.
export default defineConfig({
  schema: './drizzle/userProvisioning-generation/schema.ts',
  out: './drizzle/userProvisioning-generation/migrations',
  dialect: 'mysql',
});
