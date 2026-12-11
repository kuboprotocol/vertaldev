# Vertal Linux — agente de código + terminal Linux (Nuvem ou Local)

Pedido do Laércio (11/12/2026 01:00): portar a aba Linux do LOUCA para o Vertal Dev. Princípio: **a pessoa sempre decide**.
Cada projeto é criado em **um** modo, escolhido por ela, e não muda depois (para o outro modo, outro projeto):

- **Nuvem**: Linux (Debian, git, python3, node, apt) numa sandbox do Vertal, um volume por projeto em `/work` (os arquivos ficam).
  0,25–1 CPU, 512 MiB–2 GiB, sem GPU, desliga sozinho após 5 min parado ou 60 min no total, só internet pública.
- **Local**: Linux (Alpine via proot) dentro do celular, só no app Android do Vertal Dev. O cérebro roda no servidor; os comandos no aparelho.

## Onde fica
- Tela: `/linux` (`src/pages/VertalLinuxPage.tsx`, cliente `src/lib/vertalLinux/`). Sem liberação → 404.
- Servidor: função própria `supabase/functions/vertal-linux` (não toca vibe-code-agent nem creative-router);
  lógica pura em `supabase/functions/_shared/vertalLinux/{core,safety,server}.ts`, ligações reais em `edge.ts`.
- Sandboxes: `infra/vertal-linux-modal/vertal_linux.py` (app próprio `vertal-linux`, volumes `vertal-linux-p-<projeto>`,
  token no cabeçalho `x-vertal-linux-token`).
- Android: `android/app/src/main/java/dev/kubovibe/app/VertalLinux.java` + `jniLibs/` (ponte `window.VertalLinux`,
  só responde na tela `/linux` do próprio app).
- Banco: `supabase/migrations/20261211050000_vertal_linux.sql` (3 tabelas novas, RLS, só service_role). Aditiva.

## Preços (iguais ao LOUCA; créditos de 1 = US$0,03; extrato do Vertal, categoria `vertal_linux`)
| O quê | Créditos |
|---|---|
| Pedido ao agente (os dois modos) | reserva **5**; no fim cobra `max(1, ceil(custo_atacado ÷ 1,20 × 1,69))` (= custo × 1,69 ÷ US$0,03), no máximo 5, e devolve o resto; falha do cérebro devolve tudo |
| Ligar o Linux na nuvem (inclui os 5 primeiros min) | **2** |
| Cada 5 min a mais de nuvem | **1** |
| Terminal no celular (Local) | **0** |

Sem saldo → HTTP **402** `{error:"insufficient_credits", needed, balance, missing, recharge_url:"https://vertal.dev/pricing#topup-title", line}`.
Ligar que falha devolve. Toda cobrança/devolução tem chave de idempotência. Conta admin (`is_admin`) nunca paga.
Pedidos parados há mais de 20 min são fechados (cobra o usado, devolve o resto) e sessões vencidas desligadas quando a pessoa abre a tela.
Preços mudam sem deploy com `VERTAL_LINUX_AGENT_PRICES` (JSON). Aumento de preço precisa do OK do Laércio.

## Segurança (`safety.ts`, portado sem afrouxar)
Bloqueia ferramentas de ataque, `nmap` fora da própria rede (e sempre na nuvem), segredos em comandos/arquivos; pede o "sim"
da pessoa para destrutivos (`rm -r/-f`, `dd of=`, `git push --force`, `reset --hard`, reboot…); caminhos só dentro do projeto;
comandos com tempo máximo (2 min) e saída cortada (24 KB); a sandbox não recebe nenhum segredo do servidor; Local roda com `env -i`.

## Flags (dentro do segredo JSON `VERTAL_GPU_CONFIG`; nunca segredo avulso)
- `VERTAL_LINUX_AGENT_ENABLED` = `"true"` liga (padrão desligado → 404).
- `VERTAL_LINUX_AGENT_USER_IDS` = uuids (vazio = só o Laércio). `"*"` é ignorado de propósito: abrir para todos exige mudança de código e OK dele.
- `VERTAL_LINUX_URL`, `VERTAL_LINUX_TOKEN`: controlador de sandboxes.

## Rollback
1. Desligar: `VERTAL_LINUX_AGENT_ENABLED="false"` no `VERTAL_GPU_CONFIG` (ou restaurar o backup do config). A tela vira 404, nada mais muda.
2. Código: reverter o PR. As tabelas `vertal_linux_*` podem ficar (não são lidas por mais nada).
3. Sandboxes: `modal app stop vertal-linux` (volumes ficam; apagar com `modal volume delete vertal-linux-p-<id>`).

## Ainda não
Modo Local precisa de um APK novo do Vertal Dev (build + publicação). Sem Bluetooth/APIs do Android para o agente, sem PTY (vim/top), sem tarefas em segundo plano.
