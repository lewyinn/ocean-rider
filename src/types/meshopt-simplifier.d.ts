declare module 'three/addons/libs/meshopt_simplifier.module.js' {
  type Simplified = [indices: Uint32Array, error: number];

  export const MeshoptSimplifier: {
    ready: Promise<void>;
    simplify(
      indices: Uint32Array,
      positions: Float32Array,
      stride: number,
      targetIndexCount: number,
      targetError: number,
      flags?: readonly string[],
    ): Simplified;
    simplifySloppy(
      indices: Uint32Array,
      positions: Float32Array,
      stride: number,
      vertexLock: Uint8Array | null,
      targetIndexCount: number,
      targetError: number,
    ): Simplified;
  };
}
