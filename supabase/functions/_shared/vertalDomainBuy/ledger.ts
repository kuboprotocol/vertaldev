/**
 * Livro de pedidos de domínio (idempotência + tetos de gasto). PURO: a versão Supabase fica em edge.ts.
 * Tabela proposta (não aplicada): supabase/manual/20261205_vertal_domain_buy_orders.sql.
 */
import type { BuyCurrency } from "./core.ts";

export type BuyOrderStatus = "charging" | "needs_authentication" | "charged" | "registering" | "registered" | "refunded" | "failed";

export interface BuyOrder {
  id: string;
  userId: string;
  idempotencyKey: string;
  domain: string;
  years: number;
  amountMinor: number;
  currency: BuyCurrency;
  usdCents: number;
  status: BuyOrderStatus;
  paymentReference: string | null;
  partnerOrderId: string | null;
  sandbox: boolean;
  error: string | null;
  createdAt: number;
}

/** Status que contam no gasto (dinheiro do cliente preso ou domínio comprado). */
export const SPENDING_STATUSES: BuyOrderStatus[] = ["charging", "needs_authentication", "charged", "registering", "registered"];

export interface BuyLedger {
  /** false = tabela ausente/sem acesso (modo real recusa; modo teste segue em memória). */
  readonly durable: boolean;
  findByKey(userId: string, key: string): Promise<BuyOrder | null>;
  /** Pedido em andamento ou concluído do mesmo domínio nas últimas 24 h. */
  findActiveForDomain(userId: string, domain: string, sinceMs: number): Promise<BuyOrder | null>;
  /** Insere; devolve null se a chave já existe (corrida: outro clique ganhou). */
  insert(o: Omit<BuyOrder, "id" | "createdAt">): Promise<BuyOrder | null>;
  update(id: string, patch: Partial<Pick<BuyOrder, "status" | "paymentReference" | "partnerOrderId" | "error">>): Promise<void>;
  spentUsdCents(sinceMs: number, userId?: string): Promise<number>;
}

export class MemoryLedger implements BuyLedger {
  readonly durable: boolean;
  readonly rows: BuyOrder[] = [];
  private readonly now: () => number;
  constructor(opts: { durable?: boolean; now?: () => number } = {}) {
    this.durable = opts.durable ?? false;
    this.now = opts.now ?? (() => Date.now());
  }
  async findByKey(userId: string, key: string) {
    return this.rows.find((r) => r.userId === userId && r.idempotencyKey === key) ?? null;
  }
  async findActiveForDomain(userId: string, domain: string, sinceMs: number) {
    return this.rows.find((r) => r.userId === userId && r.domain === domain && r.createdAt >= sinceMs && SPENDING_STATUSES.includes(r.status)) ?? null;
  }
  async insert(o: Omit<BuyOrder, "id" | "createdAt">) {
    if (this.rows.some((r) => r.idempotencyKey === o.idempotencyKey)) return null;
    const row: BuyOrder = { ...o, id: `mem-${this.rows.length + 1}`, createdAt: this.now() };
    this.rows.push(row);
    return row;
  }
  async update(id: string, patch: Partial<Pick<BuyOrder, "status" | "paymentReference" | "partnerOrderId" | "error">>) {
    const r = this.rows.find((x) => x.id === id);
    if (r) Object.assign(r, patch);
  }
  async spentUsdCents(sinceMs: number, userId?: string) {
    return this.rows
      .filter((r) => r.createdAt >= sinceMs && SPENDING_STATUSES.includes(r.status) && (!userId || r.userId === userId))
      .reduce((s, r) => s + r.usdCents, 0);
  }
}
