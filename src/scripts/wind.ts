import type { Room } from "./room";

export async function prepareWind(svg: SVGSVGElement, image: HTMLImageElement) {
  if (!HTMLCanvasElement.prototype.transferControlToOffscreen || !CSS.supports("selector(:has(*))"))
    return;
  const leaf = svg.parentElement!;
  const defs = svg.querySelector("defs")!;
  const turbulence = svg.querySelector("feTurbulence")!;
  const displacement = svg.querySelector("feDisplacementMap")!;
  const width = leaf.offsetWidth;
  const height = leaf.offsetHeight;
  const frequency = curve(turbulence);
  const strength = curve(displacement);
  const border = Math.ceil(Math.max(...strength.values.flat().map(Math.abs)) / 2);
  const peak = [0, 1].map((axis) => Math.max(...frequency.values.map((pair) => pair[axis])));

  // The 1600px image extends 700px beyond the window. Even at the deepest tilt
  // (4°/2°, 400px perspective) its right half moves less than 256px towards the room.
  const right = parseFloat(getComputedStyle(leaf).right);
  const drawWidth = width + Math.min(0, right + 256);
  // Changing baseFrequency rescales one seeded field. Sample it once at the highest frequencies.
  const field = `<svg xmlns="http://www.w3.org/2000/svg" width="${drawWidth + border}" height="${height + border}">
    <filter id="field" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" seed="${turbulence.seed.baseVal}" numOctaves="${turbulence.numOctaves.baseVal}" baseFrequency="${peak.join(" ")}"/>
    </filter><rect width="100%" height="100%" filter="url(#field)"/>
  </svg>`;
  const texture = new Image();
  texture.src = "data:image/svg+xml," + encodeURIComponent(field);
  await texture.decode();
  const [leaves, noise] = await Promise.all([createImageBitmap(image), createImageBitmap(texture)]);

  const canvas = document.createElement("canvas");
  canvas.width = drawWidth + 2 * border;
  canvas.height = height + 2 * border;
  canvas.style.top = canvas.style.left = `-${border}px`;

  const surface = canvas.transferControlToOffscreen();
  const sky = document.getElementById("sunlit-sky")!;
  const room = document.createElement("canvas");
  const plane = room.transferControlToOffscreen();
  const blinds = leaf.parentElement!;
  const theme = document.documentElement;
  let dark = theme.classList.contains("dark");
  let lit = theme.classList.contains("sunlit");
  let serial = 0;
  let retired = false;
  // A scrollbar can appear after navigation without a window resize event.
  const dimensions = new ResizeObserver(settle);
  const observer = new MutationObserver(() => {
    const nextDark = theme.classList.contains("dark");
    const nextLit = theme.classList.contains("sunlit");
    if (dark !== nextDark || lit !== nextLit) {
      dark = nextDark;
      lit = nextLit;
      settle();
    }
  });
  const color = (name: string) => {
    const hex = getComputedStyle(sky).getPropertyValue(name).trim();
    if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error("Unsupported color");
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  };
  function settle() {
    if (retired || !running || document.hidden) return;
    const sway = leaf
      .getAnimations()
      .find(
        (animation) =>
          animation instanceof CSSAnimation && animation.animationName === "sunlit-billow",
      );
    const current = ++serial;
    const pending = sky
      .getAnimations({ subtree: true })
      .filter((a) => a !== sway && a.playState !== "finished");
    const send = (scene?: Room) => {
      // Reveal the CSS transition in the click frame. The leaf canvas stays
      // mounted and gets a fresh wind sample before its next regular tick.
      const refresh = !scene && room.isConnected ? svg.getCurrentTime() : undefined;
      worker.postMessage({
        scene,
        refresh,
        serial: current,
        sway: Number(sway?.currentTime) / 1000,
        origin: performance.timeOrigin + Number(document.timeline.currentTime),
      } satisfies RoomChange);
      if (!scene) room.remove();
    };
    if (
      !theme.classList.contains("sunlit") ||
      pending.length ||
      !(sway?.effect instanceof KeyframeEffect)
    ) {
      send();
      // Wait for the real CSS transitions, including reversals and early cancellation.
      if (pending.length)
        void Promise.allSettled(pending.map((a) => a.finished)).then(() => {
          if (current === serial) settle();
        });
      return;
    }
    try {
      const style = getComputedStyle(blinds);
      const mat = new DOMMatrix(style.transform);
      const shutter = getComputedStyle(blinds.querySelector(".shutter")!);
      const row = getComputedStyle(blinds.querySelector(".shutters")!);
      const keys = sway.effect.getKeyframes().map((frame, i, all) => {
        const args = String(frame.transform).match(
          /^perspective\(([.\d]+)px\) rotateX\(([-.\d]+)deg\) rotateY\(([-.\d]+)deg\) scale\(([.\d]+)\)$/,
        );
        if (
          !args ||
          frame.easing !== "ease-in-out" ||
          frame.computedOffset !== i / (all.length - 1)
        )
          throw new Error("Unsupported leaf motion");
        return args.slice(1).map(Number);
      });
      const duration = Number(sway.effect.getTiming().duration) / 1000;
      if (!(duration > 0) || keys.length < 2) throw new Error("No motion");
      send({
        width: sky.clientWidth,
        height: sky.clientHeight,
        sway: { duration, keys },
        pivot: [
          -right - width / 2,
          parseFloat(style.height) - height / 2 - parseFloat(getComputedStyle(leaf).bottom),
        ],
        count: blinds.querySelectorAll(".shutter").length,
        light: color("--light"),
        shadow: color("--shadow"),
        bounce: color("--bounce-light"),
        opacity: Number(style.opacity),
        projection: [mat.m11, mat.m12, mat.m14],
        blinds: [
          parseFloat(style.width),
          parseFloat(style.height),
          parseFloat(shutter.height),
          parseFloat(row.rowGap),
        ],
      });
    } catch {
      send();
    }
  }
  const worker = new Worker(new URL("./wind.worker.ts", import.meta.url), { type: "module" });
  let failed = false;
  function retire() {
    retired = true;
    serial++;
    observer.disconnect();
    dimensions.disconnect();
    room.remove();
  }
  const fallback = () => {
    failed = true;
    retire();
    document.removeEventListener("visibilitychange", sync);
    worker.terminate();
    if (!defs.isConnected) {
      svg.append(defs);
      // Chromium needs the filter back in a rendered frame before it can resume SMIL.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => svg.setCurrentTime(svg.getCurrentTime())),
      );
    }
    canvas.remove();
  };
  worker.onerror = (event) => {
    event.preventDefault();
    fallback();
  };
  worker.onmessage = ({ data }) => {
    if (data === "lost") return fallback();
    if (data === "original") return retire();
    if (data.serial === serial && !failed) {
      if (data.room && running) sky.append(room);
      else room.remove();
    }
    if (data === "ready" && !failed) {
      leaf.append(canvas);
      defs.remove();
      if (!retired) {
        dark = theme.classList.contains("dark");
        lit = theme.classList.contains("sunlit");
        observer.observe(theme, { attributeFilter: ["class"] });
        dimensions.observe(sky);
        dimensions.observe(blinds);
      }
    }
  };
  const setup: WindSetup = {
    canvas: surface,
    plane,
    leaves,
    noise,
    width,
    height,
    border,
    peak,
    frequency,
    strength,
  };
  worker.postMessage(setup, [surface, plane, leaves, noise]);
  let running = false;
  function sync() {
    if (failed) return;
    worker.postMessage({
      active: running && !document.hidden,
      time: svg.getCurrentTime(),
      origin: performance.timeOrigin + performance.now(),
    } satisfies WindClock);
    if (canvas.isConnected) {
      if (!running) {
        serial++;
        room.remove();
      } else settle();
    }
  }
  document.addEventListener("visibilitychange", sync);
  return (active: boolean) => {
    running = active;
    sync();
  };
}

function curve(el: SVGElement) {
  const anim = el.querySelector("animate")!;
  return {
    duration: anim.getSimpleDuration(),
    keyTimes: anim.getAttribute("keyTimes")!.split(";").map(Number),
    values: anim
      .getAttribute("values")!
      .split(";")
      .map((pair) => pair.split(" ").map(Number)),
  };
}

export type WindSetup = {
  canvas: OffscreenCanvas;
  plane: OffscreenCanvas;
  leaves: ImageBitmap;
  noise: ImageBitmap;
  width: number;
  height: number;
  border: number;
  peak: number[];
  frequency: ReturnType<typeof curve>;
  strength: ReturnType<typeof curve>;
};
export type WindClock = { active: boolean; time: number; origin: number };
export type RoomChange = {
  scene: Room | undefined;
  refresh: number | undefined;
  serial: number;
  sway: number;
  origin: number;
};
