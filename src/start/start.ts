import type { StartInfo } from "../shared/messages.ts";
import { startUrl } from "../shared/start-url.ts";
import { drawTabIcon } from "../shared/tab-marker.ts";
import { avatar, h, icon, send } from "../ui/dom.ts";
import { tr } from "../ui/locale.ts";

const app = document.getElementById("app")!;
async function main(): Promise<void> {
  const info = await send<StartInfo | null>({ type: "mac:start-info" });
  if (!info) {
    app.replaceChildren(h("h1", {}, tr("No container", "Без контейнера")), h("p", { class: "secondary" }, tr("Open a new tab using the Containers extension.", "Откройте новую вкладку через расширение «Контейнеры».")));
    return;
  }
  const c = info.container;
  document.title = c.name;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    drawTabIcon(ctx, null, 0, 0, c.color);
    ctx.fillStyle = ctx.strokeStyle as string;
    ctx.beginPath(); ctx.arc(16, 16, 5, 0, Math.PI * 2); ctx.fill();
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (link) link.href = canvas.toDataURL("image/png");
  }
  const address = h("input", { class: "input", type: "text", autocomplete: "off", placeholder: tr("Address or search", "Адрес или поиск"), "aria-label": tr("Address or search", "Адрес или поиск") });
  const notice = h("p", { role: "alert", class: "error-text" });
  let busy = false;
  async function navigate(url: string | null): Promise<void> {
    if (busy) return;
    if (!url) { notice.textContent = tr("Enter a valid web address or search", "Введите корректный адрес или поисковый запрос"); return; }
    busy = true;
    notice.textContent = "";
    try { await send({ type: "mac:start-navigate", url }); }
    catch (e) { notice.textContent = String(e); busy = false; }
  }
  app.replaceChildren(
    h("header", { class: "identity", "data-color": c.color }, avatar(c, { large: true }), h("div", {}, h("h1", {}, c.name), h("p", { class: "secondary" }, tr("Container tab", "Вкладка контейнера")))),
    h("form", { class: "search-form", onsubmit: (e: Event) => { e.preventDefault(); void navigate(startUrl(address.value)); } },
      address, h("button", { class: "btn filled", type: "submit" }, icon("search"), tr("Open", "Открыть"))),
    notice,
    h("section", {}, h("h2", {}, tr("Assigned sites", "Закреплённые сайты")),
      info.sites.length ? h("div", { class: "tiles" }, ...info.sites.map((host) => h("button", { class: "card site-tile", type: "button", title: host, onclick: () => void navigate(startUrl("https://" + host)) }, icon("globe"), h("span", {}, host))))
        : h("p", { class: "secondary" }, tr("Assign a website using the container menu.", "Закрепите сайт через меню контейнеров."))),
    h("p", { class: "secondary tip" }, tr("You can also type in the browser address bar.", "Можно также вводить адрес в Умную строку браузера.")));
}
void main().catch((e) => app.replaceChildren(h("p", { role: "alert" }, String(e))));
