// NAV_LOGIN_CARD: opções do cartão de login ("Entrar com Google/Apple…" só depois do toque; "Abrir navegador ao vivo").
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { callNavigator } = vi.hoisted(() => ({ callNavigator: vi.fn(async (..._args: unknown[]) => ({ ok: true, status: "ok", controlUrl: "https://live.example/ctl" })) }));
vi.mock("@/lib/navigator/client", () => ({
  callNavigator,
  navigatorAudioUrl: vi.fn(async () => ({ ok: false, message: "sem áudio no teste" })),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn(async () => ({ data: null, error: null })) } } }));

import { NavigatorRequestCard } from "@/components/navigator/NavigatorSecureForms";
import * as store from "@/lib/navigator/store";
import type { NavigatorPending } from "@/lib/navigator/navigatorCore";

const SID = "22222222-2222-4222-8222-222222222222";
afterEach(() => {
  store.__resetNavigatorStore();
  callNavigator.mockClear();
});

describe("cartão de login com opções (NAV_LOGIN_CARD)", () => {
  it("sem loginCard: cartão de sempre, sem opções extras", () => {
    const p: NavigatorPending = { id: "abcdef1234567890", kind: "login", host: "x.com", domain: "x.com", loginFields: ["username"] };
    store.__patchNavigatorStoreForTest({ sessionId: SID, pending: [p] });
    render(<NavigatorRequestCard pending={p} />);
    expect(screen.queryByTestId("navigator-login-options")).toBeNull();
    expect(screen.getByLabelText("E-mail ou usuário")).toBeInTheDocument();
  });

  it("usuário do X + opção Google: o agente só recebe a escolha depois do toque", async () => {
    const p: NavigatorPending = { id: "abcdef1234567891", kind: "login", host: "x.com", domain: "x.com", loginFields: ["username"], loginCard: true, providers: ["google", "apple"] };
    store.__patchNavigatorStoreForTest({ sessionId: SID, pending: [p] });
    render(<NavigatorRequestCard pending={p} />);
    expect(screen.getByLabelText("E-mail ou usuário")).toBeInTheDocument();
    expect(screen.getByTestId("navigator-login-provider-apple")).toBeInTheDocument();
    expect(callNavigator).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(screen.getByTestId("navigator-login-provider-google")); });
    expect(callNavigator).toHaveBeenCalledWith("input", { sessionId: SID, requestId: p.id, kind: "login", provider: "google" });
  });

  it("página só com botões de provedor: sem campos, com 'Abrir navegador ao vivo'", async () => {
    const p: NavigatorPending = { id: "abcdef1234567892", kind: "login", host: "example.com", domain: "example.com", loginFields: [], loginCard: true, providers: ["google"], providersOnly: true };
    store.__patchNavigatorStoreForTest({ sessionId: SID, pending: [p] });
    render(<NavigatorRequestCard pending={p} />);
    expect(screen.queryByLabelText("E-mail ou usuário")).toBeNull();
    await act(async () => { fireEvent.click(screen.getByTestId("navigator-login-live")); });
    expect(callNavigator).toHaveBeenCalledWith("takeover", { sessionId: SID });
    expect(callNavigator).toHaveBeenCalledWith("input", { sessionId: SID, requestId: p.id, kind: "login", manual: true });
  });
});
