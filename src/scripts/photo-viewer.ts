import "../styles/photo-viewer.css";

type Point = { x: number; y: number };
type Pose = Point & { scale: number };
const center = { x: 0, y: 0, scale: 1 };
const transform = ({ x, y, scale }: Pose) => `translate(${x}px, ${y}px) scale(${scale})`;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function showPhoto(
  dialog: HTMLDialogElement,
  link: HTMLAnchorElement,
  thumb: HTMLImageElement,
  keyboard: boolean,
) {
  const shade = dialog.querySelector<HTMLElement>(".photo-shade")!;
  const close = dialog.querySelector("button")!;
  const photo = new Image();
  photo.alt = thumb.alt;
  photo.draggable = false;
  photo.src = thumb.currentSrc || thumb.src;
  photo.style.setProperty("--aspect", String(thumb.naturalWidth / thumb.naturalHeight));
  dialog.append(photo);
  dialog.showModal();

  const active = new AbortController();
  const { signal } = active;
  const instant = keyboard || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const options = {
    duration: 180,
    easing: getComputedStyle(dialog).getPropertyValue("--ease-out").trim(),
  };
  let closing = false;
  let pose = center;
  let animation: Animation | undefined;
  let frame = 0;
  function origin(): Pose {
    const rect = thumb.getBoundingClientRect();
    return {
      x: rect.x + (rect.width - dialog.clientWidth) / 2,
      y: rect.y + (rect.height - dialog.clientHeight) / 2,
      scale: rect.width / photo.offsetWidth,
    };
  }
  function move(from: Pose, to: Pose) {
    pose = to;
    photo.style.transform = transform(to);
    animation = photo.animate(
      [{ transform: transform(from) }, { transform: transform(to) }],
      options,
    );
    return animation;
  }
  // A drag or early close takes over from the visible frame of the opening or zoom.
  function interrupt() {
    if (!animation) return;
    const matrix = new DOMMatrixReadOnly(getComputedStyle(photo).transform);
    pose = { x: matrix.e, y: matrix.f, scale: matrix.a };
    animation.cancel();
    animation = undefined;
    photo.style.transform = transform(pose);
  }
  if (!instant) {
    move(origin(), center);
    shade.animate([{ opacity: 0 }, { opacity: 1 }], options);
  }
  thumb.style.visibility = "hidden";
  function finish() {
    if (signal.aborted) return;
    active.abort();
    cancelAnimationFrame(frame);
    shade.getAnimations().forEach((a) => a.cancel());
    photo.remove();
    thumb.style.removeProperty("visibility");
    dialog.close();
    link.focus({ preventScroll: true });
  }
  function dismiss(event: Event) {
    event.preventDefault();
    if (closing) return;
    closing = true;
    if (instant) return finish();
    interrupt();
    cancelAnimationFrame(frame);
    shade.animate([{ opacity: getComputedStyle(shade).opacity }, { opacity: 0 }], {
      ...options,
      fill: "forwards",
    });
    move(pose, origin()).onfinish = finish;
  }
  document.addEventListener("astro:before-swap", finish, { signal });
  dialog.addEventListener("cancel", dismiss, { signal });
  for (const button of [close, shade]) button.addEventListener("click", dismiss, { signal });

  function adjust(anchor: Point, factor: number, dx = 0, dy = 0, smooth = false) {
    if (closing) return;
    interrupt();
    const scale = Math.max(0.8, Math.min(3, pose.scale * factor));
    const ratio = scale / pose.scale;
    const bound = (value: number, size: number) => Math.min(size / 2, Math.max(-size / 2, value));
    const x = (anchor.x - dialog.clientWidth / 2) * (1 - ratio) + pose.x * ratio + dx;
    const y = (anchor.y - dialog.clientHeight / 2) * (1 - ratio) + pose.y * ratio + dy;
    const to =
      smooth && factor < 1
        ? center
        : {
            x: bound(x, photo.offsetWidth * scale),
            y: bound(y, photo.offsetHeight * scale),
            scale,
          };
    if (smooth && !instant) {
      cancelAnimationFrame(frame);
      frame = 0;
      move(pose, to);
      return;
    }
    pose = to;
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        photo.style.transform = transform(pose);
      });
  }
  dialog.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      // Relative zoom makes equal and opposite scrolls cancel. Browsers also
      // deliver trackpad pinches as Ctrl-wheel with smaller, continuous deltas.
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? dialog.clientHeight : 1;
      const step = e.deltaY * unit * (e.ctrlKey ? 0.009 : 0.002);
      adjust(e, Math.exp(-step));
    },
    { passive: false, signal },
  );

  const points = new Map<number, PointerEvent>();
  function gesture() {
    const [a, b = a] = points.values();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: distance(a, b) };
  }
  let tap: PointerEvent | undefined;
  let previous: PointerEvent | undefined;
  photo.onpointerdown = (e) => {
    if (e.button !== 0 || closing) return;
    photo.setPointerCapture(e.pointerId);
    points.set(e.pointerId, e);
    tap = points.size === 1 ? e : undefined;
    if (!tap) previous = undefined;
  };
  photo.onpointermove = (e) => {
    if (!points.has(e.pointerId)) return;
    const before = gesture();
    points.set(e.pointerId, e);
    const after = gesture();
    adjust(
      before,
      before.distance ? after.distance / before.distance : 1,
      after.x - before.x,
      after.y - before.y,
    );
    if (tap && distance(tap, e) > 5) tap = undefined;
  };
  photo.onlostpointercapture = photo.onpointercancel = (e) => {
    if (points.delete(e.pointerId)) tap = previous = undefined;
  };
  photo.onpointerup = (e) => {
    points.delete(e.pointerId);
    if (!tap || e.timeStamp - tap.timeStamp > 300) return;
    if (previous && e.timeStamp - previous.timeStamp < 320 && distance(e, previous) < 24) {
      adjust(e, pose.scale > 1.05 ? 1 / pose.scale : 2, 0, 0, true);
      previous = undefined;
    } else previous = e;
    tap = undefined;
  };
}
