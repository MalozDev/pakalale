import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";

async function main() {
  const email = process.env.ADMIN_SEED_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_SEED_PASSWORD;
  if (!email || !password) throw new Error("Set ADMIN_SEED_EMAIL and ADMIN_SEED_PASSWORD before provisioning an administrator");
  if (password.length < 12) throw new Error("ADMIN_SEED_PASSWORD must be at least 12 characters");

  const existing = await prisma.user.findUnique({ where: { email } });
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.user.upsert({
    where: { email },
    create: {
      email,
      passwordHash,
      firstName: process.env.ADMIN_SEED_FIRST_NAME?.trim() || "Platform",
      lastName: process.env.ADMIN_SEED_LAST_NAME?.trim() || "Administrator",
      role: "Admin",
      adminRole: "SuperAdmin",
      status: "Active",
      isVerified: true,
      emailVerifiedAt: new Date(),
      authProvider: "email",
    },
    update: {
      passwordHash,
      role: "Admin",
      adminRole: "SuperAdmin",
      status: "Active",
      isVerified: true,
      emailVerifiedAt: new Date(),
      passwordChangedAt: new Date(),
    },
    select: { id: true, email: true, role: true },
  });
  console.log(JSON.stringify({ ok: true, id: user.id, email: user.email, role: user.role, promotedExisting: Boolean(existing) }));
}

main()
  .catch((error) => {
    console.error("Failed to provision administrator:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
