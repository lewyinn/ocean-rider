import numpy as np

from makehuman import smooth_normals

SMOOTHING_PASSES = 9
DRAPE_PASSES = 4
CLEARANCE = .009

HEM_HEIGHT = .915
COLLAR = dict(z=.008, radius=.08, highest=1.5)
ARM = dict(x=.213, y=1.412, along=(.65, -.763), outward=(.763, .65), inner=-.085)
TEE_SLEEVE = .17
TANK_NECK = dict(half_width=.105, height=1.475, front=.15, back=.085)
TANK_ARMHOLE = dict(inner=-.05, reach=.004)

SKIRT = dict(waist=1.03, hem=.52)
SHORTS = dict(waist_above_hip=.095, margin=.012, narrow=.007, flare=.017, crotch_below_hip=.07)


def sleeve_coordinates(points):
    out_x = np.abs(points[:, 0]) - ARM['x']
    out_y = points[:, 1] - ARM['y']
    outward = out_x * ARM['outward'][0] + out_y * ARM['outward'][1]
    along = out_x * ARM['along'][0] + out_y * ARM['along'][1]
    return outward, along


def distance_inside_tee(points):
    x, y, z = points.T
    outward, along = sleeve_coordinates(points)
    collar = np.hypot(x, z - COLLAR['z']) - COLLAR['radius']
    top = np.where(y > 1.4, np.minimum(collar, COLLAR['highest'] - y), 1)
    torso = np.minimum(y - HEM_HEIGHT, top)
    is_sleeve = (outward > ARM['inner']) & (along > 0)
    return np.where(is_sleeve, TEE_SLEEVE - along, torso)


def distance_inside_tank(points):
    x, y, z = points.T
    outward, along = sleeve_coordinates(points)
    neck = TANK_NECK
    drop = np.where(z > .01, neck['front'], neck['back'])
    from_neck = (np.hypot(x / neck['half_width'], (y - neck['height']) / drop) - 1) * .1
    is_above_neckline = (y > neck['height']) & (np.abs(x) < neck['half_width'])
    from_neck = np.where(is_above_neckline, -.02, from_neck)
    armhole = np.where(y > 1.2, TANK_ARMHOLE['inner'] + TANK_ARMHOLE['reach'] - outward, 1)
    is_arm = (outward > ARM['inner']) & (along > .02)
    return np.where(is_arm, -along, np.minimum.reduce([y - HEM_HEIGHT, from_neck, armhole]))


def looseness_of_tee(points):
    x, y, z = points.T
    outward, along = sleeve_coordinates(points)
    drop = np.clip((1.42 - y) / (1.42 - HEM_HEIGHT), 0, 1)
    waist = .02 * np.exp(-(((y - 1.09) / .12) ** 2))
    is_sleeve = (outward > ARM['inner']) & (along > 0)
    return np.where(is_sleeve, .013, .009 + .015 * drop + waist)


def looseness_of_tank(points):
    y = points[:, 1]
    drop = np.clip((1.42 - y) / (1.42 - HEM_HEIGHT), 0, 1)
    return .005 + .012 * drop + .01 * np.exp(-(((y - 1.09) / .12) ** 2))


def list_edges(triangles):
    edges = np.concatenate([triangles[:, [0, 1]], triangles[:, [1, 2]], triangles[:, [2, 0]]])
    return np.unique(np.sort(edges, 1), axis=0)


def reach_over_neighbours(values, edges):
    widest = values.copy()
    for _ in range(DRAPE_PASSES):
        reached = widest.copy()
        np.maximum.at(reached, edges[:, 0], widest[edges[:, 1]])
        np.maximum.at(reached, edges[:, 1], widest[edges[:, 0]])
        widest = reached
    return smooth_out(widest[:, None], edges, DRAPE_PASSES)[:, 0]


def smooth_out(points, edges, passes):
    neighbour_count = np.bincount(edges.ravel(), minlength=len(points))[:, None]
    smoothed = points.copy()
    for _ in range(passes):
        total = np.zeros_like(smoothed)
        np.add.at(total, edges[:, 0], smoothed[edges[:, 1]])
        np.add.at(total, edges[:, 1], smoothed[edges[:, 0]])
        smoothed = (smoothed + total / neighbour_count) / 2
    return smoothed


def cut_from_body(name, body, reference, distance_inside, looseness):
    corners = np.array([[corner[0] for corner in triangle] for triangle in body.groups['body']])
    inside = distance_inside(reference.vertices)
    corners = corners[(inside[corners] > 0).any(1)]
    sources, triangles = np.unique(corners, return_inverse=True)
    triangles = triangles.reshape(-1, 3)
    skin = body.vertices[sources]
    edges = list_edges(triangles)
    smooth = smooth_out(skin, edges, SMOOTHING_PASSES)
    normals = smooth_normals(smooth, triangles)
    sunken = ((skin - smooth) * normals).sum(1)
    offset = np.maximum(looseness(reference.vertices[sources]), sunken + CLEARANCE)
    offset = reach_over_neighbours(offset, edges)
    positions = smooth + normals * offset[:, None]
    return dict(
        name=name,
        positions=positions,
        normals=smooth_normals(positions, triangles),
        weights=body.weights[sources],
        hems=inside[sources],
        indices=triangles.ravel(),
        is_double_sided=True,
    )


def create_tee(body, reference):
    return cut_from_body('Tee', body, reference, distance_inside_tee, looseness_of_tee)


def create_tank(body, reference):
    return cut_from_body('Tank', body, reference, distance_inside_tank, looseness_of_tank)


def pick_helper(body, group, low, high):
    corners = np.array([[corner[0] for corner in triangle] for triangle in body.groups[group]])
    heights = body.vertices[corners][:, :, 1]
    corners = corners[((heights >= low) & (heights <= high)).all(1)]
    sources, triangles = np.unique(corners, return_inverse=True)
    return sources, triangles.reshape(-1, 3)


def around(points, centre_x):
    return .5 + np.arctan2(points[:, 0] - centre_x, points[:, 2]) / (2 * np.pi)


def create_shorts(body, length):
    hip = body.skeleton.head_of('upperleg01.L')
    knee = body.skeleton.head_of('lowerleg01.L')
    waist = hip[1] + SHORTS['waist_above_hip']
    hem = hip[1] - (hip[1] - knee[1]) * length
    margin = SHORTS['margin']
    sources, triangles = pick_helper(body, 'helper-tights', hem - margin, waist + margin)
    points = body.vertices[sources]
    drop = np.clip((waist - points[:, 1]) / (waist - hem), 0, 1)
    flare = SHORTS['narrow'] + SHORTS['flare'] * drop ** 1.5
    positions = points + smooth_normals(points, triangles) * flare[:, None]
    positions[:, 1] = np.clip(positions[:, 1], hem, waist)
    is_leg = points[:, 1] < hip[1] - SHORTS['crotch_below_hip']
    centre_x = np.where(is_leg, np.sign(points[:, 0]) * abs(hip[0]) * 1.05, 0)
    return dict(
        name='Shorts',
        positions=positions,
        normals=smooth_normals(positions, triangles),
        weights=body.weights[sources],
        uvs=np.stack([around(points, centre_x), drop], 1),
        indices=triangles.ravel(),
        is_double_sided=True,
    )


def create_skirt(body):
    waist = SKIRT['waist']
    hem = SKIRT['hem']
    sources, triangles = pick_helper(body, 'helper-skirt', hem - .06, waist + .06)
    points = body.vertices[sources]
    drop = np.clip((waist - points[:, 1]) / (waist - hem), 0, 1)
    angle = np.arctan2(points[:, 0], points[:, 2])
    pleat = 1 + drop * .035 * np.sin(angle * 11)
    positions = points.copy()
    positions[:, [0, 2]] *= pleat[:, None]
    positions += smooth_normals(points, triangles) * (.006 + .012 * drop)[:, None]
    return dict(
        name='Skirt',
        positions=positions,
        normals=smooth_normals(positions, triangles),
        weights=body.weights[sources],
        uvs=np.stack([around(points, 0), drop], 1),
        hems=np.minimum(points[:, 1] - hem, waist - points[:, 1]),
        indices=triangles.ravel(),
        is_double_sided=True,
    )
