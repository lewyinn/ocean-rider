export const GLOW = { height: 0.55, around: 0.24 };

export const SKY_GLSL = `
uniform sampler2D uSky;
uniform sampler2D uSkyPrev;
uniform float uSkyMix;
uniform float uSkyRows;
uniform float uSkyGain;
uniform vec3 uSkyTint;
uniform vec3 uGlow;
uniform vec3 uGlowDir;

vec3 horizonGlow(vec3 direction) {
  float towards = max(dot(direction, uGlowDir), 0.0);
  float low = 1.0 - smoothstep(0.0, ${GLOW.height.toFixed(2)}, direction.y);
  return mix(vec3(1.0), uGlow, low * mix(${GLOW.around.toFixed(2)}, 1.0, towards * towards));
}

vec3 skyDecode(vec3 encoded) {
  return encoded / max(vec3(1.0) - encoded, vec3(0.04));
}

vec2 skyUv(vec3 direction) {
  float zenith = acos(clamp(direction.y, -1.0, 1.0)) * 0.3183098861837907;
  float azimuth = atan(direction.z, direction.x) * 0.15915494309189535 + 0.5;
  return vec2(azimuth, 1.0 - min(zenith / uSkyRows, 0.997));
}

vec3 skyColor(vec3 direction, float lod) {
  vec2 uv = skyUv(direction);
  vec3 color = skyDecode(textureLod(uSky, uv, lod).rgb);
  if (uSkyMix < 1.0) {
    color = mix(skyDecode(textureLod(uSkyPrev, uv, lod).rgb), color, uSkyMix);
  }
  color *= uSkyTint * uSkyGain * horizonGlow(direction);
  float brightness = dot(color, vec3(0.2126, 0.7152, 0.0722));
  return color / (1.0 + 0.7 * max(brightness - 0.45, 0.0));
}
`;
