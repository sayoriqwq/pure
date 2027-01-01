import { arrangeSunset, crossing, paper } from "./sunset";

const html = document.documentElement;
const inkTokens = ["--ink", "--body-ink", "--muted", "--faint", "--hairline", "--link-line"];
const colors = [...inkTokens, "--code-bg", "--canvas", "--whisper"];
const percentages = ["--syntax-dark", "--syntax-ink"];

function register(names: string[], syntax: string, initialValue: string) {
  for (const name of names) {
    CSS.registerProperty?.({ name, syntax, inherits: true, initialValue });
  }
}
register([...colors, "--rim-color"], "<color>", "transparent");
register(percentages, "<percentage>", "0%");
register(["--paper-sun", "--ink-temperature", "--ink-chroma"], "<number>", "0");
register(["--rim-size"], "<length>", "0px");

type Palette = Record<string, string>;
export function palette(): Palette {
  const style = getComputedStyle(html);
  const tokens = [...colors, ...percentages, "--paper-sun"];
  return {
    ...Object.fromEntries(tokens.map((name) => [name, style.getPropertyValue(name)])),
    textShadow: style.textShadow,
  };
}

function lettering(p: Palette) {
  return Object.fromEntries([...inkTokens, "--syntax-dark"].map((name) => [name, p[name]]));
}

// Body and code change polarity together over 120 ms. Paper, syntax and
// reflected light move on their own curves within the same reversible animation.
function readingFrames(from: Palette, to: Palette, dark: boolean, duration: number) {
  const middle = dark ? crossing : 0.32;
  const time = (ms: number) => middle + ms / duration;
  const day = (dark ? from : to)["--ink"];
  const blur = dark ? "0 0 1.1px " : "0 0 1.55px ";
  const noRim = { "--rim-size": "0px", "--rim-color": "transparent" };
  const neutral = { "--ink-temperature": "0", "--ink-chroma": "0" };
  const ease = "ease-in-out";
  const peak = time(dark ? 6 : -6);
  const frames: Keyframe[] = [
    {
      ...lettering(from),
      offset: time(-60),
      easing: dark ? "cubic-bezier(.35,.05,.65,.95)" : "cubic-bezier(.28,.1,.72,.9)",
    },
    { ...lettering(to), offset: time(60) },

    // Keep the shadow radius fixed through the crossing. Leave no filter at rest.
    { textShadow: from.textShadow, offset: time(-61) },
    { textShadow: blur + "transparent", offset: time(-60), easing: ease },
    {
      textShadow: blur + "color-mix(in oklab, " + day + " 82%, transparent)",
      offset: peak,
      easing: ease,
    },
    { textShadow: blur + "transparent", offset: time(60) },
    { textShadow: to.textShadow, offset: time(61) },

    { ...noRim, offset: time(dark ? -54 : -70), easing: ease },
    {
      "--rim-size": dark ? "0.2px" : "0.36px",
      "--rim-color": "color-mix(in oklab, " + day + " 78%, transparent)",
      offset: time(dark ? 9 : -11),
      easing: ease,
    },
    { ...noRim, offset: time(dark ? 70 : 54) },

    { "--syntax-ink": from["--syntax-ink"], offset: time(dark ? -480 : -240), easing: ease },
    { "--syntax-ink": "60%", offset: peak, easing: ease },
    { "--syntax-ink": to["--syntax-ink"], offset: time(dark ? 560 : 300) },
    { ...neutral, offset: time(-92), easing: ease },
    {
      "--ink-temperature": dark ? "-0.65" : "0.65",
      "--ink-chroma": "0.65",
      offset: time(dark ? 6 : -10),
      easing: ease,
    },
    { ...neutral, offset: time(92) },
  ];
  if (dark) {
    frames.push(
      { "--paper-sun": "0", offset: middle / 2, easing: ease },
      { "--paper-sun": "1", offset: middle, easing: ease },
      { "--paper-sun": "0", offset: 0.9 },
    );
  }
  const morning = "linear(0, 0 10%, 0.62 35%, 1)";
  const exposure = dark
    ? paper
    : CSS.supports("animation-timing-function", morning)
      ? morning
      : "linear";
  return [
    { ...from, offset: 0, easing: exposure },
    ...frames.sort((a, b) => Number(a.offset) - Number(b.offset)),
    { ...to, offset: 1 },
  ];
}

let active: { ink: Animation; sky?: Animation } | undefined;
export function clearInk() {
  active?.ink.cancel();
  active = undefined;
}

export function endSkyInk() {
  if (active?.sky) clearInk();
}

export function changeSkyInk(sky: Animation, from: Palette, dark: boolean) {
  clearInk();
  const duration = Number(sky.effect?.getTiming().duration);
  if (!duration) return;
  if (dark) arrangeSunset(sky, duration);
  const ink = html.animate(readingFrames(from, palette(), dark, duration), duration);
  if (sky.currentTime !== null) ink.currentTime = sky.currentTime;
  active = { ink, sky };
}

export function reverseInk(sky: Animation) {
  if (active?.sky === sky) {
    active.ink.reverse();
    return;
  }
  // The droplet can interrupt the ink before the sky itself has finished.
  const from = palette();
  clearInk();
  active = {
    ink: html.animate([from, palette()], {
      duration: Math.min(120, Number(sky.currentTime)),
      easing: "ease-in-out",
    }),
  };
}

export function changeLight(change: () => void, layer: HTMLElement, reduced: boolean) {
  if (reduced) return change();
  const from = palette();
  change();
  const fade = layer
    .getAnimations()
    .find((a) => a instanceof CSSTransition && a.transitionProperty === "opacity");
  const effect = fade?.effect;
  clearInk();
  if (!(effect instanceof KeyframeEffect)) return;
  // Reversal can shorten a fade. Use its actual timing and easing.
  const timing = effect.getTiming();
  const duration = Number(timing.duration);
  if (!duration) return;
  const easing = timing.easing === "linear" ? effect.getKeyframes()[0].easing : timing.easing;
  const to = palette();
  const frames: Keyframe[] = [{ ...from, easing }];
  if (from.textShadow !== "none" && duration > 80) {
    frames.push({ ...lettering(to), textShadow: to.textShadow, offset: 80 / duration });
  }
  active = { ink: html.animate([...frames, to], duration) };
}

// A separate hover transition would chase each newly interpolated link color.
// Only the most recent switch can restore it after rapid clicks.
let changeId = 0;
export function syncLinkColors(sky: HTMLElement) {
  const id = ++changeId;
  html.classList.add("ink-sync");
  requestAnimationFrame(async () => {
    const pending = [...html.getAnimations(), ...sky.getAnimations()];
    await Promise.allSettled(pending.map((a) => a.finished));
    if (id === changeId) html.classList.remove("ink-sync");
  });
}
