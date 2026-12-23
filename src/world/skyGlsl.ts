export const SKY_GLSL = `
uniform sampler2D uSky;
uniform sampler2D uSkyPrev;
uniform float uSkyMix;
uniform float uSkyRows;
uniform float uSkyGain;
uniform vec3 uSkyTint;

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
  return color * uSkyTint * uSkyGain;
}
`;
