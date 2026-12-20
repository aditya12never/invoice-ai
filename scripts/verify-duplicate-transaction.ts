import { prisma } from "../src/db";
import { Prisma } from "../src/generated/prisma/client";

async function main() {
  const invoiceCount = await prisma.$transaction(
    (transaction) => transaction.invoice.count(),
    {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      maxWait: 10000,
      timeout: 20000,
    }
  );

  console.log(
    `Serializable Neon transaction succeeded; ${invoiceCount} invoice records read without writes.`
  );
}

main()
  .catch((error) => {
    console.error("Serializable Neon transaction check failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
