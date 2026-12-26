// BUILDER_MOBILE_TOPBAR (08/12/2026, aprovação dele "arrume todas as pendências" 09:59): no celular (390 px) o
// "Publicar 🚀" do /builder ficava fora da tela (barra de 567 px, só arrastando). Com a flag, abaixo de sm o selo
// Editando/Publicado e o contador somem e o Publicar cabe. Desligada (padrão no código) = barra de antes.
export function builderMobileTopbarOn(v: unknown = import.meta.env.VITE_BUILDER_MOBILE_TOPBAR): boolean {
  return String(v ?? '') === 'true'
}
