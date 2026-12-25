from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

from garments import (
    create_shorts,
    create_skirt,
    create_tank,
    create_tee,
    distance_inside_tank,
    distance_inside_tee,
)
from glb import encode_webp, write_character
from makehuman import CACHE, Body, fit_to_body, load_obj, smooth_normals

OUT = Path(__file__).resolve().parent.parent / 'public/assets/models'

SKIN_HIDDEN = dict(half_width=.3, top=.985, above_hem=.05)
CHEST_MARGIN = .022
REDDEST_SKIN = 1.62

SURFER_MORPHS = (
    ('caucasian-male-young', .45),
    ('asian-male-young', .55),
    ('universal-male-young-averagemuscle-averageweight', .15),
    ('universal-male-young-maxmuscle-averageweight', .35),
    ('universal-male-young-averagemuscle-minweight', .15),
    ('universal-male-young-maxmuscle-minweight', .35),
    ('male-young-averagemuscle-averageweight-idealproportions', .75),
    ('male-young-averagemuscle-averageweight-maxheight', .12),
)


def list_morphs(sex, ancestry, builds, proportions):
    morphs = [(f'{origin}-{sex}-young', amount) for origin, amount in ancestry.items()]
    morphs += [(f'universal-{sex}-young-{build}', amount) for build, amount in builds.items()]
    return [*morphs, (f'{sex}-young-averagemuscle-averageweight-idealproportions', proportions)]


HAIR = {
    'short01': dict(tint=(1.5, 1.35, 1.25), cutoff=.4),
    'short02': dict(tint=(.62, .52, .45), cutoff=.4),
    'short04': dict(tint=(1.25, 1.1, 1), cutoff=.4),
    'bob01': dict(tint=(.85, .8, .8), cutoff=.4),
    'long01': dict(tint=(.62, .55, .52), cutoff=.35),
    'ponytail01': dict(tint=(.78, .74, .72), cutoff=.4),
}

PEOPLE = {
    'surfer': dict(
        morphs=SURFER_MORPHS,
        skin='young_asian_male/young_lightskinned_male_diffuse3.png',
        tone=dict(power=1.22, tint=(.86, .74, .65)),
        hair='short04',
        shorts=.7,
        skin_size=2048,
        hair_size=1024,
    ),
    'man1': dict(
        morphs=list_morphs(
            'male',
            dict(asian=.95),
            {'averagemuscle-averageweight': .55, 'averagemuscle-maxweight': .45},
            .3,
        ),
        skin='middleage_asian_male/middleage_lightskinned_male_diffuse2.png',
        tone=dict(power=1.35, tint=(.78, .65, .55)),
        hair='short01',
        shorts=.75,
    ),
    'man2': dict(
        morphs=list_morphs(
            'male',
            dict(african=1),
            {'maxmuscle-averageweight': .7, 'averagemuscle-averageweight': .3},
            .6,
        ),
        skin='young_african_male/young_darkskinned_male_diffuse.png',
        tone=dict(power=1, tint=(1.12, 1.08, 1.05)),
        hair=None,
        shorts=.68,
    ),
    'man3': dict(
        morphs=list_morphs(
            'male',
            dict(caucasian=1),
            {'averagemuscle-minweight': .4, 'averagemuscle-averageweight': .6},
            .5,
        ),
        skin='young_caucasian_male/young_lightskinned_male_diffuse.png',
        tone=dict(power=1.1, tint=(.92, .84, .78)),
        hair='short02',
        shorts=.72,
    ),
    'woman1': dict(
        morphs=list_morphs(
            'female',
            dict(asian=1),
            {'averagemuscle-averageweight': .7, 'averagemuscle-minweight': .3},
            .6,
        ),
        skin='young_asian_female/young_lightskinned_female_diffuse3.png',
        tone=dict(power=1.2, tint=(.88, .77, .69)),
        hair='long01',
        shorts=.4,
    ),
    'woman2': dict(
        morphs=list_morphs(
            'female',
            dict(caucasian=1),
            {'maxmuscle-minweight': .3, 'averagemuscle-averageweight': .7},
            .6,
        ),
        skin='young_caucasian_female/young_lightskinned_female_diffuse.png',
        tone=dict(power=1.1, tint=(.93, .85, .8)),
        hair='ponytail01',
        shorts=.36,
    ),
    'woman3': dict(
        morphs=list_morphs(
            'female',
            dict(african=1),
            {'averagemuscle-averageweight': .8, 'averagemuscle-maxweight': .25},
            .5,
        ),
        skin='young_african_female/young_darkskinned_female_diffuse.png',
        tone=dict(power=1, tint=(1.1, 1.06, 1.05)),
        hair='bob01',
        shorts=.42,
    ),
}


def open_image(path, size, mode):
    return Image.open(CACHE / path).convert(mode).resize((size, size), Image.LANCZOS)


def create_part(name, positions, uvs, triangles, weights, normals=None, **material):
    corners = np.array(triangles)
    if normals is None:
        normals = smooth_normals(positions, corners[:, :, 0])
    pairs, indices = np.unique(corners.reshape(-1, 2), axis=0, return_inverse=True)
    placed_uvs = uvs[pairs[:, 1]].copy()
    placed_uvs[:, 1] = 1 - placed_uvs[:, 1]
    return dict(
        name=name,
        positions=positions[pairs[:, 0]],
        normals=normals[pairs[:, 0]],
        uvs=placed_uvs,
        weights=weights[pairs[:, 0]],
        indices=indices.ravel(),
        **material,
    )


def create_skin_texture(path, power, tint, size):
    pixels = np.asarray(open_image(f'skins/{path}', size, 'RGB')).astype(np.float32) / 255
    paler = np.maximum(pixels[..., 1:], pixels[..., :1] / np.array([REDDEST_SKIN, REDDEST_SKIN * 1.3]))
    pixels = np.concatenate([pixels[..., :1], paler], 2)
    pixels = pixels ** power * np.array(tint, np.float32)
    return Image.fromarray((np.clip(pixels, 0, 1) * 255).astype(np.uint8))


def create_skin_relief(path, size):
    grey = open_image(f'skins/{path}', size, 'L')
    heights = np.asarray(grey).astype(np.float32) - np.asarray(grey.filter(ImageFilter.GaussianBlur(7)), np.float32)
    pores = Image.fromarray(np.random.default_rng(7).integers(0, 256, (size, size), np.uint8))
    pores = np.asarray(pores.filter(ImageFilter.GaussianBlur(1.1)), np.float32)
    heights = np.clip(heights, -14, 14) * .055 + pores * .008
    down, across = np.gradient(heights)
    normals = np.stack([-across, down, np.ones_like(across)], 2)
    normals /= np.linalg.norm(normals, axis=2, keepdims=True)
    return Image.fromarray(((normals * .5 + .5) * 255).astype(np.uint8))


def list_visible_skin(body, reference, shorts):
    corners = np.array(body.groups['body'])
    hem = shorts['positions'][:, 1].min() + SKIN_HIDDEN['above_hem']
    points = reference.vertices[corners[:, :, 0]]
    is_covered = (np.abs(points[..., 0]) < SKIN_HIDDEN['half_width']) & (points[..., 1] < SKIN_HIDDEN['top'])
    is_covered &= body.vertices[corners[:, :, 0]][..., 1] > hem
    return corners[~is_covered.all(1)]


def is_under_top(triangles, reference, is_female):
    points = reference.vertices
    depth = distance_inside_tee(points)
    if is_female:
        depth = np.minimum(depth, distance_inside_tank(points))
    return (depth[triangles[:, :, 0]] > CHEST_MARGIN).all(1)


def create_skin(body, reference, shorts, plan, is_female):
    size = plan.get('skin_size', 1024)
    texture = create_skin_texture(plan['skin'], size=size, **plan['tone'])
    material = dict(texture=encode_webp(texture, 86), roughness=.5)
    if plan.get('skin_size'):
        material['normal_map'] = encode_webp(create_skin_relief(plan['skin'], size // 2), 82)
    triangles = list_visible_skin(body, reference, shorts)
    material['normals'] = smooth_normals(body.vertices, triangles[:, :, 0])
    is_chest = is_under_top(triangles, reference, is_female)
    return [
        create_part(name, body.vertices, body.uvs, triangles[chosen], body.weights, **material)
        for name, chosen in (('Body', ~is_chest), ('Chest', is_chest))
    ]


def tinted(path, tint, size):
    pixels = np.asarray(open_image(path, size, 'RGBA')).astype(np.float32).copy()
    pixels[..., :3] *= np.array(tint)
    return Image.fromarray(np.clip(pixels, 0, 255).astype(np.uint8))


def create_hair(body, style, size):
    look = HAIR[style]
    texture = encode_webp(tinted(f'hair/{style}/{style}_diffuse.png', look['tint'], size), 84)
    fitted = fit_to_body(f'hair/{style}', style, body)
    return create_part('Hair', *fitted, texture=texture, is_double_sided=True, alpha_cutoff=look['cutoff'])


def create_face(body, is_female):
    brow = 'eyebrow006' if is_female else 'eyebrow001'
    brows = encode_webp(tinted(f'eyebrows/{brow}/{brow}.png', (.42, .36, .32), 256), 84)
    lashes = encode_webp(tinted('eyelashes/eyelashes01/eyelashes01.png', (.3, .3, .3), 256), 84)
    iris = encode_webp(open_image('eyes/materials/brown_eye.png', 512, 'RGBA'), 88)
    blended = dict(is_double_sided=True, is_blended=True)
    return [
        create_part('Eyebrows', *fit_to_body(f'eyebrows/{brow}', brow, body), texture=brows, **blended),
        create_part(
            'Eyelashes', *fit_to_body('eyelashes/eyelashes01', 'eyelashes01', body), texture=lashes, **blended
        ),
        create_part(
            'Eyes', *fit_to_body('eyes/high-poly', 'high-poly', body), texture=iris, roughness=.1, alpha_cutoff=.5
        ),
    ]


def create_person(name, plan, body, reference):
    is_female = name.startswith('woman')
    shorts = create_shorts(body, plan['shorts'])
    parts = [*create_skin(body, reference, shorts, plan, is_female), shorts, create_tee(body, reference)]
    if is_female:
        parts += [create_tank(body, reference), create_skirt(body)]
    if plan['hair']:
        parts.append(create_hair(body, plan['hair'], plan.get('hair_size', 512)))
    return [*parts, *create_face(body, is_female)]


def main():
    base_mesh = load_obj(CACHE / 'base.obj')
    reference = Body(base_mesh, SURFER_MORPHS)
    for name, plan in PEOPLE.items():
        body = reference if name == 'surfer' else Body(base_mesh, plan['morphs'], reference.hip_height)
        parts = create_person(name, plan, body, reference)
        path = OUT / f'{name}.glb'
        write_character(path, parts, body.skeleton)
        counts = {part['name']: len(part['positions']) for part in parts}
        height = parts[0]['positions'][:, 1].max()
        print(f'{path.name} {path.stat().st_size / 1e6:.2f} MB, height {height:.2f} m', counts)


if __name__ == '__main__':
    main()
