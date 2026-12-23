import io
import json
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
MAKEHUMAN = ROOT / '.asset-cache/mh'
OUT = ROOT / 'public/assets/models/surfer.glb'

METRES_PER_UNIT = .1
SHORTS_TEXTURE_SIZE = 1024

GLB_MAGIC = 0x46546C67
GLB_JSON_CHUNK = 0x4E4F534A
GLB_BINARY_CHUNK = 0x004E4942
GL_UNSIGNED_BYTE = 5121
GL_UNSIGNED_INT = 5125
GL_FLOAT = 5126
GL_ARRAY_BUFFER = 34962
GL_ELEMENT_ARRAY_BUFFER = 34963

MORPHS = (
    ('caucasian-male-young', .45),
    ('asian-male-young', .55),
    ('universal-male-young-averagemuscle-averageweight', .15),
    ('universal-male-young-maxmuscle-averageweight', .35),
    ('universal-male-young-averagemuscle-minweight', .15),
    ('universal-male-young-maxmuscle-minweight', .35),
    ('male-young-averagemuscle-averageweight-idealproportions', .75),
    ('male-young-averagemuscle-averageweight-maxheight', .12),
)

SPINE_BONES = (
    'root', 'pelvis.L', 'pelvis.R', 'spine05', 'spine04', 'spine03', 'spine02', 'spine01',
    'neck01', 'neck02', 'neck03', 'head',
)
LIMB_BONES = (
    'clavicle', 'shoulder01', 'upperarm01', 'upperarm02', 'lowerarm01', 'lowerarm02', 'wrist',
    'upperleg01', 'upperleg02', 'lowerleg01', 'lowerleg02', 'foot',
)
REPORTED_BONES = (
    'root', 'spine05', 'spine01', 'head', 'upperarm01.L', 'lowerarm01.L', 'wrist.L', 'finger3-1.L',
    'upperleg01.L', 'lowerleg01.L', 'foot.L',
)


def list_kept_bones():
    bones = list(SPINE_BONES)
    for side in 'LR':
        bones += [f'{bone}.{side}' for bone in LIMB_BONES]
        bones += [f'finger{finger}-{joint}.{side}' for finger in range(1, 6) for joint in range(1, 4)]
    return bones


KEPT_BONES = list_kept_bones()


def load_obj(path):
    vertices = []
    uvs = []
    triangles_by_group = {}
    group = 'default'
    for line in path.read_text(encoding='utf8').splitlines():
        fields = line.split()
        if not fields:
            continue
        if fields[0] == 'v':
            vertices.append([float(value) for value in fields[1:4]])
        elif fields[0] == 'vt':
            uvs.append([float(value) for value in fields[1:3]])
        elif fields[0] == 'g':
            group = fields[1] if len(fields) > 1 else 'default'
        elif fields[0] == 'f':
            corners = [tuple(int(index) - 1 for index in corner.split('/')[:2]) for corner in fields[1:]]
            for i in range(1, len(corners) - 1):
                triangles_by_group.setdefault(group, []).append((corners[0], corners[i], corners[i + 1]))
    return np.array(vertices), np.array(uvs), triangles_by_group


def load_json(path):
    return json.loads(path.read_text(encoding='utf8'))


def apply_morph(vertices, name, amount):
    for line in (MAKEHUMAN / f'{name}.target').read_text(encoding='utf8').splitlines():
        if line.startswith('#') or not line.strip():
            continue
        index, x, y, z = line.split()
        vertices[int(index)] += amount * np.array([float(x), float(y), float(z)])


def normalized(vectors):
    return vectors / np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-12)


class Skeleton:
    def __init__(self, vertices):
        definition = load_json(MAKEHUMAN / 'default.mhskel')
        self.bones = definition['bones']
        self.joints = definition['joints']
        self.vertices = vertices
        self.order = []
        for bone in KEPT_BONES:
            self.add_with_parents(bone)
        self.index = {bone: i for i, bone in enumerate(self.order)}
        self.heads = np.array([self.head_of(bone) for bone in self.order])

    def nearest_kept(self, bone):
        while bone not in KEPT_BONES:
            bone = self.bones[bone]['parent']
        return bone

    def parent_of(self, bone):
        parent = self.bones[bone]['parent']
        return self.nearest_kept(parent) if parent else None

    def add_with_parents(self, bone):
        if bone in self.order:
            return
        parent = self.parent_of(bone)
        if parent is not None:
            self.add_with_parents(parent)
        self.order.append(bone)

    def head_of(self, bone):
        return self.vertices[self.joints[self.bones[bone]['head']]].mean(0)

    def load_skin_weights(self):
        weights = np.zeros((len(self.vertices), len(self.order)))
        for bone, influences in load_json(MAKEHUMAN / 'default_weights.mhw')['weights'].items():
            column = self.index[self.nearest_kept(bone)]
            for vertex, weight in influences:
                weights[int(vertex), column] += weight
        weights[weights.sum(1) < 1e-6, self.index['head']] = 1
        weights /= weights.sum(1, keepdims=True)
        return weights


def create_part(name, texture, positions, uvs, triangles, weights, **material):
    normals = smooth_normals(positions, triangles)
    remap = {}
    indices = []
    position_indices = []
    uv_indices = []
    for triangle in triangles:
        for corner in triangle:
            if corner not in remap:
                remap[corner] = len(position_indices)
                position_indices.append(corner[0])
                uv_indices.append(corner[1])
            indices.append(remap[corner])
    return dict(
        name=name,
        texture=texture,
        positions=positions[position_indices],
        normals=normals[position_indices],
        uvs=uvs[uv_indices],
        weights=weights[position_indices],
        indices=np.array(indices, np.uint32),
        material=material,
    )


def smooth_normals(positions, triangles):
    normals = np.zeros_like(positions)
    corners = np.array([[corner[0] for corner in triangle] for triangle in triangles])
    first_edges = positions[corners[:, 1]] - positions[corners[:, 0]]
    second_edges = positions[corners[:, 2]] - positions[corners[:, 0]]
    face_normals = np.cross(first_edges, second_edges)
    for k in range(3):
        np.add.at(normals, corners[:, k], face_normals)
    return normalized(normals)


def load_clothes_fit(path, vertices):
    bindings = []
    scale = np.ones(3)
    in_vertex_list = False
    for line in path.read_text(encoding='utf8').splitlines():
        fields = line.split()
        if not fields or fields[0].startswith('#'):
            continue
        if fields[0] in ('x_scale', 'y_scale', 'z_scale'):
            axis = 'xyz'.index(fields[0][0])
            first = vertices[int(fields[1])][axis]
            second = vertices[int(fields[2])][axis]
            scale[axis] = abs(first - second) / float(fields[3])
        elif fields[0] == 'verts':
            in_vertex_list = True
        elif in_vertex_list:
            if len(fields) == 1 and fields[0].isdigit():
                bindings.append(((int(fields[0]),) * 3, (1, 0, 0), (0, 0, 0)))
            elif len(fields) == 9:
                anchors = tuple(map(int, fields[:3]))
                barycentric = tuple(map(float, fields[3:6]))
                offset = tuple(map(float, fields[6:9]))
                bindings.append((anchors, barycentric, offset))
            else:
                break
    return bindings, scale


def create_clothes(name, folder, stem, texture, vertices, body_weights, **material):
    _, uvs, groups = load_obj(MAKEHUMAN / folder / f'{stem}.obj')
    bindings, scale = load_clothes_fit(MAKEHUMAN / folder / f'{stem}.mhclo', vertices)
    positions = np.zeros((len(bindings), 3))
    weights = np.zeros((len(bindings), body_weights.shape[1]))
    for i, (anchors, barycentric, offset) in enumerate(bindings):
        for k in range(3):
            positions[i] += barycentric[k] * vertices[anchors[k]]
            weights[i] += max(barycentric[k], 0) * body_weights[anchors[k]]
        positions[i] += np.array(offset) * scale
    weights /= np.maximum(weights.sum(1, keepdims=True), 1e-9)
    triangles = [triangle for group in groups.values() for triangle in group]
    return create_part(name, texture, positions, uvs, triangles, weights, **material)


def encode_png(image):
    buffer = io.BytesIO()
    image.save(buffer, 'PNG', optimize=True)
    return buffer.getvalue(), 'image/png'


def encode_jpeg(image, quality):
    buffer = io.BytesIO()
    image.convert('RGB').save(buffer, 'JPEG', quality=quality)
    return buffer.getvalue(), 'image/jpeg'


def load_tinted(path, tint, size):
    image = Image.open(MAKEHUMAN / path).convert('RGBA').resize((size, size), Image.LANCZOS)
    pixels = np.asarray(image).astype(np.float32).copy()
    pixels[..., :3] *= np.array(tint)
    return Image.fromarray(np.clip(pixels, 0, 255).astype(np.uint8))


def create_tanned_skin():
    path = MAKEHUMAN / 'skins/young_asian_male/young_lightskinned_male_diffuse3.png'
    image = Image.open(path).convert('RGB').resize((2048, 2048), Image.LANCZOS)
    pixels = np.asarray(image).astype(np.float32) / 255
    pixels = (pixels ** 1.25) * np.array([.86, .72, .62], np.float32)
    return Image.fromarray((np.clip(pixels, 0, 1) * 255).astype(np.uint8))


def create_shorts_texture():
    size = SHORTS_TEXTURE_SIZE
    image = Image.new('RGB', (size, size), (24, 44, 58))
    draw = ImageDraw.Draw(image)
    draw.rectangle((0, 0, size, 70), fill=(18, 32, 43))
    stripes = ((690, (196, 186, 164), 26), (735, (161, 74, 48), 62), (820, (196, 186, 164), 14))
    for top, color, height in stripes:
        draw.rectangle((0, top, size, top + height), fill=color)
    pixels = np.asarray(image).astype(np.float32)
    rows, columns = np.mgrid[0:size, 0:size]
    weave = .93 + .05 * np.sin(columns * 1.6) * np.sin(rows * 1.6)
    grain = np.random.default_rng(4).normal(0, .025, (size, size))
    pixels *= (weave + grain)[..., None]
    return Image.fromarray(np.clip(pixels, 0, 255).astype(np.uint8))


def create_boardshorts(helper_triangles, vertices, weights, skeleton):
    hip = skeleton.head_of('upperleg01.L')
    knee = skeleton.head_of('lowerleg01.L')
    waist_y = hip[1] + .95
    hem_y = knee[1] + (hip[1] - knee[1]) * .30
    triangles = [
        triangle for triangle in helper_triangles
        if all(hem_y - .12 <= vertices[corner[0]][1] <= waist_y + .12 for corner in triangle)
    ]
    normals = accumulate_normals(vertices, triangles)
    positions = vertices.copy()
    uvs = np.zeros((len(vertices), 2))
    for i in sorted({corner[0] for triangle in triangles for corner in triangle}):
        point = vertices[i]
        drop = np.clip((waist_y - point[1]) / (waist_y - hem_y), 0, 1)
        flared = point + normals[i] * (.07 + .17 * drop ** 1.5)
        flared[1] = np.clip(flared[1], hem_y, waist_y)
        positions[i] = flared
        is_above_crotch = point[1] > hip[1] - .7
        center_x = 0 if is_above_crotch else np.sign(point[0]) * abs(hip[0]) * 1.05
        uvs[i] = [.5 + np.arctan2(point[0] - center_x, point[2]) / (2 * np.pi), drop]
    welded = [tuple((corner[0], corner[0]) for corner in triangle) for triangle in triangles]
    texture = encode_jpeg(create_shorts_texture(), 88)
    return create_part('Boardshorts', texture, positions, uvs, welded, weights, rough=.7, double=True)


def accumulate_normals(vertices, triangles):
    normals = np.zeros_like(vertices)
    for triangle in triangles:
        a, b, c = [corner[0] for corner in triangle]
        face_normal = np.cross(vertices[b] - vertices[a], vertices[c] - vertices[a])
        for index in (a, b, c):
            normals[index] += face_normal
    return normalized(normals)


def create_parts(vertices, uvs, groups, skeleton):
    weights = skeleton.load_skin_weights()
    hair = encode_png(load_tinted('hair/short02/short02_diffuse.png', (.5, .42, .36), 1024))
    eyebrows = encode_png(load_tinted('eyebrows/eyebrow001/eyebrow001.png', (.5, .45, .4), 256))
    eyelashes = encode_png(load_tinted('eyelashes/eyelashes01/eyelashes01.png', (.4, .4, .4), 256))
    iris = Image.open(MAKEHUMAN / 'eyes/materials/brown_eye.png').convert('RGBA').resize((512, 512))
    fit = (vertices, weights)
    return [
        create_part('Body', encode_jpeg(create_tanned_skin(), 91), vertices, uvs, groups['body'], weights, rough=.52),
        create_boardshorts(groups['helper-tights'], vertices, weights, skeleton),
        create_clothes('Hair', 'hair/short02', 'short02', hair, *fit, rough=.42, double=True, mask=.42),
        create_clothes(
            'Eyebrows', 'eyebrows/eyebrow001', 'eyebrow001', eyebrows, *fit, rough=.8, double=True, blend=True
        ),
        create_clothes(
            'Eyelashes', 'eyelashes/eyelashes01', 'eyelashes01', eyelashes, *fit, rough=.8, double=True, blend=True
        ),
        create_clothes('Eyes', 'eyes/high-poly', 'high-poly', encode_png(iris), *fit, rough=.12, mask=.5),
    ]


class GlbWriter:
    def __init__(self):
        self.blob = bytearray()
        self.views = []
        self.accessors = []
        self.nodes = []
        self.meshes = []
        self.materials = []
        self.images = []
        self.textures = []

    def pad_blob(self):
        while len(self.blob) % 4:
            self.blob.append(0)

    def add_view(self, data, target=None):
        self.pad_blob()
        view = dict(buffer=0, byteOffset=len(self.blob), byteLength=len(data))
        if target:
            view['target'] = target
        self.blob.extend(data)
        self.views.append(view)
        return len(self.views) - 1

    def add_accessor(self, array, component_type, element_type, target=None, with_bounds=False):
        view = self.add_view(array.tobytes(), target)
        accessor = dict(bufferView=view, componentType=component_type, count=len(array), type=element_type)
        if with_bounds:
            accessor['min'] = array.min(0).tolist()
            accessor['max'] = array.max(0).tolist()
        self.accessors.append(accessor)
        return len(self.accessors) - 1

    def add_vertices(self, array, element_type, with_bounds=False):
        return self.add_accessor(array.astype(np.float32), GL_FLOAT, element_type, GL_ARRAY_BUFFER, with_bounds)

    def add_joint_nodes(self, skeleton, heads):
        for bone in skeleton.order:
            parent = skeleton.parent_of(bone)
            parent_head = heads[skeleton.index[parent]] if parent else 0
            translation = heads[skeleton.index[bone]] - parent_head
            name = bone.replace('.', '_').replace('-', '_')
            self.nodes.append(dict(name=name, translation=translation.tolist(), children=[]))
        for bone in skeleton.order:
            parent = skeleton.parent_of(bone)
            if parent:
                self.nodes[skeleton.index[parent]]['children'].append(skeleton.index[bone])
        for node in self.nodes:
            if not node['children']:
                del node['children']

    def add_inverse_bind_matrices(self, heads):
        matrices = np.tile(np.eye(4, dtype=np.float32), (len(heads), 1, 1))
        matrices[:, 3, :3] = -heads
        return self.add_accessor(matrices.reshape(-1, 16), GL_FLOAT, 'MAT4')

    def add_material(self, part):
        data, mime_type = part['texture']
        self.images.append(dict(bufferView=self.add_view(data), mimeType=mime_type))
        self.textures.append(dict(source=len(self.images) - 1, sampler=0))
        options = part['material']
        material = dict(
            name=part['name'],
            pbrMetallicRoughness=dict(
                baseColorTexture=dict(index=len(self.textures) - 1),
                metallicFactor=0,
                roughnessFactor=options['rough'],
            ),
        )
        if options.get('double'):
            material['doubleSided'] = True
        if options.get('mask'):
            material['alphaMode'] = 'MASK'
            material['alphaCutoff'] = options['mask']
        if options.get('blend'):
            material['alphaMode'] = 'BLEND'
        self.materials.append(material)
        return len(self.materials) - 1

    def add_skinned_mesh(self, part):
        joints, weights = strongest_influences(part['weights'])
        uvs = part['uvs'].copy()
        if part['name'] != 'Boardshorts':
            uvs[:, 1] = 1 - uvs[:, 1]
        primitive = dict(
            material=self.add_material(part),
            indices=self.add_accessor(part['indices'], GL_UNSIGNED_INT, 'SCALAR', GL_ELEMENT_ARRAY_BUFFER),
            attributes=dict(
                POSITION=self.add_vertices(part['positions'], 'VEC3', with_bounds=True),
                NORMAL=self.add_vertices(part['normals'], 'VEC3'),
                TEXCOORD_0=self.add_vertices(uvs, 'VEC2'),
                JOINTS_0=self.add_accessor(joints.astype(np.uint8), GL_UNSIGNED_BYTE, 'VEC4', GL_ARRAY_BUFFER),
                WEIGHTS_0=self.add_vertices(weights, 'VEC4'),
            ),
        )
        self.meshes.append(dict(name=part['name'], primitives=[primitive]))
        self.nodes.append(dict(name=part['name'], mesh=len(self.meshes) - 1, skin=0))
        return len(self.nodes) - 1

    def build_document(self, scene_nodes, joint_count, root_joint, inverse_bind_matrices):
        skin = dict(joints=list(range(joint_count)), inverseBindMatrices=inverse_bind_matrices, skeleton=root_joint)
        return dict(
            asset=dict(
                version='2.0',
                generator='ocean-rider build-character.py',
                copyright='CC0 - MakeHuman community assets',
            ),
            scene=0,
            scenes=[dict(nodes=scene_nodes)],
            nodes=self.nodes,
            meshes=self.meshes,
            materials=self.materials,
            textures=self.textures,
            images=self.images,
            samplers=[dict(magFilter=9729, minFilter=9987, wrapS=10497, wrapT=10497)],
            skins=[skin],
            accessors=self.accessors,
            bufferViews=self.views,
        )

    def write(self, path, document):
        self.pad_blob()
        document['buffers'] = [dict(byteLength=len(self.blob))]
        text = json.dumps(document, separators=(',', ':')).encode()
        text += b' ' * (-len(text) % 4)
        header = struct.pack('<III', GLB_MAGIC, 2, 28 + len(text) + len(self.blob))
        json_header = struct.pack('<II', len(text), GLB_JSON_CHUNK)
        binary_header = struct.pack('<II', len(self.blob), GLB_BINARY_CHUNK)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(header + json_header + text + binary_header + bytes(self.blob))


def strongest_influences(weights):
    joints = np.argsort(-weights, 1)[:, :4]
    strongest = np.take_along_axis(weights, joints, 1)
    strongest /= strongest.sum(1, keepdims=True)
    joints[strongest <= 0] = 0
    return joints, strongest


def write_character(parts, skeleton, heads):
    writer = GlbWriter()
    writer.add_joint_nodes(skeleton, heads)
    inverse_bind_matrices = writer.add_inverse_bind_matrices(heads)
    mesh_nodes = [writer.add_skinned_mesh(part) for part in parts]
    root = skeleton.index['root']
    document = writer.build_document([root] + mesh_nodes, len(skeleton.order), root, inverse_bind_matrices)
    writer.write(OUT, document)


def print_summary(parts, skeleton, heads):
    size = f'{OUT.stat().st_size / 1e6:.1f} MB'
    height = f'height {parts[0]["positions"][:, 1].max():.2f} m'
    print(OUT.name, size, height, [(part['name'], len(part['positions'])) for part in parts])
    for bone in REPORTED_BONES:
        print(bone, heads[skeleton.index[bone]].round(3))


def main():
    vertices, uvs, groups = load_obj(MAKEHUMAN / 'base.obj')
    for name, amount in MORPHS:
        apply_morph(vertices, name, amount)
    skeleton = Skeleton(vertices)
    parts = create_parts(vertices, uvs, groups, skeleton)
    ground = np.array([0, parts[0]['positions'][:, 1].min(), 0])
    for part in parts:
        part['positions'] = (part['positions'] - ground) * METRES_PER_UNIT
    heads = (skeleton.heads - ground) * METRES_PER_UNIT
    write_character(parts, skeleton, heads)
    print_summary(parts, skeleton, heads)


if __name__ == '__main__':
    main()
