import io
import json
import struct

import numpy as np

MAGIC = 0x46546C67
JSON_CHUNK = 0x4E4F534A
BINARY_CHUNK = 0x004E4942
UNSIGNED_BYTE = 5121
UNSIGNED_SHORT = 5123
UNSIGNED_INT = 5125
FLOAT = 5126
ARRAY_BUFFER = 34962
ELEMENT_ARRAY_BUFFER = 34963


def encode_webp(image, quality):
    buffer = io.BytesIO()
    image.save(buffer, 'WEBP', quality=quality, method=6, alpha_quality=90)
    return buffer.getvalue()


def strongest_influences(weights):
    joints = np.argsort(-weights, 1)[:, :4]
    strongest = np.take_along_axis(weights, joints, 1)
    strongest /= strongest.sum(1, keepdims=True)
    joints[strongest <= 0] = 0
    levels = np.round(strongest * 255).astype(int)
    levels[:, 0] += 255 - levels.sum(1)
    return joints.astype(np.uint8), levels.astype(np.uint8)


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
        self.texture_of = {}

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

    def add_accessor(self, array, component_type, element_type, target=None, **options):
        view = self.add_view(array.tobytes(), target)
        accessor = dict(bufferView=view, componentType=component_type, count=len(array), type=element_type)
        if options.get('with_bounds'):
            accessor['min'] = array.min(0).tolist()
            accessor['max'] = array.max(0).tolist()
        if options.get('is_normalized'):
            accessor['normalized'] = True
        self.accessors.append(accessor)
        return len(self.accessors) - 1

    def add_vertices(self, array, element_type, **options):
        return self.add_accessor(array.astype(np.float32), FLOAT, element_type, ARRAY_BUFFER, **options)

    def add_indices(self, indices):
        is_short = indices.max() < 65535
        array = indices.astype(np.uint16 if is_short else np.uint32)
        return self.add_accessor(array, UNSIGNED_SHORT if is_short else UNSIGNED_INT, 'SCALAR', ELEMENT_ARRAY_BUFFER)

    def add_joint_nodes(self, skeleton):
        for bone in skeleton.order:
            parent = skeleton.parent_of(bone)
            parent_head = skeleton.heads[skeleton.index[parent]] if parent else 0
            translation = skeleton.heads[skeleton.index[bone]] - parent_head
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
        return self.add_accessor(matrices.reshape(-1, 16), FLOAT, 'MAT4')

    def add_texture(self, data):
        if data not in self.texture_of:
            self.images.append(dict(bufferView=self.add_view(data), mimeType='image/webp'))
            source = dict(source=len(self.images) - 1)
            self.textures.append(dict(sampler=0, extensions=dict(EXT_texture_webp=source)))
            self.texture_of[data] = len(self.textures) - 1
        return dict(index=self.texture_of[data])

    def add_material(self, part):
        surface = dict(metallicFactor=0, roughnessFactor=part.get('roughness', .8))
        if 'texture' in part:
            surface['baseColorTexture'] = self.add_texture(part['texture'])
        material = dict(name=part['name'], pbrMetallicRoughness=surface)
        if 'normal_map' in part:
            material['normalTexture'] = self.add_texture(part['normal_map'])
        if part.get('is_double_sided'):
            material['doubleSided'] = True
        if part.get('alpha_cutoff'):
            material['alphaMode'] = 'MASK'
            material['alphaCutoff'] = part['alpha_cutoff']
        if part.get('is_blended'):
            material['alphaMode'] = 'BLEND'
        self.materials.append(material)
        return len(self.materials) - 1

    def add_skinned_mesh(self, part):
        joints, weights = strongest_influences(part['weights'])
        attributes = dict(
            POSITION=self.add_vertices(part['positions'], 'VEC3', with_bounds=True),
            NORMAL=self.add_vertices(part['normals'], 'VEC3'),
            JOINTS_0=self.add_accessor(joints, UNSIGNED_BYTE, 'VEC4', ARRAY_BUFFER),
            WEIGHTS_0=self.add_accessor(weights, UNSIGNED_BYTE, 'VEC4', ARRAY_BUFFER, is_normalized=True),
        )
        if 'uvs' in part:
            attributes['TEXCOORD_0'] = self.add_vertices(part['uvs'], 'VEC2')
        if 'hems' in part:
            attributes['_HEM'] = self.add_vertices(part['hems'], 'SCALAR')
        primitive = dict(
            material=self.add_material(part),
            indices=self.add_indices(part['indices']),
            attributes=attributes,
        )
        self.meshes.append(dict(name=part['name'], primitives=[primitive]))
        self.nodes.append(dict(name=part['name'], mesh=len(self.meshes) - 1, skin=0))
        return len(self.nodes) - 1

    def build_document(self, scene_nodes, skeleton, inverse_bind_matrices):
        root = skeleton.index['root']
        joints = list(range(len(skeleton.order)))
        return dict(
            asset=dict(
                version='2.0',
                generator='ocean-rider build-character.py',
                copyright='CC0 - MakeHuman community assets',
            ),
            extensionsUsed=['EXT_texture_webp'],
            extensionsRequired=['EXT_texture_webp'],
            scene=0,
            scenes=[dict(nodes=[root, *scene_nodes])],
            nodes=self.nodes,
            meshes=self.meshes,
            materials=self.materials,
            textures=self.textures,
            images=self.images,
            samplers=[dict(magFilter=9729, minFilter=9987, wrapS=10497, wrapT=10497)],
            skins=[dict(joints=joints, inverseBindMatrices=inverse_bind_matrices, skeleton=root)],
            accessors=self.accessors,
            bufferViews=self.views,
        )

    def write(self, path, document):
        self.pad_blob()
        document['buffers'] = [dict(byteLength=len(self.blob))]
        text = json.dumps(document, separators=(',', ':')).encode()
        text += b' ' * (-len(text) % 4)
        header = struct.pack('<III', MAGIC, 2, 28 + len(text) + len(self.blob))
        json_header = struct.pack('<II', len(text), JSON_CHUNK)
        binary_header = struct.pack('<II', len(self.blob), BINARY_CHUNK)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(header + json_header + text + binary_header + bytes(self.blob))


def write_character(path, parts, skeleton):
    writer = GlbWriter()
    writer.add_joint_nodes(skeleton)
    inverse_bind_matrices = writer.add_inverse_bind_matrices(skeleton.heads)
    mesh_nodes = [writer.add_skinned_mesh(part) for part in parts]
    writer.write(path, writer.build_document(mesh_nodes, skeleton, inverse_bind_matrices))
