import { useCallback, useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

interface Totals {
  postbacks: number;
  played: number;
  reversed: number;
  tests: number;
  unknown_user: number;
  revenue_usd: number;
  reversed_usd: number;
  net_usd: number;
  open_clawback_vrc: number;
  game_enabled: boolean;
}

interface UserRow {
  user_id: string;
  email: string | null;
  verified: number;
  reversed: number;
  revenue_usd: number;
  clawback_vrc: number;
}

interface PostbackRow {
  received_at: string;
  network: string;
  transaction_id: string;
  status: "credited" | "reversed";
  outcome: string;
  is_test: boolean;
  user_id: string | null;
  email: string | null;
  offer_name: string;
  payout_usd: number | null;
}

interface Summary {
  totals: Totals;
  users: UserRow[];
  recent: PostbackRow[];
}

type RpcResult = { data: unknown; error: { message: string } | null };
const rpc = (name: string, args?: Record<string, unknown>) =>
  (supabase as unknown as { rpc: (n: string, a?: Record<string, unknown>) => Promise<RpcResult> }).rpc(name, args);

const usd = (n: number | null | undefined) =>
  `US$ ${(Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;

/**
 * Admin: games offerwall (network offerwall.gg, vertal.dev placement). Postbacks, revenue to us,
 * verified games per user and reversals. Reads public.admin_games_offerwall_summary (admin only).
 */
export default function AdminGamesOfferwall() {
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    const { data: res, error: rpcError } = await rpc("admin_games_offerwall_summary", { _days: days });
    setError(rpcError ? rpcError.message : null);
    setData((res as Summary) ?? null);
    setBusy(false);
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  const t = data?.totals;

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">Games (offerwall.gg)</span>
          <Badge variant={t?.game_enabled ? "default" : "outline"} className="text-[10px]">
            {t?.game_enabled ? "Miner boost on" : "Miner boost off"}
          </Badge>
          <span className="ml-auto" />
          {[1, 7, 30].map((d) => (
            <Button key={d} size="sm" variant={d === days ? "default" : "outline"} onClick={() => setDays(d)}>
              {d === 1 ? "Today" : `${d} days`}
            </Button>
          ))}
          <Button size="sm" variant="ghost" onClick={() => void load()} aria-label="Refresh">
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
        {busy && (
          <div className="p-4 text-center text-sm text-muted-foreground">
            <Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> Loading...
          </div>
        )}
        {t && (
          <div className="grid grid-cols-2 gap-2 text-xs md:grid-cols-5" data-testid="admin-games-totals">
            <Stat label="Postbacks" value={String(t.postbacks)} />
            <Stat label="Verified games" value={String(t.played)} />
            <Stat label="Reversals" value={String(t.reversed)} />
            <Stat label="Revenue to us" value={usd(t.revenue_usd)} />
            <Stat label="Net after reversals" value={usd(t.net_usd)} />
            <Stat label="Reversed" value={usd(t.reversed_usd)} />
            <Stat label="Test postbacks" value={String(t.tests)} />
            <Stat label="Unknown user" value={String(t.unknown_user)} />
            <Stat label="Open clawback (VRC)" value={String(Math.round(t.open_clawback_vrc))} />
          </div>
        )}

        {data && (
          <div className="max-h-[300px] overflow-auto">
            <table className="w-full text-xs" data-testid="admin-games-users">
              <thead className="sticky top-0 bg-muted/40">
                <tr>
                  <th className="p-2 text-left">User</th>
                  <th className="p-2 text-right">Verified</th>
                  <th className="p-2 text-right">Reversed</th>
                  <th className="p-2 text-right">Revenue</th>
                  <th className="p-2 text-right">Clawback VRC</th>
                </tr>
              </thead>
              <tbody>
                {data.users.map((u) => (
                  <tr key={u.user_id} className="border-t border-border">
                    <td className="p-2">{u.email ?? `${u.user_id.slice(0, 8)}…`}</td>
                    <td className="p-2 text-right">{u.verified}</td>
                    <td className="p-2 text-right">{u.reversed}</td>
                    <td className="p-2 text-right">{usd(u.revenue_usd)}</td>
                    <td className="p-2 text-right">{Math.round(u.clawback_vrc)}</td>
                  </tr>
                ))}
                {data.users.length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-4 text-center text-muted-foreground">No verified games in this period.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {data && (
          <div className="max-h-[400px] overflow-auto">
            <table className="w-full text-xs" data-testid="admin-games-postbacks">
              <thead className="sticky top-0 bg-muted/40">
                <tr>
                  <th className="p-2 text-left">Received</th>
                  <th className="p-2 text-left">User</th>
                  <th className="p-2 text-left">Game</th>
                  <th className="p-2 text-left">Status</th>
                  <th className="p-2 text-left">Outcome</th>
                  <th className="p-2 text-right">Payout</th>
                  <th className="p-2 text-left">Transaction</th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((r) => (
                  <tr key={`${r.transaction_id}-${r.status}-${r.is_test}`} className="border-t border-border">
                    <td className="whitespace-nowrap p-2">{new Date(r.received_at).toLocaleString("en-US")}</td>
                    <td className="p-2">{r.email ?? (r.user_id ? `${r.user_id.slice(0, 8)}…` : "unknown")}</td>
                    <td className="p-2">{r.offer_name}</td>
                    <td className="p-2">
                      <Badge variant={r.status === "credited" ? "default" : "destructive"} className="text-[10px]">
                        {r.is_test ? "test" : r.status}
                      </Badge>
                    </td>
                    <td className="p-2">{r.outcome}</td>
                    <td className="p-2 text-right">{usd(r.payout_usd)}</td>
                    <td className="p-2 font-mono">{r.transaction_id.slice(0, 12)}</td>
                  </tr>
                ))}
                {data.recent.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-4 text-center text-muted-foreground">No postbacks in this period.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border p-2">
      <p className="text-muted-foreground">{label}</p>
      <p className="mt-0.5 font-semibold tabular-nums">{value}</p>
    </div>
  );
}
