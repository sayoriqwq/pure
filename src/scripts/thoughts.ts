import DOMPurify from "dompurify";

type Thought = { key: string; date: string; html: string };
type Page = { items: Thought[]; next?: string };

async function load(view: HTMLElement, signal: AbortSignal, before?: string): Promise<Page> {
  if (!view.dataset.endpoint) return { items: JSON.parse(view.dataset.preview!) };
  const url = new URL(view.dataset.endpoint);
  if (before) url.searchParams.set("before", before);
  const response = await fetch(url, { cache: "no-store", signal });
  if (!response.ok) throw new Error("Thoughts unavailable");
  const page = await response.json();
  if (
    !Array.isArray(page?.items) ||
    !page.items.every(
      (item: Thought) =>
        typeof item?.key === "string" &&
        typeof item.html === "string" &&
        /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(item.date),
    ) ||
    (page.next !== undefined && (typeof page.next !== "string" || page.next === before))
  ) {
    throw new Error("Invalid feed");
  }
  return page;
}

function fragment(html: string) {
  const content = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      "p",
      "br",
      "a",
      "em",
      "strong",
      "s",
      "img",
      "code",
      "pre",
      "blockquote",
      "ul",
      "ol",
      "li",
      "hr",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
    ],
    ALLOWED_ATTR: ["href", "src", "title", "alt", "width", "height"],
    ALLOW_DATA_ATTR: false,
  });
  if (!content) throw new Error("Invalid Markdown rendering");
  for (const image of content.querySelectorAll("img")) image.loading = "lazy";
  for (const p of content.querySelectorAll("p")) {
    if (p.querySelector("img") && !p.textContent?.trim() && !p.querySelector(":not(img,br)")) {
      p.replaceWith(...p.querySelectorAll("img"));
    }
  }
  for (const first of content.querySelectorAll("img")) {
    if (first.parentNode !== content || first.nextElementSibling?.tagName !== "IMG") continue;
    const group = document.createElement("div");
    group.className = "photos";
    first.before(group);
    while (group.nextElementSibling?.tagName === "IMG") group.append(group.nextElementSibling);
  }
  return content;
}

function dayLabel(date: string) {
  const day = new Date(date + "T00:00:00");
  const now = new Date();
  if (now.toDateString() === day.toDateString()) return "Today";
  return day.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: day.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

// Unlike articles, these characters aren't known at build time. Request only
// the ranges needed by the sanitized text, before attaching it to the page.
async function prepare(items: Thought[], fallback: Set<string>, signal: AbortSignal) {
  const rows = items.map(({ key, date, html }) => {
    const body = document.createElement("div");
    body.className = "thought";
    body.append(fragment(html));
    return { key, date, body };
  });
  const ready = new Set<string>();
  const loads = rows.map(async ({ key, body }) => {
    if (!document.fonts || fallback.has(key)) return;
    const chars = {
      400: body.textContent,
      600: Array.from(body.querySelectorAll("strong"), (node) => node.textContent).join(""),
    };
    await Promise.all(
      Object.entries(chars).map(([weight, text]) => {
        const glyphs = [...new Set(text.replace(/[\s -~]/g, ""))].join("");
        if (glyphs) return document.fonts.load(`${weight} 15.5px "Noto Sans SC"`, glyphs);
      }),
    );
    ready.add(key);
  });
  // On a slow connection, keep the local face for that entry for this visit.
  // Even a later visibility refresh must not replace text under the reader.
  let timer: number | undefined;
  await Promise.race([
    Promise.allSettled(loads),
    new Promise<void>((resolve) => {
      timer = window.setTimeout(resolve, 600);
    }),
  ]);
  clearTimeout(timer);
  if (!signal.aborted) {
    for (const { key, body } of rows) {
      if (ready.has(key)) body.classList.add("typeset");
      else fallback.add(key);
    }
  }
  return rows;
}

function append(entries: HTMLElement, items: Awaited<ReturnType<typeof prepare>>) {
  for (const item of items) {
    const day = item.date.slice(0, 10);
    let section = entries.lastElementChild;
    if (section?.getAttribute("data-day") !== day) {
      section = document.createElement("section");
      section.setAttribute("data-day", day);
      const header = document.createElement("header");
      const label = document.createElement("h2");
      label.textContent = dayLabel(day);
      header.append(label);
      section.append(header);
      entries.append(section);
    }
    const row = document.createElement("article");
    row.tabIndex = 0;
    row.dataset.key = item.key;
    const time = document.createElement("time");
    time.dateTime = item.date.replace(" ", "T");
    time.textContent = item.date.slice(11);
    row.append(item.body, time);
    section.append(row);
  }
}

type ReadingPosition = { visible: { key: string; top: number }[]; through: string };

function position(entries: HTMLElement): ReadingPosition | undefined {
  if (!window.scrollY) return;
  const visible = [];
  let through = "";
  for (const row of entries.querySelectorAll("article")) {
    const { top, bottom } = row.getBoundingClientRect();
    if (top >= innerHeight) break;
    if (bottom <= 0) continue;
    visible.push({ key: row.dataset.key!, top });
    through = row.querySelector("time")!.dateTime.replace("T", " ");
  }
  if (visible.length) return { visible, through };
}

const positions = new Map<number, ReadingPosition>();

async function readWindow(
  view: HTMLElement,
  signal: AbortSignal,
  before?: string,
  target?: ReadingPosition,
) {
  let page = await load(view, signal, before);
  const items = page.items;
  const last = target?.visible.at(-1);
  while (
    page.next &&
    target &&
    last &&
    !page.items.some((item) => item.key === last.key) &&
    page.items.length &&
    page.items.at(-1)!.date >= target.through
  ) {
    page = await load(view, signal, page.next);
    items.push(...page.items);
  }
  return { items, next: page.next };
}

function openFeed(view: HTMLElement) {
  const entries = view.querySelector<HTMLElement>("#entries")!;
  const status = view.querySelector<HTMLElement>("[role=status]")!;
  const clear = view.querySelector<HTMLButtonElement>("#clear")!;
  const retry = view.querySelector<HTMLButtonElement>("#retry")!;
  const older = view.querySelector<HTMLButtonElement>("#older")!;
  const index = history.state?.index;
  const lifecycle = new AbortController();
  const { signal } = lifecycle;
  let request: AbortController | undefined;
  const fallback = new Set<string>();
  let next: string | undefined;
  const toggle = () => {
    const pressed = entries.classList.toggle("clear");
    clear.setAttribute("aria-pressed", String(pressed));
    clear.textContent = pressed ? "soften (B)" : "clear all (B)";
  };
  document.addEventListener(
    "keydown",
    (e) => {
      if (
        e.key.toLowerCase() !== "b" ||
        e.repeat ||
        e.metaKey ||
        e.altKey ||
        e.ctrlKey ||
        e.shiftKey ||
        e.isComposing ||
        clear.hidden
      )
        return;
      if (
        e.target instanceof HTMLElement &&
        (e.target.isContentEditable || e.target.closest("input,textarea,select"))
      )
        return;
      toggle();
    },
    { signal },
  );
  clear.onclick = toggle;

  async function update(extend = false, restore?: ReadingPosition) {
    request?.abort();
    const current = (request = new AbortController());
    retry.hidden = true;
    older.hidden = true;
    try {
      const target = extend ? undefined : (restore ?? position(entries));
      const { items, next: cursor } = await readWindow(
        view,
        current.signal,
        extend ? next : undefined,
        target,
      );
      if (current.signal.aborted) return;
      const prepared = await prepare(items, fallback, current.signal);
      if (current.signal.aborted) return;
      const anchor = restore ?? position(entries);
      const active = document.activeElement;
      const focusKey = active?.closest("article")?.dataset.key;
      const link = active?.getAttribute("href");
      if (!extend) entries.replaceChildren();
      append(entries, prepared);
      next = cursor;
      const header = entries.querySelector("header");
      clear.hidden = !header;
      if (header && clear.parentNode !== header) header.append(clear);
      status.textContent = header ? "" : "暂时还没有碎碎念。";
      older.hidden = !next;
      if (!extend) {
        const rows = Array.from(entries.querySelectorAll("article"));
        if (active === clear) clear.focus({ preventScroll: true });
        if (focusKey) {
          const row = rows.find((row) => row.dataset.key === focusKey);
          const child = Array.from(row?.querySelectorAll("a") ?? []).find(
            (a) => a.getAttribute("href") === link,
          );
          (child ?? row)?.focus({ preventScroll: true });
        }
        for (const { key, top } of anchor?.visible ?? []) {
          const row = rows.find((row) => row.dataset.key === key);
          if (!row) continue;
          window.scrollBy(0, row.getBoundingClientRect().top - top);
          break;
        }
      }
    } catch {
      if (current.signal.aborted) return;
      status.textContent = "暂时无法读取最新内容。";
      retry.hidden = false;
      retry.onclick = () => update(extend, restore);
    }
  }
  older.onclick = () => update(true);
  document.addEventListener(
    "visibilitychange",
    () => {
      if (!document.hidden) void update();
    },
    { signal },
  );
  window.addEventListener(
    "pageshow",
    (e) => {
      if (e.persisted) void update();
    },
    { signal },
  );
  document.addEventListener(
    "astro:before-swap",
    () => {
      const mark = position(entries);
      if (mark) positions.set(index, mark);
      else positions.delete(index);
      request?.abort();
      lifecycle.abort();
    },
    { signal },
  );
  void update(false, positions.get(index));
}

document.addEventListener("astro:page-load", () => {
  const view = document.getElementById("thoughts");
  if (view) openFeed(view);
});
