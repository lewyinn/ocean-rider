import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  LoadingManager,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

const ASSET_ROOT = `${import.meta.env.BASE_URL}assets/`;

export interface PbrSet {
  map: Texture;
  normalMap: Texture;
  arm: Texture;
}

async function fetchAsset(path: string, label: string): Promise<Response> {
  const response = await fetch(ASSET_ROOT + path);
  if (!response.ok) throw new Error(`${response.status} ${label}`);
  return response;
}

export class AssetLoader {
  onProgress: (fraction: number) => void = () => {};
  anisotropy = 8;
  private readonly manager = new LoadingManager();
  private readonly textures = new TextureLoader(this.manager);
  private readonly gltf = new GLTFLoader(this.manager);
  private readonly hdr = new HDRLoader(this.manager);
  private readonly cache = new Map<string, Promise<unknown>>();
  private loaded = 0;
  private total = 0;

  texture(file: string, srgb: boolean): Promise<Texture> {
    return this.once(file, async () => {
      const texture = await this.textures.loadAsync(`${ASSET_ROOT}textures/${file}`);
      texture.wrapS = RepeatWrapping;
      texture.wrapT = RepeatWrapping;
      texture.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
      texture.anisotropy = this.anisotropy;
      return texture;
    });
  }

  async pbr(name: string): Promise<PbrSet> {
    const [map, normalMap, arm] = await Promise.all([
      this.texture(`${name}_diff.webp`, true),
      this.texture(`${name}_nor.webp`, false),
      this.texture(`${name}_arm.webp`, false),
    ]);
    return { map, normalMap, arm };
  }

  sky(name: string): Promise<Texture> {
    return this.once(`sky:${name}`, async () => {
      const texture = await this.textures.loadAsync(`${ASSET_ROOT}sky/${name}.webp`);
      texture.wrapS = RepeatWrapping;
      texture.colorSpace = SRGBColorSpace;
      texture.minFilter = LinearMipmapLinearFilter;
      texture.magFilter = LinearFilter;
      texture.generateMipmaps = true;
      return texture;
    });
  }

  env(name: string): Promise<DataTexture> {
    return this.once(`env:${name}`, () => this.hdr.loadAsync(`${ASSET_ROOT}sky/${name}_env.hdr`));
  }

  model(name: string): Promise<GLTF> {
    return this.once(`glb:${name}`, () => this.gltf.loadAsync(`${ASSET_ROOT}models/${name}.glb`));
  }

  json<T>(path: string): Promise<T> {
    return this.once(path, async () => {
      const response = await fetchAsset(path, path);
      return response.json() as Promise<T>;
    });
  }

  audio(name: string): Promise<ArrayBuffer> {
    return this.once(`audio:${name}`, async () => {
      const response = await fetchAsset(`audio/${name}.mp3`, name);
      return response.arrayBuffer();
    });
  }

  private once<T>(key: string, load: () => Promise<T>): Promise<T> {
    const cached = this.cache.get(key) as Promise<T> | undefined;
    if (cached) return cached;
    this.total++;
    const pending = load().finally(() => this.reportLoaded());
    pending.catch(() => this.cache.delete(key));
    this.cache.set(key, pending);
    return pending;
  }

  private reportLoaded(): void {
    this.loaded++;
    this.onProgress(this.loaded / this.total);
  }
}
