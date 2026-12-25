import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from rangezip import open_zip

CACHE = Path(__file__).resolve().parent.parent / '.asset-cache'
MAKEHUMAN_CACHE = CACHE / 'mh'
MAKEHUMAN_DATA = 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/'
MAKEHUMAN_PACK = (
    'http://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip'
)
MACRO_TARGETS = 'targets/macrodetails/'
ETHNICITIES = ('african', 'asian', 'caucasian')
BUILDS = (
    'averagemuscle-averageweight',
    'averagemuscle-minweight',
    'averagemuscle-maxweight',
    'maxmuscle-averageweight',
    'maxmuscle-minweight',
)
SHAPES = (
    'proportions/{sex}-young-averagemuscle-averageweight-idealproportions',
    'height/{sex}-young-averagemuscle-averageweight-maxheight',
)

BASE_FILES = ('3dobjs/base.obj', 'rigs/default.mhskel', 'rigs/default_weights.mhw')
PACK_FILES = (
    'skins/young_asian_male/',
    'skins/young_caucasian_male/',
    'skins/young_african_male/',
    'skins/middleage_asian_male/',
    'skins/young_asian_female/',
    'skins/young_caucasian_female/',
    'skins/young_african_female/',
    'hair/short01/',
    'hair/short02/',
    'hair/short04/',
    'hair/bob01/',
    'hair/long01/',
    'hair/ponytail01/',
    'eyebrows/eyebrow001/',
    'eyebrows/eyebrow006/',
    'eyelashes/eyelashes01/',
    'eyes/high-poly/',
    'eyes/materials/brown_eye.png',
)
HDRIS = (
    'wasteland_clouds_puresky',
    'kloofendal_overcast_puresky',
    'overcast_soil_puresky',
)


def list_targets(sex):
    targets = [f'{ethnicity}-{sex}-young' for ethnicity in ETHNICITIES]
    targets += [f'universal-{sex}-young-{build}' for build in BUILDS]
    targets += [shape.format(sex=sex) for shape in SHAPES]
    return [f'{MACRO_TARGETS}{target}.target' for target in targets]


def list_people():
    files = [*BASE_FILES, *list_targets('male'), *list_targets('female')]
    return [(MAKEHUMAN_DATA + file, MAKEHUMAN_CACHE / Path(file).name) for file in files]


def list_skies():
    folder = 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k'
    return [(f'{folder}/{name}_4k.hdr', CACHE / 'hdr' / f'{name}.hdr') for name in HDRIS]


def fetch(download):
    url, destination = download
    if destination.exists() and destination.stat().st_size:
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(url, headers={'User-Agent': 'asset-fetch/1.0'})
    destination.write_bytes(urllib.request.urlopen(request, timeout=300).read())
    print('fetched', destination.name)


def fetch_all(downloads):
    with ThreadPoolExecutor(6) as executor:
        list(executor.map(fetch, downloads))


def extract_makehuman_pack():
    pack = open_zip(MAKEHUMAN_PACK)
    for name in pack.namelist():
        is_wanted = name.startswith(PACK_FILES) and not name.endswith(('/', '.thumb'))
        if is_wanted and not (MAKEHUMAN_CACHE / name).exists():
            pack.extract(name, MAKEHUMAN_CACHE)
            print('fetched', name)


def main():
    wanted = sys.argv[1:] or ['people', 'skies']
    if 'people' in wanted:
        fetch_all(list_people())
        extract_makehuman_pack()
    if 'skies' in wanted:
        fetch_all(list_skies())


if __name__ == '__main__':
    main()
