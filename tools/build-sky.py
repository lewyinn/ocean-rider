import json
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / '.asset-cache/hdr'
OUT = ROOT / 'public/assets/sky'

SKIES = {
    'sunset': ('wasteland_clouds_puresky', (.89, -.46)),
    'overcast': ('kloofendal_overcast_puresky', (.5, -.86)),
    'storm': ('overcast_soil_puresky', (-.5, -.86)),
}

WIDTH = 4096
HEIGHT = 2048
SUN_SEARCH_BLOCK = 8
SUN_DISC_DEGREES = 4
DEGREES_BELOW_HORIZON = 3
ENV_WIDTH = 512
ENV_HEIGHT = 256
RLE_RUN_LENGTH = 128


def write_hdr(path, image):
    height, width = image.shape[:2]
    with open(path, 'wb') as file:
        file.write(f'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y {height} +X {width}\n'.encode())
        for row in encode_rgbe(image):
            file.write(bytes((2, 2, width >> 8, width & 255)))
            for channel in range(4):
                write_literal_runs(file, row[:, channel].tobytes())


def encode_rgbe(image):
    brightest = image.max(2)
    exponent = np.ceil(np.log2(np.maximum(brightest, 1e-9)))
    scale = 255.99 / 2.0 ** exponent
    encoded = np.zeros(image.shape[:2] + (4,), np.uint8)
    encoded[..., :3] = np.clip(image * scale[..., None], 0, 255)
    encoded[..., 3] = np.where(brightest > 1e-9, exponent + 128, 0)
    return encoded


def write_literal_runs(file, data):
    for start in range(0, len(data), RLE_RUN_LENGTH):
        run = data[start:start + RLE_RUN_LENGTH]
        file.write(bytes((len(run),)) + run)


def read_hdri(path):
    command = ['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'rawvideo', '-pix_fmt', 'gbrpf32le', '-']
    raw = subprocess.run(command, capture_output=True, check=True).stdout
    planes_gbr = np.frombuffer(raw, np.float32).reshape(3, HEIGHT, WIDTH)
    return planes_gbr[[2, 0, 1]].transpose(1, 2, 0).copy()


def find_sun_pixel(image):
    block = SUN_SEARCH_BLOCK
    luminance = image @ np.array([.2126, .7152, .0722], np.float32)
    blocks = luminance.reshape(HEIGHT // block, block, WIDTH // block, block).mean((1, 3))
    upper_sky = blocks[:HEIGHT // 16 + 2]
    row, column = np.unravel_index(upper_sky.argmax(), upper_sky.shape)
    return (column + .5) * block, (row + .5) * block


def rotate_to_azimuth(image, sun_x, azimuth):
    wanted_u = np.arctan2(azimuth[1], azimuth[0]) / (2 * np.pi) + .5
    shift = int(round(wanted_u * WIDTH - sun_x))
    return np.roll(image, shift, 1)


def sun_direction(azimuth, elevation):
    length = np.hypot(*azimuth)
    return [
        azimuth[0] / length * np.cos(elevation),
        np.sin(elevation),
        azimuth[1] / length * np.cos(elevation),
    ]


def degrees_from_sun(sun, polar):
    azimuth = ((np.arange(WIDTH) + .5) / WIDTH - .5) * 2 * np.pi
    horizontal = np.sin(polar)[:, None] * (np.cos(azimuth) * sun[0] + np.sin(azimuth) * sun[2])
    cosine = horizontal + np.cos(polar)[:, None] * sun[1]
    return np.degrees(np.arccos(np.clip(cosine, -1, 1)))


def measure_sun_irradiance(image, ambient, disc, polar):
    solid_angle = np.sin(polar)[:, None] * (np.pi / HEIGHT) * (2 * np.pi / WIDTH)
    return (np.maximum(image - ambient, 0) * solid_angle[..., None])[disc].sum(0)


def save_dome(path, image, row_count):
    tone = image[:row_count] / (1 + image[:row_count])
    tone = np.where(tone < .0031308, tone * 12.92, 1.055 * np.maximum(tone, 1e-9) ** (1 / 2.4) - .055)
    dither = np.random.default_rng(1).uniform(-.5, .5, tone.shape[:2])
    tone += dither[..., None] / 255
    pixels = (np.clip(tone, 0, 1) * 255 + .5).astype(np.uint8)
    Image.fromarray(pixels).save(path, quality=92, method=4)


def make_lighting_map(image, ambient, disc, horizon):
    sunless = image.copy()
    sunless[disc] = np.minimum(sunless[disc], ambient * 1.5)
    block_height = HEIGHT // ENV_HEIGHT
    block_width = WIDTH // ENV_WIDTH
    lighting = sunless.reshape(ENV_HEIGHT, block_height, ENV_WIDTH, block_width, 3).mean((1, 3))
    middle = ENV_HEIGHT // 2
    mirrored_sky = lighting[middle - 1::-1]
    lighting[middle:] = mirrored_sky * np.array([.10, .17, .20]) + horizon * np.array([.01, .03, .04])
    return lighting


def rounded(values, digits):
    return [round(float(value), digits) for value in values]


def build(item):
    name, (source, azimuth) = item
    image = read_hdri(SOURCE / f'{source}.hdr')
    sun_x, sun_y = find_sun_pixel(image)
    image = rotate_to_azimuth(image, sun_x, azimuth)
    elevation = (0.5 - sun_y / HEIGHT) * np.pi
    sun = sun_direction(azimuth, elevation)

    polar = (np.arange(HEIGHT) + .5) / HEIGHT * np.pi
    angle = degrees_from_sun(sun, polar)
    disc = angle < SUN_DISC_DEGREES
    ambient = np.median(image[(angle > 5) & (angle < 7)], 0)
    irradiance = measure_sun_irradiance(image, ambient, disc, polar)
    horizon = image[int(HEIGHT * .478):int(HEIGHT * .494)].mean((0, 1))

    dome_rows = int(HEIGHT * .5 + DEGREES_BELOW_HORIZON / 180 * HEIGHT)
    save_dome(OUT / f'{name}.webp', image, dome_rows)
    write_hdr(OUT / f'{name}_env.hdr', make_lighting_map(image, ambient, disc, horizon))
    return name, dict(
        sunDirection=rounded(sun, 4),
        sunElevationDeg=round(float(np.degrees(elevation)), 1),
        sunIrradiance=rounded(irradiance, 3),
        horizon=rounded(horizon, 4),
        rows=dome_rows / HEIGHT,
        source=source,
    )


def read_metadata():
    path = OUT / 'sky.json'
    stored = json.loads(path.read_text()) if path.exists() else {}
    return {name: entry for name, entry in stored.items() if name in SKIES}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    chosen = {name: SKIES[name] for name in sys.argv[1:] or SKIES}
    with ProcessPoolExecutor(3) as executor:
        built = dict(executor.map(build, chosen.items()))
    metadata = {**read_metadata(), **built}
    (OUT / 'sky.json').write_text(json.dumps(metadata, indent=2))
    print(json.dumps(metadata))
    for path in sorted(OUT.iterdir()):
        print(path.name, path.stat().st_size // 1000, 'KB')


if __name__ == '__main__':
    main()
