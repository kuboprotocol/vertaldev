# Vertal Chat · texto da loja (RASCUNHO — não enviado)

Publicar exige: conta de desenvolvedor da Chrome Web Store (taxa única de US$ 5), política de privacidade em URL pública
(sugestão: `https://vertal.dev/privacidade/extensao`), capturas 1280×800, ícone 128×128 e o OK do Laércio.

## Português (pt-BR)

**Nome:** Vertal Chat
**Resumo (até 132):** O Vertal Chat no navegador: pergunte sobre a página, deixe-o agir nas abas com sua aprovação e teste trades na testnet.
**Categoria:** Produtividade

**Descrição:**
O Vertal Chat agora fica ao lado de qualquer página, com a sua conta do vertal.dev: o mesmo chat, a mesma memória e os mesmos modelos.

• Pergunte sobre a página aberta, peça um resumo ou uma explicação.
• Modo Agir: diga o que fazer e o Vertal clica, digita e navega na aba, passo a passo, mostrando cada passo.
• Você no controle: nada é enviado, comprado, publicado ou apagado sem a sua aprovação. Você decide em quais sites ele pode entrar (só desta vez, sempre ou nunca) e pode parar a qualquer momento.
• Privacidade: campos de senha, cartão e códigos nunca são lidos nem preenchidos. Bancos e sites de governo ficam bloqueados por padrão.
• Trade (beta): leia uma página de DEX e monte uma proposta do Vertal Trade AI na testnet ou no modo simulado. A IA nunca assina: você aprova e assina na sua própria carteira.

Requer conta no vertal.dev.

## English

**Name:** Vertal Chat
**Summary:** Vertal Chat in your browser: ask about any page, let it act in your tabs with your approval, test trades on testnet.
**Category:** Productivity

**Description:**
Vertal Chat now sits next to any page, with your vertal.dev account: same chat, same memory, same models.

• Ask about the open page, get a summary or an explanation.
• Act mode: tell it what to do and Vertal clicks, types and navigates in your tab, step by step, showing every step.
• You stay in control: nothing is sent, bought, posted or deleted without your approval. You choose which sites it may use (just once, always or never) and can stop it anytime.
• Privacy: password, card and verification-code fields are never read or filled. Banking and government sites are blocked by default.
• Trade (beta): read a DEX page and build a Vertal Trade AI proposal on testnet or paper mode. The AI never signs: you approve and sign in your own wallet.

Requires a vertal.dev account.

## Español

**Nombre:** Vertal Chat
**Resumen:** Vertal Chat en tu navegador: pregunta sobre la página, deja que actúe con tu aprobación y prueba trades en testnet.
**Categoría:** Productividad

**Descripción:**
Vertal Chat ahora está al lado de cualquier página, con tu cuenta de vertal.dev: el mismo chat, la misma memoria y los mismos modelos.

• Pregunta sobre la página abierta, pide un resumen o una explicación.
• Modo Actuar: dile qué hacer y Vertal hace clic, escribe y navega en la pestaña, paso a paso, mostrando cada paso.
• Tú tienes el control: nada se envía, compra, publica o borra sin tu aprobación. Tú decides en qué sitios puede entrar (solo esta vez, siempre o nunca) y puedes detenerlo cuando quieras.
• Privacidad: los campos de contraseña, tarjeta y códigos nunca se leen ni se rellenan. Bancos y sitios de gobierno están bloqueados por defecto.
• Trade (beta): lee una página de DEX y arma una propuesta de Vertal Trade AI en testnet o modo simulado. La IA nunca firma: tú apruebas y firmas en tu propia billetera.

Requiere cuenta de vertal.dev.

## Justificativas de permissões (formulário da loja)

| Permissão | Por quê |
|---|---|
| `sidePanel` | Mostrar o chat no painel lateral. |
| `storage` | Guardar a sessão da extensão, o idioma e a lista de sites permitidos/bloqueados. |
| `scripting` | Ler e agir na página **só** quando o usuário pede e **só** em sites que ele permitiu. |
| `tabs` | Saber a URL da aba ativa para pedir permissão do site certo e abrir o vertal.dev/abas novas na tarefa. |
| `tabGroups` | Juntar as abas de uma tarefa no grupo "Vertal". |
| `optional_host_permissions` (`https://*/*`, `http://*/*`) | Pedidas site a site, com "só desta vez / sempre / nunca". Nenhum site é lido sem o pedido. |
| host `*.supabase.co` do projeto | Falar com o backend do vertal.dev (chat, agente, trade). |
| content script em `vertal.dev/extension/connect` | Receber o código de uso único que conecta a conta (sem senha). |

**Uso único (single purpose):** assistente de IA do vertal.dev no navegador, que responde sobre a página e age nela com a aprovação do usuário.

**Código remoto:** nenhum. Todo o código está no pacote; o servidor só devolve dados (texto e JSON).
