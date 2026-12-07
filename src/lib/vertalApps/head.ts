/** Vertal Apps · troca manifesto, ícones, cor e título da página pelos do app instalado. */
import { appBase, assetQuery } from "./core";

function setHeadLink(rel: string, href: string) {
  let el = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement("link");
    el.rel = rel;
    document.head.appendChild(el);
  }
  el.href = href;
}

function setMeta(name: string, content: string) {
  let el = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.name = name;
    document.head.appendChild(el);
  }
  el.content = content;
}

/** Troca manifesto, ícones e título da página pelos do app (cada app tem escopo e id próprios). */
export function applyAppHead(id: string, name: string, color: string, version: string) {
  const base = appBase(id);
  const q = assetQuery(name, color, version);
  setHeadLink("manifest", `${base}manifest.webmanifest?${q}`);
  setHeadLink("apple-touch-icon", `${base}icon-192.png?${q}`);
  setHeadLink("icon", `${base}icon.svg?${q}`);
  setMeta("theme-color", color);
  setMeta("apple-mobile-web-app-capable", "yes");
  setMeta("mobile-web-app-capable", "yes");
  setMeta("apple-mobile-web-app-title", name);
  setMeta("application-name", name);
  document.title = name;
}
