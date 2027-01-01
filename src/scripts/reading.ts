function enableSpoiler(span: HTMLElement) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "spoiler";
  button.textContent = span.textContent;
  let pinned = false;
  function reveal(visible: boolean) {
    button.setAttribute("aria-expanded", String(visible));
    button.setAttribute("aria-label", visible ? button.textContent + "，收起" : "显示遮挡的文字");
  }
  reveal(false);
  button.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "mouse") reveal(true);
  });
  button.addEventListener("pointerleave", () => reveal(pinned));
  button.addEventListener("click", () => {
    pinned = !pinned;
    reveal(pinned);
  });
  button.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      pinned = false;
      reveal(false);
    }
  });
  span.replaceWith(button);
}

document.addEventListener("astro:page-load", () => {
  for (const span of document.querySelectorAll<HTMLElement>("article.prose span.spoiler")) {
    enableSpoiler(span);
  }
});

let request = 0;
document.addEventListener("astro:before-swap", () => request++);

document.addEventListener("click", async (event) => {
  if (
    event.defaultPrevented ||
    event.button ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey
  )
    return;
  const link =
    event.target instanceof Element &&
    event.target.closest<HTMLAnchorElement>("article.prose a[data-photo]");
  if (!link) return;
  const dialog = link.closest("article")?.querySelector<HTMLDialogElement>("dialog.photo-viewer");
  const thumb = link.querySelector("img");
  if (!dialog?.showModal || !thumb?.naturalWidth) return;
  event.preventDefault();
  const id = ++request;
  try {
    const { showPhoto } = await import("./photo-viewer");
    if (id === request && link.isConnected && !dialog.open) {
      showPhoto(dialog, link, thumb, event.detail === 0);
    }
  } catch {
    if (id === request && link.isConnected) location.assign(link.href);
  }
});
