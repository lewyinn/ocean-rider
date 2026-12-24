import { GERSTNER, NW } from '../waves/WaveField';
import { K_MAX, K_MIN, NK, NS } from '../waves/WaveProfile';
import { SKY_GLSL } from '../world/skyGlsl';

const toFloat = (value: number) => (Number.isInteger(value) ? `${value}.0` : `${value}`);

const WAVE_GLSL = `
#define NS ${NS}
#define NK ${NK}
#define NW ${NW}
#define NG ${GERSTNER.length}
uniform float uTime;
uniform float uChop;
uniform vec2 uFocus;
uniform vec4 uWaveA[NW];
uniform vec4 uWaveB[NW];
uniform vec4 uGerstA[NG];
uniform vec3 uGerstB[NG];
uniform highp sampler2D uProfile;

float bend(float x) {
  return 3.2 * sin(x * 0.013) + 1.4 * sin(x * 0.031 + 2.0);
}

float shoreAtt(float z) {
  return clamp(-z / 70.0, 0.0, 1.0);
}

float swash(float x, float z) {
  float envelope = 0.26 * exp(-(z * z) / 900.0);
  return envelope * (sin(uTime * 0.55 + x * 0.011) + 0.45 * sin(uTime * 0.93 + x * 0.027 + 1.3));
}

float phaseAt(int i, float x) {
  vec4 wave = uWaveA[i];
  float dx = x - wave.z;
  float d = sqrt(dx * dx + 9.0) - 3.0;
  float phase = (wave.w - d - max(0.0, d - 210.0) * 0.4) / wave.y;
  return clamp(phase, ${toFloat(K_MIN)}, ${toFloat(K_MAX)});
}

float heightAt(int i, float x) {
  float dx = (x - uWaveA[i].z) / 190.0;
  return uWaveA[i].y * uWaveB[i].y * (0.55 + 0.45 * exp(-dx * dx));
}

float kToRow(float k) {
  float u = 0.8 + 0.2 * min((k - 10.0) / 40.0, 1.0);
  if (k < 0.0) {
    u = 0.3 * (1.0 + k / 8.0);
  } else if (k < 10.0) {
    u = 0.3 + 0.05 * k;
  }
  return u * float(NK - 1);
}

vec4 profileAt(float s, float k) {
  float row = kToRow(k);
  int r0 = min(int(row), NK - 2);
  int s0 = min(int(s), NS - 2);
  float fr = row - float(r0);
  float fs = s - float(s0);
  vec4 a = mix(texelFetch(uProfile, ivec2(s0, r0), 0), texelFetch(uProfile, ivec2(s0 + 1, r0), 0), fs);
  vec4 b = mix(texelFetch(uProfile, ivec2(s0, r0 + 1), 0), texelFetch(uProfile, ivec2(s0 + 1, r0 + 1), 0), fs);
  return mix(a, b, fr);
}

vec3 ambient(vec2 p, float scale) {
  vec3 offset = vec3(0.0);
  float near = 1.0 - smoothstep(60.0, 150.0, distance(p, uFocus));
  for (int i = 0; i < NG; i++) {
    vec4 g = uGerstA[i];
    float a = uGerstB[i].x * scale * (i > 3 ? near : 1.0);
    float th = g.z * dot(g.xy, p) - g.w * uTime + uGerstB[i].y;
    float c = cos(th) * a * uGerstB[i].z;
    offset += vec3(g.x * c, sin(th) * a, g.y * c);
  }
  return offset;
}

float turbulence(vec2 p) {
  float large = sin(1.9 * p.x + 1.3 * uTime) * sin(1.6 * p.y - 2.1 * uTime);
  float small = sin(3.7 * p.x - 2.3 * uTime + 1.7 * p.y);
  return large * 0.6 + small * 0.4;
}

vec3 surfacePoint(float x, vec2 row, out vec4 info) {
  vec3 p = vec3(x, 0.0, row.y + bend(x));
  float influence = 0.0;
  float foamLift = 0.0;
  info = vec4(0.0, 0.0, ${toFloat(K_MIN)}, 0.0);
  if (row.x > -0.5) {
    int i = int(row.x + 0.5);
    float k = phaseAt(i, x);
    float h = heightAt(i, x);
    vec4 q = profileAt(row.y, k);
    p = vec3(x, q.y * h, uWaveA[i].x + bend(x) + q.x * uWaveA[i].y);
    influence = clamp(p.y / (0.5 * uWaveA[i].y), 0.0, 1.0);
    foamLift = q.z * 0.09 * h;
    info = vec4(q.z, q.w, k, p.y / uWaveA[i].y);
  }
  float attenuation = shoreAtt(p.z) * uChop * (1.0 - 0.72 * influence);
  vec3 chop = ambient(p.xz, attenuation);
  float lift = foamLift > 0.0 ? foamLift * turbulence(p.xz) : 0.0;
  return p + chop + vec3(0.0, lift + swash(p.x, p.z), 0.0);
}
`;

export const OCEAN_VERT = `
#include <common>
#include <shadowmap_pars_vertex>
${WAVE_GLSL}
uniform highp sampler2D uRows;
uniform highp sampler2D uCols;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec4 vInfo;

void main() {
  int column = int(position.x + 0.5);
  int line = int(position.y + 0.5);
  vec2 row = texelFetch(uRows, ivec2(line, 0), 0).xy;
  float x = texelFetch(uCols, ivec2(column, 0), 0).x;
  vec4 info;
  vec4 unused;
  vec3 p = surfacePoint(x, row, info);

  bool isWave = row.x > -0.5;
  float reach = 0.45;
  if (isWave) {
    reach = mix(5.0, 1.0, smoothstep(-2.5, 0.5, phaseAt(int(row.x + 0.5), x)));
  }
  vec2 before = vec2(row.x, row.y - reach);
  vec2 after = vec2(row.x, row.y + reach);
  if (isWave) {
    before.y = max(before.y, 0.0);
    after.y = min(after.y, float(NS - 1));
  }
  vec3 dz = surfacePoint(x, after, unused) - surfacePoint(x, before, unused);
  vec3 dx = surfacePoint(x + 0.3, row, unused) - surfacePoint(x - 0.3, row, unused);
  vec3 n = cross(dz, dx);
  float l = length(n);

  vNormalW = l > 1e-7 ? n / l : vec3(0.0, 1.0, 0.0);
  vWorld = p;
  vInfo = info;
  vec4 worldPosition = vec4(p, 1.0);
  vec4 mvPosition = viewMatrix * worldPosition;
  vec3 transformedNormal = mat3(viewMatrix) * vNormalW;
  gl_Position = projectionMatrix * mvPosition;
  #include <shadowmap_vertex>
}`;

export const OCEAN_FRAG = `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${WAVE_GLSL}
${SKY_GLSL}
uniform sampler2D uDetail;
uniform sampler2D uFoamTex;
uniform sampler2D uFloor;
uniform vec4 uFloorRect;
uniform sampler2D uSand;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyLight;
uniform vec3 uScatter;
uniform vec3 uAbsorb;
uniform float uRipple;
uniform float uWhitecaps;
uniform float uFogDensity;
uniform float uWaveGlow;
uniform vec2 uWind;
uniform mat4 uBoardInv;
uniform float uCamUnder;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec4 vInfo;

const mat2 TURN_A = mat2(0.8, -0.6, 0.6, 0.8);
const mat2 TURN_B = mat2(0.6, 0.8, -0.8, 0.6);

float floorAt(vec2 p) {
  vec2 uv = (p - uFloorRect.xy) * uFloorRect.zw;
  float height = texture2D(uFloor, clamp(uv, 0.002, 0.998)).r;
  float outside = max(max(-uv.x, uv.x - 1.0), max(-uv.y, 0.0));
  return height - 25.0 * smoothstep(0.0, 0.4, outside);
}

bool insideHull() {
  vec3 p = (uBoardInv * vec4(vWorld, 1.0)).xyz;
  float nose = max(p.z, 0.0) / 0.93;
  p.y -= 0.125 * nose * nose * nose - 0.012;
  if (abs(p.z) > 0.92 || p.y < 0.0 || p.y > 0.16) {
    return false;
  }
  float t = p.z < 0.0 ? -p.z / 1.35 : p.z / 0.93;
  return abs(p.x) < 0.243 * pow(max(1.0 - pow(t, 2.4), 0.0), 0.62);
}

vec2 rippleSlope(vec2 uv, float dist) {
  vec2 wind = uWind * uTime;
  float middle = smoothstep(420.0, 40.0, dist);
  float close = smoothstep(90.0, 8.0, dist);
  vec2 slope = (texture2D(uDetail, uv * 0.043 + wind * 0.021).rg - 0.5) * 0.38;
  slope += (texture2D(uDetail, TURN_A * uv * 0.121 - wind * 0.043).rg - 0.5) * 0.62 * middle;
  slope += (texture2D(uDetail, TURN_B * uv * 0.47 + wind * 0.09).rg - 0.5) * 0.66 * close;
  slope += (texture2D(uDetail, TURN_A * uv * 1.31 + wind * 0.16).rg - 0.5) * 0.5 * smoothstep(22.0, 3.0, dist);
  float face = smoothstep(0.1, 0.6, vInfo.w) * (1.0 - vInfo.x);
  return slope * uRipple * mix(1.0, 0.55, face);
}

float lace(vec2 uv, float cover) {
  if (cover < 0.004) {
    return 0.0;
  }
  float large = texture2D(uFoamTex, uv * 0.115).r;
  float medium = texture2D(uFoamTex, uv * 0.37 + 0.31).r;
  float bubbles = texture2D(uFoamTex, uv * 0.9 + 0.7).g;
  float pattern = large * 0.5 + medium * 0.3 + bubbles * 0.2 + 0.12 * cover;
  return smoothstep(1.0 - cover, 1.55 - cover, pattern) * min(1.0, cover * 2.0);
}

float billow(vec2 p) {
  float large = 1.0 - abs(texture2D(uDetail, p * 0.055).b * 2.0 - 1.0) * 1.7;
  float small = 1.0 - abs(texture2D(uDetail, p.yx * 0.17 + uTime * 0.02).b * 2.0 - 1.0) * 1.7;
  return clamp(large * 0.45 + small * 0.35 + texture2D(uFoamTex, p * 0.8).g * 0.3, 0.0, 1.0);
}

float wakeCover() {
  float cover = 0.0;
  for (int i = 0; i < NW; i++) {
    vec4 wave = uWaveA[i];
    vec4 motion = uWaveB[i];
    float behind = wave.x + bend(vWorld.x) - vWorld.z;
    if (motion.y <= 0.0 || behind < -1.0 || behind > 130.0) {
      continue;
    }
    float age = max(behind, 0.0) / motion.x;
    float dx = vWorld.x - wave.z;
    float d = sqrt(dx * dx + 9.0) - 3.0;
    float broken = smoothstep(1.5, 5.0, (wave.w - motion.z * age - d) / wave.y);
    float fade = exp(-age * 0.19) * smoothstep(-1.0, 1.0, behind) * min(1.0, motion.y * 1.4);
    cover = max(cover, broken * fade);
  }
  return cover;
}

float looseFoamCover(float depth) {
  float crest = texture2D(uDetail, vWorld.xz * 0.011 + uWind * uTime * 0.006).b;
  float caps = smoothstep(1.0 - uWhitecaps * 0.42, 1.06, crest + 0.16 * vWorld.y) * step(0.001, uWhitecaps);
  float runUp = 0.5 + 0.5 * sin(depth * 9.0 - uTime * 1.1 + vWorld.x * 0.05);
  float shore = smoothstep(0.55, 0.04, depth) * 0.75 + 0.35 * smoothstep(1.3, 0.2, depth) * runUp;
  shore *= step(vWorld.z, 60.0);
  return clamp(max(wakeCover() * 0.58, max(caps * 0.55, shore)), 0.0, 0.92);
}

float breakerFoam(vec2 uv) {
  float strength = vInfo.x;
  float foam = lace(uv * vec2(1.0, 0.8), clamp(strength * 1.12, 0.0, 1.0));
  if (strength > 0.55) {
    float solid = 0.7 + 0.3 * texture2D(uFoamTex, uv * 0.5).g;
    foam = max(foam, smoothstep(0.55, 0.98, strength) * solid);
  }
  return foam;
}

vec3 seabedColor(vec2 bed, float depth, float shadow) {
  float blur = clamp(depth * 0.5, 0.0, 4.5);
  vec3 grain = texture2D(uSand, bed * 0.13, blur).rgb;
  float patches = texture2D(uDetail, bed * 0.0075 + 0.3, blur).b;
  float reef = smoothstep(0.42, 0.68, patches) * smoothstep(0.7, 2.0, depth) * exp(-depth * 0.12);
  vec3 sand = vec3(0.68, 0.6, 0.47) * (0.62 + 1.5 * grain.g);
  vec3 color = mix(sand, grain * vec3(0.72, 0.7, 0.52), reef * 0.8);
  vec2 wind = uWind * uTime;
  float caustic = texture2D(uDetail, bed * 0.14 + wind * 0.05).b * texture2D(uDetail, bed * 0.19 - wind * 0.06).b;
  float focus = 0.45 + 2.6 * caustic * caustic * exp(-depth * 0.35);
  return color * (uSkyLight * 0.75 + uSunColor * max(uSunDir.y, 0.0) * 0.32 * shadow * focus);
}

vec3 waterBody(vec3 view, vec3 normal, float depth, float shadow, float aeration) {
  float rise = clamp(vInfo.w, 0.0, 1.0);
  float sunHeight = max(uSunDir.y, 0.0);
  vec3 light = uSkyLight * 0.85 + uSunColor * (0.1 + 0.18 * sunHeight) * mix(0.55, 1.0, shadow);
  vec3 body = uScatter * light;

  vec3 ray = refract(-view, normal, 0.75);
  float path = depth / max(-ray.y, 0.22);
  vec2 bed = vWorld.xz + ray.xz * min(path, 14.0);
  vec3 transmitted = exp(-uAbsorb * (path + depth * 0.8));
  vec3 water = mix(body, seabedColor(bed, depth, shadow), transmitted);

  float wall = smoothstep(0.05, 0.45, rise);
  water = mix(water, body * mix(0.8, 1.45, rise), wall * 0.92);

  vec3 aerated = vec3(0.3, 0.47, 0.48) * light * 0.55;
  return mix(water, aerated, aeration);
}

vec3 lightThroughWave(vec3 view, vec3 normal, float foam) {
  float rise = clamp(vInfo.w, 0.0, 1.0);
  float thin = clamp(vInfo.y, 0.0, 1.0);
  float towardsSun = pow(max(dot(uSunDir, -view), 0.0), 3.0);
  float crest = smoothstep(0.35, 1.0, rise);
  float overhead = smoothstep(0.3, -0.55, normal.y - 0.7 * max(0.0, -normal.z));
  float roof = overhead * smoothstep(0.8, 1.6, vInfo.z);

  float amount = crest * crest * (0.02 + 0.24 * towardsSun);
  amount += thin * (0.03 + 0.26 * towardsSun);
  amount += roof * (0.1 + 0.22 * towardsSun);
  amount += smoothstep(0.12, 0.8, rise) * 0.11 * towardsSun * uWaveGlow;
  vec3 sunlight = mix(uSunColor, vec3(dot(uSunColor, vec3(0.3333))), 0.6);
  vec3 tint = vec3(0.05, 0.44, 0.4) * sunlight + vec3(0.05, 0.3, 0.3) * uSkyLight;
  return tint * amount * (1.0 - foam) * (0.8 + 0.4 * uWaveGlow);
}

vec3 skyReflection(vec3 view, vec3 normal, float roughness) {
  vec3 ray = reflect(-view, normal);
  float downwards = smoothstep(0.05, -0.6, ray.y);
  ray.y = abs(ray.y) + 0.02 + roughness * 0.7;
  ray = normalize(ray);
  vec3 soft = skyColor(ray, 7.4);
  vec3 sharp = skyColor(ray, 4.6 + roughness * 6.0);
  vec3 reflected = mix(soft, sharp, 0.4);
  return mix(reflected, uScatter * uSkyLight * 1.4, downwards * 0.7);
}

vec3 sunSparkle(vec3 view, vec3 normal, vec2 uv, float roughness, float dist, float shadow) {
  vec3 halfway = normalize(uSunDir + view);
  float nh = max(dot(normal, halfway), 0.0);
  float nl = max(dot(normal, uSunDir), 0.0);
  float nv = max(dot(normal, view), 0.02);
  float alpha = max(roughness * roughness, 0.0025);
  float alpha2 = alpha * alpha;
  float base = nh * nh * (alpha2 - 1.0) + 1.0;
  float lobe = min(alpha2 / (PI * base * base), 70.0) * 0.25 / max(nv * 0.6 + 0.4, 0.1);
  float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(view, halfway), 0.0), 5.0);
  float grain = texture2D(uDetail, uv * 0.9 + uWind * uTime * 0.2).b;
  float farGrain = texture2D(uDetail, uv * 0.16 - uWind * uTime * 0.09).b;
  float glint = smoothstep(0.88, 1.0, grain) * smoothstep(90.0, 8.0, dist) * pow(nh, 90.0);
  float farBand = smoothstep(20.0, 80.0, dist) * smoothstep(520.0, 160.0, dist);
  glint += smoothstep(0.8, 0.96, farGrain) * farBand * pow(nh, 40.0) * 0.5;
  return uSunColor * (lobe * nl * fresnel + glint) * shadow;
}

vec3 foamColor(vec3 view, vec3 normal, vec3 tangent, vec3 bitangent, vec2 uv, float foam, float shadow) {
  float drift = uTime * 4.2 * smoothstep(5.0, 9.0, vInfo.z);
  vec2 clump = vec2(vWorld.x, vWorld.z - drift - vWorld.y * 0.9);
  float thickness = smoothstep(0.45, 0.95, foam);
  float relief = billow(clump);
  float reliefX = billow(clump + vec2(0.12, 0.0)) - relief;
  float reliefZ = billow(clump + vec2(0.0, 0.12)) - relief;
  vec3 bumped = normalize(normal - (tangent * reliefX - bitangent * reliefZ) * 3.6 * thickness);

  float wrap = clamp(dot(bumped, uSunDir) * 0.75 + 0.25, 0.0, 1.0);
  vec3 sunlight = mix(vec3(dot(uSunColor, vec3(0.3333))), uSunColor, 0.5);
  vec3 light = uSkyLight * (0.72 + 0.28 * normal.y) + sunlight * wrap * 0.34 * mix(0.3, 1.0, shadow);
  light += sunlight * pow(max(dot(uSunDir, -view), 0.0), 5.0) * 0.12 * uWaveGlow * relief;
  float edge = texture2D(uFoamTex, uv * 0.5).r - texture2D(uFoamTex, uv * 0.5 + uSunDir.xz * 0.02).r;
  float crevice = mix(1.0, 0.58 + 0.62 * relief, thickness);
  vec3 tint = mix(vec3(0.72, 0.85, 0.86), vec3(1.0), smoothstep(0.1, 0.75, foam));
  return vec3(0.87, 0.9, 0.91) * tint * light * (0.9 + 0.6 * edge) * crevice;
}

vec3 surfaceFromBelow(vec3 view, vec3 normal, float foam, float dist) {
  vec3 downwards = -normal;
  vec3 ray = refract(-view, downwards, 1.333);
  float fresnel = 1.0;
  if (dot(ray, ray) > 0.001) {
    fresnel = 0.02 + 0.98 * pow(1.0 - clamp(dot(ray, -downwards), 0.0, 1.0), 5.0);
  }
  vec3 inside = uScatter * (uSkyLight * 0.9 + uSunColor * 0.25);
  vec3 sky = skyColor(normalize(ray + vec3(0.0, 1e-4, 0.0)), 2.0);
  sky += uSunColor * 3.0 * pow(max(dot(ray, uSunDir), 0.0), 60.0);
  vec3 color = mix(sky * vec3(0.55, 0.9, 0.95), inside, fresnel);
  color = mix(color, inside * 2.2 + 0.1 * uSunColor, foam * 0.75);
  return mix(inside, color, exp(-dist * 0.09));
}

vec3 faceTowardsViewer(vec3 normal, vec3 view) {
  float facing = dot(normal, view);
  return normalize(normal + view * (0.5 * (sqrt(facing * facing + 0.035) - facing)));
}

void main() {
  if (insideHull()) {
    discard;
  }
  vec3 view = cameraPosition - vWorld;
  float dist = length(view);
  view /= dist;
  bool isBelow = uCamUnder > 0.5;
  vec3 normal = normalize(vNormalW);
  if (gl_FrontFacing == isBelow) {
    normal = -normal;
  }

  vec2 uv = vec2(vWorld.x, vWorld.z + vWorld.y * 0.8);
  float grazing = dist / max(abs(dot(normal, view)), 0.06);
  float resolved = 1.0 / (1.0 + grazing * 0.0035);
  vec2 slope = rippleSlope(uv, dist) * resolved;
  vec3 tangent = normalize(cross(vec3(0.0, 0.0, 1.0), normal) + vec3(1e-4, 0.0, 0.0));
  vec3 bitangent = cross(normal, tangent);
  vec3 rippled = normalize(normal + (tangent * slope.x - bitangent * slope.y) * 1.08);

  float depth = vWorld.y - floorAt(vWorld.xz);
  float looseCover = looseFoamCover(depth);
  vec2 breakerUv = vec2(vWorld.x + 0.18 * sin(vWorld.y * 2.3), vWorld.z - uTime * 3.2 - vWorld.y * 0.9);
  float foam = max(lace(vWorld.xz + slope * 0.6, looseCover), breakerFoam(breakerUv));
  foam = clamp(foam, 0.0, 1.0);
  float shadow = getShadowMask();

  vec3 color;
  if (isBelow) {
    color = surfaceFromBelow(view, rippled, foam, dist);
  } else {
    rippled = faceTowardsViewer(rippled, view);
    vec3 smoothed = normalize(mix(normal, rippled, 0.72));
    float roughness = clamp(0.05 + 0.2 * (1.0 - resolved), 0.05, 0.26) * (0.6 + 0.5 * uRipple);
    float facing = max(dot(smoothed, view), 0.02);
    float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0 * exp(-2.0 * roughness)) / (1.0 + 22.7 * pow(roughness, 1.5));
    float aeration = clamp(max(looseCover * 0.32, vInfo.x * 0.55), 0.0, 0.6);

    vec3 water = waterBody(view, rippled, depth, shadow, aeration);
    water += lightThroughWave(view, normal, foam);
    color = mix(water, skyReflection(view, rippled, roughness), fresnel * (1.0 - 0.6 * aeration));
    color += sunSparkle(view, rippled, uv, roughness, dist, shadow) * (1.0 - foam);
    if (foam > 0.004) {
      color = mix(color, foamColor(view, normal, tangent, bitangent, breakerUv, foam, shadow), foam * 0.95);
    }
    float haze = 1.0 - exp(-pow(dist * uFogDensity, 1.35));
    color = mix(color, skyColor(normalize(vec3(-view.x, 0.02, -view.z)), 5.0), haze);
  }

  float alpha = isBelow ? 1.0 : smoothstep(0.0, 0.07, depth);
  gl_FragColor = vec4(color, alpha);
}`;
