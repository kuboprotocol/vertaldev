// Textos do Vertal Chat como tela principal do Vertal Dev (VERTAL_APP_SHELL). O campo de mensagem é o Input
// Universal: o agente lê o pedido pelo Input Universal (ferramenta do agente desde o PR #678) e escolhe a ferramenta.
export const SHELL_CHAT_NAME = 'Vertal Dev';
export const SHELL_CHAT_PLACEHOLDER = 'Peça qualquer coisa: texto, imagem, vídeo, arquivo ou voz';

/** Atalhos do "+" e da aba Início: o que o Input Universal sabe fazer (cada um só preenche o campo). */
export const SHELL_INPUT_STARTERS: Array<{ label: string; text: string }> = [
  { label: 'Imagem', text: 'Crie uma imagem de ' },
  { label: 'Vídeo', text: 'Crie um vídeo curto sobre ' },
  { label: 'Música', text: 'Componha uma música ' },
  { label: 'Post para redes sociais', text: 'Crie um post para Instagram sobre ' },
  { label: 'Documento', text: 'Escreva um documento sobre ' },
  { label: 'Planilha', text: 'Monte uma planilha de ' },
  { label: 'Apresentação', text: 'Monte uma apresentação sobre ' },
  { label: 'Design no Canvas', text: 'Desenhe no Canvas um layout de ' },
  { label: 'Site ou aplicativo', text: 'Construa um aplicativo que ' },
  { label: 'Ebook', text: 'Escreva um ebook sobre ' },
  { label: 'Cortes de vídeo', text: 'Faça cortes virais deste vídeo: ' },
  { label: 'Ler meus e-mails', text: 'Resuma meus e-mails não lidos de hoje.' },
];
