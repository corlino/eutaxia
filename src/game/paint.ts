import {
  BufferAttribute, Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat, ShaderMaterial, TextureLoader, UnsignedByteType, Vector3,
  type BufferGeometry, type ShaderMaterialParameters, type Texture,
} from 'three';
import { readDeskLight } from './deskLight.ts';
import cornersUrl from '../light/corners.bin?url';
import pictureUrl from '../light/light.png?url';
import { BRIGHTEST } from '../world/lightmap.ts';
import { LOOKS, M } from '../world/materials.ts';
import { VIEW } from '../world/neighbourhood.ts';
import { BALCONY, BOOK, CASE, LANTERN, WALL_IN } from '../world/plan.ts';
import { TITLE_LENGTH } from '../engine/constants.ts';
import { CLOTH_COLOURS, CLOTHS } from '../engine/fingerprints.ts';
import { LETTERS, SPINE } from './spines.ts';

const colour = (hex: string) => new Color(hex);
export const PALETTE = CLOTHS.map((cloth) => colour(CLOTH_COLOURS[cloth]));
const looks = Object.values(M).sort((a, b) => a - b).map((material) => LOOKS[material]);

/** A soft cloudy pattern in red and a finer one in green. It repeats without a seam. */
function clouds(): Texture {
  const size = 256;
  const layer = (cells: number, seed: number) => {
    const spots = Float32Array.from({ length: cells * cells }, (_, i) => {
      const t = Math.imul(i + 1, 2654435761) ^ Math.imul(seed, 1597334677);
      return ((Math.imul(t ^ (t >>> 15), 2246822519) >>> 8) & 0xffff) / 0xffff;
    });
    return (x: number, y: number) => {
      const [u, v] = [(x / size) * cells, (y / size) * cells];
      const [i, j] = [Math.floor(u), Math.floor(v)];
      const ease = (t: number) => t * t * (3 - 2 * t);
      const [s, t] = [ease(u - i), ease(v - j)];
      const spot = (a: number, b: number) => spots[(b % cells) * cells + (a % cells)]!;
      return (spot(i, j) * (1 - s) + spot(i + 1, j) * s) * (1 - t) + (spot(i, j + 1) * (1 - s) + spot(i + 1, j + 1) * s) * t;
    };
  };
  const broad = [4, 8, 16, 32].map(layer);
  const fine = [32, 64, 128].map((cells) => layer(cells, cells));
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const at = (y * size + x) * 4;
    data[at] = 255 * broad.reduce((sum, spot, i) => sum + spot(x, y) * [0.45, 0.28, 0.17, 0.1][i]!, 0);
    data[at + 1] = 255 * fine.reduce((sum, spot, i) => sum + spot(x, y) * [0.4, 0.35, 0.25][i]!, 0);
    data[at + 3] = 255;
  }
  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** The light of one room, worked out ahead of time by src/light/bake.ts. */
let lit = false;
/** Whether the saved light is here yet. Drawings need it. */
export const isLit = () => lit;
let light: Promise<{ picture: Texture; corners: Uint8Array }> | undefined;
export const loadLight = () => (light ??= Promise.all([
  new TextureLoader().loadAsync(pictureUrl),
  fetch(cornersUrl).then((answer) => {
    if (!answer.ok) throw new Error('The light did not load.');
    return answer.arrayBuffer();
  }),
]).then(([picture, corners]) => {
  picture.colorSpace = NoColorSpace;
  picture.flipY = false;
  picture.generateMipmaps = false;
  picture.minFilter = picture.magFilter = LinearFilter;
  picture.needsUpdate = true;
  shared.picture.value = picture;
  const kept = new Uint8Array(corners, 4);
  readDeskLight(kept);
  lit = true;
  return { picture, corners: kept };
}));

/** Shared by every material, so a change shows everywhere at once. */
const shared = {
  picture: { value: null as Texture | null },
  clouds: { value: null as Texture | null },
  dark: { value: looks.map(({ dark }) => colour(dark)) },
  pale: { value: looks.map(({ light }) => colour(light)) },
  gloss: { value: looks.map(({ gloss }) => gloss) },
  cloth: { value: PALETTE },
  /** Colours of the two kinds of lamp, and of the shadows, which never go fully black. */
  amber: { value: new Vector3(1.0, 0.5, 0.17).multiplyScalar(3.5) },
  olive: { value: new Vector3(0.54, 0.68, 0.12).multiplyScalar(2.5) },
  shade: { value: new Vector3(0.2, 0.13, 0.065) },
};

const vertexShader = /* glsl */ `
attribute vec2 lightAt;
varying vec2 vLightAt;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vTurn;
#ifdef SCENERY
  attribute vec3 baked;
  attribute float material;
  varying vec3 vBaked;
  varying float vMaterial;
  varying vec2 vUv;
#endif
#ifdef BOOKS
  attribute vec2 spine;
  attribute float slot;
  attribute float row;
  attribute float titled;
  varying float vSlot;
  varying float vTitled;
  uniform sampler2D cloths;
  uniform vec3 cloth[3];
  varying vec2 vSpine;
  varying vec3 vColour;
#endif
#ifdef INK
  attribute vec3 baked;
  varying vec3 vBaked;
  attribute vec3 color;
  varying vec3 vColour;
  attribute float born;
  uniform float now;
  varying float vThere;
#endif
void main() {
  mat4 place = modelMatrix;
  #ifdef USE_INSTANCING
    place = modelMatrix * instanceMatrix;
  #endif
  vec4 world = place * vec4(position, 1.0);
  vLocal = position;
  vNormal = normal;
  vWorld = world.xyz;
  vTurn = place[0][0];
  vLightAt = lightAt;
  #ifdef INK
    vBaked = baked;
  #endif
  #ifdef SCENERY
    vBaked = baked;
    vMaterial = material;
    vUv = uv;
  #endif
  #ifdef BOOKS
    vSpine = spine;
    vSlot = slot;
    // Only the front of a book, and only in the player's own room, has its title.
    vTitled = titled * step(0.6, dot(normal.xz, normalize(position.xz)));
    vColour = cloth[int(texelFetch(cloths, ivec2(int(slot + 0.5), int(row + 0.5)), 0).r * 255.0 + 0.5)];
  #endif
  #ifdef INK
    vColour = color;
    vThere = born > 0.0 ? clamp((now - born) / FADE_IN, 0.0, 1.0) : 1.0;
  #endif
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const fragmentShader = /* glsl */ `
uniform sampler2D picture;
uniform sampler2D clouds;
uniform vec3 amber;
uniform vec3 olive;
uniform vec3 shade;
varying vec2 vLightAt;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vWorld;
varying float vTurn;

float random(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
/** Darkness of a thin line, given the distance to it, kept steady however small it gets on screen. */
float seam(float distance, float width, float dot_) {
  return (1.0 - smoothstep(width * 0.5, width * 0.5 + dot_, distance)) * min(1.0, width / dot_ + 0.15);
}
/** Lamps of the player's own surroundings, reflected softly. */
vec3 sheen(float gloss, vec3 light) {
  vec3 toEye = normalize(vec3(vTurn, 1.0, vTurn) * (cameraPosition - vWorld));
  float turn = atan(vLocal.z, vLocal.x);
  float side = floor(turn / 1.0471976 + 0.5) * 1.0471976;
  float c = cos(side), s = sin(side);
  float reach = c * vLocal.x + s * vLocal.z;
  vec3 sum = vec3(0.0);
  float sharp = 26.0;
  if (reach < INSIDE) {
    vec3 to = vec3(0.0, 2.9, 0.0) - vLocal;
    float d2 = dot(to, to);
    sum += olive * pow(max(0.0, dot(vNormal, normalize(normalize(to) + toEye))), sharp) * 4.0 / (1.0 + d2);
  } else {
    for (int i = 0; i < 2; i++) {
      float along = i == 0 ? LAMP.y : -LAMP.y;
      vec3 to = vec3(c * LAMP.x - s * along, LAMP.z, s * LAMP.x + c * along) - vLocal;
      float d2 = dot(to, to);
      sum += amber * pow(max(0.0, dot(vNormal, normalize(normalize(to) + toEye))), sharp) / (0.4 + d2);
    }
  }
  return sum * gloss * 0.35 * min(1.0, dot(light, vec3(0.6)));
}

#ifdef SCENERY
  uniform vec3 dark[13];
  uniform vec3 pale[13];
  uniform float gloss[13];
  uniform vec3 cloth[3];
  varying vec3 vBaked;
  varying float vMaterial;
  varying vec2 vUv;

  /** Stone laid in rows, each block a slightly different tone. */
  vec3 blocks(vec2 uv, vec2 size, float joint, float fade, vec3 low, vec3 high) {
    vec2 at = uv / size;
    at.x += mod(floor(at.y), 2.0) * 0.5;
    vec2 inside = fract(at);
    vec2 edge = min(inside, 1.0 - inside) * size;
    float cloud = texture2D(clouds, uv * 0.23).r;
    float grain = texture2D(clouds, uv * 0.9).g;
    float tone = 0.5 + (cloud - 0.5) * 1.5 + (random(floor(at)) - 0.5) * 0.5 + (grain - 0.5) * 0.35;
    return mix(low, high, clamp(tone, 0.0, 1.0)) * (1.0 - joint * seam(min(edge.x, edge.y), 0.009, fade));
  }
  vec3 wood(vec2 uv, vec3 low, vec3 high) {
    float grain = texture2D(clouds, vec2(uv.x * 0.12, uv.y * 2.6)).r * 0.65 + texture2D(clouds, vec2(uv.x * 0.35, uv.y * 7.0)).g * 0.35;
    return mix(low, high, clamp((grain - 0.5) * 2.2 + 0.45, 0.0, 1.0));
  }
  /** A bookcase as a pattern: seven shelves of spines. */
  vec3 shelves(vec2 uv, vec2 dots) {
    float shelf = (uv.y - CASE.y) / CASE.z;
    float up = fract(shelf) * CASE.z;
    float volume = (uv.x + CASE.x) / BOOK_WIDTH;
    float pick = random(vec2(floor(volume) + 0.5, floor(shelf) + 3.5));
    vec3 one = pick < 0.5 ? cloth[0] : pick < 0.8 ? cloth[1] : cloth[2];
    vec3 many = cloth[0] * 0.5 + cloth[1] * 0.3 + cloth[2] * 0.2;
    float across = abs(fract(volume) - 0.5) * 2.0;
    vec3 book = mix(one * (1.0 - 0.6 * smoothstep(0.8, 1.0, across)), many * 0.87, smoothstep(0.25, 0.8, dots.x / BOOK_WIDTH));
    float gap = smoothstep(0.0, max(dots.y, 0.004), up - 0.03) * (1.0 - smoothstep(0.27, 0.27 + max(dots.y, 0.004), up));
    return mix(dark[3], book * 0.85, gap);
  }
#endif
#ifdef BOOKS
  varying vec2 vSpine;
  varying float vSlot;
  varying float vTitled;
#endif
#if defined(BOOKS) || defined(ONE_BOOK)
  uniform sampler2D titles;
  uniform sampler2D letters;
  /** How much of a spine's title covers this point. 'along' runs down from the top and 'up' to the right, in metres. */
  float titleAt(int slot, float along, float up, vec4 change, float distance) {
    vec2 over = change.xy, rise = change.zw;
    vec2 last = texelFetch(titles, ivec2(slot, TITLE_LENGTH), 0).rg;
    if (last.r == 0.0 || distance > SPINE_FAR) return 0.0;
    float size = SPINE_SIZE * last.g;
    float from = along - (BOOK_HEIGHT - SPINE_LENGTH) * 0.5;
    float high = 0.5 + up / size * LETTER_SIZE;
    if (high < 0.0 || high > 1.0) return 0.0;
    vec2 dx = vec2(over.x / LETTER_COUNT, rise.x) * LETTER_SIZE / size, dy = vec2(over.y / LETTER_COUNT, rise.y) * LETTER_SIZE / size;
    float ink = 0.0;
    for (int i = 0; i < TITLE_LENGTH; i++) {
      vec2 one = texelFetch(titles, ivec2(slot, i), 0).rg;
      float letter = floor(one.r * 255.0 + 0.5);
      float across = ((from - one.g * SPINE_LENGTH) / size + LETTER_PAD) * LETTER_SIZE;
      if (letter < LETTER_COUNT && across > 0.0 && across < 1.0) ink = max(ink, textureGrad(letters, vec2((letter + across) / LETTER_COUNT, high), dx, dy).r);
    }
    return ink * last.r * (1.0 - smoothstep(SPINE_NEAR, SPINE_FAR, distance));
  }
#endif
#if defined(BOOKS) || defined(INK)
  varying vec3 vColour;
#endif
#ifdef INK
  varying vec3 vBaked;
  varying float vThere;
#endif
#ifdef ONE_BOOK
  uniform vec3 one;
  uniform vec2 oneLight;
  uniform float oneSlot;
#endif

void main() {
  float distance = length(cameraPosition - vWorld);
  // Far rooms sink into the black, with no mist in between.
  float seen = pow(clamp(1.0 - distance / FAR, 0.0, 1.0), 1.35);
  vec3 saved;
  #if defined(SCENERY) || defined(INK)
    saved = vLightAt.x < 0.0 ? vBaked : texture2D(picture, vLightAt).rgb;
  #elif defined(ONE_BOOK)
    saved = texture2D(picture, oneLight).rgb;
  #else
    saved = texture2D(picture, vLightAt).rgb;
  #endif
  // Hides the steps between saved values in deep shadow.
  saved = max(vec3(0.0), saved + (random(gl_FragCoord.xy) - 0.5) / 255.0);
  saved *= saved;
  vec3 light = (saved.r * amber + saved.g * olive) * BRIGHTEST + saved.b * shade;
  vec3 colour;
  float shine = 0.0;
  #ifdef SCENERY
    int m = int(vMaterial + 0.5);
    vec2 wide = fwidth(vUv);
    float fade = max(wide.x, wide.y) + 0.0015;
    vec3 low = dark[m], high = pale[m];
    float cloud = texture2D(clouds, vUv * 0.31).r;
    shine = gloss[m];
    if (m == 0) colour = blocks(vUv, vec2(1.5, 0.55), 0.5, fade, low, high);
    else if (m == 2) {
      colour = blocks(vUv + vec2(0.75), vec2(1.5, 1.5), 0.45, fade, low, high);
      shine *= 0.5 + cloud;
    }
    else if (m == 3 || m == 7) colour = wood(vUv, low, high);
    else if (m == 6) {
      float rib = 0.5 + 0.5 * cos(vUv.x * 22.44);
      float course = fract(vUv.y / 0.28);
      colour = mix(low, high, clamp(cloud * 1.3 - 0.2, 0.0, 1.0)) * mix(0.45 + 0.75 * rib, 0.82, smoothstep(0.1, 0.3, wide.x)) * (0.75 + 0.25 * smoothstep(0.0, 0.25, course));
    }
    else if (m == 9) colour = shelves(vUv, wide);
    else if (m == 10) {
      // An idle screen: dark, with a few olive lines.
      vec2 at = vUv;
      float on = step(0.08, at.x) * step(at.x, 0.92) * (step(abs(at.y - 0.88), 0.012) + step(abs(at.y - 0.12), 0.012));
      on += step(0.55, at.x) * step(at.x, 0.72) * (step(abs(at.y - 0.64), 0.014) + step(abs(at.y - 0.4), 0.014));
      on += step(0.78, at.x) * step(at.x, 0.9) * (step(abs(at.y - 0.64), 0.06) + step(abs(at.y - 0.4), 0.06));
      colour = mix(low, high, on);
      light = vec3(1.3);
    }
    else if (m >= 11) {
      // Glass, hottest in the middle.
      vec3 glow = m == 11 ? amber * vec3(1.0, 1.25, 2.4) : vec3(1.5, 1.75, 0.55) * 1.5;
      gl_FragColor = vec4(glow * pow(clamp(1.0 - distance / FAR, 0.0, 1.0), 0.8), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }
    else colour = mix(low, high, clamp(0.55 + (cloud - 0.5) * 1.8, 0.0, 1.0));
  #endif
  #ifdef BOOKS
    colour = vColour * (0.92 + 0.16 * texture2D(clouds, vLocal.xy * 1.3 + vLocal.z).g) * (1.0 - 0.4 * pow(abs(vSpine.x), 6.0));
    light *= vSpine.y;
    // Worked out for every point, since a graphics card can only compare neighbours outside an if.
    float rightward = -vSpine.x * BOOK_WIDTH * 0.5;
    vec4 change = vec4(-dFdx(vLocal.y), -dFdy(vLocal.y), dFdx(rightward), dFdy(rightward));
    if (vTitled > 0.5) {
      float shelf = fract((vLocal.y - CASE.y - CASE_BOARD) / CASE.z) * CASE.z;
      colour *= 1.0 - SPINE_INK * titleAt(int(vSlot + 0.5), BOOK_HEIGHT - shelf, rightward, change, distance);
    }
  #endif
  #ifdef ONE_BOOK
    colour = one * (1.0 - 0.35 * pow(abs(vLocal.x) / (BOOK_WIDTH * 0.5), 6.0) * step(0.5, vNormal.z));
    light *= vNormal.z > 0.5 ? 1.0 : 0.6;
    vec4 change = vec4(-dFdx(vLocal.y), -dFdy(vLocal.y), dFdx(vLocal.x), dFdy(vLocal.x));
    if (vNormal.z > 0.5) colour *= 1.0 - SPINE_INK * titleAt(int(oneSlot + 0.5), BOOK_HEIGHT * 0.5 - vLocal.y, vLocal.x, change, distance);
  #endif
  #ifdef INK
    colour = vColour;
  #endif
  vec3 result = colour * light;
  if (shine > 0.0 && distance < 30.0) result += sheen(shine, light);
  // The film curve washes colour out, so a little is put back first.
  result = max(vec3(0.0), mix(vec3(dot(result, vec3(0.2126, 0.7152, 0.0722))), result, 1.1));
  gl_FragColor = vec4(result * seen, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #ifdef INK
    gl_FragColor.a = vThere;
  #endif
}`;

const number = (value: number) => value.toFixed(5);
const DEFINES = {
  FAR: number(VIEW),
  /** Seconds that drawings take to appear. */
  FADE_IN: number(0.6),
  BRIGHTEST: number(BRIGHTEST),
  INSIDE: number(WALL_IN + 0.2),
  LAMP: `vec3(${number(LANTERN.out)}, ${number(LANTERN.along)}, ${number((LANTERN.low + LANTERN.high) / 2)})`,
  CASE: `vec3(${number(CASE.half)}, ${number(CASE.bottom)}, ${number(CASE.pitch)})`,
  CASE_BOARD: number(CASE.board),
  BOOK_HEIGHT: number(BOOK.height),
  TITLE_LENGTH,
  SPINE_NEAR: number(SPINE.near),
  SPINE_FAR: number(SPINE.far),
  SPINE_SIZE: number(SPINE.size),
  SPINE_LENGTH: number(SPINE.length),
  /** How strongly titles show on the spines. */
  SPINE_INK: number(0.45),
  LETTER_COUNT: number(LETTERS.count),
  LETTER_SIZE: number(LETTERS.size / LETTERS.square),
  LETTER_PAD: number(LETTERS.pad),
  BOOK_WIDTH: number((CASE.half * 2) / 32),
};

/** A material lit by the saved light. `kind` picks what it covers. */
export function paint(kind: 'SCENERY' | 'BOOKS' | 'INK' | 'ONE_BOOK', uniforms: ShaderMaterialParameters['uniforms'] = {}, more: ShaderMaterialParameters = {}) {
  shared.clouds.value ??= clouds();
  // Everything painted here needs the saved light, or it is black. Library.tsx reports it if loading fails.
  loadLight().catch(() => {});
  return new ShaderMaterial({ vertexShader, fragmentShader, defines: { ...DEFINES, [kind]: '' }, uniforms: { ...shared, ...uniforms }, ...more });
}

/** Soft light around each lamp, drawn as flat discs that always face the player. */
export function halo() {
  return new ShaderMaterial({
    uniforms: { amber: shared.amber },
    defines: { FAR: DEFINES.FAR },
    transparent: true,
    depthWrite: false,
    blending: 2, // additive
    vertexShader: /* glsl */ `
      attribute vec2 corner;
      attribute float size;
      varying vec2 vCorner;
      varying float vSeen;
      varying float vOlive;
      void main() {
        vec4 middle = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
        float distance = length(middle.xyz);
        vCorner = corner;
        vOlive = step(1.0, size);
        vSeen = pow(clamp(1.0 - distance / FAR, 0.0, 1.0), 0.8) * smoothstep(0.3, 1.5, distance);
        middle.xy += corner * size;
        // Brought forward a little, so the lamp itself does not cut the glow in half.
        middle.xyz *= 1.0 - min(0.6, mix(0.25, 1.1, vOlive) / max(distance, 0.5));
        gl_Position = projectionMatrix * middle;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 amber;
      varying vec2 vCorner;
      varying float vSeen;
      varying float vOlive;
      void main() {
        float edge = max(0.0, 1.0 - length(vCorner));
        vec3 tint = mix(amber * 0.045, vec3(0.5, 0.55, 0.2) * 0.14, vOlive);
        gl_FragColor = vec4(tint * edge * edge * edge * vSeen * 3.0, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/** Dust in the air around the player. `size` is the block it fills, in metres. */
export function dustMaterial(size: [number, number, number]) {
  return new ShaderMaterial({
    uniforms: { time: { value: 0 }, tall: { value: 1 }, there: { value: 0 } },
    defines: { SIZE: `vec3(${size.map(number).join(', ')})`, INSIDE: DEFINES.INSIDE, BALCONY: number(BALCONY) },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      attribute float seed;
      uniform float time;
      uniform float tall;
      uniform float there;
      varying float vThere;
      varying vec3 vTint;
      void main() {
        float turn = seed * 6.2831853;
        // Each speck wanders in its own slow loop while all of them sink and drift together.
        vec3 drift = vec3(0.035, -0.02, 0.022) * time
          + vec3(sin(time * (0.11 + seed * 0.13) + turn), 0.6 * sin(time * (0.09 + fract(seed * 7.0) * 0.12) + turn * 3.0), cos(time * (0.1 + fract(seed * 13.0) * 0.12) + turn * 2.0)) * 0.35;
        vec3 away = mod(position + drift - cameraPosition, SIZE) - SIZE * 0.5;
        vec3 at = cameraPosition + away;
        float distance = length(away);
        vec4 view = viewMatrix * vec4(at, 1.0);
        gl_Position = projectionMatrix * view;
        float wide = mix(0.008, 0.022, pow(fract(seed * 31.0), 3.0)) * projectionMatrix[1][1] * tall * 0.5 / max(0.1, -view.z);
        gl_PointSize = max(wide, 2.0);
        float side = floor(atan(at.z, at.x) / 1.0471976 + 0.5) * 1.0471976;
        float reach = dot(at.xz, vec2(cos(side), sin(side)));
        float inside = 1.0 - step(INSIDE, reach);
        // Outside it is only seen where lamps light it.
        float lit = mix(exp(-max(0.0, reach - BALCONY) * 0.3), 1.0, inside);
        vThere = there * lit * min(1.0, wide / 2.0) * smoothstep(0.35, 1.0, distance) * (1.0 - smoothstep(4.0, 6.6, distance))
          * (0.6 + 0.4 * sin(time * (0.4 + fract(seed * 5.0)) + turn * 5.0)) * 0.95;
        vTint = mix(vec3(1.0, 0.62, 0.3), vec3(0.8, 0.85, 0.42), inside);
      }`,
    fragmentShader: /* glsl */ `
      varying float vThere;
      varying vec3 vTint;
      void main() {
        float edge = 1.0 - smoothstep(0.15, 0.5, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vTint, edge * vThere);
        #include <colorspace_fragment>
      }`,
  });
}

/** In seconds, for drawings that are fading in. */
export const inkClock = { value: 0 };
export const inkMaterial = paint('INK', { now: inkClock }, { transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

export const setLights = (geometry: BufferGeometry, lights: ArrayLike<number>) => geometry.setAttribute('lightAt', new BufferAttribute(new Float32Array(lights), 2));
