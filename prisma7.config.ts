
import { config } from "dotenv";
import { defineConfig } from "@prisma/prisma7/config";

// Load local environment variables without exposing them.
config({ path: [".env.local", ".env"] });

export default defineConfig({
  schema: "prisma/schema.prisma",

  migrations: {
    path: "prisma/migrations",
  },

  datasource: {
    // Direct Neon connection for Prisma migrations.
    url: process.env["DATABASE_URL_UNPOOLED"],
  },
});
