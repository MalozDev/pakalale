"use client";

import { useState, useEffect, useCallback } from "react";
import toast from "react-hot-toast";
import {
  TrendingUp,
  Download,
  Loader2,
  Percent,
  ArrowUpRight,
  ArrowDownRight,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { HorizontalBreakdown, TrendBarChart } from "@/components/admin/AdminCharts";
import { useAuthStore } from "@/store/authStore";
import { hasAdminPermission } from "@/lib/adminPermissions";

interface RevenueResponse {
  config: { commissionRate: number; serviceFeeFlat: number };
  summary: {
    totalPlatformRevenue: number;
    totalCommissionsEarned: number;
    totalGmv: number;
    todayRevenue: number;
    weekRevenue: number;
    monthRevenue: number;
    annualRevenue: number;
    pendingRevenue: number;
    refundsAndAdjustments: number;
    outstandingSellerPayouts: number;
    currentPeriodRevenue: number;
    previousPeriodRevenue: number;
    growthPct: number;
  };
  trend: Array<{ label: string; revenue: number; gmv: number }>;
  byShop: Array<{ shopId: string; shopName: string; orders: number; gmv: number; commission: number; payouts: number }>;
  byCategory: Array<{ category: string; orders: number; revenue: number; commission: number }>;
  byLocation: Array<{ location: string; orders: number; gmv: number; commission: number }>;
  byPaymentMethod: Array<{ method: string; orders: number; gmv: number; commission: number }>;
  records: Array<{
    id: string;
    reference: string;
    shopName: string;
    category: string;
    location: string;
    paymentMethod: string;
    grossAmount: number;
    commission: number;
    shopPayout: number;
    status: string;
    createdAt: string;
  }>;
}

export default function AdminRevenuePage() {
  const { user } = useAuthStore();
  const canWrite = hasAdminPermission(user?.adminRole, "revenue:write");

  const [data, setData] = useState<RevenueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<"daily" | "weekly" | "monthly" | "annual">("monthly");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [category, setCategory] = useState("all");
  const [commissionPctInput, setCommissionPctInput] = useState("5");
  const [savingRate, setSavingRate] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const buildParams = useCallback(() => {
    const params = new URLSearchParams({ period });
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);
    if (category !== "all") params.set("category", category);
    return params;
  }, [period, dateFrom, dateTo, category]);

  useEffect(() => {
    let active = true;
    fetch(`/api/admin/revenue?${buildParams()}`)
      .then((res) => {
        if (!res.ok) throw new Error("Failed");
        return res.json() as Promise<RevenueResponse>;
      })
      .then((json) => {
        if (!active) return;
        setData(json);
        setCommissionPctInput(String(Math.round(json.config.commissionRate * 1000) / 10));
      })
      .catch(() => {
        if (active) toast.error("Failed to fetch revenue report");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [buildParams, reloadTick]);

  const handleSaveCommission = async () => {
    const pct = Number(commissionPctInput);
    if (!Number.isFinite(pct) || pct < 0 || pct > 50) {
      toast.error("Enter a valid percentage between 0 and 50");
      return;
    }
    setSavingRate(true);
    try {
      const res = await fetch("/api/admin/revenue", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ commissionRate: pct / 100 }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Update failed");
      toast.success("Platform commission rate updated");
      setReloadTick((t) => t + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update rate");
    } finally {
      setSavingRate(false);
    }
  };

  const exportCsv = () => {
    const params = buildParams();
    params.set("format", "csv");
    window.open(`/api/admin/revenue?${params.toString()}`, "_blank");
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-brand" />
      </div>
    );
  }

  if (!data) {
    return <div className="p-6 text-center text-muted-foreground">Failed to load revenue analytics</div>;
  }

  const { summary } = data;
  const categories = ["all", ...data.byCategory.map((c) => c.category)];

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-brand" />
            Platform Revenue &amp; Financials
          </h1>
          <p className="text-xs text-muted-foreground">
            Track platform commissions, seller payouts, refunds, and revenue trends across shops and locations
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canWrite && (
            <div className="flex items-center gap-1.5 bg-card border border-border rounded-lg px-2.5 py-1">
              <Percent className="h-3.5 w-3.5 text-brand" />
              <span className="text-[11px] text-muted-foreground">Commission %</span>
              <Input
                type="number"
                step="0.5"
                min="0"
                max="50"
                value={commissionPctInput}
                onChange={(e) => setCommissionPctInput(e.target.value)}
                className="w-16 h-7 text-xs px-2"
              />
              <Button size="sm" variant="outline" className="h-7 text-xs" onClick={handleSaveCommission} disabled={savingRate}>
                Save
              </Button>
            </div>
          )}
          <Button size="sm" variant="outline" onClick={exportCsv}>
            <Download className="h-3.5 w-3.5 mr-1.5" />
            Export Report
          </Button>
        </div>
      </div>

      {/* Period & Date Filters */}
      <Card>
        <CardContent className="p-3 flex flex-wrap items-center gap-2.5">
          <div className="flex gap-1 bg-muted p-1 rounded-lg">
            {(["daily", "weekly", "monthly", "annual"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium capitalize ${
                  period === p ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs"
          >
            {categories.map((c) => (
              <option key={c} value={c}>{c === "all" ? "All Categories" : c}</option>
            ))}
          </select>
          <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="w-36 h-8 text-xs" />
          <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="w-36 h-8 text-xs" />
        </CardContent>
      </Card>

      {/* Revenue KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card><CardContent className="p-4"><p className="text-[11px] text-muted-foreground">Total Platform Revenue</p><p className="text-xl font-bold text-brand">K{summary.totalPlatformRevenue.toLocaleString()}</p><p className="text-[10px] text-muted-foreground">GMV: K{summary.totalGmv.toLocaleString()}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-[11px] text-muted-foreground">Today / This Week</p><p className="text-xl font-bold">K{summary.todayRevenue.toLocaleString()} / K{summary.weekRevenue.toLocaleString()}</p><p className="text-[10px] text-muted-foreground">Month: K{summary.monthRevenue.toLocaleString()}</p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-[11px] text-muted-foreground">Annual Revenue</p><p className="text-xl font-bold">K{summary.annualRevenue.toLocaleString()}</p><p className="text-[10px] flex items-center gap-0.5 mt-0.5">{summary.growthPct >= 0 ? <ArrowUpRight className="h-3 w-3 text-emerald-500" /> : <ArrowDownRight className="h-3 w-3 text-destructive" />}<span className={summary.growthPct >= 0 ? "text-emerald-600" : "text-destructive"}>{summary.growthPct}% vs prev {period}</span></p></CardContent></Card>
        <Card><CardContent className="p-4"><p className="text-[11px] text-muted-foreground">Pending / Seller Payouts</p><p className="text-xl font-bold text-orange-600">K{summary.pendingRevenue.toLocaleString()}</p><p className="text-[10px] text-muted-foreground">Escrow payouts: K{summary.outstandingSellerPayouts.toLocaleString()} · Refunds: K{summary.refundsAndAdjustments.toLocaleString()}</p></CardContent></Card>
      </div>

      {/* Revenue Trend */}
      <Card>
        <CardContent className="p-4">
          <h2 className="text-sm font-semibold mb-2">Revenue Performance Trend ({period})</h2>
          <TrendBarChart
            data={data.trend.map((t) => ({ label: t.label, value: t.revenue, secondary: t.gmv }))}
            valuePrefix="K"
            primaryLabel="Commission"
            secondaryLabel="GMV"
            barColor="bg-brand"
          />
        </CardContent>
      </Card>

      {/* Breakdowns */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardContent className="p-4">
            <h3 className="text-sm font-semibold mb-3">Revenue by Shop (Commissions)</h3>
            <HorizontalBreakdown
              items={data.byShop.map((s) => ({
                label: s.shopName,
                sublabel: `${s.orders} orders · GMV K${s.gmv.toLocaleString()}`,
                value: s.commission,
              }))}
            />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <h3 className="text-sm font-semibold mb-3">Revenue by Product Category</h3>
            <HorizontalBreakdown
              items={data.byCategory.map((c) => ({
                label: c.category,
                sublabel: `${c.orders} orders`,
                value: c.commission,
              }))}
            />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <h3 className="text-sm font-semibold mb-3">Revenue by Geographical Location</h3>
            <HorizontalBreakdown
              items={data.byLocation.map((l) => ({
                label: l.location,
                sublabel: `${l.orders} orders`,
                value: l.commission,
              }))}
            />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <h3 className="text-sm font-semibold mb-3">Revenue by Payment Method</h3>
            <HorizontalBreakdown
              items={data.byPaymentMethod.map((m) => ({
                label: m.method.replace("_", " ").toUpperCase(),
                sublabel: `${m.orders} orders · GMV K${m.gmv.toLocaleString()}`,
                value: m.commission,
              }))}
            />
          </CardContent>
        </Card>
      </div>

      {/* Historical Revenue Records */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <h3 className="text-sm font-semibold">Historical Revenue Records</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-left text-muted-foreground">
                  <th className="py-2 pr-3">Ref</th>
                  <th className="py-2 pr-3">Shop</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Location</th>
                  <th className="py-2 pr-3">Method</th>
                  <th className="py-2 pr-3 text-right">Gross</th>
                  <th className="py-2 pr-3 text-right">Commission</th>
                  <th className="py-2 pr-3 text-right">Seller Payout</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {data.records.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-muted-foreground">
                      No revenue records for the selected filters
                    </td>
                  </tr>
                ) : (
                  data.records.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-3 font-mono">{r.reference}</td>
                      <td className="py-2 pr-3">{r.shopName}</td>
                      <td className="py-2 pr-3">{r.category}</td>
                      <td className="py-2 pr-3">{r.location}</td>
                      <td className="py-2 pr-3 capitalize">{r.paymentMethod.replace("_", " ")}</td>
                      <td className="py-2 pr-3 text-right">K{r.grossAmount.toLocaleString()}</td>
                      <td className="py-2 pr-3 text-right font-semibold text-brand">K{r.commission.toLocaleString()}</td>
                      <td className="py-2 pr-3 text-right">K{r.shopPayout.toLocaleString()}</td>
                      <td className="py-2">
                        <Badge variant="secondary" className="text-[9px] capitalize">{r.status}</Badge>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
