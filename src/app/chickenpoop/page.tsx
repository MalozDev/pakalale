import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUserFromToken } from "@/lib/session";
import { homeForRole } from "@/lib/authRedirect";
import AdminLoginClient from "@/components/admin/AdminLoginClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Sign In — Pakalale",
  robots: { index: false, follow: false },
};

export default async function AdminLoginEndpointPage() {
  const cookieStore = await cookies();
  const token = cookieStore.get("pakalale-session")?.value;
  const session = await getSessionUserFromToken(token);

  if (session) {
    if (session.role === "admin") {
      redirect("/admin");
    }
    redirect(homeForRole(session.role));
  }

  return <AdminLoginClient />;
}
