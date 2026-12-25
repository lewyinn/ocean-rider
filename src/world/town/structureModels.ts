import type { BufferGeometry } from 'three';
import type { StructureKind } from '../structurePlans';
import { beachClub, cafe, cart, gelateria, restaurant } from './eateries';
import { cottage, house, villa } from './homes';
import { MasonryBuilder } from './MasonryBuilder';
import { bench, gate, lamp, surfShop } from './streetside';
import type { StructureParts } from './StructureParts';

export type Detail = 'near' | 'middle' | 'far';

const MODELS: Record<StructureKind, StructureParts> = {
  restaurant,
  beachClub,
  cafe,
  surfShop,
  gelateria,
  house,
  villa,
  cottage,
  gate,
  cart,
  lamp,
  bench,
};

export function buildStructure(kind: StructureKind, detail: Detail): BufferGeometry {
  const { furnishing, shell, trim } = MODELS[kind];
  const builder = new MasonryBuilder();
  shell(builder);
  if (detail !== 'far') trim?.(builder);
  if (detail === 'near') furnishing?.(builder);
  return builder.build();
}
