import dotenv from "dotenv";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import User from "../src/models/User";

dotenv.config({ path: ".env", override: true });

const MONGODB_URI = process.env.MONGODB_URI || "mongodb://localhost:27017/pakalale";

const ADMIN_EMAIL = "nchimunyaproject@gmail.com";
const ADMIN_PASSWORD = process.env.ADMIN_SEED_PASSWORD || "77Nchimunya77";

async function createAdmin() {
  try {
    await mongoose.connect(MONGODB_URI);

    const hashedPassword = await bcrypt.hash(ADMIN_PASSWORD, 12);
    const email = ADMIN_EMAIL.trim().toLowerCase();

    const admin = await User.findOneAndUpdate(
      { email },
      {
        $set: {
          email,
          password: hashedPassword,
          firstName: "Nchimunya",
          lastName: "Admin",
          role: "admin",
          adminRole: "super_admin",
          status: "active",
          isVerified: true,
          emailVerified: true,
          authProvider: "email",
        },
      },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
    );

    console.log(
      JSON.stringify({
        ok: true,
        id: admin._id.toString(),
        email: admin.email,
        role: admin.role,
        isVerified: admin.isVerified,
        emailVerified: admin.emailVerified,
      })
    );
  } catch (error) {
    console.error("Failed to create admin user:", error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

createAdmin();
