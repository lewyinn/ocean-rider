import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';

const run = promisify(execFile);
const CACHE = '.asset-cache';
const OUT = 'public/assets';

const TEXTURES = [
  { id: 'coast_sand_01', name: 'sand', size: 2048, maps: ['diff', 'nor'] },
  { id: 'damp_beach_sand', name: 'wetsand', size: 1024, maps: ['diff', 'nor'] },
  { id: 'aerial_grass_rock', name: 'grass', size: 2048, maps: ['diff', 'nor'] },
  { id: 'palm_tree_bark', name: 'palmbark', size: 1024, maps: ['diff', 'nor', 'arm'] },
  { id: 'coral_ground_02', name: 'seabed', size: 1024, maps: ['diff'] },
];

const MAP_SOURCES = {
  diff: { pattern: /^diff/i, quality: 84 },
  nor: { pattern: /^nor_gl/i, quality: 90 },
  arm: { pattern: /^arm$/i, quality: 84 },
};

const LOOPS = [
  { id: '0915', name: 'ocean', start: 10, duration: 48, crossfade: 4 },
  { id: '2565', name: 'surf', start: 20, duration: 40, crossfade: 4 },
  { id: '0154', name: 'wind', start: 4, duration: 36, crossfade: 4 },
  { id: '2573', name: 'gulls', start: 5, duration: 60, crossfade: 4 },
  { id: '0150', name: 'bubbles', start: 2, duration: 20, crossfade: 3 },
];

const ONE_SHOTS = [
  { id: '1519', name: 'splash_big1' },
  { id: '1520', name: 'splash_big2' },
  { id: '1521', name: 'splash_big3' },
  { id: '1529', name: 'splash_small1' },
  { id: '1531', name: 'splash_small2' },
  { id: '1533', name: 'splash_small3' },
];

async function download(url, file) {
  if (existsSync(file) && (await stat(file)).size > 0) {
    return file;
  }
  await mkdir(path.dirname(file), { recursive: true });
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${response.status} ${url}`);
  }
  await writeFile(file, Buffer.from(await response.arrayBuffer()));
  return file;
}

async function fetchPolyHavenFiles(id) {
  const response = await fetch(`https://api.polyhaven.com/files/${id}`);
  return response.json();
}

async function buildTexture({ id, name, size, maps }) {
  const files = await fetchPolyHavenFiles(id);
  const resolution = size > 1024 ? '2k' : '1k';
  for (const map of maps) {
    const { pattern, quality } = MAP_SOURCES[map];
    const entry = Object.entries(files).find(([key]) => pattern.test(key));
    const url = entry?.[1]?.[resolution]?.jpg?.url;
    if (!url) {
      continue;
    }
    const source = await download(url, `${CACHE}/textures/${id}_${map}.jpg`);
    await sharp(source).resize(size, size).webp({ quality }).toFile(`${OUT}/textures/${name}_${map}.webp`);
    console.log('texture', name, map);
  }
}

function seamlessLoopFilter({ start, duration, crossfade }) {
  return [
    `[0]atrim=${start}:${start + duration},asetpts=PTS-STARTPTS,asplit[a][b]`,
    `[a]atrim=${crossfade},asetpts=PTS-STARTPTS[body]`,
    `[b]atrim=0:${crossfade},asetpts=PTS-STARTPTS[head]`,
    `[body][head]acrossfade=d=${crossfade}:c1=qsin:c2=qsin,loudnorm=I=-20:TP=-2`,
  ].join(';');
}

async function encodeAudio({ id, name }, filterArguments, channels) {
  const source = await download(`https://bigsoundbank.com/UPLOAD/mp3/${id}.mp3`, `${CACHE}/audio/${id}.mp3`);
  const inputArguments = ['-v', 'error', '-y', '-i', source];
  const outputArguments = ['-ar', '44100', '-ac', channels, '-b:a', '112k', `${OUT}/audio/${name}.mp3`];
  await run('ffmpeg', [...inputArguments, ...filterArguments, ...outputArguments]);
  console.log('audio', name);
}

function buildLoop(clip) {
  return encodeAudio(clip, ['-filter_complex', seamlessLoopFilter(clip)], '2');
}

function buildOneShot(clip) {
  const filter = 'silenceremove=start_periods=1:start_threshold=-45dB,loudnorm=I=-16:TP=-1.5';
  return encodeAudio(clip, ['-af', filter], '1');
}

async function runPool(tasks, workerCount) {
  const queue = [...tasks];
  const work = async () => {
    while (queue.length) {
      const task = queue.shift();
      await task();
    }
  };
  await Promise.all(Array.from({ length: workerCount }, work));
}

async function runPython(script) {
  const result = await run('python', [script], { maxBuffer: 1e8 });
  console.log(result.stdout);
}

function buildAudio() {
  const loopTasks = LOOPS.map((clip) => () => buildLoop(clip));
  const oneShotTasks = ONE_SHOTS.map((clip) => () => buildOneShot(clip));
  return runPool([...loopTasks, ...oneShotTasks], 4);
}

function buildTextures() {
  return runPool(TEXTURES.map((texture) => () => buildTexture(texture)), 3);
}

const jobs = {
  textures: buildTextures,
  audio: buildAudio,
  fetch: () => runPython('tools/fetch-sources.py'),
  character: () => runPython('tools/build-character.py'),
  sky: () => runPython('tools/build-sky.py'),
};

await Promise.all(['textures', 'audio'].map((folder) => mkdir(`${OUT}/${folder}`, { recursive: true })));

const requestedJob = process.argv[2];
if (requestedJob) {
  await jobs[requestedJob]();
} else {
  await jobs.fetch();
  await Promise.all([jobs.textures(), jobs.audio(), jobs.character(), jobs.sky()]);
}
