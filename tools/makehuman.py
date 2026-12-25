import json
from pathlib import Path

import numpy as np

CACHE = Path(__file__).resolve().parent.parent / '.asset-cache/mh'
METRES_PER_UNIT = .1

SPINE_BONES = (
    'root', 'pelvis.L', 'pelvis.R', 'spine05', 'spine04', 'spine03', 'spine02', 'spine01',
    'neck01', 'neck02', 'neck03', 'head',
)
LIMB_BONES = (
    'clavicle', 'shoulder01', 'upperarm01', 'upperarm02', 'lowerarm01', 'lowerarm02', 'wrist',
    'upperleg01', 'upperleg02', 'lowerleg01', 'lowerleg02', 'foot',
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


def load_morph(name):
    rows = [
        [float(value) for value in line.split()]
        for line in (CACHE / f'{name}.target').read_text(encoding='utf8').splitlines()
        if line.strip() and not line.startswith('#')
    ]
    table = np.array(rows).reshape(-1, 4)
    return table[:, 0].astype(int), table[:, 1:]


def normalized(vectors):
    return vectors / np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-12)


def smooth_normals(positions, corners):
    normals = np.zeros_like(positions)
    first_edges = positions[corners[:, 1]] - positions[corners[:, 0]]
    second_edges = positions[corners[:, 2]] - positions[corners[:, 0]]
    face_normals = np.cross(first_edges, second_edges)
    for k in range(3):
        np.add.at(normals, corners[:, k], face_normals)
    return normalized(normals)


class Skeleton:
    def __init__(self, vertices):
        definition = load_json(CACHE / 'default.mhskel')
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
        for bone, influences in load_json(CACHE / 'default_weights.mhw')['weights'].items():
            column = self.index[self.nearest_kept(bone)]
            for vertex, weight in influences:
                weights[int(vertex), column] += weight
        weights[weights.sum(1) < 1e-6, self.index['head']] = 1
        weights /= weights.sum(1, keepdims=True)
        return weights


class Body:
    def __init__(self, base_mesh, morphs, hip_height=None):
        vertices, self.uvs, self.groups = base_mesh
        self.vertices = vertices.copy()
        for name, amount in morphs:
            indices, offsets = load_morph(name)
            self.vertices[indices] += amount * offsets
        skin = sorted({corner[0] for triangle in self.groups['body'] for corner in triangle})
        self.vertices[:, 1] -= self.vertices[skin, 1].min()
        self.vertices *= METRES_PER_UNIT
        if hip_height:
            self.vertices *= hip_height / self.hip_height
        self.skeleton = Skeleton(self.vertices)
        self.weights = self.skeleton.load_skin_weights()

    @property
    def hip_height(self):
        return Skeleton(self.vertices).head_of('upperleg01.L')[1]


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
            elif bindings:
                break
    return bindings, scale


def fit_to_body(folder, stem, body):
    _, uvs, groups = load_obj(CACHE / folder / f'{stem}.obj')
    bindings, scale = load_clothes_fit(CACHE / folder / f'{stem}.mhclo', body.vertices)
    positions = np.zeros((len(bindings), 3))
    weights = np.zeros((len(bindings), body.weights.shape[1]))
    for i, (anchors, barycentric, offset) in enumerate(bindings):
        for k in range(3):
            positions[i] += barycentric[k] * body.vertices[anchors[k]]
            weights[i] += max(barycentric[k], 0) * body.weights[anchors[k]]
        positions[i] += np.array(offset) * scale
    weights /= np.maximum(weights.sum(1, keepdims=True), 1e-9)
    triangles = [triangle for group in groups.values() for triangle in group]
    return positions, uvs, triangles, weights
