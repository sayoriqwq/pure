import type { WindSetup, WindClock, RoomChange } from "./wind";
import { createRoom } from "./room";

const vertex = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  gl_Position = vec4(p, 0., 1.);
}`;

const fragment = `#version 300 es
precision highp float;
uniform sampler2D leaves, noiseMap;
uniform vec2 size, frequency, peak;
uniform float strength, border;
out vec4 color;
void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y + 2. * border - gl_FragCoord.y) - border;
  vec2 noiseUV = ((p + 0.5) * frequency / peak - 0.5) / vec2(textureSize(noiseMap, 0));
  // feDisplacementMap defaults to alpha for both directions.
  vec2 source = p + round(strength * (texture(noiseMap, noiseUV).a - 0.5));
  vec2 original = vec2(textureSize(leaves, 0));
  vec2 covered = round(original * max(size.x / original.x, size.y / original.y));
  float alpha = texture(leaves, source / covered).a;
  if (any(lessThan(source, vec2(0.))) || any(greaterThanEqual(source, size))) alpha = 0.;
  color = vec4(0., 0., 0., alpha);
}`;

function interpolate({ values, keyTimes, duration }: WindSetup["strength"], seconds: number) {
  const t = (seconds % duration) / duration;
  const i = keyTimes.findIndex((stop) => t < stop) - 1;
  const k = (t - keyTimes[i]) / (keyTimes[i + 1] - keyTimes[i]);
  return values[i].map((v, j) => v + (values[i + 1][j] - v) * k);
}
function drawWind({
  canvas,
  leaves,
  noise,
  width,
  height,
  border,
  peak,
  frequency,
  strength,
}: WindSetup) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) throw new Error("WebGL unavailable");
  const program = gl.createProgram()!;
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(gl.getProgramInfoLog(program) ?? "Wind unavailable");
  gl.useProgram(program);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  for (const [slot, name, img] of [
    [0, "leaves", leaves],
    [1, "noiseMap", noise],
  ] as const) {
    gl.activeTexture(gl.TEXTURE0 + slot);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.uniform1i(uniform(name), slot);
  }
  gl.uniform2f(uniform("size"), width, height);
  gl.uniform2f(uniform("peak"), peak[0], peak[1]);
  gl.uniform1f(uniform("border"), border);
  const freq = uniform("frequency");
  const scale = uniform("strength");
  if (gl.getError() !== gl.NO_ERROR) throw new Error("Texture upload failed");

  leaves.close();
  noise.close();
  canvas.addEventListener("webglcontextlost", () => self.postMessage("lost"));
  return (time: number) => {
    const [x, y] = interpolate(frequency, time);
    gl.uniform2f(freq, x, y);
    gl.uniform1f(scale, interpolate(strength, time)[0]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}

let draw: ReturnType<typeof drawWind>;
let frame = 0;
let ready = false;
let optics: ReturnType<typeof createRoom> | undefined;
let target: RoomChange | undefined;
let curves: WindSetup;
let pending = false;
function original() {
  optics = undefined;
  target = undefined;
  self.postMessage("original");
}
self.onmessage = ({ data }: MessageEvent<WindSetup | WindClock | RoomChange>) => {
  if ("canvas" in data) {
    curves = data;
    try {
      optics = createRoom(data.plane, data);
      data.plane.addEventListener("webglcontextlost", original);
    } catch (e) {
      console.warn(e);
      original();
    }
    draw = drawWind(data);
    return;
  }
  if ("serial" in data) {
    if (!optics) return;
    target = data;
    pending = !!data.scene;
    if (data.refresh !== undefined) draw(data.refresh);
    try {
      if (data.scene) optics.resize(data.scene);
    } catch (e) {
      console.warn(e);
      original();
    }
    return;
  }
  cancelAnimationFrame(frame);
  if (!data.active) {
    target = undefined;
    return;
  }
  const origin = performance.timeOrigin - data.origin;
  const time = data.time;
  function paint(timestamp: number) {
    const seconds = time + Math.max(0, origin + timestamp) / 1000;
    if (target?.scene && optics) {
      const sway =
        target.sway + Math.max(0, performance.timeOrigin - target.origin + timestamp) / 1000;
      optics.draw(
        target.scene,
        sway,
        interpolate(curves.frequency, seconds),
        interpolate(curves.strength, seconds)[0],
      );
    } else draw(seconds);
    if (target && pending) {
      const update = { serial: target.serial, room: !!target.scene };
      requestAnimationFrame(() => self.postMessage(update));
      pending = false;
    }
    if (!ready) {
      ready = true;
      // Let the first submitted frame reach the canvas before retiring the SVG.
      requestAnimationFrame(() => self.postMessage("ready"));
    }
    frame = requestAnimationFrame(paint);
  }
  frame = requestAnimationFrame(paint);
};
