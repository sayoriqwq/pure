// The reference sunset was composed over 1700 ms. Preserve each lighting cue's
// position in that composition when the CSS duration changes.
const reference = 1700;
const shortTrack = 1000;
export const crossing = 0.45;
const center = reference * crossing;
const afterglow = 0.9 * reference - center;

function curve(duration: number, ...cues: [number, number][]) {
  // Every cue pairs an offset from the ink midpoint with the layer's progress.
  const stops = cues.map(
    ([offset, value]) => value + " " + (((center + offset) / duration) * 100).toFixed(4) + "%",
  );
  const easing = "linear(0, " + stops.join(", ") + ", 1)";
  return CSS.supports("animation-timing-function", easing) ? easing : "linear";
}

const skyLight = curve(
  reference,
  [-210, 0.215],
  [-135, 0.27],
  [-65, 0.36],
  [0, 0.49],
  [65, 0.55],
  [155, 0.58],
  [afterglow * 0.39, 0.65],
  [afterglow * 0.73, 0.8],
  [afterglow, 0.9],
);
export const paper = curve(
  reference,
  [-210, 0.14],
  [-120, 0.255],
  [-55, 0.375],
  [0, 0.5],
  [60, 0.57],
  [150, 0.6],
  [afterglow * 0.39, 0.665],
  [afterglow * 0.73, 0.883],
  [afterglow, 1],
);
const reflection = curve(
  shortTrack,
  [-240, 0.125],
  [-125, 0.29],
  [-60, 0.455],
  [0, 0.74],
  [65, 0.93],
  [160, 0.98],
);
const shutters = curve(
  shortTrack,
  [-240, 0.095],
  [-132, 0.25],
  [-66, 0.39],
  [0, 0.56],
  [65, 0.74],
  [135, 0.9],
  [195, 0.98],
);

export function arrangeSunset(sky: Animation, duration: number) {
  if (!(sky.effect instanceof KeyframeEffect)) return;
  const room = sky.effect.target;
  if (!(room instanceof Element)) return;
  sky.effect.updateTiming({ easing: skyLight });
  // The shadow's four-second opacity, wind and droplet have independent clocks.
  for (const layer of room.getAnimations({ subtree: true })) {
    if (!(layer instanceof CSSTransition)) continue;
    const property = layer.transitionProperty;
    if (property === "transform") {
      // A new sunset can start before the previous sunrise's perspective settles.
      // Use the actual starting pose and give the projection the full sunset.
      layer.effect?.updateTiming({ duration });
    } else if (
      ["color", "background-color", "height", "row-gap", "column-gap"].includes(property)
    ) {
      layer.effect?.updateTiming({
        duration: (duration * shortTrack) / reference,
        easing: property === "color" ? reflection : shutters,
      });
    }
  }
}
