export const NOISE_GLSL = `
float solidHash(vec3 cell) {
  vec3 p = fract(cell * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float solidNoise(vec3 p) {
  vec3 cell = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 step01 = vec2(0.0, 1.0);
  float bottomNear = mix(solidHash(cell), solidHash(cell + step01.yxx), f.x);
  float bottomFar = mix(solidHash(cell + step01.xxy), solidHash(cell + step01.yxy), f.x);
  float topNear = mix(solidHash(cell + step01.xyx), solidHash(cell + step01.yyx), f.x);
  float topFar = mix(solidHash(cell + step01.xyy), solidHash(cell + step01.yyy), f.x);
  return mix(mix(bottomNear, bottomFar, f.z), mix(topNear, topFar, f.z), f.y);
}`;
