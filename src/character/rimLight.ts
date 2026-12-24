export const RIM_LIGHT = `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{
  vec3 sunward = directionalLights[0].direction;
  float edge = pow(1.0 - saturate(dot(normal, geometryViewDir)), 2.2);
  float fromBehind = smoothstep(0.35, -0.65, dot(geometryViewDir, sunward));
  float reached = smoothstep(-0.75, 0.2, dot(normal, sunward));
  vec3 rim = (0.09 + 0.95 * diffuseColor.rgb) * edge * fromBehind * reached;
  reflectedLight.directDiffuse += directLight.color * rim;
}
#endif`;
