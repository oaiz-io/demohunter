// DemoHunter scene kit — MIT. Copied into a project as scenes/kit/stage.js.
//
// A stage for pictures: cut parts of an image stand at different depths in
// front of a real camera, bend, flow, catch light and throw shadows. Drawn
// with WebGL2; every frame is a pure function of time.
//
//   import { createStage } from "./kit/stage.js";
//   const stage = createStage({ background: "#efe6cf" });
//   const wave = await stage.picture("images/wave");         // studio image …
//   const back = wave.plate("clean", { depth: -500 });
//   const claw = wave.part("claw", { depth: 160, pivot: [600, 1500] });
//   stage.play((ms) => { claw.rotation = 3 * Math.sin(ms / 900); stage.camera.z = ms / 20; });
//
// Units and places
// - The stage is in page pixels: 0,0 top left, y down, z toward the viewer.
// - A part's x, y, pivot and deform points are pixels of its SOURCE picture:
//   the numbers `studio image view` shows. `depth` and `z` are stage pixels.
// - `depth` is where a layer stands at rest (+ nearer, - further). At the rest
//   camera all depths line up exactly as in the picture; only a camera move
//   shows them. `z` moves a layer toward (+) the viewer and does change size.
//
// Before every frame all layers, the camera and the look go back to the values
// they had when play() was called. So set only what differs from rest; a frame
// never depends on the frame before it. Unknown property names throw.
//
// In Studio every layer can be clicked and edited by hand (place, size, turn,
// words, order, delay). So give layers a `name` that a person understands.
import { expectPicture, hold, onSeek, pictureBegins } from "./motion.js";

expectPicture();

const RAD = Math.PI / 180;
const clamp01 = (t) => Math.min(1, Math.max(0, t));
const rgb = (hex) => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex ?? "");
  if (!m) throw new Error(`Colours are #rrggbb here, not "${hex}".`);
  const v = parseInt(m[1], 16);
  return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};
/** Repeatable random numbers 0..1. */
const seeded = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const LAYER = {
  x: 0, y: 0, z: 0, depth: 0,
  scale: 1, scaleX: 1, scaleY: 1, skew: 0,
  /** Degrees: rotation turns on the page; rotX tips back; rotY swings like a door. */
  rotation: 0, rotX: 0, rotY: 0,
  /** Point the layer turns and grows around. */
  pivot: null,
  opacity: 1, visible: true,
  /** normal, add (light), multiply (ink, shade), screen (mist). */
  blend: "normal",
  /** Bigger is drawn later. Default: by depth. */
  order: null,
  /** (p, ms) => void that moves p.x, p.y, p.z; or a list of them. See move.js. */
  deform: null,
  /** Mesh columns, rows for deform and relief. */
  mesh: [28, 28],
  /** Follow another layer of the same picture, like a rider on a boat. */
  parent: null,
  /** With parent: the point of the parent's (bending) surface to follow. */
  pin: null,
  /** A flow() field: the drawing streams along it. */
  flow: null,
  /** { amount px, length px, speed, angle }: water or heat in the drawing. */
  ripple: null,
  /** Relief height in px from the picture's depth map (whole and plates). */
  relief: 0,
  /** Catch stage.light: 0..1. bump: how deep the drawing's own light and dark count. shine: metal. */
  lit: 0, bump: 1, shine: 0,
  tint: "#ffffff", tintAmount: 0, brightness: 1, contrast: 1, saturation: 1,
  /** Own light: { color, amount, above: 0..1 } for pixels brighter than `above`. */
  glow: null,
  /** { x, y, blur, opacity, color } in stage px, cast on what is behind. */
  shadow: null,
  blur: 0,
  /** { t: 0..1, how: "ink"|"spread"|"wipe"|"noise", from, angle, soft, rough, edge } */
  reveal: null,
  /** Where the picture's border cuts a layer it goes on, mirrored, by this
   * share of the picture: a move finds no hard edge. Parts 0.2, others 0.3. */
  bleed: 0,
  /** What is out there: "mirror" (landscape, texture) or "ground", the soft
   * colours of the border (a photograph of a thing on a plain ground). */
  beyond: "mirror",
  /** Values for your own `glsl`. */
  uniforms: null,
};
const REVEALS = ["ink", "spread", "wipe", "noise"];
const BLENDS = ["normal", "add", "multiply", "screen"];

const VERTEX = `#version 300 es
layout(location=0) in vec3 a_pos; layout(location=1) in vec2 a_uv; layout(location=2) in vec4 a_col;
uniform mat4 u_view; uniform vec3 u_shift; out vec2 v_uv; out vec3 v_world; out vec4 v_col;
void main(){ v_uv=a_uv; v_world=a_pos; v_col=a_col; gl_Position=u_view*vec4(a_pos+u_shift,1.); }`;

const NOISE = `
float hash(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*vnoise(p); p=p*2.03+17.1; a*=.5; } return s/.97; }
`;

const fragment = (own) => `#version 300 es
precision highp float; precision highp sampler2D;
in vec2 v_uv; in vec3 v_world; in vec4 v_col; out vec4 o;
uniform sampler2D u_tex, u_flow, u_depth;
uniform vec2 u_size;            // texture area in picture px
uniform vec2 u_origin;          // its top left in picture px
uniform float u_time, u_opacity, u_blur, u_line, u_ground;
uniform vec4 u_open;            // sides (left, top, right, bottom) that go on, mirrored
uniform vec4 u_tint; uniform vec3 u_adjust;      // brightness, contrast, saturation
uniform float u_flowPeriod, u_flowOn; uniform vec4 u_ripple; uniform float u_rippleT;
uniform vec3 u_lightPos, u_lightColor, u_ambient; uniform vec4 u_lit;  // lit, bump, shine, scale
uniform vec4 u_glow; uniform float u_glowAbove;
uniform vec4 u_shade;           // shadow colour + 1 when drawing a shadow
uniform vec4 u_reveal; uniform vec4 u_revealAt; uniform vec4 u_revealEdge; uniform vec4 u_fog; uniform float u_hasDepth;
${NOISE}
float inside(vec2 uv){ vec2 px=fwidth(v_uv)*.5+1e-6; vec2 a=max(u_open.xy,smoothstep(-px,px,uv)), b=max(u_open.zw,smoothstep(-px,px,1.-uv)); return a.x*a.y*b.x*b.y; }
// Near an open side and beyond it: the border's own colours, very soft.
vec4 beyond(vec4 c, vec2 uv){
  if(u_ground<.5) return c;
  vec2 a=mix(vec2(1.),uv,u_open.xy), b=mix(vec2(1.),1.-uv,u_open.zw); float w=1.-smoothstep(0.,.07,min(min(a.x,a.y),min(b.x,b.y)));
  if(w<=0.) return c;
  vec4 g=vec4(0.); vec2 q=clamp(uv,.02,.98); float lod=log2(max(1.,float(textureSize(u_tex,0).x)*.03));
  for(int i=0;i<16;i++){ float r=sqrt((float(i)+.5)/16.)*.05, t=float(i)*2.39996; g+=textureLod(u_tex,q+vec2(cos(t),sin(t))*r,lod); }
  return mix(c,g/16.,w); }
vec4 raw(vec2 uv, float lod){ return beyond(textureLod(u_tex,uv,lod),uv)*inside(uv); }
vec4 tap(vec2 uv){
  if(u_blur<.35) return beyond(texture(u_tex,uv),uv)*inside(uv);
  vec4 s=vec4(0.); vec2 t=1./vec2(textureSize(u_tex,0)); float lod=log2(max(1.,u_blur*.32));
  for(int i=0;i<24;i++){ float r=sqrt((float(i)+.5)/24.)*u_blur, a=float(i)*2.39996; s+=raw(uv+vec2(cos(a),sin(a))*r*t,lod); }
  return s/24.; }
vec4 pick(vec2 uv){
  if(u_ripple.x>0.){ vec2 p=(u_origin+uv*u_size)/u_ripple.y; vec2 d=vec2(cos(u_ripple.w),sin(u_ripple.w));
    float n=vnoise(vec2(dot(p,d)*2.,dot(p,vec2(-d.y,d.x))*5.)-vec2(u_rippleT*1.3,u_rippleT*.4)), m=vnoise(p.yx*3.+vec2(u_rippleT*.7,-u_rippleT));
    uv+=(vec2(n,m)-.5)*2.*u_ripple.x/u_size*vec2(1.,.45); }
  if(u_flowOn>.5){ vec2 v=texture(u_flow,uv).xy/u_size; float p=fract(u_time/u_flowPeriod), q=fract(p+.5);
    float w=abs(2.*p-1.); return mix(tap(uv-v*(p-.5)),tap(uv-v*(q-.5)),w); }
  return tap(uv); }
float height(vec2 uv){ if(u_hasDepth>.5) return texture(u_depth,uv).r*3.;
  vec4 c=textureLod(u_tex,uv,1.5); return dot(c.rgb,vec3(.3,.59,.11))/max(c.a,.05); }
${own ? own : "vec4 paint(vec4 c, vec2 uv, vec2 px, float ms){ return c; }"}
void main(){
  vec2 px=u_origin+v_uv*u_size;
  if(u_line>=0.){ // a drawn stroke: uv.x along (px), uv.y across (-1..1)
    float n=(vnoise(vec2(v_uv.x*.045,v_uv.y*1.5))-.5)*1.1+(vnoise(vec2(v_uv.x*.3,v_uv.y*4.))-.5)*.6;
    float a=1.-smoothstep(1.-fwidth(v_uv.y)*1.5,1.,abs(v_uv.y)+u_line*n*.55);
    a*=1.-u_line*.7*smoothstep(.55,.8,vnoise(vec2(v_uv.x*.02,v_uv.y*7.)));
    o=vec4(v_col.rgb,1.)*v_col.a*a*u_opacity; return; }
  vec4 c=pick(v_uv);
  if(c.a<.002) discard;
  vec3 k=c.rgb/c.a;
  vec4 own=paint(vec4(k,c.a),v_uv,px,u_time); k=own.rgb; float alpha=own.a;
  float luma=dot(k,vec3(.3,.59,.11));
  k=mix(vec3(luma),k,u_adjust.z); k=(k-.5)*u_adjust.y+.5; k*=u_adjust.x; k=mix(k,k*u_tint.rgb,u_tint.a);
  if(u_lit.x>0.&&u_shade.a<.5){
    vec3 gx=dFdx(v_world), gy=dFdy(v_world); vec3 n=normalize(cross(gx,gy)); if(n.z<0.) n=-n;
    vec2 e=max(fwidth(v_uv)*1.5,1.5/u_size); float b=u_lit.y*1.6;
    float h0=height(v_uv), hx=height(v_uv+vec2(e.x,0.))-height(v_uv-vec2(e.x,0.)), hy=height(v_uv+vec2(0.,e.y))-height(v_uv-vec2(0.,e.y));
    n=normalize(n+vec3(-hx,-hy,0.)*b);
    vec3 L=u_lightPos-v_world; float far=length(L); L/=far; float fall=1./(1.+pow(far/max(u_lit.w,1.),2.));
    float diff=max(dot(n,L),0.); vec3 H=normalize(L+vec3(0.,0.,1.)); float spec=pow(max(dot(n,H),0.),mix(12.,60.,u_lit.z))*u_lit.z;
    vec3 light=u_ambient+u_lightColor*diff*fall*2.;
    k=mix(k,k*light+u_lightColor*spec*fall*(.25+luma*1.5)*1.6,u_lit.x); }
  if(u_glow.a>0.) k+=u_glow.rgb*u_glow.a*smoothstep(u_glowAbove-.08,u_glowAbove+.08,luma);
  if(u_reveal.x<1.){ // t, how, soft, rough
    float f, n=fbm(px/90.)*.7+fbm(px/17.)*.3;
    if(u_reveal.y<.5) f=luma*.8+.1; else if(u_reveal.y<1.5) f=distance(px,u_revealAt.xy)/u_revealAt.z;
    else if(u_reveal.y<2.5) f=dot(px-u_revealAt.xy,vec2(cos(u_revealAt.w),sin(u_revealAt.w)))/u_revealAt.z; else f=n;
    f=mix(f,f+(n-.5)*1.2,u_reveal.w); float s=max(u_reveal.z,.004), lead=u_reveal.x*(1.+s+u_reveal.w*1.2)-u_reveal.w*.6;
    float a=smoothstep(f-.0001,f+s,lead); if(a<.002) discard; alpha*=a; k=mix(k,u_revealEdge.rgb,u_revealEdge.a*(1.-smoothstep(f+s*.3,f+s*2.5,lead))); }
  // The shadow has the shape that paint() and the reveal left.
  if(u_shade.a>.5) k=u_shade.rgb; else k=mix(k,u_fog.rgb,u_fog.a)*v_col.rgb;
  o=vec4(k,1.)*clamp(alpha,0.,1.)*u_opacity*v_col.a; }`;

const FULL = `#version 300 es
out vec2 v; void main(){ vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2); v=p; gl_Position=vec4(p*2.-1.,0.,1.); }`;
const DOWN = `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform sampler2D a; uniform vec2 px; uniform float cut;
void main(){ vec3 s=vec3(0.); float w=0.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ float k=(2.-abs(float(x)))*(2.-abs(float(y))); s+=k*texture(a,v+vec2(x,y)*px).rgb; w+=k; }
 s/=w; if(cut>=0.){ float l=max(s.r,max(s.g,s.b)); s*=smoothstep(cut,cut+.25,l); } o=vec4(s,1.); }`;
const UP = `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform sampler2D a; uniform vec2 px; uniform float gain;
void main(){ vec3 s=vec3(0.); float w=0.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ float k=(2.-abs(float(x)))*(2.-abs(float(y))); s+=k*texture(a,v+vec2(x,y)*px*1.2).rgb; w+=k; } o=vec4(s/w*gain,1.); }`;
const FINISH = `#version 300 es
precision highp float; precision highp sampler3D; in vec2 v; out vec4 o; uniform sampler2D a, bloom; uniform sampler3D lut; uniform vec2 size;
uniform float lens, halation, lutAmount, lutSize, bloomAmount, grain, vignette, paper, fringe, seed, exposure, contrast, saturation, warmth, raysAmount, clear;
uniform vec3 shadows, highlights, vignetteColor, raysColor; uniform vec4 flash; uniform vec2 raysFrom;
${NOISE}
void main(){
  // A lens bends the picture; the corners (or the sides) stay inside it.
  vec2 c=v-.5, at=v;
  if(lens!=0.){ vec2 q=c*vec2(size.x/size.y,1.); float far=.25*(1.+size.x*size.x/size.y/size.y); at=.5+c*(1.+lens*dot(q,q))/(1.+max(0.,lens)*far); }
  vec4 s=texture(a,at);
  if(fringe>0.){ vec2 d=c*dot(c,c)*fringe/size.x*8.; s.r=texture(a,at+d).r; s.b=texture(a,at-d).b; }
  // On a clear stage colours are premultiplied: a grade must not add a veil
  // where there is nothing.
  float there=clear>.5?s.a:1.;
  vec3 k=s.rgb;
  if(bloomAmount>0.) k+=texture(bloom,at).rgb*bloomAmount;
  // Film halation: strong light comes back through the film as a red edge.
  if(halation>0.){ float h=dot(texture(bloom,at).rgb,vec3(.4,.4,.2)); k+=vec3(1.,.28,.06)*h*halation*(1.-.7*clamp(dot(s.rgb,vec3(.33)),0.,1.)); }
  if(raysAmount>0.){ vec3 r=vec3(0.); vec2 step=(raysFrom-v)/40., p=v; float w=1.; p+=step*hash(gl_FragCoord.xy); for(int i=0;i<40;i++){ r+=texture(bloom,p).rgb*w; w*=.965; p+=step; } k+=r/40.*raysAmount*raysColor*3.; }
  k*=exposure; k=(k-.5*there)*contrast+.5*there; float l=dot(k,vec3(.3,.59,.11)); k=mix(vec3(l),k,saturation);
  k*=vec3(1.+warmth*.12,1.+warmth*.02,1.-warmth*.14);
  k+=there*(shadows*(1.-smoothstep(0.,.6,l))+highlights*smoothstep(.4,1.,l));
  float vg=smoothstep(.25,.95,length(c*vec2(size.x/size.y,1.)*vec2(.92,1.05)*1.15)); k=mix(k,k*vignetteColor,vg*vignette);
  if(paper>0.){ vec2 p=v*size; float f=fbm(p*vec2(.02,.35))*.5+fbm(p*vec2(.35,.02)+40.)*.5, g=vnoise(p*.9); k*=1.-paper*(.22*(f-.42)+.10*(g-.5)); }
  if(lutAmount>0.){ vec3 f=clamp(k/max(there,1e-4),0.,1.); k=mix(k,texture(lut,f*(lutSize-1.)/lutSize+.5/lutSize).rgb*there,lutAmount); }
  k=mix(k,flash.rgb,flash.a);
  if(grain>0.){ float n=hash(gl_FragCoord.xy+seed*vec2(17.3,9.1))+hash(gl_FragCoord.xy*1.7+seed*vec2(3.7,29.))-1.; float m=dot(k,vec3(.33)); k+=there*n*grain*.16*(.35+.65*(1.-abs(2.*clamp(m,0.,1.)-1.))); }
  // Smooth ramps keep no steps in 8 bits.
  k+=there*(hash(gl_FragCoord.xy+seed*7.7)-.5)/255.;
  float alpha=clear>.5?max(s.a,flash.a):1.; o=vec4(clamp(k,0.,1.),alpha); }`;

/** A 3D colour table in the usual .cube text form. */
function readCube(text, name) {
  let size = 0, low = [0, 0, 0], high = [1, 1, 1];
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const [word, ...rest] = line.trim().split(/\s+/);
    if (!word || word.startsWith("#") || word === "TITLE") continue;
    if (word === "LUT_3D_SIZE") size = Number(rest[0]);
    else if (word === "LUT_1D_SIZE") throw new Error(`${name} is a 1D table. Use a 3D .cube file.`);
    else if (word === "DOMAIN_MIN") low = rest.map(Number);
    else if (word === "DOMAIN_MAX") high = rest.map(Number);
    else if (/^[-+.\d]/.test(word)) rows.push([word, ...rest].map(Number));
  }
  if (!(size >= 2 && size <= 65) || rows.length !== size ** 3 || rows.some((r) => r.length !== 3 || r.some((n) => !Number.isFinite(n))))
    throw new Error(`${name} is not a complete 3D .cube file (LUT_3D_SIZE 2 to 65).`);
  if (low.some((n) => n !== 0) || high.some((n) => n !== 1)) throw new Error(`${name} has a domain other than 0 to 1, which is not supported.`);
  return { size, values: new Float32Array(rows.flatMap((r) => [...r, 1])) };
}

/** Reads a plain-object option list and refuses names that do nothing. */
function options(given, allowed, what) {
  for (const key of Object.keys(given))
    if (!(key in allowed)) throw new Error(`Unknown ${what} option "${key}". Use: ${Object.keys(allowed).join(", ")}.`);
  return { ...allowed, ...given };
}
/** Layers and pictures: values that point to one must stay that same one. */
const things = new WeakSet();
// To the bottom: a frame may change one number inside a list.
const copy = (v) => (things.has(v) ? v : Array.isArray(v) ? v.map(copy) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v);

/**
 * A field that streams the drawing: water down a face, clouds, hair, smoke.
 *   flow([{ path: [[x, y], …], speed: 60, radius: 200 }], { hold: [[x, y, r]] })
 * Points are picture pixels; speed is px per second along the path; `hold`
 * places stay still (rocks, faces). Set layer.flow to the result.
 */
export function flow(streams, { hold: still = [], period = 2400 } = {}) {
  // Always this same list: a layer keeps one texture for it.
  things.add(streams);
  return { streams, still, period };
}

/** Export and sheets wait for each video frame; a live preview must not. */
const exact = (() => {
  try { return new URLSearchParams(window.parent.location.search).get("render") === "1"; } catch { return false; }
})();

export function createStage(given = {}) {
  pictureBegins();
  const config = options(given, {
    width: innerWidth, height: innerHeight,
    /** Vertical field of view in degrees. 20 is flat, 35 natural, 55 wide. */
    fov: 32,
    /** #rrggbb, ["#top", "#bottom"], or "transparent" (page shows through). */
    background: "#000000",
    /** A colour lookup table: the address of a .cube file (3D). `look.lut` is how much of it. */
    lut: "",
    parent: document.body, scale: 1, id: "stage",
  }, "stage");
  const { width: W, height: H } = config;
  const canvas = document.createElement("canvas");
  canvas.id = config.id;
  canvas.width = Math.round(W * config.scale);
  canvas.height = Math.round(H * config.scale);
  Object.assign(canvas.style, { position: "absolute", left: "0", top: "0", width: `${W}px`, height: `${H}px`, display: "block" });
  config.parent.prepend(canvas);
  const clear = config.background === "transparent";
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, preserveDrawingBuffer: true, premultipliedAlpha: true });
  if (!gl) throw new Error("This page needs WebGL2, and the browser did not give it.");
  const half = gl.getExtension("EXT_color_buffer_float");
  gl.getExtension("OES_texture_float_linear");
  const sharp = gl.getExtension("EXT_texture_filter_anisotropic");
  const D = H / 2 / Math.tan((config.fov * RAD) / 2);
  const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);

  /* ----- programs ----- */
  const program = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, source);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Shader: ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Shader: ${gl.getProgramInfoLog(p)}`);
    const at = {};
    const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(p, i);
      at[info.name] = { at: gl.getUniformLocation(p, info.name), type: info.type };
    }
    const set = (name, value) => {
      const u = at[name];
      if (!u) return;
      const v = typeof value === "number" ? [value] : value;
      if (u.type === gl.SAMPLER_2D || u.type === gl.SAMPLER_3D || u.type === gl.INT || u.type === gl.BOOL) gl.uniform1i(u.at, v[0]);
      else if (u.type === gl.FLOAT) gl.uniform1f(u.at, v[0]);
      else if (u.type === gl.FLOAT_VEC2) gl.uniform2f(u.at, ...v);
      else if (u.type === gl.FLOAT_VEC3) gl.uniform3f(u.at, ...v);
      else if (u.type === gl.FLOAT_VEC4) gl.uniform4f(u.at, ...v);
      else if (u.type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(u.at, false, v);
    };
    return { p, set, at };
  };
  const painters = new Map();
  const painter = (own = "") => {
    if (!painters.has(own)) painters.set(own, program(VERTEX, fragment(own)));
    return painters.get(own);
  };
  painter();

  /* ----- textures ----- */
  const upload = (source) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const wrap = gl.MIRRORED_REPEAT;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  };
  /** The part of a picture that has ink, as fractions [left, top, right, bottom]: a cut-out often has a wide empty margin. */
  const inkOf = (source) => {
    const n = 96, c = document.createElement("canvas"); c.width = c.height = n;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(source, 0, 0, n, n);
    const a = g.getImageData(0, 0, n, n).data; let l = n, t = n, r = 0, b = 0;
    for (let i = 0; i < n * n; i++) if (a[i * 4 + 3] > 10) { const x = i % n, y = (i / n) | 0; l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1); }
    return r > l ? [l / n, t / n, r / n, b / n] : [0, 0, 1, 1];
  };
  const images = new Map();
  /** Bitmap of a file, made small enough for the GPU. */
  const bitmap = (url) => {
    if (!images.has(url))
      images.set(url, (async () => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Could not load ${url} (${response.status}).`);
        const blob = await response.blob();
        const plain = { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" };
        const image = await createImageBitmap(blob, plain);
        const k = Math.min(1, maxTexture / Math.max(image.width, image.height));
        if (k === 1) return image;
        return createImageBitmap(image, { ...plain, resizeWidth: Math.floor(image.width * k), resizeHeight: Math.floor(image.height * k), resizeQuality: "high" });
      })());
    return images.get(url);
  };
  const drawn = (w, h, draw) => {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    draw(c.getContext("2d"));
    return upload(c);
  };
  const dot = (stops) => drawn(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 63);
    for (const [at, a] of stops) r.addColorStop(at, `rgba(255,255,255,${a})`);
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  });
  const shapes = {};
  const shape = (name) => (shapes[name] ??= {
    soft: () => dot([[0, 1], [0.25, 0.62], [0.5, 0.25], [0.75, 0.06], [1, 0]]),
    dot: () => dot([[0, 1], [0.86, 1], [0.97, 0]]),
    streak: () => drawn(256, 32, (g) => {
      const r = g.createLinearGradient(0, 0, 256, 0);
      r.addColorStop(0, "rgba(255,255,255,0)"); r.addColorStop(0.75, "rgba(255,255,255,1)"); r.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = r; g.beginPath(); g.ellipse(128, 16, 127, 9, 0, 0, 7); g.fill();
    }),
    square: () => drawn(64, 64, (g) => { g.fillStyle = "#fff"; g.fillRect(4, 4, 56, 56); }),
    /** An irregular torn chip: paper, petals, leaves, sparks of paint. */
    chip: () => drawn(128, 128, (g) => {
      const r = seeded(5); g.fillStyle = "#fff"; g.beginPath();
      for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.2832, d = 34 + r() * 26; g.lineTo(64 + Math.cos(a) * d, 64 + Math.sin(a) * d * 0.72); }
      g.fill();
    }),
  }[name]?.() ?? (() => { throw new Error(`Unknown sprite "${name}". Use soft, dot, streak, square, chip, or a layer.`); })());

  // One field can move several layers: each has its own texture of it.
  const flows = new WeakMap();
  const flowTexture = (field, layer) => {
    let made = flows.get(field.streams);
    if (!made) flows.set(field.streams, (made = new Map()));
    if (made.has(layer)) return made.get(layer);
    const n = 160, data = new Float32Array(n * n * 4), r = layer._rect;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = r.x + ((i + 0.5) / n) * r.w, y = r.y + ((j + 0.5) / n) * r.h;
        let vx = 0, vy = 0, total = 0;
        for (const s of field.streams) {
          const speed = s.speed ?? 60, radius = s.radius ?? 200;
          let best = Infinity, dx = 0, dy = 0;
          for (let q = 1; q < s.path.length; q++) {
            const [ax, ay] = s.path[q - 1], [bx, by] = s.path[q], L = Math.hypot(bx - ax, by - ay) || 1;
            const t = clamp01(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (L * L));
            const d = Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t);
            if (d < best) { best = d; dx = (bx - ax) / L; dy = (by - ay) / L; }
          }
          const w = Math.exp(-((best / radius) ** 2) * 2);
          vx += dx * speed * w; vy += dy * speed * w; total += w;
        }
        const over = Math.max(1, total);
        let still = 1;
        for (const [hx, hy, hr] of field.still) still *= 1 - Math.exp(-(((x - hx) ** 2 + (y - hy) ** 2) / (hr * hr)) * 1.6);
        const o = (j * n + i) * 4, k = (still * field.period) / 1000 / over;
        data[o] = vx * k; data[o + 1] = vy * k;
      }
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, n, n, 0, gl.RGBA, gl.FLOAT, data);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    made.set(layer, t);
    return t;
  };

  /* ----- state that play() resets ----- */
  const layers = [];
  const pictures = [];
  const camera = Object.seal({
    /** Pan in px, dolly toward the picture in px (parallax), lens zoom (no parallax). */
    x: 0, y: 0, z: 0, zoom: 1, roll: 0,
    /** Degrees around the point at `around` (a depth): orbitY sideways, orbitX up and down. */
    orbitX: 0, orbitY: 0, around: 0,
    /** Depth that is sharp, and how fast the rest gets soft (0 off, 1 clear, 3 strong). */
    focus: 0, aperture: 0,
  });
  const light = Object.seal({ x: W / 2, y: H * 0.2, z: 500, color: "#ffffff", strength: 1, ambient: "#8a8a8a", reach: 1400 });
  const look = Object.seal({
    exposure: 1, contrast: 1, saturation: 1, warmth: 0, shadows: "#000000", highlights: "#000000",
    bloom: 0, bloomAbove: 0.8, vignette: 0, vignetteColor: "#1a1410", grain: 0, paper: 0, fringe: 0,
    /** Red edge around strong light (needs light above `bloomAbove`); lens bend, + barrel, - pincushion. */
    halation: 0, lens: 0, lut: config.lut ? 1 : 0,
    rays: 0, raysFrom: [W / 2, 0], raysColor: "#ffffff",
    flash: 0, flashColor: "#ffffff",
    /** Distance haze: colour, amount 0..1, from this depth back over `fogReach` px. */
    fog: 0, fogColor: "#d8d2c0", fogFrom: 0, fogReach: 1200,
  });

  /* ----- layers ----- */
  let ms = 0;
  const makeLayer = (kind, name, rect, texture, given, space, extra = {}) => {
    const all = options(given, { ...LAYER, ...extra, glsl: "" }, "layer");
    const { glsl, ...props } = all;
    props.pivot ??= [rect.x + rect.w / 2, rect.y + rect.h / 2];
    if (!["mirror", "ground"].includes(props.beyond)) throw new Error(`Unknown beyond "${props.beyond}". Use mirror or ground.`);
    if (!BLENDS.includes(props.blend)) throw new Error(`Unknown blend "${props.blend}". Use ${BLENDS.join(", ")}.`);
    const layer = { ...props };
    const hidden = { _kind: kind, _rect: rect, _texture: texture, _space: space, _program: painter(glsl), _index: layers.length, _texels: rect.w, _open: [0, 0, 0, 0], _draw: null, _film: null, _live: null, _words: null, _box: null, _ink: null, _edit: null, _late: null, _handle: null, _buffer: gl.createBuffer(), _depthMap: null };
    for (const [k, value] of Object.entries(hidden)) Object.defineProperty(layer, k, { value, writable: true });
    Object.defineProperty(layer, "name", { value: name, enumerable: true });
    /** Where a point of the layer (picture px) is on the page now: [x, y]. */
    Object.defineProperty(layer, "point", { value: (p) => project(place(layer, p[0], p[1])).slice(0, 2) });
    Object.seal(layer);
    things.add(layer);
    layers.push(layer);
    return layer;
  };

  const deformed = (layer, p) => {
    if (!layer.deform) return p;
    const { x, y, z } = p, k = layer._edit?.bend ?? 1;
    for (const fn of Array.isArray(layer.deform) ? layer.deform : [layer.deform]) fn(p, ms);
    if (k !== 1) { p.x = x + (p.x - x) * k; p.y = y + (p.y - y) * k; p.z = z + (p.z - z) * k; }
    return p;
  };
  // Turn, scale and shift of one layer, in its picture's pixels.
  const moved = (layer, p) => {
    let x = (p.x - layer.pivot[0]) * layer.scale * layer.scaleX, y = (p.y - layer.pivot[1]) * layer.scale * layer.scaleY, z = p.z * layer.scale;
    if (layer.skew) x += -y * Math.tan(layer.skew * RAD);
    if (layer.rotX) { const c = Math.cos(layer.rotX * RAD), s = Math.sin(layer.rotX * RAD); [y, z] = [y * c - z * s, z * c + y * s]; }
    if (layer.rotY) { const c = Math.cos(layer.rotY * RAD), s = Math.sin(layer.rotY * RAD); [x, z] = [x * c + z * s, z * c - x * s]; }
    if (layer.rotation) { const c = Math.cos(layer.rotation * RAD), s = Math.sin(layer.rotation * RAD); [x, y] = [x * c - y * s, y * c + x * s]; }
    p.x = x + layer.pivot[0] + layer.x; p.y = y + layer.pivot[1] + layer.y; p.z = z;
    const parent = layer.parent;
    if (parent) {
      if (layer.pin) {
        // Carried by the parent's bending surface: its shift and turn there.
        const [ax, ay] = layer.pin, a = deformed(parent, { x: ax, y: ay, z: 0 });
        const l = deformed(parent, { x: ax - 24, y: ay, z: 0 }), r = deformed(parent, { x: ax + 24, y: ay, z: 0 });
        const turn = Math.atan2(r.y - l.y, r.x - l.x), c = Math.cos(turn), s = Math.sin(turn), dx = p.x - ax, dy = p.y - ay;
        p.x = a.x + dx * c - dy * s; p.y = a.y + dx * s + dy * c; p.z += a.z;
      }
      moved(parent, p);
    }
    return p;
  };
  /** Stage position [x, y, z] of a picture point of a layer. */
  const place = (layer, px, py, height = 0) => {
    if (layer._live) return [(px - layer.pivot[0]) * layer.scaleX + layer.pivot[0] + layer.x, (py - layer.pivot[1]) * layer.scaleY + layer.pivot[1] + layer.y, 0];
    const p = moved(layer, deformed(layer, { x: px, y: py, z: 0 }));
    const s = layer._space, d0 = layer.depth + height, k = (D - d0) / D;
    let x = W / 2 + (s.ox + p.x * s.fit - W / 2) * k, y = H / 2 + (s.oy + p.y * s.fit - H / 2) * k, z = d0 + p.z * s.fit * k + layer.z;
    for (let q = layer.parent; q; q = q.parent) z += q.z;
    const g = s.group;
    if (g) {
      const c = g.pivot;
      x = (x - c[0]) * g.scale; y = (y - c[1]) * g.scale; z *= g.scale;
      if (g.rotX) { const a = Math.cos(g.rotX * RAD), b = Math.sin(g.rotX * RAD); [y, z] = [y * a - z * b, z * a + y * b]; }
      if (g.rotY) { const a = Math.cos(g.rotY * RAD), b = Math.sin(g.rotY * RAD); [x, z] = [x * a + z * b, z * a - x * b]; }
      if (g.rotation) { const a = Math.cos(g.rotation * RAD), b = Math.sin(g.rotation * RAD); [x, y] = [x * a - y * b, y * a + x * b]; }
      x += c[0] + g.x; y += c[1] + g.y; z += g.z;
    }
    return [x, y, z];
  };
  /* Camera: linear in the point, so the matrix is read off four points. */
  const clip = ([x, y, z]) => {
    let a = x - W / 2 - camera.x, b = y - H / 2 - camera.y, c = z - camera.around;
    if (camera.orbitY) { const q = Math.cos(camera.orbitY * RAD), s = Math.sin(camera.orbitY * RAD); [a, c] = [a * q - c * s, c * q + a * s]; }
    if (camera.orbitX) { const q = Math.cos(camera.orbitX * RAD), s = Math.sin(camera.orbitX * RAD); [b, c] = [b * q - c * s, c * q + b * s]; }
    if (camera.roll) { const q = Math.cos(camera.roll * RAD), s = Math.sin(camera.roll * RAD); [a, b] = [a * q - b * s, b * q + a * s]; }
    const w = D - camera.z - camera.around - c, near = D * 0.02, far = D * 40, f = D * camera.zoom;
    return [(2 * f * a) / W, (-2 * f * b) / H, ((far + near) * w - 2 * far * near) / (far - near), w];
  };
  /** Page position of a stage point: [x, y, px per stage px]. */
  const project = (p) => {
    const [x, y, , w] = clip(p);
    return [W / 2 + ((x / w) * W) / 2, H / 2 - ((y / w) * H) / 2, (D * camera.zoom) / w];
  };
  const viewMatrix = () => {
    const o = clip([0, 0, 0]), m = new Float32Array(16);
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]].forEach((e, i) => clip(e).forEach((v, j) => { m[i * 4 + j] = v - o[j]; }));
    o.forEach((v, j) => { m[12 + j] = v; });
    return m;
  };

  const heightAt = (map, u, v) => {
    const x = clamp01(u) * (map.w - 1), y = clamp01(v) * (map.h - 1), i = Math.min(map.w - 2, x | 0), j = Math.min(map.h - 2, y | 0), a = x - i, b = y - j;
    const d = map.data, o = j * map.w + i;
    return (d[o] * (1 - a) + d[o + 1] * a) * (1 - b) + (d[o + map.w] * (1 - a) + d[o + map.w + 1] * a) * b;
  };
  const depthOf = (layer) => {
    let z = layer.depth + layer.z;
    for (let q = layer.parent; q; q = q.parent) z += q.z;
    return z + (layer._space.group?.z ?? 0);
  };
  const softness = (depth) => (camera.aperture ? Math.min(60, (Math.abs(depth - camera.focus) / Math.max(D * 0.1, D - camera.z - depth)) * camera.aperture * 26) : 0);

  const grid = (layer, pad) => {
    const r = layer._rect, map = layer.relief ? layer._depthMap : null;
    const bends = layer.deform || layer.pin || map;
    const cols = bends ? (map ? Math.max(120, layer.mesh[0]) : layer.mesh[0]) : 1, rows = bends ? (map ? Math.max(80, layer.mesh[1]) : layer.mesh[1]) : 1;
    const x0 = r.x - pad[0], y0 = r.y - pad[1], w = r.w + pad[0] + pad[2], h = r.h + pad[1] + pad[3];
    const data = new Float32Array((cols + 1) * (rows + 1) * 5), at = [];
    let o = 0;
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= cols; i++) {
        const px = x0 + (i / cols) * w, py = y0 + (j / rows) * h, u = (px - r.x) / r.w, v = (py - r.y) / r.h;
        const q = place(layer, px, py, map ? heightAt(map, u, v) * layer.relief : 0);
        data[o++] = q[0]; data[o++] = q[1]; data[o++] = q[2]; data[o++] = u; data[o++] = v;
        if (i % Math.max(1, cols >> 2) === 0 && j % Math.max(1, rows >> 2) === 0) at.push(q);
      }
    return { data, cols, rows, at };
  };
  const indexes = new Map();
  const index = (cols, rows) => {
    const key = `${cols}x${rows}`;
    if (!indexes.has(key)) {
      const data = new Uint32Array(cols * rows * 6);
      let o = 0;
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const a = j * (cols + 1) + i, b = a + cols + 1;
          data.set([a, b, a + 1, a + 1, b, b + 1], o); o += 6;
        }
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, data, gl.STATIC_DRAW);
      indexes.set(key, { buffer, count: data.length });
    }
    return indexes.get(key);
  };

  const white = drawn(2, 2, (g) => { g.fillStyle = "#fff"; g.fillRect(0, 0, 2, 2); });
  const blendMode = (name) => {
    if (name === "add") gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    else if (name === "multiply") gl.blendFuncSeparate(gl.DST_COLOR, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    else if (name === "screen") gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_COLOR, gl.ZERO, gl.ONE);
    else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  };
  const bind = (unit, texture) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texture); };
  /** Everything a painter needs; `draw` issues the geometry. */
  const paint = (layer, view, { texture, rect, blur, line = -1, draw }) => {
    const { p, set, at } = layer._program;
    gl.useProgram(p);
    for (const [name, value] of Object.entries(layer.uniforms ?? {})) {
      if (!at[name]) throw new Error(`Layer "${layer.name}": your glsl does not use a uniform "${name}".`);
      set(name, typeof value === "string" ? rgb(value) : value);
    }
    const stream = layer.flow ? flowTexture(layer.flow, layer) : white;
    bind(0, texture); bind(1, stream); bind(2, layer._depthMap?.texture ?? white);
    set("u_tex", 0); set("u_flow", 1); set("u_depth", 2);
    set("u_view", view); set("u_time", ms); set("u_size", [rect.w, rect.h]); set("u_origin", [rect.x, rect.y]);
    set("u_open", layer._open); set("u_line", line); set("u_ground", layer.beyond === "ground" ? 1 : 0);
    set("u_adjust", [layer.brightness, layer.contrast, layer.saturation]); set("u_tint", [...rgb(layer.tint), layer.tintAmount]);
    set("u_flowOn", layer.flow ? 1 : 0); set("u_flowPeriod", layer.flow?.period ?? 1);
    const r = layer.ripple;
    set("u_ripple", r ? [r.amount ?? 6, r.length ?? 160, 0, (r.angle ?? 0) * RAD] : [0, 1, 0, 0]); set("u_rippleT", (ms / 1000) * (r?.speed ?? 1));
    set("u_lit", [layer.lit, layer.bump, layer.shine, light.reach]); set("u_hasDepth", layer._depthMap && layer.lit ? 1 : 0);
    set("u_lightPos", [light.x, light.y, light.z]); set("u_lightColor", rgb(light.color).map((v) => v * light.strength)); set("u_ambient", rgb(light.ambient));
    const g = layer.glow;
    set("u_glow", g ? [...rgb(g.color ?? "#ffffff"), g.amount ?? 1] : [0, 0, 0, 0]); set("u_glowAbove", g?.above ?? 0);
    const v = layer.reveal;
    if (v) {
      const how = REVEALS.indexOf(v.how ?? "ink");
      if (how < 0) throw new Error(`Unknown reveal "${v.how}". Use ${REVEALS.join(", ")}.`);
      const angle = (v.angle ?? 0) * RAD, c = Math.cos(angle), s = Math.sin(angle);
      const corners = [[rect.x, rect.y], [rect.x + rect.w, rect.y], [rect.x, rect.y + rect.h], [rect.x + rect.w, rect.y + rect.h]];
      const along = corners.map(([x, y]) => x * c + y * s), low = Math.min(...along);
      const from = how === 1 ? (v.from ?? layer.pivot) : [c * low, s * low];
      const reach = how === 1 ? Math.max(...corners.map(([x, y]) => Math.hypot(x - from[0], y - from[1]))) : Math.max(...along) - low;
      set("u_reveal", [clamp01(v.t ?? 1), how, v.soft ?? 0.12, v.rough ?? 0.25]); set("u_revealAt", [from[0], from[1], reach, angle]);
      set("u_revealEdge", v.edge ? [...rgb(v.edge), 1] : [0, 0, 0, 0]);
    } else set("u_reveal", [1, 0, 0, 0]);
    const haze = look.fog ? look.fog * clamp01((look.fogFrom - depthOf(layer)) / look.fogReach) : 0;
    set("u_fog", [...rgb(look.fogColor), haze]);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    const s = layer.shadow;
    if (s) {
      blendMode("normal");
      set("u_shade", [...rgb(s.color ?? "#2a2018"), 1]); set("u_shift", [s.x ?? 10, s.y ?? 14, 0]);
      set("u_blur", Math.hypot(blur.px, s.blur ?? 14) / blur.scale); set("u_opacity", layer.opacity * (s.opacity ?? 0.35));
      gl.disable(gl.DEPTH_TEST);
      draw();
      gl.enable(gl.DEPTH_TEST);
      set("u_shift", [0, 0, 0]);
    } else set("u_shift", [0, 0, 0]);
    blendMode(layer.blend);
    set("u_shade", [0, 0, 0, 0]); set("u_blur", blur.px / blur.scale); set("u_opacity", layer.opacity);
    draw();
  };
  const attributes = (stride, colour) => {
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, stride, 12);
    if (colour) { gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 20); }
    else { gl.disableVertexAttribArray(2); gl.vertexAttrib4f(2, 1, 1, 1, 1); }
  };
  const shown = (layer) => layer.visible && layer.opacity > 0.001 && (layer._space.group?.visible ?? true) && (layer._space.group?.opacity ?? 1) > 0.001;

  const drawLayer = (layer, view) => {
    const r = layer._rect, c = [r.x + r.w / 2, r.y + r.h / 2];
    const a = project(place(layer, c[0] - r.w * 0.05, c[1])), b = project(place(layer, c[0] + r.w * 0.05, c[1])), e = project(place(layer, c[0], c[1] + r.h * 0.05)), f = project(place(layer, c[0], c[1] - r.h * 0.05));
    const scale = layer._live ? 1 : Math.max(1e-3, Math.hypot(b[0] - a[0], b[1] - a[1]) / (r.w * 0.1), Math.hypot(e[0] - f[0], e[1] - f[1]) / (r.h * 0.1));
    const px = layer.blur + softness(depthOf(layer)), most = Math.hypot(px, layer.shadow ? (layer.shadow.blur ?? 14) : 0) / scale;
    const pad = layer._open.map((open, i) => (open ? layer._space.bleed[i % 2] * layer.bleed : most + 2));
    const texels = layer._texels / r.w; // texture px per picture px
    const mesh = grid(layer, pad), ix = index(mesh.cols, mesh.rows);
    gl.bindBuffer(gl.ARRAY_BUFFER, layer._buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.DYNAMIC_DRAW);
    attributes(20, false);
    paint(layer, layer._live ? flat : view, { texture: layer._texture, rect: r, blur: { px, scale: scale / texels }, draw: () => {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ix.buffer);
      gl.drawElements(gl.TRIANGLES, ix.count, gl.UNSIGNED_INT, 0);
    } });
  };

  /* ----- particles ----- */
  const PARTICLES = {
    count: 200, seed: 1,
    /** soft, dot, streak, square, chip; a cut part (layer); or a list to choose from. */
    sprite: "soft", color: "#ffffff", colors: null,
    /** Area where they start: [x, y, width, height] stage px; and depth from..to. */
    from: [0, 0, W, H], depths: [0, 0],
    /** Life ms; new ones start evenly in time from `start` to `stop`. */
    life: 4000, start: -Infinity, stop: Infinity,
    /** Direction (0 right, 90 down) ± spread, px/s ± share, px/s² down, slow-down per second. */
    angle: 90, spread: 20, speed: 100, vary: 0.4, gravity: 0, drag: 0,
    /** Curling air: px of wander and its period in ms. */
    curl: 0, curlPeriod: 2600,
    size: 12, sizeVary: 0.5, grow: 0,
    /** Turns per second on the page; tumble turns in 3D (paper, leaves). */
    spin: 0, tumble: 0, align: false,
    /** Share of life to fade in and out. */
    fadeIn: 0.1, fadeOut: 0.3,
    /** Full control: (i, ms, random) => ({ x, y, z, size, rotation, opacity, tip, turn, color }) or null. */
    at: null,
  };
  const particles = (given = {}) => {
    const own = {}, layerProps = {};
    for (const [k, v] of Object.entries(given)) (k in PARTICLES ? own : layerProps)[k] = v;
    const p = options(own, PARTICLES, "particle");
    const layer = makeLayer("particles", layerProps.name ?? "particles", { x: 0, y: 0, w: W, h: H }, white, (({ name, ...rest }) => ({ depth: (p.depths[0] + p.depths[1]) / 2, ...rest }))(layerProps), { fit: 1, ox: 0, oy: 0, group: null });
    const sprites = (Array.isArray(p.sprite) ? p.sprite : [p.sprite]).map((s) => typeof s === "string" ? { texture: shape(s), w: s === "streak" ? 8 : 1, h: 1, texels: s === "streak" ? 256 : 128 } : { get texture() { return s._texture; }, w: 1, h: s._rect.h / s._rect.w, get texels() { return s._texels; } });
    const list = (p.colors ?? [p.color]).map(rgb);
    const born = [];
    const random = seeded(p.seed * 7919);
    for (let i = 0; i < p.count; i++) born.push(Array.from({ length: 12 }, () => random()));
    const state = (i) => {
      const r = born[i];
      if (p.at) {
        const s = p.at(i, ms, r);
        return s && { x: 0, y: 0, z: 0, size: p.size, rotation: 0, opacity: 1, tip: 0, turn: 0, ...s, sprite: Math.floor(r[9] * sprites.length), rgb: s.color ? rgb(s.color) : list[Math.floor(r[10] * list.length)] };
      }
      // Particle i lives again and again; each life has its own dice.
      const life = p.life * (1 - 0.35 * r[8]), offset = ((i + r[7]) / p.count) * p.life;
      const n = Math.floor((ms - offset) / p.life), birth = n * p.life + offset, age = ms - birth;
      if (age > life || birth < p.start || birth > p.stop) return null;
      const dice = seeded((i + 1) * 7919 + n * 104729 + p.seed * 31);
      for (let q = 0; q < 2; q++) dice();
      const t = age / 1000, a = (p.angle + (dice() - 0.5) * 2 * p.spread) * RAD, v = p.speed * (1 + (dice() - 0.5) * 2 * p.vary);
      const gone = p.drag ? (1 - Math.exp(-p.drag * t)) / p.drag : t;
      const phase = dice() * 6.2832, k = (age / p.curlPeriod) * 6.2832;
      const cx = p.curl * (Math.sin(k + phase) - Math.sin(phase)) * Math.min(1, t), cy = p.curl * 0.45 * (Math.sin(k * 1.7 + phase * 2) - Math.sin(phase * 2)) * Math.min(1, t);
      const x = p.from[0] + dice() * p.from[2] + Math.cos(a) * v * gone + cx, y = p.from[1] + dice() * p.from[3] + Math.sin(a) * v * gone + cy + 0.5 * p.gravity * t * t;
      const share = age / life, slow = p.drag ? Math.exp(-p.drag * t) : 1;
      return {
        x, y, z: p.depths[0] + dice() * (p.depths[1] - p.depths[0]) - layer.depth,
        size: p.size * (1 + (dice() - 0.5) * 2 * p.sizeVary) * (1 + p.grow * share),
        rotation: p.align ? Math.atan2(Math.sin(a) * v * slow + p.gravity * t, Math.cos(a) * v * slow) / RAD : (dice() + p.spin * t * (dice() > 0.5 ? 1 : -1)) * 360,
        tip: p.tumble ? (dice() + t * p.tumble * (0.6 + dice() * 0.8)) * 360 : 0, turn: p.tumble ? (dice() + t * p.tumble * 0.7) * 360 : 0,
        opacity: Math.min(1, share / Math.max(1e-4, p.fadeIn)) * Math.min(1, (1 - share) / Math.max(1e-4, p.fadeOut)),
        sprite: Math.floor(dice() * sprites.length), rgb: list[Math.floor(dice() * list.length)],
      };
    };
    layer._draw = (view) => {
      const all = [];
      for (let i = 0; i < p.count; i++) { const s = state(i); if (s && s.opacity > 0.003) all.push(s); }
      all.sort((a, b) => a.z - b.z);
      sprites.forEach((sprite, which) => {
        const mine = all.filter((s) => s.sprite === which);
        if (!mine.length) return;
        const data = new Float32Array(mine.length * 54);
        let o = 0, mean = 0;
        for (const s of mine) {
          const w = s.size * sprite.w * 0.5, h = s.size * sprite.h * 0.5, cz = Math.cos(s.rotation * RAD), sz = Math.sin(s.rotation * RAD), cx = Math.cos(s.tip * RAD), sx = Math.sin(s.tip * RAD), cy = Math.cos(s.turn * RAD), sy = Math.sin(s.turn * RAD);
          const d = layer.depth + s.z, k = (D - d) / D; mean += s.size;
          // Paper that tumbles shows a darker back and catches light.
          const shade = s.tip || s.turn ? 0.78 + 0.22 * Math.abs(cx * cy) : 1;
          const corner = (u, v) => {
            let x = (u * 2 - 1) * w, y = (v * 2 - 1) * h, z = y * sx; y *= cx;
            [x, z] = [x * cy + z * sy, z * cy - x * sy]; [x, y] = [x * cz - y * sz, y * cz + x * sz];
            data.set([W / 2 + (s.x + layer.x - W / 2 + x) * k, H / 2 + (s.y + layer.y - H / 2 + y) * k, d + z * k + layer.z, u, v, s.rgb[0] * shade, s.rgb[1] * shade, s.rgb[2] * shade, s.opacity], o); o += 9;
          };
          corner(0, 0); corner(0, 1); corner(1, 0); corner(1, 0); corner(0, 1); corner(1, 1);
        }
        mean /= mine.length;
        gl.bindBuffer(gl.ARRAY_BUFFER, layer._buffer);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        attributes(36, true);
        gl.disable(gl.DEPTH_TEST);
        const px = Math.min(layer.blur + softness(depthOf(layer)), mean * 0.7);
        paint(layer, view, { texture: sprite.texture, rect: { x: 0, y: 0, w: 1, h: 1 }, blur: { px, scale: (mean * sprite.w) / sprite.texels }, draw: () => { gl.disable(gl.DEPTH_TEST); gl.drawArrays(gl.TRIANGLES, 0, mine.length * 6); } });
        gl.enable(gl.DEPTH_TEST);
      });
    };
    return layer;
  };

  /* ----- drawn lines ----- */
  /**
   * A stroke that can draw itself. points: [[x, y], …] stage px or (ms) => points.
   * Animate layer.line.from / .to (0..1), .width, .color. rough 0..1: dry brush.
   */
  const line = (points, given = {}) => {
    const { width = 6, color = "#1b1b1b", rough = 0, taper = 0.12, smooth = true, name = "line", ...rest } = given;
    const layer = makeLayer("line", name, { x: 0, y: 0, w: W, h: H }, white, { ...rest, uniforms: null, line: Object.seal({ from: 0, to: 1, width, color, rough }) }, { fit: 1, ox: 0, oy: 0, group: null }, { line: null });
    layer._draw = (view) => {
      const L = layer.line, raw = typeof points === "function" ? points(ms) : points;
      if (!raw || raw.length < 2 || L.to <= L.from) return;
      const pts = [];
      for (let i = 0; i < raw.length - 1; i++) {
        const [a, b, c, d] = [raw[Math.max(0, i - 1)], raw[i], raw[i + 1], raw[Math.min(raw.length - 1, i + 2)]], n = smooth ? Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 10)) : 1;
        for (let q = 0; q < n; q++) {
          const t = q / n;
          pts.push(smooth ? [0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)) : [b[0], b[1]]);
        }
      }
      pts.push(raw.at(-1).slice(0, 2));
      const run = [0];
      for (let i = 1; i < pts.length; i++) run.push(run[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const total = run.at(-1), lo = L.from * total, hi = L.to * total, colour = rgb(L.color);
      const cut = [];
      for (let i = 0; i < pts.length; i++) {
        if (i && run[i - 1] < lo && run[i] > lo) { const t = (lo - run[i - 1]) / (run[i] - run[i - 1]); cut.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t, lo]); }
        if (run[i] >= lo && run[i] <= hi) cut.push([...pts[i], run[i]]);
        if (i && run[i - 1] < hi && run[i] > hi) { const t = (hi - run[i - 1]) / (run[i] - run[i - 1]); cut.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t, hi]); }
      }
      if (cut.length < 2) return;
      const data = new Float32Array(cut.length * 18), k = (D - layer.depth) / D, seen = cut.map((q) => project([W / 2 + (q[0] + layer.x - W / 2) * k, H / 2 + (q[1] + layer.y - H / 2) * k, layer.depth + layer.z]));
      const pad = L.width / 2, xs = seen.map((q) => q[0]), ys = seen.map((q) => q[1]);
      layer._box = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
      let o = 0;
      cut.forEach((q, i) => {
        const a = cut[Math.max(0, i - 1)], b = cut[Math.min(cut.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
        const edge = taper ? Math.min(1, (q[2] - lo) / (taper * total) + 0.12, (hi - q[2]) / (taper * total) + 0.12) : 1, w = (L.width / 2) * Math.sqrt(edge);
        for (const side of [-1, 1])
          { data.set([W / 2 + (q[0] + layer.x + nx * w * side - W / 2) * k, H / 2 + (q[1] + layer.y + ny * w * side - H / 2) * k, layer.depth + layer.z, q[2], side, ...colour, 1], o); o += 9; }
      });
      gl.bindBuffer(gl.ARRAY_BUFFER, layer._buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      attributes(36, true);
      gl.disable(gl.DEPTH_TEST);
      paint(layer, view, { texture: white, rect: { x: 0, y: 0, w: W, h: H }, blur: { px: 0, scale: 1 }, line: L.rough, draw: () => { gl.disable(gl.DEPTH_TEST); gl.drawArrays(gl.TRIANGLE_STRIP, 0, cut.length * 2); } });
      gl.enable(gl.DEPTH_TEST);
    };
    return layer;
  };

  /* ----- pictures ----- */
  const PICTURE = { fit: "cover", focus: [0.5, 0.5], x: 0, y: 0, z: 0, scale: 1, rotation: 0, rotX: 0, rotY: 0, opacity: 1, visible: true, pivot: [W / 2, H / 2] };
  /**
   * A picture prepared with `studio image`. fit: "cover", "contain", or a
   * number (stage px per picture px); focus: the point (0..1) to keep in the
   * middle. The result's x, y, z, scale, rotation, rotX, rotY, opacity move
   * the whole picture with everything in it.
   */
  const picture = async (folder, given = {}) => {
    const all = options(given, PICTURE, "picture");
    const response = await fetch(`${folder}/picture.json`);
    if (!response.ok) throw new Error(`No picture at ${folder}. Add it with: studio image <project> add <file>`);
    const info = await response.json();
    const { fit: want, focus, ...props } = all;
    const fit = typeof want === "number" ? want : Math[want === "contain" ? "min" : "max"](W / info.width, H / info.height);
    const slack = [W - info.width * fit, H - info.height * fit];
    const free = typeof want === "number" || want === "contain";
    const offset = [0, 1].map((i) => { const o = [W, H][i] / 2 - focus[i] * [info.width, info.height][i] * fit; return free ? o : Math.min(0, Math.max(slack[i], o)); });
    const group = { ...props, pivot: [...props.pivot] };
    const space = { fit, ox: offset[0], oy: offset[1], group, bleed: [info.width, info.height] };
    let depth = null;
    if (info.depth) {
      const image = await bitmap(`${folder}/${info.depth}`);
      const w = Math.min(512, image.width), h = Math.round((image.height * w) / image.width), c = new OffscreenCanvas(w, h), g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(image, 0, 0, w, h);
      const px = g.getImageData(0, 0, w, h).data, data = new Float32Array(w * h);
      for (let i = 0; i < data.length; i++) data[i] = px[i * 4] / 255;
      depth = { data, w, h, texture: upload(image) };
    }
    const names = (list) => list.map((x) => x.name).join(", ") || "none yet";
    const loads = [];
    const add = (kind, name, rect, src, layerGiven) => {
      const layer = makeLayer(kind, `${info.name}/${name}`, rect, white, layerGiven, space);
      if (kind === "picture") layer._depthMap = depth;
      // Where the picture's border cut it, it goes on mirrored: no hard edge.
      layer._open = [rect.x <= 2, rect.y <= 2, rect.x + rect.w >= info.width - 2, rect.y + rect.h >= info.height - 2].map(Number);
      const loading = bitmap(`${folder}/${src}`).then((image) => { layer._texture = upload(image); layer._texels = image.width; });
      loads.push(loading); waiting.push(loading);
      return layer;
    };
    const full = { x: 0, y: 0, w: info.width, h: info.height };
    const api = {
      info,
      /** A cut part. Its pivot defaults to its middle. */
      part(name, o = {}) {
        const p = info.parts.find((q) => q.name === name);
        if (!p) throw new Error(`Picture "${info.name}" has no part "${name}". Parts: ${names(info.parts)}.`);
        return add("part", name, { x: p.x, y: p.y, w: p.width, h: p.height }, p.src, { bleed: 0.2, ...o });
      },
      /** The picture with parts taken out and the holes filled. */
      plate(name, o = {}) {
        const p = info.plates.find((q) => q.name === name);
        if (!p) throw new Error(`Picture "${info.name}" has no plate "${name}". Plates: ${names(info.plates)}.`);
        return add("picture", name, full, p.src, { bleed: 0.3, ...o });
      },
      /** The untouched picture. */
      whole: (o = {}) => add("picture", "whole", full, info.src, { bleed: 0.3, ...o }),
      /** Picture point → stage point, and back, with the x, y, scale and
       * rotation that the picture has at this moment. */
      toStage: ([x, y]) => {
        const [cx, cy] = group.pivot, a = (space.ox + x * fit - cx) * group.scale, b = (space.oy + y * fit - cy) * group.scale;
        const c = Math.cos(group.rotation * RAD), s = Math.sin(group.rotation * RAD);
        return [cx + group.x + a * c - b * s, cy + group.y + b * c + a * s];
      },
      fromStage: ([x, y]) => {
        const [cx, cy] = group.pivot, a = (x - cx - group.x) / group.scale, b = (y - cy - group.y) / group.scale;
        const c = Math.cos(group.rotation * RAD), s = Math.sin(group.rotation * RAD);
        return [(cx + a * c + b * s - space.ox) / fit, (cy + b * c - a * s - space.oy) / fit];
      },
      fit,
    };
    for (const [key, value] of Object.entries(api)) Object.defineProperty(group, key, { value });
    pictures.push(Object.seal(group));
    return group;
  };
  /** An image file, a canvas or a shape name (soft, dot, square, chip) as a layer. x, y is its middle on the stage. */
  const sprite = (source, { width, height, name, x = W / 2, y = H / 2, ...rest } = {}) => {
    const put = (texture, w, h, texels) => {
      const rw = width ?? (height ? (height * w) / h : w), rh = height ?? (rw * h) / w;
      layer._rect.x = -rw / 2; layer._rect.y = -rh / 2; layer._rect.w = rw; layer._rect.h = rh; layer._texture = texture; layer._texels = texels;
    };
    const layer = makeLayer("sprite", name ?? (typeof source === "string" ? source.split("/").at(-1) : "sprite"), { x: -1, y: -1, w: 2, h: 2 }, white, { pivot: [0, 0], ...rest, x, y }, { fit: 1, ox: 0, oy: 0, group: null });
    if (typeof source === "string" && /[./]/.test(source)) waiting.push(bitmap(source).then((image) => { put(upload(image), image.width, image.height, image.width); layer._ink = inkOf(image); }));
    else if (typeof source === "string") put(shape(source), 128, 128, 128);
    else { put(upload(source), source.width, source.height, source.width); layer._ink = inkOf(source); }
    return layer;
  };
  /**
   * A video as a layer: a clip, or a Blender shot from `studio shot`
   * (transparent ones too). It plays with the scene; set layer.time (ms) in
   * play() for another speed, a hold or a later start.
   */
  const film = (src, { width, height, name, x = W / 2, y = H / 2, ...others } = {}) => {
    const video = document.createElement("video");
    Object.assign(video, { muted: true, playsInline: true, preload: "auto", crossOrigin: "anonymous" });
    const layer = makeLayer("sprite", name ?? src.split("/").at(-1), { x: -1, y: -1, w: 2, h: 2 }, white, { pivot: [0, 0], ...others, x, y }, { fit: 1, ox: 0, oy: 0, group: null }, { time: null });
    layer._film = { video, shown: -1 };
    waiting.push(new Promise((resolve, reject) => {
      video.addEventListener("error", () => reject(new Error(`Could not play ${src}.`)), { once: true });
      video.addEventListener("loadeddata", () => {
        const w = video.videoWidth, h = video.videoHeight, rw = width ?? (height ? (height * w) / h : W), rh = height ?? (rw * h) / w;
        Object.assign(layer._rect, { x: -rw / 2, y: -rh / 2, w: rw, h: rh });
        layer._texels = w;
        layer._texture = gl.createTexture();
        resolve();
      }, { once: true });
      video.src = src;
    }));
    return layer;
  };
  /** Bring a film layer's texture to its time; a promise while it seeks. */
  const showFilm = (layer) => {
    const { video } = layer._film, end = (video.duration || 0) - 0.002;
    // Just inside the frame: a time exactly on its edge shows the one before.
    const want = Math.max(0, Math.min(end, (layer.time ?? ms) / 1000 + 0.001));
    if (Math.abs(layer._film.shown - want) < 0.0005) return;
    const take = () => {
      gl.bindTexture(gl.TEXTURE_2D, layer._texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, video);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      layer._film.shown = want;
    };
    if (Math.abs(video.currentTime - want) < 0.0005 && !video.seeking) return void take();
    video.currentTime = want;
    return new Promise((resolve) => video.addEventListener("seeked", () => { take(); resolve(); }, { once: true }));
  };
  /**
   * A canvas that another part of the kit draws for every frame, like the
   * actors of createSet() (actor.js). It covers the page and is not moved by
   * the camera: it has the camera itself. `depth` says what is in front of it
   * and behind it, and how sharp it is.
   */
  const live = (source, given = {}) => {
    const from = source.source ?? source, { name = "actors", ...others } = given;
    const layer = makeLayer("live", name, { x: 0, y: 0, w: W, h: H }, gl.createTexture(), others, { fit: 1, ox: 0, oy: 0, group: null });
    layer._live = from;
    layer._texels = from.canvas.width;
    waiting.push(from.ready?.() ?? Promise.resolve());
    return layer;
  };
  const flat = new Float32Array([2 / W, 0, 0, 0, 0, -2 / H, 0, 0, 0, 0, 0, 0, -1, 1, 0, 1]);
  /** Words that stand in the picture: a part in front can cover them. */
  const text = (words, { font = "600 160px serif", color = "#1b1b1b", spacing = "0px", align = "center", line: leading = 1.05, name, ...rest } = {}) => {
    const c = document.createElement("canvas"), g = c.getContext("2d"), size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 100), q = 2, family = font.replace(/^.*?(\d+(?:\.\d+)?)px(\/\S+)?\s*/, "");
    const draw = (now) => {
      const px = now.size * q, lines = now.words.split("\n"), sized = font.replace(/(\d+(?:\.\d+)?)px/, `${px}px`), space = spacing.replace(/[\d.-]+/, (n) => String((n * q * now.size) / size));
      g.font = sized; g.letterSpacing = space;
      const w = Math.max(...lines.map((l) => g.measureText(l).width));
      c.width = Math.ceil(w + px * 0.6); c.height = Math.ceil(px * (leading * lines.length + 0.5));
      g.font = sized; g.letterSpacing = space; g.fillStyle = now.color; g.textBaseline = "alphabetic"; g.textAlign = align;
      const x = align === "center" ? c.width / 2 : align === "right" ? c.width - px * 0.3 : px * 0.3;
      lines.forEach((l, i) => g.fillText(l, x, px * (1.0 + leading * i)));
      const m = g.measureText("x");
      now.rise = (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 / px;
    };
    const own = { words: String(words), color, size }, now = { ...own };
    g.font = font; draw(now);
    const layer = sprite(c, { name: name ?? `text ${own.words.split("\n")[0]}`, width: c.width / q, ...rest });
    let wide = 0;
    /** Draw it again; other words keep the side they are aligned to. */
    const show = () => {
      const old = layer._texture;
      draw(now);
      layer._texture = upload(c); layer._texels = c.width;
      gl.deleteTexture(old);
      const w = c.width / q, h = c.height / q;
      if (now.words === own.words && now.size === own.size) wide = w;
      Object.assign(layer._rect, { x: align === "center" ? -w / 2 : align === "right" ? wide / 2 - w : -wide / 2, y: -h / 2, w, h });
    };
    const loaded = (what) => document.fonts.load(font, what).then(show);
    waiting.push(loaded(own.words));
    layer._words = {
      now, family, align, leading, spacing: (Number.parseFloat(spacing) || 0) / size, css: /^(.*?)\d+(?:\.\d+)?px/.exec(font)?.[1] ?? "",
      /** Other words, colour or size (null: the scene's own); a promise while letters load. */
      set(words, color, size) {
        const next = { words: words ?? own.words, color: color ?? own.color, size: size ?? own.size };
        if (Object.keys(next).every((k) => next[k] === now[k])) return;
        const letters = next.words !== now.words && !document.fonts.check(font, next.words);
        Object.assign(now, next);
        show();
        return letters ? loaded(now.words) : undefined;
      },
    };
    return layer;
  };

  /* ----- frame ----- */
  const target = (w, h, samples, format = half ? gl.RGBA16F : gl.RGBA8) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const out = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, out);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    let draw = out;
    if (samples) {
      draw = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, draw);
      const n = Math.min(samples, ...gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES).slice(0, 1));
      for (const [f, point] of [[format, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) {
        const b = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, b);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, f, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, point, gl.RENDERBUFFER, b);
      }
    }
    return { texture: t, out, draw, w, h };
  };
  const cw = canvas.width, ch = canvas.height;
  const main = target(cw, ch, 4);
  const chain = [1, 2, 3, 4, 5, 6].map((i) => target(Math.max(2, cw >> i), Math.max(2, ch >> i), 0));
  const down = program(FULL, DOWN), up = program(FULL, UP), finish = program(FULL, FINISH);
  const empty = gl.createVertexArray(), geometry = gl.createVertexArray();
  const full = (p, to, uniforms) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.out ?? null);
    gl.viewport(0, 0, to?.w ?? cw, to?.h ?? ch);
    gl.useProgram(p.p);
    for (const [k, v] of Object.entries(uniforms)) p.set(k, v);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const sky = Array.isArray(config.background) ? drawn(4, 512, (g) => {
    const r = g.createLinearGradient(0, 0, 0, 512);
    config.background.forEach((c, i, l) => r.addColorStop(i / (l.length - 1), c));
    g.fillStyle = r; g.fillRect(0, 0, 4, 512);
  }) : null;
  const COPY = program(FULL, `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform sampler2D a; void main(){ o=texture(a,vec2(v.x,1.-v.y)); }`);

  // Always a table: without a file, one that changes nothing.
  const table = { texture: gl.createTexture(), size: 2 };
  const setTable = (size, values) => {
    table.size = size;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, table.texture);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA16F, size, size, size, 0, gl.RGBA, gl.FLOAT, values);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
    gl.activeTexture(gl.TEXTURE0);
  };
  setTable(2, new Float32Array([0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [i & 1, (i >> 1) & 1, i >> 2, 1])));

  /** The layers of this frame, the lowest first. */
  const stacked = () => {
    // A film without its first picture yet (live preview) is not drawn.
    const list = layers.filter((l) => shown(l) && !(l._film && l._film.shown < 0)).sort((a, b) => (a.order ?? depthOf(a)) - (b.order ?? depthOf(b)) || a._index - b._index);
    for (const layer of [...list]) {
      const by = layer._edit?.above ?? layer._edit?.below, other = by && list.find((l) => l !== layer && l._handle?.dataset.layer === by);
      if (!other) continue;
      list.splice(list.indexOf(layer), 1);
      list.splice(list.indexOf(other) + (layer._edit.above ? 1 : 0), 0, layer);
    }
    return list;
  };
  const drawOne = (layer, view) => {
    const g = layer._space.group, own = layer.opacity;
    if (g) layer.opacity = own * g.opacity;
    if (layer._edit?.unseen) layer.opacity = 0;
    if (layer._draw) layer._draw(view); else drawLayer(layer, view);
    layer.opacity = own;
  };
  const render = () => {
    const order = stacked();
    for (const layer of order) {
      if (!layer._live) continue;
      inTime(layer, () => layer._live.draw(ms));
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, layer._texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, layer._live.canvas);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
    goTo(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, main.draw);
    gl.viewport(0, 0, cw, ch);
    gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    const base = clear || sky ? [0, 0, 0] : rgb(config.background);
    gl.clearColor(...base, clear ? 0 : 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (sky) { gl.bindVertexArray(empty); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); bind(0, sky); gl.useProgram(COPY.p); COPY.set("a", 0); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.BLEND); gl.enable(gl.DEPTH_TEST); }
    gl.bindVertexArray(geometry);
    const view = viewMatrix();
    for (const layer of order) inTime(layer, () => { drawOne(layer, view); hands.follow(layer); });
    goTo(null);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, main.draw);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, main.out);
    gl.blitFramebuffer(0, 0, cw, ch, 0, 0, cw, ch, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindVertexArray(empty);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    if (look.bloom > 0 || look.rays > 0 || look.halation > 0) {
      let from = main;
      chain.forEach((to, i) => { bind(0, from.texture); full(down, to, { a: 0, px: [1 / from.w, 1 / from.h], cut: i ? -1 : look.bloomAbove }); from = to; });
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = chain.length - 1; i > 0; i--) { bind(0, chain[i].texture); full(up, chain[i - 1], { a: 0, px: [1 / chain[i].w, 1 / chain[i].h], gain: 0.85 }); }
      gl.disable(gl.BLEND);
    }
    bind(0, main.texture); bind(1, chain[0].texture);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_3D, table.texture);
    full(finish, null, {
      a: 0, bloom: 1, lut: 2, lutAmount: look.lut, lutSize: table.size, lens: look.lens, halation: look.halation, size: [cw, ch], bloomAmount: look.bloom * 0.4, grain: look.grain, vignette: look.vignette, paper: look.paper, fringe: look.fringe,
      seed: Math.floor((ms * 24) / 1000 + 1e-6) % 997, exposure: look.exposure, contrast: look.contrast, saturation: look.saturation, warmth: look.warmth,
      shadows: rgb(look.shadows), highlights: rgb(look.highlights), vignetteColor: rgb(look.vignetteColor),
      raysAmount: look.rays, raysColor: rgb(look.raysColor), raysFrom: [look.raysFrom[0] / W, 1 - look.raysFrom[1] / H],
      flash: [...rgb(look.flashColor), clamp01(look.flash)], clear: clear ? 1 : 0,
    });
    hands.leave(order);
  };

  /* ----- play ----- */
  const waiting = [];
  if (config.lut)
    waiting.push(fetch(config.lut).then((r) => {
      if (!r.ok) throw new Error(`The colour table ${config.lut} did not load (${r.status}).`);
      return r.text();
    }).then((text) => { const { size, values } = readCube(text, config.lut); setTable(size, values); }));
  let started, failed;
  hold(new Promise((resolve, reject) => { started = resolve; failed = reject; }));
  // Without play() the page would never be ready: say so instead of waiting.
  let playing = false;
  const watch = async () => {
    // A slow line is no mistake: count from the last thing that came in.
    for (let had = -1; had !== waiting.length && !playing; ) {
      had = waiting.length;
      await Promise.allSettled(waiting);
      await new Promise((resolve) => setTimeout(resolve, 30000));
    }
    if (!playing) failed(new Error("stage.play() was not called. Call it once, last, with the function that sets each frame."));
  };
  void watch();
  // The browser drops the oldest of too many WebGL pages; Studio parks pages
  // before that. If it happens anyway, the picture is gone: report it.
  canvas.addEventListener("webglcontextlost", () => {
    if (!window.demohunterScene.parked) reportError(new Error("The browser dropped this page's WebGL context, so its picture is missing."));
  });
  // A mistake in the page must stop an export with its message, not hang it.
  addEventListener("error", (event) => failed(event.error ?? new Error(event.message)));
  addEventListener("unhandledrejection", (event) => failed(event.reason));
  const rest = [], fields = new Map();
  const remember = (o) => { const keys = Object.keys(o).filter((k) => k !== "name"); fields.set(o, keys); rest.push([o, Object.fromEntries(keys.map((k) => [k, copy(o[k])]))]); };
  const relax = () => { for (const layer of layers) for (const fn of Array.isArray(layer.deform) ? layer.deform : [layer.deform]) fn?.reset?.(); };
  const restore = (again) => {
    // Also the pins that only the last frame used.
    relax();
    for (const [o, values] of rest) for (const [k, v] of Object.entries(values)) o[k] = copy(v);
    for (const layer of layers) layer._live?.restore?.(again);
    relax();
  };
  let frame = null, catching = null;
  /** The layers' own values: what the scene sets on them. */
  const own = (o) => Object.fromEntries(fields.get(o).map((k) => [k, copy(o[k])]));
  const put = (o, values) => { for (const [k, v] of Object.entries(values)) o[k] = copy(v); };
  /** Run the scene's function. `clock`: which moment a layer shows, for parts
   * that move in steps (twos() in move.js). */
  const run = (time, again, clock) => {
    ms = time;
    restore(again);
    window.demohunterScene.clock = clock && { made: time, step: clock };
    try { frame(time); } finally { delete window.demohunterScene.clock; }
  };
  /** Everything as it is at `time`, with the edits made in Studio. A layer
   * with another time takes its own values from that moment of the scene.
   * What carries it, the camera and the light stay at this one. */
  let moment = 0, away = null, here = null;
  const setFrame = (time) => {
    moment = time; away = here = null;
    const moments = new Map(), taken = [];
    for (const layer of layers) {
      const e = layer._edit, at = Math.max(0, time - (e?.delay ?? 0));
      layer._late = null;
      if (at === time) continue;
      const step = (fps) => (e.clock ? e.clock((Math.floor((time * fps) / 1000 + 1e-6) * 1000) / fps) : undefined);
      const key = `${at}|${step(12)}`;
      if (!moments.has(key)) moments.set(key, { at, step: e.clock && step, of: [] });
      moments.get(key).of.push(layer);
      layer._late = moments.get(key);
    }
    for (const late of moments.values()) {
      run(late.at, taken.length > 0, late.step);
      for (const layer of late.of) taken.push([layer, own(layer)]);
    }
    run(time, taken.length > 0);
    for (const [layer, values] of taken) put(layer, values);
    hands.apply();
  };
  /** Bending, particles, films and actors are drawn from what the scene's
   * code remembers: bring it to a layer's moment (null: back to this one),
   * with every layer's own values as they are. */
  const goTo = (late) => {
    if (late === away || !frame) return;
    const all = [camera, light, look, ...pictures];
    here ??= [...layers, ...all].map((o) => [o, own(o)]);
    run(late ? late.at : moment, true, late?.step);
    for (const [o, values] of here) put(o, values);
    away = late;
  };
  /** Draw or measure a layer at its moment. End with goTo(null). */
  const inTime = (layer, fn) => {
    // A pinned layer rides on its parent's bending, at the parent's moment.
    const need = layer.deform || layer._draw || layer._live ? layer._late : layer.pin && layer.parent ? layer.parent._late : null;
    goTo(need);
    // A film plays at its own layer's moment, whatever carries it.
    if (away === layer._late || (away && !layer._film)) return fn();
    const now = ms;
    ms = layer._late?.at ?? moment;
    try { return fn(); } finally { ms = now; }
  };
  const seeks = () => {
    const all = layers.filter((l) => l._film).map((l) => inTime(l, () => (shown(l) ? showFilm(l) : null))).filter(Boolean);
    goTo(null);
    return all;
  };
  const draw = (time) => {
    if (!frame) return;
    setFrame(time);
    const letters = hands.letters();
    if (exact) {
      const waits = [...seeks(), ...letters];
      if (!waits.length) return void render();
      // A later frame may have been asked for while the video was seeking.
      return Promise.all(waits).then(() => { if (ms === time) render(); });
    }
    // Live preview: draw now with the last video picture, and let the videos
    // catch up, one seek at a time, always to the newest time.
    if (!catching) {
      const waits = seeks();
      if (waits.length)
        catching = (async () => {
          try {
            for (let now = waits; now.length; now = seeks()) { await Promise.all(now); render(); }
          } finally { catching = null; }
        })();
    }
    render();
    for (const wait of letters) void wait.then(() => { if (ms === time) render(); });
    return catching ?? undefined;
  };
  onSeek(draw);

  /* ----- edits by hand, in Studio ----- */
  // Each layer has an invisible element over it. Studio selects, outlines and
  // edits that element; the edits come back here before every frame.
  const hands = (() => {
    const box = document.createElement("stage-layers"), base = "all:initial;position:absolute;pointer-events:none;";
    box.style.cssText = `${base}left:0;top:0;width:${W}px;height:${H}px;overflow:hidden`;
    const names = new Map();
    let edits = {}, waits = [], small = null;
    const give = (layer) => {
      const taken = (name) => [...document.querySelectorAll("stage-layer")].some((e) => e.dataset.layer === name);
      let name = layer.name;
      for (let n = 2; taken(name); n++) name = `${layer.name} ${n}`;
      const el = document.createElement("stage-layer");
      el.style.cssText = `${base}display:none`;
      el.dataset.layer = name;
      el.dataset.kind = layer._words ? "text" : layer._live ? "actors" : layer._film ? "film" : layer._kind;
      if (layer.deform) el.dataset.bends = "";
      layer._handle = el; names.set(name, layer);
      box.append(el);
    };
    const write = (el, values) => { for (const [k, v] of Object.entries(values)) if (el.style[k] !== v) el.style[k] = v; };
    const place1 = (layer) => {
      const el = layer._handle;
      let at = layer._draw ? (layer._box ? { left: layer._box[0], top: layer._box[1], right: layer._box[2], bottom: layer._box[3], scale: 1, opacity: layer.opacity } : { left: 0, top: 0, right: W, bottom: H, scale: 1, opacity: layer.opacity }) : spot(layer, layer._words ? undefined : inked(layer));
      if (layer._live) at = { left: layer.x, top: layer.y, right: layer.x + W, bottom: layer.y + H, scale: 1, opacity: layer.opacity };
      if (layer.deform) el.dataset.bends = "";
      write(el, { display: "block", left: `${at.left.toFixed(2)}px`, top: `${at.top.toFixed(2)}px`, width: `${(at.right - at.left).toFixed(2)}px`, height: `${(at.bottom - at.top).toFixed(2)}px`, opacity: String(Math.round(at.opacity * 1000) / 1000) });
      const t = layer._words;
      if (!t) return;
      // The words stand under the drawn ones, so they can be rewritten in place.
      const px = t.now.size * at.scale;
      if (el.textContent !== t.now.words) el.textContent = t.now.words;
      el.dataset.size = String(t.now.size); el.dataset.color = t.now.color;
      write(el, { font: `${t.css}${px.toFixed(2)}px ${t.family}`, whiteSpace: "pre", textAlign: t.align, color: t.now.color, boxSizing: "border-box" });
      write(el, { lineHeight: `${(px * t.leading).toFixed(2)}px`, letterSpacing: `${(px * t.spacing).toFixed(2)}px`, padding: `${Math.max(0, px * (1 - t.leading / 2 - t.now.rise)).toFixed(2)}px ${(px * 0.3).toFixed(2)}px 0` });
      el.style.setProperty("-webkit-text-fill-color", "transparent");
    };
    /** Draw one layer alone at one pixel: how opaque is it there? */
    const seenAt = (layer, x, y) => {
      small ??= target(1, 1, 0, gl.RGBA8);
      gl.bindFramebuffer(gl.FRAMEBUFFER, small.out);
      gl.viewport(-Math.floor((x / W) * cw), -(ch - 1 - Math.floor((y / H) * ch)), cw, ch);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
      gl.bindVertexArray(geometry);
      const kept = [layer.opacity, layer.blend, layer.shadow];
      layer.opacity = 1; layer.blend = "normal"; layer.shadow = null;
      if (layer._draw) layer._draw(viewMatrix()); else drawLayer(layer, viewMatrix());
      [layer.opacity, layer.blend, layer.shadow] = kept;
      const out = new Uint8Array(4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, small.out);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out);
      gl.enable(gl.DEPTH_TEST);
      return out[3] / 255;
    };
    const api = {
      /** { name: { x, y, scaleX, scaleY, rotate, opacity, hidden, text, color, size, bend, delay, clock, amount, above, below, unseen } }: used from the next frame. */
      edit(next) { edits = next ?? {}; for (const [name, layer] of names) layer._edit = edits[name] ?? null; },
      /** Names of the layers at a page point, the top one first. */
      pick(x, y, all = false) {
        if (!frame || gl.isContextLost()) return [];
        const list = stacked().reverse().filter((l) => l._kind !== "particles" && l.opacity > 0.04 && !l._edit?.unseen);
        const solid = (l) => l.blend === "normal" || l.blend === "multiply", found = [];
        // Light and mist lie over everything; what is behind them is meant.
        for (const l of [...list.filter(solid), ...list.filter((l) => !solid(l))]) {
          const b = l._handle.style;
          if (x < Number.parseFloat(b.left) - 2 || y < Number.parseFloat(b.top) - 2 || x > Number.parseFloat(b.left) + Number.parseFloat(b.width) + 2 || y > Number.parseFloat(b.top) + Number.parseFloat(b.height) + 2) continue;
          // Letters are thin: their box counts.
          if (l._words || inTime(l, () => seenAt(l, x, y)) > 0.3) { found.push(l._handle.dataset.layer); if (!all) break; }
        }
        goTo(null);
        return found;
      },
      /** How far to move a layer (its x, y) so that it moves dx, dy on the page. */
      unit(name) {
        const layer = names.get(name);
        if (!layer || layer._live) return [1, 0, 0, 1];
        const per = inTime(layer, () => {
          const c = [layer._rect.x + layer._rect.w / 2, layer._rect.y + layer._rect.h / 2], at = () => project(place(layer, c[0], c[1])), o = at();
          layer.x += 1; const a = at(); layer.x -= 1;
          layer.y += 1; const b = at(); layer.y -= 1;
          const m = [a[0] - o[0], b[0] - o[0], a[1] - o[1], b[1] - o[1]], d = m[0] * m[3] - m[1] * m[2];
          return Math.abs(d) < 1e-6 ? [1, 0, 0, 1] : [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d];
        });
        goTo(null);
        return per;
      },
      /** The motion that a person sees and edits: every layer's own values at
       * `times`, and the path of `name` on the page. `edits(ms)` as for
       * edit(). The frame on the page stays. */
      motion(name, times, editsAt) {
        if (!frame) return;
        const now = moment, kept = edits, me = names.get(name), path = [], all = {};
        const values = (l) => ({ x: l.x, y: l.y, z: l.z, scale: l.scale, scaleX: l.scaleX, scaleY: l.scaleY, skew: l.skew, rotation: l.rotation, rotX: l.rotX, rotY: l.rotY, opacity: l.opacity, drawn: l.line ? l.line.to - l.line.from : (l.reveal?.t ?? 0) });
        for (const [n] of names) all[n] = { shown: [], values: {} };
        try {
          for (const time of times) {
            api.edit(editsAt(time));
            setFrame(time);
            for (const [n, l] of names) {
              const into = all[n];
              into.shown.push(shown(l));
              for (const [k, v] of Object.entries(values(l))) (into.values[k] ??= []).push(v);
            }
            if (!me || me._draw || me._live) continue;
            const at = shown(me) && inTime(me, () => spot(me, inked(me)));
            path.push(at ? [at.x, at.y] : null);
            if (me.deform) {
              // Bent by the scene: how far its middle and one corner go.
              const r = me._rect, p = inTime(me, () => deformed(me, { x: r.x + r.w / 2, y: r.y + r.h / 2, z: 0 })), q = inTime(me, () => deformed(me, { x: r.x, y: r.y, z: 0 }));
              const bent = all[name].values;
              (bent.bendX ??= []).push(p.x + q.x); (bent.bendY ??= []).push(p.y + q.y);
            }
            goTo(null);
          }
        } finally {
          api.edit(kept);
          setFrame(now);
        }
        return { all, path };
      },
      /** The next layer above (1) or below (-1) that this one touches. */
      neighbour(name, way) {
        const list = stacked(), me = names.get(name), at = list.indexOf(me);
        if (at < 0) return;
        const rect = (l) => l._handle.getBoundingClientRect(), a = rect(me);
        for (let i = at + way; list[i]; i += way) {
          const b = rect(list[i]);
          if (b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top) return list[i]._handle.dataset.layer;
        }
      },
    };
    const before = window.demohunterScene.layers;
    window.demohunterScene.layers = !before ? api : {
      edit(next) { before.edit(next); api.edit(next); },
      pick: (x, y, all) => { const own = api.pick(x, y, all); return own.length && !all ? own : [...own, ...before.pick(x, y, all)]; },
      unit: (name) => (names.has(name) ? api : before).unit(name),
      neighbour: (name, way) => (names.has(name) ? api : before).neighbour(name, way),
      motion: (name, times, editsAt) => (names.has(name) ? api : before).motion(name, times, editsAt),
    };
    return {
      start() { canvas.after(box); layers.forEach(give); api.edit(edits); },
      /** After the scene set its frame, before it is drawn. */
      apply() {
        for (const layer of layers) {
          const e = layer._edit;
          const wait = layer._words?.set(e?.text, e?.color, e?.size);
          if (wait) waits.push(wait);
          if (!e) continue;
          for (const [prop, by, around] of e.amount ?? []) if (typeof layer[prop] === "number") layer[prop] = around + (layer[prop] - around) * by;
          layer.x += e.x ?? 0; layer.y += e.y ?? 0;
          layer.scaleX *= e.scaleX ?? 1; layer.scaleY *= e.scaleY ?? 1;
          layer.rotation += e.rotate ?? 0;
          layer.opacity *= e.opacity ?? 1;
          if (e.hidden) layer.visible = false;
          if (layer.line && e.color) layer.line.color = e.color;
        }
      },
      letters() { const now = waits; waits = []; return now; },
      follow: (layer) => place1(layer),
      leave(order) {
        const on = new Set(order);
        for (const layer of layers) if (!on.has(layer)) write(layer._handle, { display: "none" });
      },
    };
  })();

  const stage = {
    canvas, gl, width: W, height: H, distance: D, camera, light, look, layers,
    picture, sprite, film, live, text, particles, line,
    /** The camera as a matrix: stage px → clip space, column by column. */
    view: viewMatrix,
    /** Register the function that sets the frame at `ms`, and start. Call it once, last. */
    play(fn) {
      if (playing) throw new Error("stage.play() was called twice.");
      playing = true;
      for (const o of [camera, light, look, ...pictures, ...layers]) remember(o);
      Promise.all(waiting).then(() => { for (const layer of layers) layer._live?.remember?.(); hands.start(); frame = fn; return draw(ms); }).then(started, failed);
    },
    /** Page position of a stage point [x, y] at a depth: put HTML there. */
    project: ([x, y], depth = 0) => { const k = (D - depth) / D; return project([W / 2 + (x - W / 2) * k, H / 2 + (y - H / 2) * k, depth]).slice(0, 2); },
  };
  /** For `studio measure`: what is where in the frame drawn last. */
  const probe = () => {
    const all = layers.filter((l) => !l._draw && !l._live).map((l) => inTime(l, () => spot(l)));
    goTo(null);
    return all;
  };
  const inked = ({ _rect: r, _ink: k }) => (k ? { x: r.x + k[0] * r.w, y: r.y + k[1] * r.h, w: (k[2] - k[0]) * r.w, h: (k[3] - k[1]) * r.h } : r);
  const spot = (layer, r = layer._rect) => {
    const on = shown(layer) && frame;
    if (!on) return { name: layer.name, visible: false };
    const steps = [0, 0.25, 0.5, 0.75, 1], pts = steps.flatMap((v) => steps.map((u) => project(place(layer, r.x + u * r.w, r.y + v * r.h))));
    const mid = pts[12], a = project(place(layer, r.x + r.w * 0.45, r.y + r.h / 2)), b = project(place(layer, r.x + r.w * 0.55, r.y + r.h / 2));
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return {
      name: layer.name, visible: true, x: mid[0], y: mid[1], left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys),
      rotation: Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD, scale: Math.hypot(b[0] - a[0], b[1] - a[1]) / (r.w * 0.1), opacity: layer.opacity * (layer._space.group?.opacity ?? 1),
    };
  };
  // Studio counts the open 3D canvases, also those that are not on the page.
  (window.demohunterScene.canvases ??= []).push(canvas);
  const before = window.demohunterScene.objects;
  window.demohunterScene.objects = () => [...(before?.() ?? []), ...probe(), { name: "camera", visible: true, camera: { ...camera } }];
  return stage;
}
