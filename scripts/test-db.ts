
import { config } from "dotenv";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "../src/generated/prisma/client";

config({ path: [".env.local", ".env"] });

async function main() {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("DATABASE_URL is missing.");
  }

  const adapter = new PrismaNeon({ connectionString });
  const prisma = new PrismaClient({ adapter });

  try {
    const result = await prisma.$queryRaw<
      { version: string; database_name: string }[]
    >`
      SELECT
        version()::text AS version,
        current_database()::text AS database_name
    `;

    console.log("Neon connection successful!");
    console.log("PostgreSQL:", result[0].version);
    console.log("Database:", result[0].database_name);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error("Database connection failed:", error);
  process.exit(1);
});
