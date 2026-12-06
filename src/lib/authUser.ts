import type { User } from "@prisma/client";

const ROLE_TO_API = {
  Customer: "customer",
  ShopOwner: "shop_owner",
  Admin: "admin",
} as const;

const ADMIN_ROLE_TO_API = {
  SuperAdmin: "super_admin",
  FinanceAdmin: "finance_admin",
  VerificationOfficer: "verification_officer",
  SupportAdmin: "support_admin",
} as const;

export function toClientUser(user: User) {
  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    role: ROLE_TO_API[user.role],
    adminRole: user.adminRole ? ADMIN_ROLE_TO_API[user.adminRole] : undefined,
    status: user.status === "Suspended" ? "suspended" : "active",
    isVerified: user.isVerified,
    location: user.location,
    latitude: user.latitude,
    longitude: user.longitude,
    phone: user.phone,
    defaultAddress: user.defaultAddress,
    authProvider: user.authProvider,
    bio: user.bio,
    avatar: user.avatarUrl,
    lastActiveAt: user.lastActiveAt.toISOString(),
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}
