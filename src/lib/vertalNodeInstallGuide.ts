// Guia "Como instalar no Android" do Vertal Node (/recompensas), atrás de VITE_VERTAL_NODE_INSTALL_GUIDE.
// O APK é instalado fora do Google Play, então o navegador e o Google Play Protect mostram avisos.
// Regras do texto: só afirmações verdadeiras, sem exagero; nunca pedir para desligar o Play Protect.

/** Liga o guia só com VITE_VERTAL_NODE_INSTALL_GUIDE=true (padrão desligado). */
export function installGuideEnabled(v: unknown = import.meta.env.VITE_VERTAL_NODE_INSTALL_GUIDE): boolean {
  return typeof v === "string" && v.trim().toLowerCase() === "true";
}

export interface InstallGuideSection {
  id: string;
  title: string;
  paragraphs?: string[];
  steps?: string[];
  bullets?: string[];
  notes?: string[];
}

export interface InstallGuideCopy {
  title: string;
  intro: string;
  sections: InstallGuideSection[];
}

/**
 * Texto do guia em pt-BR. `partner` vem de VITE_VERTAL_NODE_PARTNER, a mesma variável do rodapé
 * "Partner: …": o nome do fornecedor do SDK só aparece quando ela está definida.
 */
export function installGuideCopy(partner?: string | null): InstallGuideCopy {
  const sdk = partner ? `o SDK de um parceiro (${partner})` : "o SDK de um parceiro";
  return {
    title: "Como instalar no Android",
    intro:
      "O Vertal Node ainda não está no Google Play. A instalação é feita pelo arquivo do app (APK), e o Android mostra alguns avisos no caminho. Veja o que esperar antes de começar.",
    sections: [
      {
        id: "download",
        title: "O que acontece ao baixar",
        steps: [
          "O navegador pode avisar que o arquivo pode ser prejudicial. Se quiser continuar, toque em \"Baixar mesmo assim\".",
          "Ao abrir o arquivo, o Android pede para permitir \"instalar apps desconhecidos\" no navegador (por exemplo, o Chrome). Permita só para esta instalação. Depois, você pode tirar essa permissão em Configurações.",
          "Toque em Abrir e depois em Instalar.",
        ],
      },
      {
        id: "play-protect",
        title: "O que o Google Play Protect vai mostrar",
        paragraphs: [
          "Durante a instalação, pode aparecer um cartão com o escudo do Google Play Protect e o título \"App nocivo bloqueado\". Logo abaixo vêm o nome do app, Vertal Node, a frase \"Este app pode colocar seu dispositivo ou dados em risco\", a opção \"Mais detalhes\" e um botão preto \"Entendi\".",
          "Atrás do cartão, o navegador continua mostrando o arquivo baixado (vertal-node-android-test-….apk, cerca de 8 MB) com os botões Excluir e Abrir.",
        ],
      },
      {
        id: "steps",
        title: "Passo a passo",
        steps: [
          "Toque em \"Mais detalhes\" para abrir o cartão.",
          "Role para baixo dentro do cartão.",
          "Toque em \"Instalar mesmo assim\". O texto pode mudar um pouco conforme a versão do Android e a marca do celular.",
        ],
        notes: [
          "Não toque em \"Entendi\". Esse botão cancela a instalação.",
          "Se o seu celular não mostrar a opção \"Instalar mesmo assim\", ainda não dá para instalar o Vertal Node nele. Estamos trabalhando para publicar o app no Google Play.",
          "Mantenha o Play Protect ligado. Não é preciso mudar nada nele para instalar o Vertal Node.",
        ],
      },
      {
        id: "why",
        title: "Por que esse aviso aparece",
        paragraphs: [
          `O Vertal Node ainda não está no Google Play e usa ${sdk} que compartilha parte da sua conexão de internet quando ela está ociosa. O Google classifica todos os apps desse tipo como potencialmente arriscados por padrão, e por isso mostra o aviso.`,
          "O que o app faz e o que não faz:",
        ],
        bullets: [
          "Só começa a funcionar depois que você toca em ATIVAR e aceita a tela do parceiro.",
          "Enquanto está ligado, mostra uma notificação fixa no celular.",
          "Você pode pausar ou desativar quando quiser.",
          "Não tem acesso aos seus arquivos, fotos, mensagens ou senhas.",
        ],
        notes: ["A escolha é sua. Se tiver dúvida, não instale."],
      },
      {
        id: "update",
        title: "Antes de instalar uma versão nova",
        paragraphs: [
          "Desinstale o Vertal Node antigo primeiro. As versões de teste têm assinaturas diferentes, e o Android não instala uma por cima da outra.",
        ],
      },
    ],
  };
}

/** Todo o texto do guia, numa string só (usado nos testes de linguagem). */
export function installGuidePlainText(copy: InstallGuideCopy): string {
  return [
    copy.title,
    copy.intro,
    ...copy.sections.flatMap((s) => [
      s.title,
      ...(s.paragraphs ?? []),
      ...(s.steps ?? []),
      ...(s.bullets ?? []),
      ...(s.notes ?? []),
    ]),
  ].join("\n");
}

/** Frases que o guia nunca pode conter. */
export const INSTALL_GUIDE_FORBIDDEN = [
  "rouba",
  "100% seguro",
  "falso positivo",
  "desative o Play Protect",
  "desligue o Play Protect",
] as const;
