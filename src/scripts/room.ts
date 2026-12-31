import type { WindSetup } from "./wind";

// The leaf and the blinds cast their shadows on the same plane. Map from the
// screen back to each surface, so the large off-screen areas are never shaded.
const scene = `#version 300 es
precision highp float;
uniform sampler2D leaves, noiseMap;
uniform vec2 room, size, frequency, peak, pivot;
uniform float strength, opacity;
uniform vec3 light, bounce, shadow, perspective;
uniform vec3 low, span;
uniform float rows;
uniform vec4 blinds;
uniform mat3 billow;
in vec2 uv;
out vec4 color;
float glow(vec2 direction) {
  return dot(direction, room*vec2(uv.x,1.-uv.y)) / dot(direction, room);
}
float stripe(float d, float w, float edge) {
  return clamp(0.5+d/edge,0.,1.)*clamp(0.5+(w-d)/edge,0.,1.);
}
void main() {
  vec2 pos = vec2(uv.x, 1.-uv.y) * room;
  vec3 bg = mix(light, bounce, .5*min(1.,glow(vec2(.777146,.629320))/.8));
  bg = mix(bg, bounce, .5*clamp((glow(vec2(.087156,.996195))-.7)/.3,0.,1.));
  vec2 d = pos - vec2(room.x,room.y - blinds.y);
  float x = d.x / (perspective.x - perspective.z*d.x);
  float y = d.y*(1.+perspective.z*x) - perspective.y*x;
  vec2 offset = vec2(x+blinds.x,y);
  float stepY = blinds.z+blinds.w;
  float gap = y - stepY*floor((y+blinds.w*.5)/stepY);
  float bar = 2.5-abs(abs(x+.5*blinds.x)-.25*blinds.x);
  // Measure before the period wraps, or a seam appears halfway between slats.
  float shutter = max(stripe(gap,blinds.z,max(fwidth(y),.001)),stripe(bar,5.,max(fwidth(x),.001)));
  if (offset.x < 0. || y < 0. || y >= stepY*rows - blinds.w) shutter=0.;
  vec3 h = inverse(billow)*vec3(x-pivot.x,y-pivot.y,1.);
  vec2 p = h.xy/h.z + size*.5;
  vec2 noiseUV = ((p + 0.5) * frequency / peak - 0.5) / vec2(textureSize(noiseMap,0));
  vec2 source = p + round(strength * (texture(noiseMap,noiseUV).a - .5));
  vec2 original = vec2(textureSize(leaves,0));
  vec2 covered = round(original * max(size.x / original.x, size.y / original.y));
  float alpha = texture(leaves, source / covered).a;
  if (any(lessThan(source,vec2(0.))) || any(greaterThanEqual(source,size))) alpha = 0.;
  vec3 lit = mix(bg*(1.-opacity*alpha),mix(bg,shadow,opacity),shutter);
  // Use the full 8-bit range for the narrow tones of the current scene.
  color=vec4((lit-low)/span,1.);
}`;

// Each layer blurs the result of the one in front of it. Use a separable
// Gaussian; the broader passes need progressively fewer samples on screen.
const soften = `#version 300 es
precision highp float;
in vec2 uv;
uniform vec2 axis;
uniform sampler2D source, preciseLight, softLight;
uniform vec2 gradient;
uniform int layers;
out vec4 color;
vec4 sampleLight(vec2 p) {
  vec4 v=texture(source,p);
  if(layers<2) return v;
  float t=dot(1.-p,gradient);
  vec4 first=texture(preciseLight,p);
  float k=clamp((t-.4)/.4,0.,1.);
  if (layers==2) return mix(first,v,k);
  return mix(mix(first,texture(softLight,p),k),v,clamp((t-.4)/.3,0.,1.));
}
void main() {
  vec4 sum = sampleLight(uv)*.1996756;
  for(int i=1;i<=6;i++){
    float k=float(i)*.5;
    vec2 r=k*axis;
    sum += (sampleLight(uv+r)+sampleLight(uv-r)) * (.1996756*exp(-.5*k*k));
  }
  color=sum;
}`;
const composite = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D preciseLight, softLight, haze, diffuse;
uniform vec3 low, span;
uniform vec2 gradient;
out vec4 color;
void main(){
  float t=dot(1.-uv,gradient);
  vec3 lit=texture(preciseLight,uv).rgb;
  lit=mix(lit,texture(softLight,uv).rgb,clamp((t-.4)/.4,0.,1.));
  lit=mix(lit,texture(haze,uv).rgb,clamp((t-.4)/.3,0.,1.));
  lit=mix(lit,texture(diffuse,uv).rgb,clamp((t-.7)/.1,0.,1.));
  color=vec4(low+span*lit,1.);
}`;
const vertex = `#version 300 es
out vec2 uv;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 2. : 0., gl_VertexID == 2 ? 2. : 0.);
  uv = p;
  gl_Position = vec4(p*2.-1.,0.,1.);
}`;

export type Room = {
  width: number;
  height: number;
  projection: number[];
  blinds: number[];
  pivot: number[];
  count: number;
  sway: { duration: number; keys: number[][] };
  opacity: number;
  light: number[];
  bounce: number[];
  shadow: number[];
};

function matrix(seconds: number, { duration, keys }: Room["sway"]) {
  const phase = ((seconds % duration) / duration) * (keys.length - 1);
  const i = Math.floor(phase);
  const fraction = phase - i;
  // Invert the x coordinate of CSS ease-in-out, then evaluate y.
  let t = fraction;
  for (let j = 0; j < 4; j++) {
    t -= (t * (1.26 + t * (-0.78 + t * 0.52)) - fraction) / (1.26 + t * (-1.56 + t * 1.56));
  }
  const alpha = t * t * (3 - 2 * t);
  const [perspective, rx, ry, scale] = keys[i].map((v, j) => v + alpha * (keys[i + 1][j] - v));
  const m = new DOMMatrix();
  m.m34 = -1 / perspective;
  m.rotateAxisAngleSelf(1, 0, 0, rx).rotateAxisAngleSelf(0, 1, 0, ry).scaleSelf(scale);
  return [m.m11, m.m12, m.m14, m.m21, m.m22, m.m24, 0, 0, 1];
}
export function createRoom(canvas: OffscreenCanvas, setup: WindSetup) {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) throw new Error("No WebGL2");
  const program = (frag: string) => {
    const prog = gl.createProgram()!;
    for (const [kind, src] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, frag],
    ] as const) {
      const shader = gl.createShader(kind)!;
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(shader) ?? "Shader failure");
      gl.attachShader(prog, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(prog) ?? "Link failure");
    const locations = new Map<string, WebGLUniformLocation | null>();
    return {
      use: () => gl.useProgram(prog),
      at: (name: string) => {
        if (!locations.has(name)) locations.set(name, gl.getUniformLocation(prog, name));
        return locations.get(name)!;
      },
    };
  };
  const texture = (slot: number) => {
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + slot);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    return t;
  };
  const shadows = program(scene),
    blur = program(soften),
    final = program(composite);
  shadows.use();
  for (const [slot, name, img] of [
    [0, "leaves", setup.leaves],
    [1, "noiseMap", setup.noise],
  ] as const) {
    texture(slot);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.uniform1i(shadows.at(name), slot);
  }
  gl.uniform2f(shadows.at("size"), setup.width, setup.height);
  gl.uniform2fv(shadows.at("peak"), setup.peak);
  final.use();
  ["preciseLight", "softLight", "haze", "diffuse"].forEach((name, i) =>
    gl.uniform1i(final.at(name), 4 + 2 * i),
  );
  const buffers = Array.from({ length: 9 }, (_, i) => {
    const tex = texture(2 + i);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fbo, slot: 2 + i, w: 0, h: 0 };
  });
  const radii = [6, 12, 48, 96];
  const size = (v: number, d: number) => Math.ceil(v / d);
  const resize = (s: Room) => {
    shadows.use();
    gl.uniform2f(shadows.at("room"), s.width, s.height);
    gl.uniform2fv(shadows.at("pivot"), s.pivot);
    gl.uniform1f(shadows.at("rows"), s.count);
    gl.uniform3fv(shadows.at("perspective"), s.projection);
    gl.uniform4fv(shadows.at("blinds"), s.blinds);
    gl.uniform1f(shadows.at("opacity"), s.opacity);
    for (const name of ["light", "shadow", "bounce"] as const)
      gl.uniform3fv(shadows.at(name), s[name]);
    const g = s.width * 0.9510565 + s.height * 0.309017;
    const low = s.light.map((c, i) => Math.min(c, s.bounce[i]) * (1 - s.opacity));
    const span = s.light.map((c, i) => Math.max(c, s.bounce[i], s.shadow[i]) - low[i] + 0.001);
    for (const prog of [final, shadows]) {
      prog.use();
      gl.uniform3fv(prog.at("low"), low);
      gl.uniform3fv(prog.at("span"), span);
    }
    for (const prog of [final, blur]) {
      prog.use();
      gl.uniform2f(prog.at("gradient"), (s.width * 0.9510565) / g, (s.height * 0.309017) / g);
    }
    const spans = [2, ...radii.map((r) => r / 2)];
    const w = size(s.width, spans[0]),
      h = size(s.height, spans[0]);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    for (const [i, dst] of buffers.entries()) {
      const x = size(s.width, spans[Math.ceil(i / 2)]),
        y = size(s.height, spans[Math.floor(i / 2)]);
      if (dst.w === x && dst.h === y) continue;
      dst.w = x;
      dst.h = y;
      gl.activeTexture(gl.TEXTURE0 + dst.slot);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, x, y, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        throw new Error("No framebuffer");
    }
    if (gl.getError() !== gl.NO_ERROR) throw new Error("Room setup failed");
  };
  const pass = (i: number) => {
    const dst = buffers[i];
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst?.fbo ?? null);
    gl.viewport(0, 0, dst?.w ?? canvas.width, dst?.h ?? canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  return {
    resize,
    draw: (s: Room, seconds: number, freq: number[], strength: number) => {
      shadows.use();
      gl.uniformMatrix3fv(shadows.at("billow"), false, matrix(seconds, s.sway));
      gl.uniform2fv(shadows.at("frequency"), freq);
      gl.uniform1f(shadows.at("strength"), strength);
      pass(0);
      blur.use();
      for (const [i, r] of radii.entries()) {
        gl.uniform1i(blur.at("layers"), i);
        gl.uniform1i(blur.at("preciseLight"), i >= 2 ? 4 : 0);
        gl.uniform1i(blur.at("softLight"), i >= 3 ? 6 : 0);
        gl.uniform1i(blur.at("source"), 2 + i * 2);
        gl.uniform2f(blur.at("axis"), r / s.width, 0);
        pass(1 + i * 2);
        gl.uniform1i(blur.at("source"), 3 + i * 2);
        gl.uniform1i(blur.at("layers"), 0);
        gl.uniform2f(blur.at("axis"), 0, r / s.height);
        pass(2 + i * 2);
      }
      final.use();
      pass(9);
    },
  };
}
