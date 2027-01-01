// Leave the original Markdown links intact when native light dismissal isn't available.
function attachNote(article: HTMLElement, link: HTMLAnchorElement) {
  const source = document.getElementById(link.getAttribute("href")!.slice(1));
  if (!source?.matches("[data-footnotes] li") || !article.contains(source)) return;

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.id = link.id;
  trigger.dataset.footnoteRef = "";
  trigger.textContent = link.textContent;
  trigger.setAttribute("aria-label", "注释 " + link.textContent);
  const note = document.createElement("aside");
  note.className = "footnote";
  note.popover = "auto";
  note.tabIndex = -1;
  note.setAttribute("role", "note");
  article.append(note);
  trigger.popoverTargetElement = note;
  link.replaceWith(trigger);

  let keyboard = false;
  trigger.addEventListener("click", (event) => {
    keyboard = event.detail === 0;
  });
  note.addEventListener("toggle", () => {
    if (!note.matches(":popover-open")) {
      note.replaceChildren();
      note.style.visibility = "";
      return;
    }
    const copy = source.cloneNode(true) as HTMLElement;
    for (const back of copy.querySelectorAll("[data-footnote-backref]")) back.remove();
    for (const child of copy.querySelectorAll("[id]")) child.removeAttribute("id");
    note.replaceChildren(...copy.childNodes);
    note.scrollTop = 0;
    followMarker(article, trigger, note);
    if (keyboard) note.focus({ preventScroll: true });
    else if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      note.animate(
        [
          { opacity: 0, transform: "scale(.98)" },
          { opacity: 1, transform: "scale(1)" },
        ],
        {
          duration: 160,
          easing: "cubic-bezier(.23, 1, .32, 1)",
        },
      );
    }
  });
}

function followMarker(article: HTMLElement, trigger: HTMLElement, note: HTMLElement) {
  const active = new AbortController();
  const { signal } = active;
  const place = () => {
    const ref = trigger.getBoundingClientRect();
    const column = article.getBoundingClientRect();
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const bottom = top + (viewport?.height ?? innerHeight);
    if (ref.bottom < top || ref.top > bottom) return note.hidePopover();
    const gap = 16;
    const above = ref.top - top - gap - 12;
    const below = bottom - ref.bottom - gap - 12;
    const up = below < note.scrollHeight && above > below;
    note.style.maxHeight = Math.max(0, up ? above : below) + "px";
    const width = note.offsetWidth;
    const center = ref.left + ref.width / 2;
    const left = Math.max(column.left, Math.min(center - width / 2, column.right - width));
    note.style.left = Math.round(left) + "px";
    note.style.top = Math.round(up ? ref.top - gap - note.offsetHeight : ref.bottom + gap) + "px";
    note.style.transformOrigin = center - left + (up ? "px bottom" : "px top");
    note.style.visibility = "visible";
  };
  const observe = new ResizeObserver(place);
  observe.observe(article);
  observe.observe(note);
  signal.addEventListener("abort", () => observe.disconnect());
  for (const target of [window, window.visualViewport]) {
    target?.addEventListener("scroll", place, { passive: true, signal });
    target?.addEventListener("resize", place, { signal });
  }
  document.addEventListener(
    "focusin",
    (event) => {
      if (event.target !== trigger && !note.contains(event.target as Node)) note.hidePopover();
    },
    { signal },
  );
  document.addEventListener("astro:before-swap", () => note.hidePopover(), { signal });
  note.addEventListener("beforetoggle", () => active.abort(), { once: true, signal });
  place();
}

document.addEventListener("astro:page-load", () => {
  const article = document.querySelector<HTMLElement>("article.prose");
  if (!article || !("popoverTargetElement" in HTMLButtonElement.prototype)) return;
  for (const link of article.querySelectorAll<HTMLAnchorElement>(
    'a[data-footnote-ref][href^="#"]',
  )) {
    attachNote(article, link);
  }
});
