import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUserFromToken } from "@/lib/session";
import { homeForRole } from "@/lib/authRedirect";
import AdminShell from "@/components/admin/AdminShell";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const token = cookieStore.get("pakalale-session")?.value;
  const session = await getSessionUserFromToken(token);

  if (!session) {
    redirect("/login");
  }

  if (session.role !== "admin") {
    redirect(homeForRole(session.role));
  }

  return <AdminShell>{children}</AdminShell>;
}
