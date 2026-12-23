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

MAKEHUMAN_FILES = (
    '3dobjs/base.obj',
    'rigs/default.mhskel',
    'rigs/default_weights.mhw',
    MACRO_TARGETS + 'caucasian-male-young.target',
    MACRO_TARGETS + 'asian-male-young.target',
    MACRO_TARGETS + 'universal-male-young-averagemuscle-averageweight.target',
    MACRO_TARGETS + 'universal-male-young-maxmuscle-averageweight.target',
    MACRO_TARGETS + 'universal-male-young-averagemuscle-minweight.target',
    MACRO_TARGETS + 'universal-male-young-maxmuscle-minweight.target',
    MACRO_TARGETS + 'proportions/male-young-averagemuscle-averageweight-idealproportions.target',
    MACRO_TARGETS + 'height/male-young-averagemuscle-averageweight-maxheight.target',
)
PACK_FOLDERS = (
    'skins/young_asian_male/',
    'hair/short02/',
    'eyebrows/eyebrow001/',
    'eyelashes/eyelashes01/',
    'eyes/',
)
HDRIS = (
    'kloofendal_48d_partly_cloudy_puresky',
    'kloofendal_overcast_puresky',
    'overcast_soil_puresky',
)


def list_downloads():
    downloads = [(MAKEHUMAN_DATA + file, MAKEHUMAN_CACHE / Path(file).name) for file in MAKEHUMAN_FILES]
    for name in HDRIS:
        url = f'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/{name}_4k.hdr'
        downloads.append((url, CACHE / 'hdr' / f'{name}.hdr'))
    return downloads


def fetch(download):
    url, destination = download
    if destination.exists() and destination.stat().st_size:
        return
    destination.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(url, headers={'User-Agent': 'asset-fetch/1.0'})
    destination.write_bytes(urllib.request.urlopen(request, timeout=300).read())
    print('fetched', destination.name)


def extract_makehuman_pack():
    if (MAKEHUMAN_CACHE / 'eyes/high-poly/high-poly.obj').exists():
        return
    pack = open_zip(MAKEHUMAN_PACK)
    for name in pack.namelist():
        if name.startswith(PACK_FOLDERS) and not name.endswith('/'):
            pack.extract(name, MAKEHUMAN_CACHE)


def main():
    with ThreadPoolExecutor(6) as executor:
        list(executor.map(fetch, list_downloads()))
    extract_makehuman_pack()


if __name__ == '__main__':
    main()
