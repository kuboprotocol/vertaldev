import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useSearchParams } from "react-router-dom";
import { Skeleton } from "@/components/ui/skeleton";
import { Globe, Search, ArrowLeftRight, Link2, ServerCog, Loader2, Check, X, Plus, Trash2, Shield, Zap, RefreshCw, Terminal, KeyRound, Rocket, Info, Ban, Download, Mail, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import AppShell, { AppTopBar, PanelHeader } from "@/components/site/AppShell";
import { Brand } from "@/components/site/siteUi";
import { useAuth } from "@/hooks/useAuth";
import { domainsTabSearch, entriLocale, initialDomainsTab, isEntriSuccessReturn, visibleDomainsTab, normalizeDomainQuery, openEntriSell, purchasedDomainsFromParams, syncEntriPurchases } from "@/lib/entri";

type Domain = {
  id: string; domain_name: string; tld: string; source: string;
  status: string; ssl_status: string; expires_at: string | null;
  project_id: string | null; credits_spent: number; created_at: string;
  nameservers: string[] | null;
};
type DnsRecord = { id: string; record_type: string; name: string; value: string; ttl: number; priority: number | null; ionos_record_id: string | null };
type Transfer = {
  id: string; domain_name: string; status: string; status_message: string | null;
  ionos_transfer_id: string | null; current_registrar: string | null;
  started_at: string; completed_at: string | null; updated_at: string;
  notify_email: string | null; retry_count: number; next_retry_at: string | null;
  last_error: string | null; cancel_reason: string | null; cancel_requested_at: string | null;
  last_notified_at: string | null;
};
type DebugLog = {
  id: string; event_type: string; status: string; message: string;
  metadata: any; created_at: string;
};

const RECORD_TYPES = ["A", "AAAA", "CNAME", "TXT", "MX", "SRV", "NS"] as const;

export default function DomainsPage() {
  // Aba Debug (logs internos do IONOS) só para admin; ?tab=debug para os outros abre o padrão.
  const { isAdmin } = useAuth();
  const [domains, setDomains] = useState<Domain[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const [d, t] = await Promise.all([
      supabase.from("kubo_domains").select("*").order("created_at", { ascending: false }),
      supabase.from("kubo_domain_transfers").select("*").order("started_at", { ascending: false }),
    ]);
    setDomains((d.data as Domain[]) ?? []);
    setTransfers((t.data as Transfer[]) ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  // Entri knows every domain this user bought (userId in the purchase config). Ask the
  // server once per visit to save any purchase whose browser event was lost.
  useEffect(() => {
    let alive = true;
    syncEntriPurchases().then((r) => { if (alive && r?.added.length) load(); });
    return () => { alive = false; };
  }, []);

  const showOnboarding = !loading && domains.length === 0 && transfers.length === 0;
  // Vertal Chat "Comprar domínio" → /domains?tab=buy&domain=nome.com.br (abre a aba Comprar com o nome).
  // Entri "Finish" → /domains?tab=buy&domain=…&result=success (pedido feito na GoDaddy).
  const [params, setParams] = useSearchParams();
  const linkTab = initialDomainsTab(params.get("tab"));
  const [returned] = useState(() => (isEntriSuccessReturn(params) ? purchasedDomainsFromParams(params) : null));
  // Read once: the address bar is cleaned right after (see below).
  const [linkDomain] = useState(() => (returned ? "" : (params.getAll("domain")[0] ?? "")));
  const [tab, setTab] = useState<string | null>(returned ? "buy" : linkTab);

  // Drop domain=/result= from the address bar: a reload must not replay the purchase,
  // and Entri appends its own domain= on the way back (it used to show up twice).
  useEffect(() => {
    if (!params.has("domain") && !params.has("result")) return;
    const next = new URLSearchParams(params);
    next.delete("domain");
    next.delete("result");
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Tab changes go in ?tab= (replace, not push: Back leaves the page), so a reload keeps the tab.
  const changeTab = (value: string) => {
    setTab(value);
    setParams((prev) => domainsTabSearch(prev, value), { replace: true });
  };

  return (
    <AppShell width="wide" topBar={<AppTopBar back={{ to: "/dashboard", label: "Dashboard" }} title="Domains" />}>
      <PanelHeader
        icon={<Globe className="h-7 w-7" aria-hidden />}
        title={<Brand>Vertal Domains</Brand>}
        description="Buy a domain, transfer one you own, or connect it to your app."
      />

      <div className="space-y-6">
        {showOnboarding && !returned && <OnboardingBanner />}

        <Tabs value={visibleDomainsTab(tab, isAdmin) ?? (showOnboarding ? "buy" : "mine")} onValueChange={changeTab} className="space-y-6">
          <TabsList className="flex h-auto w-full max-w-4xl flex-wrap justify-start gap-1 rounded-xl border border-white/[0.06] bg-card/50 p-1">
            <TabsTrigger value="mine"><Globe className="w-4 h-4 mr-2" />Mine</TabsTrigger>
            <TabsTrigger value="buy"><Search className="w-4 h-4 mr-2" />Buy</TabsTrigger>
            <TabsTrigger value="transfer"><ArrowLeftRight className="w-4 h-4 mr-2" />Transfer</TabsTrigger>
            <TabsTrigger value="connect"><Link2 className="w-4 h-4 mr-2" />Connect</TabsTrigger>
            <TabsTrigger value="dns"><ServerCog className="w-4 h-4 mr-2" />DNS</TabsTrigger>
            {isAdmin && <TabsTrigger value="debug"><Terminal className="w-4 h-4 mr-2" />Debug</TabsTrigger>}
          </TabsList>

          <TabsContent value="mine"><MineTab domains={domains} loading={loading} onChange={load} /></TabsContent>
          <TabsContent value="buy">
            <BuyTab
              onPurchased={load}
              initialQuery={linkDomain}
              returnedDomains={returned}
              onShowMine={() => changeTab("mine")}
            />
          </TabsContent>
          <TabsContent value="transfer"><TransferTab transfers={transfers} onTransferred={load} /></TabsContent>
          <TabsContent value="connect"><ConnectTab onConnected={load} /></TabsContent>
          <TabsContent value="dns"><DnsTab domains={domains} /></TabsContent>
          {isAdmin && <TabsContent value="debug"><DebugTab /></TabsContent>}
        </Tabs>
      </div>
    </AppShell>
  );
}

function OnboardingBanner() {
  return (
    <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}>
      <Card className="rounded-2xl border-white/[0.06] bg-card/50">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Rocket className="w-5 h-5 text-primary" /> Welcome to Vertal Domains</CardTitle>
          <CardDescription>Put your brand online in a few minutes.</CardDescription>
        </CardHeader>
        <CardContent className="grid md:grid-cols-3 gap-4">
          <Step icon={<Search className="w-5 h-5" />} title="1. Search" body="Type a name and see what's available." />
          <Step icon={<Zap className="w-5 h-5" />} title="2. Check out" body="Buy it right here. The domain is registered with GoDaddy." />
          <Step icon={<Shield className="w-5 h-5" />} title="3. SSL and DNS" body="Your domain gets an SSL certificate and a DNS editor." />
        </CardContent>
      </Card>
    </motion.div>
  );
}

function Step({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="flex gap-3 p-3 rounded-xl bg-background/40 border border-white/[0.06]">
      <div className="w-9 h-9 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">{icon}</div>
      <div>
        <div className="font-semibold text-sm">{title}</div>
        <div className="text-xs text-muted-foreground mt-0.5">{body}</div>
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    active: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
    completed: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
    pending: "bg-amber-500/15 text-amber-400 border-amber-500/30",
    processing: "bg-blue-500/15 text-blue-400 border-blue-500/30",
    validating: "bg-blue-500/15 text-blue-400 border-blue-500/30",
    transferring: "bg-purple-500/15 text-purple-400 border-purple-500/30",
    failed: "bg-red-500/15 text-red-400 border-red-500/30",
    error: "bg-red-500/15 text-red-400 border-red-500/30",
    success: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
    info: "bg-blue-500/15 text-blue-400 border-blue-500/30",
  };
  return <Badge variant="outline" className={map[status] ?? "bg-muted text-muted-foreground"}>{status}</Badge>;
}

function MineTab({ domains, loading, onChange }: { domains: Domain[]; loading: boolean; onChange: () => void }) {
  const [toDelete, setToDelete] = useState<Domain | null>(null);
  if (loading) return <div className="flex items-center justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>;
  if (!domains.length) {
    return (
      <Card className="border-dashed border-border/40 bg-card/40">
        <CardContent className="py-16 text-center">
          <Globe className="w-12 h-12 mx-auto mb-4 text-muted-foreground/60" />
          <p className="text-muted-foreground mb-2">No domains yet.</p>
          <p className="text-sm text-muted-foreground/70">Go to <strong>Buy</strong> to register your brand. Just bought one? It shows up here within a few minutes.</p>
        </CardContent>
      </Card>
    );
  }
  const remove = async () => {
    if (!toDelete) return;
    await supabase.from("kubo_domains").delete().eq("id", toDelete.id);
    toast.success("Removed");
    setToDelete(null);
    onChange();
  };
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {domains.map((d) => (
          <motion.div key={d.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
            <Card className="group rounded-xl border-white/[0.06] bg-card/50 transition-colors hover:border-white/[0.14]">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div>
                    <CardTitle className="text-lg break-all">{d.domain_name}</CardTitle>
                    <CardDescription className="text-xs mt-1">{d.source} · .{d.tld}</CardDescription>
                  </div>
                  <StatusBadge status={d.status} />
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex items-center gap-2 text-muted-foreground"><Shield className="w-3.5 h-3.5" /> SSL: <span className="text-foreground">{d.ssl_status}</span></div>
                <div className="flex items-center gap-2 text-muted-foreground"><Zap className="w-3.5 h-3.5" /> Credits: <span className="text-foreground">{d.credits_spent}</span></div>
                <Button size="sm" variant="ghost" className="text-red-400 hover:text-red-300 hover:bg-red-500/10" onClick={() => setToDelete(d)}>
                  <Trash2 className="w-3.5 h-3.5 mr-1" /> Remove
                </Button>
              </CardContent>
            </Card>
          </motion.div>
        ))}
      </div>

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {toDelete?.domain_name} from the dashboard?</AlertDialogTitle>
            <AlertDialogDescription>This only removes it from the Vertal dashboard. The domain registration itself is not cancelled.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={remove} className="bg-red-600 hover:bg-red-700">Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

type Purchased = { domains: string[]; confirmed: boolean };

function BuyTab({
  onPurchased,
  initialQuery = "",
  returnedDomains = null,
  onShowMine,
}: {
  onPurchased: () => void;
  initialQuery?: string;
  /** Domains from Entri's return URL (result=success), or null. */
  returnedDomains?: string[] | null;
  onShowMine?: () => void;
}) {
  const [query, setQuery] = useState(() => normalizeDomainQuery(initialQuery) ?? "");
  const [opening, setOpening] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [purchased, setPurchased] = useState<Purchased | null>(
    returnedDomains ? { domains: returnedDomains, confirmed: false } : null,
  );
  const handled = useRef(new Set<string>());
  const autoStarted = useRef(false);

  // Save what Entri sold so it shows under Mine right away. Registration
  // finishes at the registrar in the background (usually a few minutes).
  const recordPurchase = async (names: string[], extra: Record<string, unknown> = {}) => {
    const { data: auth } = await supabase.auth.getUser();
    const userId = auth?.user?.id;
    const fresh = names.map((d) => d.trim().toLowerCase()).filter((d) => d && !handled.current.has(d));
    if (!userId || !fresh.length) return;
    fresh.forEach((d) => handled.current.add(d));
    const rows = fresh.map((name) => ({
      user_id: userId,
      domain_name: name,
      tld: tldOf(name),
      source: "purchase" as const,
      status: "pending",
      credits_spent: 0,
      metadata: { via: "entri", registrar: "godaddy", ...extra },
    }));
    const { error } = await supabase.from("kubo_domains").upsert(rows, { onConflict: "user_id,domain_name", ignoreDuplicates: true });
    if (error) console.warn("[domains] could not save Entri purchase", error.message);
  };

  // Ask Entri (through our server) what this user bought. Shows the confirmation when
  // it finds something new, so a closed or blank GoDaddy window is not a dead end.
  const checkPurchases = async (opts: { quiet?: boolean } = {}) => {
    setChecking(true);
    const r = await syncEntriPurchases();
    setChecking(false);
    if (r?.added.length) {
      r.added.forEach((d) => handled.current.add(d));
      setPurchased({ domains: r.added, confirmed: true });
      onPurchased();
      return;
    }
    if (r) {
      setPurchased((p) => (p && p.domains.some((d) => r.domains.includes(d)) ? { ...p, confirmed: true } : p));
    }
    if (!opts.quiet) {
      toast(r ? "No new purchase found yet. If you just paid, wait a few minutes and check again." : "We couldn't check right now. Try again in a moment.");
    }
  };

  // Back from Entri's "Finish" (result=success): save, confirm with Entri, refresh Mine.
  useEffect(() => {
    if (!returnedDomains) return;
    (async () => {
      if (returnedDomains.length) await recordPurchase(returnedDomains, { returned_from_entri: true });
      onPurchased();
      await checkPurchases({ quiet: true });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = async (names: string[], extra: Record<string, unknown>) => {
    if (!names.length) return;
    await recordPurchase(names, extra);
    setPurchased({ domains: names, confirmed: false });
    onPurchased();
    checkPurchases({ quiet: true });
  };

  const openSell = async (raw: string = query) => {
    setOpening(true);
    setPurchased(null);
    try {
      const { data: auth } = await supabase.auth.getUser();
      // Entri adds its own domain= to the current URL on the way back. Keep ours out of it.
      const url = new URL(window.location.href);
      if (url.searchParams.has("domain") || url.searchParams.has("result")) {
        url.searchParams.delete("domain");
        url.searchParams.delete("result");
        window.history.replaceState(window.history.state, "", url.toString());
      }
      await openEntriSell({
        prefilledDomain: normalizeDomainQuery(raw),
        locale: entriLocale(),
        userId: auth?.user?.id,
        onSuccess: (detail) => {
          const names = (detail?.domain ?? "").split(",").map((d) => d.trim()).filter(Boolean);
          finish(names, { job_id: detail?.jobId ?? null, registrar: detail?.provider ?? "godaddy" });
        },
        onClose: (detail) => {
          setCheckoutOpen(false);
          if (detail?.success && detail.domain) {
            finish(detail.domain.split(",").map((d) => d.trim()).filter(Boolean), { registrar: detail.provider ?? "godaddy" });
          } else {
            // Popup closed or left blank: the order may still have gone through.
            checkPurchases({ quiet: true });
          }
        },
      });
      setCheckoutOpen(true);
    } catch (e) {
      console.warn("[domains] Entri checkout did not open", e instanceof Error ? e.message : e);
      toast.error("Domain search isn't available right now. Try again in a moment.");
    } finally {
      setOpening(false);
    }
  };

  // Opened from Vertal Chat with ?domain=: search right away.
  useEffect(() => {
    if (autoStarted.current || returnedDomains) return;
    const d = normalizeDomainQuery(initialQuery);
    if (!d) return;
    autoStarted.current = true;
    openSell(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (purchased) {
    return (
      <Card className="bg-card/60 backdrop-blur border-border/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-400" aria-hidden /> Order placed
          </CardTitle>
          <CardDescription>
            {purchased.domains.length
              ? <>Your order for <strong className="text-foreground">{purchased.domains.join(", ")}</strong> went to GoDaddy.</>
              : <>Your order went to GoDaddy.</>}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <ul className="space-y-2 text-muted-foreground">
            <li>GoDaddy sends the confirmation by email.</li>
            <li>Registration takes up to 10 minutes. Until then, the domain shows as pending under Mine.</li>
            <li>When it is ready, connect it to your app in the Connect tab.</li>
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button className="rounded-full" onClick={() => onShowMine?.()}>See my domains</Button>
            <Button variant="outline" className="rounded-full" onClick={() => { setPurchased(null); setQuery(""); }}>Find another</Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const domainForLabel = normalizeDomainQuery(query);

  return (
    <Card className="bg-card/60 backdrop-blur border-border/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Search className="w-5 h-5 text-primary" /> Find your domain</CardTitle>
        <CardDescription>Search, pick a name, and check out without leaving Vertal. Registered with GoDaddy.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2">
          <Input
            placeholder="mybrand or mybrand.com"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !opening && openSell()}
            className="bg-background/60"
            aria-label="Domain name"
          />
          <Button onClick={() => openSell()} disabled={opening} className="rounded-full">
            {opening ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Search
          </Button>
        </div>

        {opening && (
          <div className="space-y-3 rounded-xl border border-white/[0.06] bg-background/40 p-4" role="status" aria-live="polite">
            <p className="text-sm text-muted-foreground">
              {domainForLabel ? <>Looking up <span className="text-foreground">{domainForLabel}</span>…</> : "Opening search…"}
            </p>
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-10 w-full rounded-full" />
          </div>
        )}

        <div className="flex gap-2 rounded-xl border border-white/[0.06] bg-background/40 p-3 text-xs text-muted-foreground">
          <Info className="w-4 h-4 shrink-0 text-primary" aria-hidden />
          <p>
            Offers like $0.01 for the first year only apply to a 3-year term, paid up front.
            You can switch to 1 year in the GoDaddy cart. Check the total and the renewal price before you pay.
            Prices are in US dollars.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>{checkoutOpen ? "Finish checkout in the GoDaddy window." : "After you buy, the domain shows up under Mine."}</span>
          <button
            type="button"
            onClick={() => checkPurchases()}
            disabled={checking}
            className="inline-flex items-center gap-1 underline-offset-4 hover:text-foreground hover:underline disabled:opacity-60"
          >
            {checking && <Loader2 className="w-3 h-3 animate-spin" aria-hidden />}
            Paid but don't see it? Check purchase
          </button>
        </div>
      </CardContent>
    </Card>
  );
}

const TLD_TRANSFER_CREDITS: Record<string, number> = {
  com: 15, "com.br": 25, net: 16, org: 16, dev: 18, app: 22,
  io: 50, ai: 80, co: 30, xyz: 8, tech: 20, store: 25, online: 18,
};
function tldOf(d: string) {
  const parts = d.toLowerCase().split(".");
  if (parts.length >= 3 && parts[parts.length - 2] === "com" && parts[parts.length - 1] === "br") return "com.br";
  return parts[parts.length - 1] ?? "com";
}

function TransferTab({ transfers, onTransferred }: { transfers: Transfer[]; onTransferred: () => void }) {
  const [domain, setDomain] = useState("");
  const [authCode, setAuthCode] = useState("");
  const [registrar, setRegistrar] = useState("");
  const [notifyEmail, setNotifyEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [refreshing, setRefreshing] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<Transfer | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [resendingEmail, setResendingEmail] = useState<string | null>(null);
  const [confirmResend, setConfirmResend] = useState<Transfer | null>(null);
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterQuery, setFilterQuery] = useState("");
  const [modalEvents, setModalEvents] = useState<Array<{ id: string; event_type: string; from_status: string | null; to_status: string | null; message: string | null; created_at: string }>>([]);
  const [modalEmails, setModalEmails] = useState<Array<{ id: string; status: string; created_at: string; message_id: string | null; error_message: string | null }>>([]);
  const [modalLoading, setModalLoading] = useState(false);

  const RESEND_COOLDOWN_SEC = 60;
  const cooldownLeft = (t: Transfer | null) => {
    if (!t?.last_notified_at) return 0;
    const elapsed = (Date.now() - new Date(t.last_notified_at).getTime()) / 1000;
    return Math.max(0, Math.ceil(RESEND_COOLDOWN_SEC - elapsed));
  };

  const filteredTransfers = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return transfers.filter((t) => {
      if (filterStatus !== "all" && t.status !== filterStatus) return false;
      if (q && !t.domain_name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [transfers, filterStatus, filterQuery]);

  const openConfirmResend = async (t: Transfer) => {
    setConfirmResend(t);
    setModalLoading(true);
    setModalEvents([]); setModalEmails([]);
    const [ev, em] = await Promise.all([
      supabase.from("kubo_domain_transfer_events").select("id,event_type,from_status,to_status,message,created_at").eq("transfer_id", t.id).order("created_at", { ascending: false }).limit(20),
      supabase.from("email_send_log").select("id,status,created_at,message_id,error_message").like("message_id", `transfer-%${t.id}%`).order("created_at", { ascending: false }).limit(20),
    ]);
    setModalEvents((ev.data as any) ?? []);
    setModalEmails((em.data as any) ?? []);
    setModalLoading(false);
  };

  const exportCsv = () => {
    const rows = [
      ["domain", "status", "started_at", "completed_at", "retry_count", "last_notified_at", "last_notified_status", "current_registrar", "notify_email", "status_message", "last_error", "cancel_reason"],
      ...filteredTransfers.map((t: any) => [
        t.domain_name, t.status, t.started_at, t.completed_at ?? "", t.retry_count, t.last_notified_at ?? "", t.last_notified_status ?? "",
        t.current_registrar ?? "", t.notify_email ?? "", (t.status_message ?? "").replace(/\n/g, " "), (t.last_error ?? "").replace(/\n/g, " "), (t.cancel_reason ?? "").replace(/\n/g, " "),
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `transfers-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); URL.revokeObjectURL(url);
    toast.success(`${filteredTransfers.length} transfers exported`);
  };

  const tld = domain.includes(".") ? tldOf(domain) : null;
  const price = tld ? (TLD_TRANSFER_CREDITS[tld] ?? 20) : 20;

  const start = async () => {
    setConfirm(false);
    setBusy(true);
    const { data, error } = await supabase.functions.invoke("domain-transfer", {
      body: { action: "start", domain, auth_code: authCode, current_registrar: registrar, notify_email: notifyEmail || undefined },
    });
    setBusy(false);
    if (error || data?.error) { toast.error(error?.message ?? data.error); return; }
    toast.success(`Transfer started · balance: ${data?.balance_after ?? "?"}`);
    setDomain(""); setAuthCode(""); setRegistrar(""); setNotifyEmail("");
    onTransferred();
  };

  const refresh = async (id: string) => {
    setRefreshing(id);
    const { data, error } = await supabase.functions.invoke("domain-transfer", { body: { action: "status", transfer_id: id } });
    setRefreshing(null);
    if (error || data?.error) { toast.error(error?.message ?? data.error); return; }
    toast.success(`Status: ${data?.transfer?.status ?? "?"}`);
    onTransferred();
  };

  const cancelNow = async () => {
    if (!cancelling) return;
    const t = cancelling;
    setCancelling(null);
    const { data, error } = await supabase.functions.invoke("domain-transfer", {
      body: { action: "cancel", transfer_id: t.id, reason: cancelReason || "Cancelled by user" },
    });
    setCancelReason("");
    if (error || data?.error) { toast.error(error?.message ?? data.error); return; }
    toast.success(`Transfer of ${t.domain_name} cancelled`);
    onTransferred();
  };

  const resendEmail = async (t: Transfer) => {
    const left = cooldownLeft(t);
    if (left > 0) { toast.error(`Wait ${left}s before resending the email.`); return; }
    setResendingEmail(t.id);
    const { error } = await supabase.functions.invoke("send-domain-transfer-status", {
      body: { transferId: t.id },
    });
    if (error) {
      setResendingEmail(null);
      toast.error(error.message);
      return;
    }

    setResendingEmail(null);
    toast.success("Status email resent");

    onTransferred();
  };

  const canSubmit = !!domain && authCode.length >= 4 && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain);

  return (
    <div className="space-y-6">
      <Card className="bg-card/60 backdrop-blur border-border/40 max-w-2xl">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ArrowLeftRight className="w-5 h-5 text-primary" /> Transfer a domain</CardTitle>
          <CardDescription>A transfer usually takes 5 to 7 days. You need the AUTH/EPP code from your current registrar.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div><Label>Domain</Label><Input placeholder="mycompany.com" value={domain} onChange={(e) => setDomain(e.target.value.toLowerCase())} /></div>
          <div><Label>AUTH / EPP Code</Label><Input placeholder="xxxx-xxxx-xxxx" value={authCode} onChange={(e) => setAuthCode(e.target.value)} /></div>
          <div><Label>Current registrar (optional)</Label><Input placeholder="GoDaddy, Namecheap…" value={registrar} onChange={(e) => setRegistrar(e.target.value)} /></div>
          <div>
            <Label className="flex items-center gap-1.5"><Mail className="w-3.5 h-3.5" /> Notification email (optional)</Label>
            <Input type="email" placeholder="you@company.com (your account email if empty)" value={notifyEmail} onChange={(e) => setNotifyEmail(e.target.value)} />
          </div>
          {tld && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground p-2 rounded bg-background/40 border border-border/30">
              <Info className="w-4 h-4 text-primary" /> Estimated cost: <span className="text-primary font-semibold">{price} credits</span>
            </div>
          )}
          <Button onClick={() => setConfirm(true)} disabled={busy || !canSubmit} className="w-full rounded-full">
            {busy ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <ArrowLeftRight className="w-4 h-4 mr-2" />} Start transfer
          </Button>
        </CardContent>
      </Card>

      {transfers.length > 0 && (
        <Card className="bg-card/60 backdrop-blur border-border/40">
          <CardHeader>
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <CardTitle className="text-lg">Transfers</CardTitle>
                <CardDescription>Status updates every 5 minutes. You can refresh or cancel at any time.</CardDescription>
              </div>
              <Button size="sm" variant="outline" onClick={exportCsv} title="Export audit as CSV">
                <Download className="w-3.5 h-3.5 mr-1.5" /> CSV
              </Button>
            </div>
            <div className="flex gap-2 mt-3 flex-wrap">
              <Input placeholder="Search by domain…" value={filterQuery} onChange={(e) => setFilterQuery(e.target.value)} className="max-w-xs h-9" />
              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger className="w-48 h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="validating">Validating</SelectItem>
                  <SelectItem value="transferring">Transferring</SelectItem>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="failed">Failed</SelectItem>
                  <SelectItem value="cancelled">Cancelled</SelectItem>
                </SelectContent>
              </Select>
              <span className="text-xs text-muted-foreground self-center">{filteredTransfers.length} of {transfers.length}</span>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {filteredTransfers.length === 0 && (
              <div className="text-sm text-muted-foreground text-center py-6">No transfers match the current filters.</div>
            )}
            {filteredTransfers.map((t) => {
              const inProgress = ["pending", "validating", "transferring"].includes(t.status);
              const cdLeft = cooldownLeft(t);
              return (
                <div key={t.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-background/40 border border-white/[0.06]">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-sm">{t.domain_name}</span>
                      <StatusBadge status={t.status} />
                      {t.current_registrar && <span className="text-xs text-muted-foreground">from {t.current_registrar}</span>}
                      {t.retry_count > 0 && <Badge variant="outline" className="text-[10px]">retry {t.retry_count}</Badge>}
                    </div>
                    {t.status_message && <div className="text-xs text-muted-foreground mt-1 truncate">{t.status_message}</div>}
                    <div className="text-xs text-muted-foreground/70 mt-0.5 flex gap-3 flex-wrap">
                      <span>Started {new Date(t.started_at).toLocaleString()}</span>
                      {t.next_retry_at && inProgress && <span>Next check: {new Date(t.next_retry_at).toLocaleTimeString()}</span>}
                      {t.notify_email && <span className="flex items-center gap-1"><Mail className="w-3 h-3" />{t.notify_email}</span>}
                    </div>
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    <Button size="sm" variant="outline" onClick={() => openConfirmResend(t)} disabled={resendingEmail === t.id || cdLeft > 0} title={cdLeft > 0 ? `Wait ${cdLeft}s to resend` : (t.last_notified_at ? `Last email: ${new Date(t.last_notified_at).toLocaleString()}` : "Resend status email")}>
                      {resendingEmail === t.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => refresh(t.id)} disabled={refreshing === t.id} title="Refresh status">
                      {refreshing === t.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    </Button>
                    {inProgress && (
                      <Button size="sm" variant="outline" onClick={() => setCancelling(t)} className="text-red-400 hover:bg-red-500/10 border-red-500/30" title="Cancel transfer">
                        <Ban className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}


      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm transfer</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>You are about to start the transfer of:</p>
                <div className="p-3 rounded-lg bg-muted/40 border border-border/40">
                  <div className="font-mono text-lg text-foreground">{domain}</div>
                  <div className="text-sm text-muted-foreground mt-1">Cost: <span className="text-primary font-semibold">{price} credits</span></div>
                </div>
                <p className="text-xs">Credits are taken now. We track the transfer and email you about status changes.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={start} className="rounded-full">Confirm and start</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!cancelling} onOpenChange={(o) => !o && setCancelling(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel transfer</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>You are about to cancel the transfer of <strong className="font-mono">{cancelling?.domain_name}</strong>. The request is cancelled at IONOS and the change is saved in the audit log.</p>
                <div>
                  <Label className="text-xs">Reason (optional)</Label>
                  <Input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="e.g., wrong domain" />
                </div>
                <p className="text-xs text-amber-500">Credits are not refunded automatically. Open a support ticket if needed.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Back</AlertDialogCancel>
            <AlertDialogAction onClick={cancelNow} className="bg-red-500 hover:bg-red-600">Confirm cancellation</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!confirmResend} onOpenChange={(o) => !o && setConfirmResend(null)}>
        <AlertDialogContent className="max-w-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Resend status email</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-3">
                <p>You are about to resend the status email for the transfer:</p>
                <div className="p-3 rounded-lg bg-muted/40 border border-border/40">
                  <div className="font-mono text-lg text-foreground">{confirmResend?.domain_name}</div>
                  <div className="text-sm text-muted-foreground mt-1">Current status: <span className="text-primary font-semibold">{confirmResend?.status}</span></div>
                  <div className="text-sm text-muted-foreground mt-1">Recipient: {confirmResend?.notify_email || "logged-in user's email"}</div>
                  {confirmResend?.last_notified_at && (
                    <div className="text-xs text-muted-foreground mt-1">Last email sent: {new Date(confirmResend.last_notified_at).toLocaleString()}</div>
                  )}
                  {confirmResend && cooldownLeft(confirmResend) > 0 && (
                    <div className="text-xs text-amber-500 mt-1">Wait {cooldownLeft(confirmResend)}s to resend.</div>
                  )}
                </div>

                <div>
                  <div className="text-xs font-medium text-muted-foreground mb-1.5 flex items-center gap-1.5"><Mail className="w-3 h-3" /> Email history</div>
                  <div className="max-h-32 overflow-y-auto rounded border border-border/40 bg-background/40 text-xs divide-y divide-border/30">
                    {modalLoading && <div className="p-2 text-muted-foreground">Loading...</div>}
                    {!modalLoading && modalEmails.length === 0 && <div className="p-2 text-muted-foreground">No emails recorded yet.</div>}
                    {modalEmails.map((m) => (
                      <div key={m.id} className="p-2 flex justify-between gap-2">
                        <span className="font-mono">{m.status}</span>
                        <span className="text-muted-foreground">{new Date(m.created_at).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-medium text-muted-foreground mb-1.5 flex items-center gap-1.5"><Terminal className="w-3 h-3" /> Audit log</div>
                  <div className="max-h-40 overflow-y-auto rounded border border-border/40 bg-background/40 text-xs divide-y divide-border/30">
                    {modalLoading && <div className="p-2 text-muted-foreground">Loading...</div>}
                    {!modalLoading && modalEvents.length === 0 && <div className="p-2 text-muted-foreground">No events recorded.</div>}
                    {modalEvents.map((e) => (
                      <div key={e.id} className="p-2">
                        <div className="flex justify-between gap-2">
                          <span className="font-mono text-primary">{e.event_type}</span>
                          <span className="text-muted-foreground">{new Date(e.created_at).toLocaleString()}</span>
                        </div>
                        {(e.from_status || e.to_status) && (
                          <div className="text-muted-foreground/80 mt-0.5">{e.from_status ?? "-"} → {e.to_status ?? "-"}</div>
                        )}
                        {e.message && <div className="text-muted-foreground/70 mt-0.5 truncate">{e.message}</div>}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setConfirmResend(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { if (confirmResend) resendEmail(confirmResend); setConfirmResend(null); }}
              disabled={!!confirmResend && cooldownLeft(confirmResend) > 0}
              className="rounded-full"
            >
              Resend email
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </div>
  );
}

function ConnectTab({ onConnected }: { onConnected: () => void }) {
  const [domain, setDomain] = useState("");
  const [ns, setNs] = useState("");
  const [busy, setBusy] = useState(false);

  const connect = async () => {
    setBusy(true);
    const nameservers = ns.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
    const { data, error } = await supabase.functions.invoke("domain-connect", { body: { domain, nameservers } });
    setBusy(false);
    if (error || data?.error) { toast.error(error?.message ?? data.error); return; }
    toast.success("Domain connected");
    setDomain(""); setNs("");
    onConnected();
  };

  return (
    <Card className="bg-card/60 backdrop-blur border-border/40 max-w-2xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Link2 className="w-5 h-5 text-primary" /> Connect a domain you own</CardTitle>
        <CardDescription>Point the nameservers at your registrar to manage the domain in Vertal.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div><Label>Domain</Label><Input placeholder="mydomain.com" value={domain} onChange={(e) => setDomain(e.target.value)} /></div>
        <div><Label>Nameservers (optional)</Label><Input placeholder="ns1.kubo.dev, ns2.kubo.dev" value={ns} onChange={(e) => setNs(e.target.value)} /></div>
        <Button onClick={connect} disabled={busy || !domain} className="w-full rounded-full">
          {busy ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Link2 className="w-4 h-4 mr-2" />} Connect
        </Button>
      </CardContent>
    </Card>
  );
}

function DnsTab({ domains }: { domains: Domain[] }) {
  const [selected, setSelected] = useState<string>("");
  const [records, setRecords] = useState<DnsRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ type: "A", name: "@", value: "", ttl: 3600, priority: "" });
  const [creating, setCreating] = useState(false);
  const selectedDomain = useMemo(() => domains.find((d) => d.id === selected), [domains, selected]);

  useEffect(() => { if (domains.length && !selected) setSelected(domains[0].id); }, [domains, selected]);

  const load = async (id: string) => {
    setLoading(true);
    const { data, error } = await supabase.functions.invoke("domain-dns", { body: { action: "list", domain_id: id } });
    setLoading(false);
    if (error) { toast.error(error.message); return; }
    setRecords(data?.records ?? []);
  };
  useEffect(() => { if (selected) load(selected); }, [selected]);

  const create = async () => {
    if (!form.value) { toast.error("Value is required"); return; }
    setCreating(true);
    const { data, error } = await supabase.functions.invoke("domain-dns", {
      body: { action: "create", domain_id: selected, record: { ...form, priority: form.priority ? Number(form.priority) : null } },
    });
    setCreating(false);
    if (error || data?.error) { toast.error(error?.message ?? data.error); return; }
    toast.success(data?.synced ? "Record created and synced" : "Record saved (not synced with IONOS)");
    setForm({ type: "A", name: "@", value: "", ttl: 3600, priority: "" });
    load(selected);
  };

  const del = async (id: string) => {
    const { error } = await supabase.functions.invoke("domain-dns", { body: { action: "delete", domain_id: selected, record_id: id } });
    if (error) { toast.error(error.message); return; }
    toast.success("Removed");
    load(selected);
  };

  if (!domains.length) return <Card className="bg-card/60 border-border/40"><CardContent className="py-12 text-center text-muted-foreground">You need at least one domain to manage DNS.</CardContent></Card>;

  return (
    <div className="space-y-4">
      <Card className="bg-card/60 backdrop-blur border-border/40">
        <CardHeader>
          <CardTitle className="text-lg">DNS editor</CardTitle>
          <CardDescription>Manage A, AAAA, CNAME, TXT, MX, SRV and NS records.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label>Domain</Label>
            <Select value={selected} onValueChange={setSelected}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{domains.map((d) => <SelectItem key={d.id} value={d.id}>{d.domain_name}</SelectItem>)}</SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-6 gap-2 p-3 rounded-xl bg-background/40 border border-white/[0.06]">
            <div>
              <Label className="text-xs">Type</Label>
              <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>{RECORD_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><Label className="text-xs">Name</Label><Input className="h-9" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="md:col-span-2"><Label className="text-xs">Value</Label><Input className="h-9" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} placeholder={form.type === "A" ? "192.0.2.1" : form.type === "CNAME" ? "target.example.com" : ""} /></div>
            <div><Label className="text-xs">TTL</Label><Input className="h-9" type="number" value={form.ttl} onChange={(e) => setForm({ ...form, ttl: Number(e.target.value) })} /></div>
            <div className="flex items-end"><Button onClick={create} disabled={creating} className="w-full h-9">{creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <><Plus className="w-4 h-4 mr-1" />Add</>}</Button></div>
          </div>

          {loading ? <div className="py-8 text-center"><Loader2 className="w-5 h-5 animate-spin mx-auto text-primary" /></div> : (
            <div className="overflow-hidden rounded-lg border border-border/30">
              <table className="w-full text-sm">
                <thead className="bg-background/60"><tr className="text-left text-xs text-muted-foreground"><th className="px-3 py-2">Type</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Value</th><th className="px-3 py-2">TTL</th><th></th></tr></thead>
                <tbody>{records.length ? records.map((r) => (
                  <tr key={r.id} className="border-t border-border/20 hover:bg-background/30">
                    <td className="px-3 py-2 font-mono text-xs"><Badge variant="outline">{r.record_type}</Badge></td>
                    <td className="px-3 py-2 font-mono">{r.name}</td>
                    <td className="px-3 py-2 font-mono truncate max-w-xs">{r.value}</td>
                    <td className="px-3 py-2 text-muted-foreground">{r.ttl}s</td>
                    <td className="px-3 py-2 text-right"><Button size="sm" variant="ghost" onClick={() => del(r.id)} className="text-red-400 hover:bg-red-500/10"><Trash2 className="w-3.5 h-3.5" /></Button></td>
                  </tr>
                )) : <tr><td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">No records for {selectedDomain?.domain_name}.</td></tr>}</tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function DebugTab() {
  const [logs, setLogs] = useState<DebugLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from("connector_activity_logs")
      .select("id, event_type, status, message, metadata, created_at")
      .eq("connector_slug", "ionos")
      .order("created_at", { ascending: false })
      .limit(100);
    setLogs((data as DebugLog[]) ?? []);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const exportCSV = () => {
    const headers = ["created_at", "event_type", "status", "message", "metadata"];
    const rows = logs.map((l) => [
      new Date(l.created_at).toISOString(),
      l.event_type,
      l.status,
      JSON.stringify(l.message ?? ""),
      JSON.stringify(l.metadata ?? {}),
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ionos-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`${logs.length} logs exported`);
  };

  return (
    <Card className="bg-card/60 backdrop-blur border-border/40">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2"><Terminal className="w-5 h-5 text-primary" /> IONOS debug logs</CardTitle>
            <CardDescription>Last 100 events: search, purchase, transfer, status, retry and cancel.</CardDescription>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={exportCSV} disabled={!logs.length}>
              <Download className="w-4 h-4 mr-1" /> Export CSV
            </Button>
            <Button size="sm" variant="outline" onClick={load} disabled={loading}>
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="py-8 text-center"><Loader2 className="w-5 h-5 animate-spin mx-auto text-primary" /></div>
        ) : !logs.length ? (
          <div className="py-12 text-center text-muted-foreground">
            <KeyRound className="w-10 h-10 mx-auto mb-3 opacity-50" />
            No events yet. Search for or buy a domain to create logs.
          </div>
        ) : (
          <div className="space-y-1.5 font-mono text-xs">
            {logs.map((l) => (
              <div key={l.id} className="border border-border/30 rounded bg-background/30">
                <button onClick={() => setExpanded(expanded === l.id ? null : l.id)} className="w-full text-left p-2 flex items-center gap-2 hover:bg-background/50 transition">
                  <span className="text-muted-foreground shrink-0">{new Date(l.created_at).toLocaleTimeString()}</span>
                  <StatusBadge status={l.status} />
                  <span className="text-muted-foreground shrink-0">[{l.event_type}]</span>
                  <span className="text-foreground truncate flex-1">{l.message}</span>
                </button>
                {expanded === l.id && (
                  <pre className="p-3 border-t border-border/30 bg-background/60 overflow-x-auto text-[10px] text-muted-foreground whitespace-pre-wrap break-all">
                    {JSON.stringify(l.metadata, null, 2)}
                  </pre>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
