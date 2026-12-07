/**
 * Livro de pedidos do Vertal Agent Pay (idempotência, tentativas, teto de gasto e histórico). PURO: a versão Supabase
 * fica em edge.ts. Tabela proposta (NÃO aplicada): supabase/manual/20261206_vertal_agent_pay_orders.sql.
 *
 * Status:
 *  charging              tentativa em curso (o servidor está falando com o banco)
 *  needs_authentication  o banco pediu autenticação (3DS) no navegador
 *  needs_cvc             recusado pelo código de segurança: espera o CVC + novo toque
 *  verifying             resultado incerto: consultar o Stripe antes de qualquer nova tentativa
 *  paid                  pago
 *  failed                recusado (ou a tentativa incerta não existe no Stripe): nova tentativa só com novo toque
 */
export type PayOrderStatus = "charging" | "needs_authentication" | "needs_cvc" | "verifying" | "paid" | "failed";

export interface PayOrder {
  id: string;
  userId: string;
  idempotencyKey: string;
  surface: string;
  merchant: string;
  merchantName: string;
  summary: string;
  amountMinor: number;
  currency: string;
  usdCents: number;
  status: PayOrderStatus;
  attempt: number;
  /** Quando a tentativa atual começou (ms) — a busca do Stripe tem atraso; "não achei" só vale depois de uma janela. */
  attemptAt: number;
  paymentReference: string | null;
  cardBrand: string;
  cardLast4: string;
  sandbox: boolean;
  error: string | null;
  createdAt: number;
}

/** Status que contam no gasto (dinheiro do cliente preso ou cobrado). */
export const SPENDING_STATUSES: PayOrderStatus[] = ["charging", "needs_authentication", "verifying", "paid"];

export type PayOrderPatch = Partial<Pick<PayOrder, "status" | "attempt" | "attemptAt" | "paymentReference" | "error">>;

export interface PayLedger {
  /** false = tabela ausente/sem acesso (fica em memória; só serve para o modo de teste). */
  readonly durable: boolean;
  findByKey(userId: string, key: string): Promise<PayOrder | null>;
  /** Insere; devolve null se a chave já existe (outro toque ganhou a corrida). */
  insert(o: Omit<PayOrder, "id" | "createdAt">): Promise<PayOrder | null>;
  /**
   * Atualiza só se o status atual for um dos `fromStatuses` (trava otimista: dois toques ao mesmo tempo não abrem duas
   * tentativas). Devolve true se atualizou.
   */
  update(id: string, patch: PayOrderPatch, fromStatuses?: PayOrderStatus[]): Promise<boolean>;
  /** Gasto do cliente desde `sinceMs`, só pedidos do mesmo tipo (teste conta com teste; real com real). */
  spentUsdCents(sinceMs: number, userId: string, sandbox: boolean): Promise<number>;
  history(userId: string, limit: number): Promise<PayOrder[]>;
}

export class MemoryPayLedger implements PayLedger {
  readonly durable: boolean;
  readonly rows: PayOrder[] = [];
  private readonly now: () => number;
  constructor(opts: { durable?: boolean; now?: () => number } = {}) {
    this.durable = opts.durable ?? false;
    this.now = opts.now ?? (() => Date.now());
  }
  async findByKey(userId: string, key: string) {
    const r = this.rows.find((x) => x.userId === userId && x.idempotencyKey === key);
    return r ? { ...r } : null;
  }
  async insert(o: Omit<PayOrder, "id" | "createdAt">) {
    if (this.rows.some((r) => r.idempotencyKey === o.idempotencyKey)) return null;
    const row: PayOrder = { ...o, id: `mem-${this.rows.length + 1}`, createdAt: this.now() };
    this.rows.push(row);
    return { ...row };
  }
  async update(id: string, patch: PayOrderPatch, fromStatuses?: PayOrderStatus[]) {
    const r = this.rows.find((x) => x.id === id);
    if (!r || (fromStatuses && !fromStatuses.includes(r.status))) return false;
    Object.assign(r, patch);
    return true;
  }
  async spentUsdCents(sinceMs: number, userId: string, sandbox: boolean) {
    return this.rows
      .filter((r) => r.userId === userId && r.createdAt >= sinceMs && SPENDING_STATUSES.includes(r.status) && r.sandbox === sandbox)
      .reduce((s, r) => s + r.usdCents, 0);
  }
  async history(userId: string, limit: number) {
    return this.rows.filter((r) => r.userId === userId).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map((r) => ({ ...r }));
  }
}
