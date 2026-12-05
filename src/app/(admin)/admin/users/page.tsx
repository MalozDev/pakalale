"use client";

import { useState, useEffect, useCallback } from "react";
import toast from "react-hot-toast";
import {
  Users,
  Search,
  Loader2,
  Shield,
  Store,
  UserCheck,
  Trash2,
  Download,
  UserPlus,
  Ban,
  RotateCcw,
  X,
  Package,
  Receipt,
  Activity,
  UserMinus,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useAuthStore } from "@/store/authStore";
import { ADMIN_ROLE_LABELS, hasAdminPermission } from "@/lib/adminPermissions";
import { formatTimeAgo } from "@/lib/formatTime";

interface UserData {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: "customer" | "shop_owner" | "admin";
  adminRole?: "super_admin" | "finance_admin" | "verification_officer" | "support_admin";
  status: "active" | "suspended";
  suspendedReason?: string;
  avatar?: string;
  isVerified: boolean;
  location: string;
  phone: string;
  lastActiveAt?: string;
  shopName?: string;
  shopStatus?: string;
  createdAt: string;
}

interface UserDossier {
  user: UserData & { bio?: string; defaultAddress?: string };
  shops: Array<{ id: string; name: string; status: string; locationId?: string; totalSales: number; totalRevenue: number }>;
  products: Array<{ id: string; name: string; category: string; price: number; stock: number; soldCount: number; views: number }>;
  orders: Array<{ id: string; reference: string; shopName: string; total: number; status: string; paymentMethod: string; createdAt: string }>;
  recentSearches: Array<{ query: string; locationId?: string; timestamp: string }>;
  adminHistory: Array<{ id: string; action: string; adminName: string; createdAt: string }>;
}

interface Summary {
  totalUsers: number;
  activeUsers: number;
  suspendedUsers: number;
  newUsers7d: number;
  customers: number;
  shopOwners: number;
  admins: number;
}

export default function AdminUsersPage() {
  const { user } = useAuthStore();
  const isSuperAdmin = (user?.adminRole || "super_admin") === "super_admin";
  const canWrite = hasAdminPermission(user?.adminRole, "users:write");

  const [users, setUsers] = useState<UserData[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [selectedUser, setSelectedUser] = useState<UserData | null>(null);
  const [dossier, setDossier] = useState<UserDossier | null>(null);
  const [dossierLoading, setDossierLoading] = useState(false);
  const [suspendReason, setSuspendReason] = useState("");
  const [actionLoading, setActionLoading] = useState<string | null>(null);

  // Add Administrator modal
  const [addAdminOpen, setAddAdminOpen] = useState(false);
  const [newAdmin, setNewAdmin] = useState({
    email: "",
    firstName: "",
    lastName: "",
    password: "",
    adminRole: "support_admin",
  });
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const buildParams = useCallback(() => {
    const params = new URLSearchParams({ page: String(page), limit: "20" });
    if (roleFilter !== "all") params.set("role", roleFilter);
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (searchQuery) params.set("search", searchQuery);
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    return params;
  }, [page, roleFilter, statusFilter, searchQuery, dateFrom, dateTo]);

  useEffect(() => {
    let active = true;
    fetch(`/api/admin/users?${buildParams()}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setUsers(data.users || []);
        setSummary(data.summary || null);
        setTotalPages(data.totalPages || 1);
        setTotal(data.total || 0);
      })
      .catch(() => {
        if (active) toast.error("Failed to fetch users");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [buildParams, reloadTick]);

  const openUserDossier = async (u: UserData) => {
    setSelectedUser(u);
    setDossier(null);
    setDossierLoading(true);
    setSuspendReason("");
    try {
      const res = await fetch(`/api/admin/users?detailUserId=${u.id}`);
      if (res.ok) {
        const data = await res.json();
        setDossier(data.detail || null);
      }
    } catch {
      // Keep basic user modal
    } finally {
      setDossierLoading(false);
    }
  };

  const handleAction = async (
    targetUserId: string,
    action: string,
    value?: string,
    reason?: string
  ) => {
    setActionLoading(targetUserId);
    try {
      const res = await fetch("/api/admin/users", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId, action, value, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update user");
      toast.success("Account updated");
      setSelectedUser(null);
      setReloadTick((t) => t + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update user");
    } finally {
      setActionLoading(null);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingAdmin(true);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newAdmin),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add administrator");
      toast.success(data.promoted ? "User promoted to administrator" : "Administrator added");
      setAddAdminOpen(false);
      setNewAdmin({ email: "", firstName: "", lastName: "", password: "", adminRole: "support_admin" });
      setReloadTick((t) => t + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add administrator");
    } finally {
      setCreatingAdmin(false);
    }
  };

  const exportCsv = () => {
    const params = buildParams();
    params.set("format", "csv");
    window.open(`/api/admin/users?${params.toString()}`, "_blank");
  };

  const roleConfig: Record<string, { label: string; color: string; icon: React.ElementType }> = {
    admin: { label: "Admin", color: "text-red-500 bg-red-500/10", icon: Shield },
    shop_owner: { label: "Shop Owner", color: "text-brand bg-primary/10", icon: Store },
    customer: { label: "Customer", color: "text-blue-500 bg-blue-500/10", icon: UserCheck },
  };

  return (
    <div className="p-4 sm:p-6 space-y-4 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <Users className="h-5 w-5 text-brand" />
            User &amp; Admin Management
          </h1>
          <p className="text-xs text-muted-foreground">
            Manage buyers, sellers, verification standings, and administrator permissions ({total} shown)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isSuperAdmin && (
            <Button size="sm" onClick={() => setAddAdminOpen(true)}>
              <UserPlus className="h-3.5 w-3.5 mr-1.5" />
              Add Administrator
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={exportCsv}>
            <Download className="h-3.5 w-3.5 mr-1.5" />
            Export CSV
          </Button>
        </div>
      </div>

      {/* Summary KPIs */}
      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
          <Card><CardContent className="p-3"><p className="text-[10px] text-muted-foreground">Total Users</p><p className="text-lg font-bold">{summary.totalUsers}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-[10px] text-muted-foreground">Active</p><p className="text-lg font-bold text-emerald-600">{summary.activeUsers}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-[10px] text-muted-foreground">Suspended</p><p className="text-lg font-bold text-destructive">{summary.suspendedUsers}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-[10px] text-muted-foreground">New (7d)</p><p className="text-lg font-bold text-brand">{summary.newUsers7d}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-[10px] text-muted-foreground">Buyers</p><p className="text-lg font-bold">{summary.customers}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-[10px] text-muted-foreground">Sellers</p><p className="text-lg font-bold">{summary.shopOwners}</p></CardContent></Card>
          <Card><CardContent className="p-3"><p className="text-[10px] text-muted-foreground">Admins</p><p className="text-lg font-bold text-red-500">{summary.admins}</p></CardContent></Card>
        </div>
      )}

      {/* Search & Filters */}
      <Card>
        <CardContent className="p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="relative lg:col-span-2">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search name, email, phone, or user ID..."
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
              className="pl-9"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
            className="h-9 rounded-md border border-input bg-background px-3 text-xs"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
          <Input
            type="date"
            value={dateFrom}
            onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
            className="text-xs"
            aria-label="Registered after"
          />
          <Input
            type="date"
            value={dateTo}
            onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
            className="text-xs"
            aria-label="Registered before"
          />
        </CardContent>
      </Card>

      {/* Role Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {(["all", "customer", "shop_owner", "admin"] as const).map((role) => {
          const cfg = role !== "all" ? roleConfig[role] : null;
          const Icon = cfg?.icon || Users;
          return (
            <button
              key={role}
              onClick={() => { setRoleFilter(role); setPage(1); }}
              className={`shrink-0 px-3 py-1.5 rounded-full text-[11px] font-medium transition-colors flex items-center gap-1 ${
                roleFilter === role
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:bg-muted/80"
              }`}
            >
              <Icon className="h-3 w-3" />
              {role === "all" ? "All" : cfg?.label || role}
            </button>
          );
        })}
      </div>

      {/* User List */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-brand" />
        </div>
      ) : users.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">
          <Users className="h-10 w-10 mx-auto mb-3 opacity-50" />
          <p className="text-sm font-medium">No users found</p>
        </div>
      ) : (
        <div className="space-y-2">
          {users.map((u) => {
            const cfg = roleConfig[u.role] || roleConfig.customer;
            const Icon = cfg.icon;
            return (
              <Card
                key={u.id}
                className="bg-card border-border hover:border-primary/30 transition-colors cursor-pointer"
                onClick={() => openUserDossier(u)}
              >
                <CardContent className="p-3.5">
                  <div className="flex items-center gap-3">
                    <Avatar className="h-10 w-10 shrink-0">
                      <AvatarImage src={u.avatar} alt={u.firstName} />
                      <AvatarFallback className="bg-muted text-xs font-bold">
                        {u.firstName?.charAt(0)}{u.lastName?.charAt(0)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
                        <h3 className="font-semibold text-sm truncate">
                          {u.firstName} {u.lastName}
                        </h3>
                        <Badge variant="secondary" className={`text-[9px] shrink-0 ${cfg.color}`}>
                          <Icon className="h-2.5 w-2.5 mr-0.5" />
                          {u.role === "admin" && u.adminRole
                            ? ADMIN_ROLE_LABELS[u.adminRole]
                            : cfg.label}
                        </Badge>
                        {u.status === "suspended" && (
                          <Badge variant="destructive" className="text-[9px]">Suspended</Badge>
                        )}
                        {u.isVerified && (
                          <Badge variant="secondary" className="text-[9px] bg-emerald-500/10 text-emerald-500">
                            Verified
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {u.email} {u.phone ? `· ${u.phone}` : ""} · ID: {u.id.slice(-8)}
                      </p>
                      <div className="flex items-center gap-2 text-[10px] text-muted-foreground mt-0.5">
                        {u.location && <span>{u.location}</span>}
                        {u.shopName && (
                          <span>
                            · Verification: {u.shopName} ({u.shopStatus || "pending"})
                          </span>
                        )}
                        <span>· Joined {formatTimeAgo(u.createdAt)}</span>
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          <span className="text-xs text-muted-foreground">Page {page} of {totalPages}</span>
          <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      )}

      {/* User Detail Dossier Modal */}
      {selectedUser && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedUser(null)}
        >
          <div
            className="bg-card rounded-t-xl sm:rounded-xl w-full sm:max-w-xl max-h-[92vh] overflow-y-auto p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <Avatar className="h-14 w-14">
                  <AvatarImage src={selectedUser.avatar} alt={selectedUser.firstName} />
                  <AvatarFallback className="bg-muted text-lg font-bold">
                    {selectedUser.firstName?.charAt(0)}{selectedUser.lastName?.charAt(0)}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <h2 className="font-bold">{selectedUser.firstName} {selectedUser.lastName}</h2>
                  <p className="text-xs text-muted-foreground">{selectedUser.email}</p>
                  <p className="text-[10px] text-muted-foreground font-mono">ID: {selectedUser.id}</p>
                  <div className="flex flex-wrap items-center gap-1 mt-1">
                    <Badge variant="secondary" className={`text-[9px] ${roleConfig[selectedUser.role]?.color || ""}`}>
                      {roleConfig[selectedUser.role]?.label || selectedUser.role}
                    </Badge>
                    {selectedUser.role === "admin" && selectedUser.adminRole && (
                      <Badge variant="outline" className="text-[9px]">
                        {ADMIN_ROLE_LABELS[selectedUser.adminRole]}
                      </Badge>
                    )}
                    <Badge
                      variant="secondary"
                      className={`text-[9px] ${
                        selectedUser.status === "suspended"
                          ? "bg-destructive/10 text-destructive"
                          : "bg-emerald-500/10 text-emerald-600"
                      }`}
                    >
                      {selectedUser.status === "suspended" ? "Suspended" : "Active"}
                    </Badge>
                  </div>
                </div>
              </div>
              <button onClick={() => setSelectedUser(null)} className="p-1 rounded hover:bg-muted">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="p-2 bg-muted/50 rounded-lg">
                <p className="text-[10px] text-muted-foreground">Location</p>
                <p className="font-medium truncate">{selectedUser.location || "Not set"}</p>
              </div>
              <div className="p-2 bg-muted/50 rounded-lg">
                <p className="text-[10px] text-muted-foreground">Phone</p>
                <p className="font-medium truncate">{selectedUser.phone || "Not set"}</p>
              </div>
              <div className="p-2 bg-muted/50 rounded-lg">
                <p className="text-[10px] text-muted-foreground">Last Active</p>
                <p className="font-medium">{selectedUser.lastActiveAt ? formatTimeAgo(selectedUser.lastActiveAt) : "Never"}</p>
              </div>
              <div className="p-2 bg-muted/50 rounded-lg">
                <p className="text-[10px] text-muted-foreground">Joined</p>
                <p className="font-medium">{formatTimeAgo(selectedUser.createdAt)}</p>
              </div>
            </div>

            {/* Verification Section (renamed from "Shop") */}
            {selectedUser.shopName && (
              <div className="p-3 bg-primary/5 border border-primary/20 rounded-lg">
                <p className="text-[10px] font-semibold text-muted-foreground mb-1">Verification</p>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium">{selectedUser.shopName}</p>
                  <Badge
                    variant="secondary"
                    className={`text-[9px] capitalize ${
                      selectedUser.shopStatus === "verified"
                        ? "bg-emerald-500/10 text-emerald-500"
                        : selectedUser.shopStatus === "rejected" || selectedUser.shopStatus === "suspended"
                        ? "bg-destructive/10 text-destructive"
                        : "bg-orange-500/10 text-orange-500"
                    }`}
                  >
                    {selectedUser.shopStatus === "pending"
                      ? "Pending Verification"
                      : selectedUser.shopStatus || "Pending Verification"}
                  </Badge>
                </div>
              </div>
            )}

            {/* Detailed Activity & History */}
            {dossierLoading ? (
              <div className="flex items-center justify-center py-4">
                <Loader2 className="h-5 w-5 animate-spin text-brand" />
              </div>
            ) : dossier && (
              <div className="space-y-3">
                {dossier.products.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold flex items-center gap-1.5">
                      <Package className="h-3.5 w-3.5 text-brand" />
                      Listed Products ({dossier.products.length})
                    </p>
                    <div className="max-h-32 overflow-y-auto rounded-lg border border-border divide-y divide-border text-xs">
                      {dossier.products.map((p) => (
                        <div key={p.id} className="px-3 py-1.5 flex items-center justify-between">
                          <span className="truncate">{p.name} ({p.category})</span>
                          <span className="text-muted-foreground shrink-0">K{p.price} · {p.soldCount} sold</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {dossier.orders.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold flex items-center gap-1.5">
                      <Receipt className="h-3.5 w-3.5 text-brand" />
                      Transaction History ({dossier.orders.length})
                    </p>
                    <div className="max-h-32 overflow-y-auto rounded-lg border border-border divide-y divide-border text-xs">
                      {dossier.orders.map((o) => (
                        <div key={o.id} className="px-3 py-1.5 flex items-center justify-between">
                          <span className="truncate">{o.reference} · {o.shopName}</span>
                          <span className="shrink-0 font-medium">K{o.total} ({o.status})</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {dossier.recentSearches.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-semibold flex items-center gap-1.5">
                      <Activity className="h-3.5 w-3.5 text-brand" />
                      Recent Activity &amp; Searches
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {dossier.recentSearches.map((s, i) => (
                        <Badge key={i} variant="outline" className="text-[10px]">
                          {s.query}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Administrative Actions */}
            {canWrite && selectedUser.id !== user?.id && (
              <div className="space-y-2.5 pt-3 border-t border-border">
                {selectedUser.status === "suspended" ? (
                  <Button
                    size="sm"
                    className="w-full bg-emerald-600 text-white hover:bg-emerald-700"
                    onClick={() => handleAction(selectedUser.id, "reactivate")}
                    disabled={actionLoading === selectedUser.id}
                  >
                    <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                    Reactivate Account
                  </Button>
                ) : (
                  <div className="flex gap-2">
                    <Input
                      placeholder="Suspension reason (optional)..."
                      value={suspendReason}
                      onChange={(e) => setSuspendReason(e.target.value)}
                      className="text-xs h-8"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleAction(selectedUser.id, "suspend", undefined, suspendReason)}
                      disabled={actionLoading === selectedUser.id}
                    >
                      <Ban className="h-3.5 w-3.5 mr-1 text-orange-500" />
                      Suspend
                    </Button>
                  </div>
                )}

                {selectedUser.role !== "admin" && (
                  <div className="grid grid-cols-2 gap-2">
                    {isSuperAdmin && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          handleAction(
                            selectedUser.id,
                            "setRole",
                            selectedUser.role === "shop_owner" ? "customer" : "shop_owner"
                          )
                        }
                        disabled={actionLoading === selectedUser.id}
                      >
                        {selectedUser.role === "shop_owner" ? "Demote to Customer" : "Set Shop Owner"}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        handleAction(
                          selectedUser.id,
                          "setVerified",
                          selectedUser.isVerified ? "false" : "true"
                        )
                      }
                      disabled={actionLoading === selectedUser.id}
                    >
                      {selectedUser.isVerified ? "Unverify Account" : "Mark Verified"}
                    </Button>
                  </div>
                )}

                {/* Super Admin Controls for Admin Roles */}
                {isSuperAdmin && selectedUser.role === "admin" && (
                  <div className="space-y-2 p-2.5 rounded-lg bg-muted/40 border border-border">
                    <p className="text-[11px] font-semibold">Administrator Permissions</p>
                    <div className="flex gap-2">
                      <select
                        value={selectedUser.adminRole || "support_admin"}
                        onChange={(e) => handleAction(selectedUser.id, "setAdminRole", e.target.value)}
                        className="flex-1 h-8 rounded-md border border-input bg-background px-2 text-xs"
                      >
                        <option value="super_admin">Super Administrator</option>
                        <option value="finance_admin">Finance Administrator</option>
                        <option value="verification_officer">Verification Officer</option>
                        <option value="support_admin">Support Administrator</option>
                      </select>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          if (confirm(`Remove admin privileges from ${selectedUser.email}?`)) {
                            handleAction(selectedUser.id, "removeAdmin");
                          }
                        }}
                      >
                        <UserMinus className="h-3.5 w-3.5 mr-1" />
                        Remove Admin
                      </Button>
                    </div>
                  </div>
                )}

                {/* Remove User (Customer, Shop Owner, or Admin for Super Admin) */}
                {(selectedUser.role !== "admin" || isSuperAdmin) && (
                  <Button
                    size="sm"
                    variant="destructive"
                    className="w-full"
                    onClick={() => {
                      if (
                        confirm(
                          `Permanently remove ${selectedUser.firstName} ${selectedUser.lastName} (${selectedUser.role})? This cannot be undone.`
                        )
                      ) {
                        handleAction(selectedUser.id, "delete");
                      }
                    }}
                    disabled={actionLoading === selectedUser.id}
                  >
                    <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                    Remove User
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add Administrator Modal */}
      {addAdminOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setAddAdminOpen(false)}
        >
          <div
            className="bg-card rounded-xl w-full max-w-md p-5 space-y-4 border border-border"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base flex items-center gap-2">
                <Shield className="h-4 w-4 text-brand" />
                Add Administrator
              </h2>
              <button onClick={() => setAddAdminOpen(false)} className="p-1 rounded hover:bg-muted">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Create a new administrator account or promote an existing user by email.
            </p>
            <form onSubmit={handleAddAdmin} className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs">Email Address</Label>
                <Input
                  type="email"
                  required
                  value={newAdmin.email}
                  onChange={(e) => setNewAdmin((p) => ({ ...p, email: e.target.value }))}
                  placeholder="admin@pakalale.com"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-xs">First Name</Label>
                  <Input
                    required
                    value={newAdmin.firstName}
                    onChange={(e) => setNewAdmin((p) => ({ ...p, firstName: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Last Name</Label>
                  <Input
                    value={newAdmin.lastName}
                    onChange={(e) => setNewAdmin((p) => ({ ...p, lastName: e.target.value }))}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Password (min 8 chars for new accounts)</Label>
                <Input
                  type="password"
                  value={newAdmin.password}
                  onChange={(e) => setNewAdmin((p) => ({ ...p, password: e.target.value }))}
                  placeholder="••••••••"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Administrator Role</Label>
                <select
                  value={newAdmin.adminRole}
                  onChange={(e) => setNewAdmin((p) => ({ ...p, adminRole: e.target.value }))}
                  className="w-full h-9 rounded-md border border-input bg-background px-3 text-xs"
                >
                  <option value="super_admin">Super Administrator</option>
                  <option value="finance_admin">Finance Administrator</option>
                  <option value="verification_officer">Verification Officer</option>
                  <option value="support_admin">Support Administrator</option>
                </select>
              </div>
              <Button type="submit" className="w-full" disabled={creatingAdmin}>
                {creatingAdmin ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : <UserPlus className="h-4 w-4 mr-1.5" />}
                Save Administrator
              </Button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
