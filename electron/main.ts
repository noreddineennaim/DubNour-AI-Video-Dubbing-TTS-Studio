import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import ffmpegStatic from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';
import keytar from 'keytar';

let mainWindow: BrowserWindow | null = null;

type VideoSelection = {
  filePath: string;
  fileName: string;
};

type VideoProbe = {
  durationSec: number;
  width: number;
  height: number;
};

type JsonImportPayload = {
  filePath: string;
  content: string;
};

type SplitMode = 'accurate' | 'fast';

type SplitSegmentInput = {
  index: number;
  start: number;
  end: number;
  text: string;
  extraPrompt: string;
};

type SplitSegmentOutput = SplitSegmentInput & {
  duration: number;
  partPath: string;
  audioStatus: AudioStatus;
  audioPath?: string;
  audioDurationSec?: number;
  attempts?: number;
  lastError?: string;
};

type SplitRequest = {
  videoPath: string;
  segments: SplitSegmentInput[];
  outputDir: string;
  mode: SplitMode;
};

type SplitResult = {
  outputDir: string;
  manifestPath: string;
  segments: SplitSegmentOutput[];
};

type SplitProgress = {
  completed: number;
  total: number;
  current: number;
};

type AudioStatus = 'pending' | 'generating' | 'success' | 'failed';

type AudioSegmentInput = {
  index: number;
  start: number;
  end: number;
  text: string;
  extraPrompt: string;
};

type AudioSegmentUpdate = {
  index: number;
  audioStatus: AudioStatus;
  audioPath?: string;
  audioDurationSec?: number;
  attempts?: number;
  lastError?: string;
};

type AudioProgress = {
  completed: number;
  total: number;
  current: number;
  success: number;
  failed: number;
};

type AudioGenerateAllRequest = {
  outputDir: string;
  segments: AudioSegmentInput[];
};

type AudioGenerateOneRequest = {
  outputDir: string;
  segment: AudioSegmentInput;
};

type AudioSegmentResumeInput = AudioSegmentInput & {
  audioStatus?: AudioStatus;
  audioPath?: string;
  audioDurationSec?: number;
};

type AudioResumeRequest = {
  outputDir: string;
  segments: AudioSegmentResumeInput[];
};

type FinalSegmentInput = {
  index: number;
  start: number;
  end: number;
  duration?: number;
  partPath: string;
  audioPath: string;
  audioDurationSec?: number;
  audioStatus?: AudioStatus;
};

type FinalGenerateRequest = {
  outputDir: string;
  segments: FinalSegmentInput[];
};

type FinalProgress = {
  completed: number;
  total: number;
  current: number;
};

type AppSettings = {
  provider: 'google-gemini' | 'elevenlabs';
  ttsModel: string;
  voiceName: string;
  outputFormat: 'mp3' | 'wav';
  basePrompt: string;
  autoGenerateAfterSplit: boolean;
  stopOnFirstError: boolean;
  temperature: number;
  cooldownSeconds: number;
  // ElevenLabs-specific settings
  elevenLabsVoiceId: string;
  elevenLabsModelId: string;
  elevenLabsStability: number;
  elevenLabsSimilarityBoost: number;
  elevenLabsStyle: number;
  elevenLabsSpeed: number;
  elevenLabsSpeakerBoost: boolean;
};

let splitInProgress = false;
let splitCancelled = false;
let currentSplitProcess: ReturnType<typeof spawn> | null = null;
let audioInProgress = false;
let audioCancelled = false;
let currentAudioAbort: AbortController | null = null;
let lastAudioRequestAt = 0;
let finalInProgress = false;
let finalCancelled = false;
let currentFinalProcess: ReturnType<typeof spawn> | null = null;

const SETTINGS_SERVICE = 'video-dub-studio';
const API_KEY_ACCOUNT = 'gemini-api-key';
const ELEVENLABS_API_KEY_ACCOUNT = 'elevenlabs-api-key';
const SETTINGS_DIR_NAME = 'video-dub-studio';
const SETTINGS_FILE_NAME = 'settings.json';
const DEFAULT_TTS_MODEL = 'gemini-2.5-pro-preview-tts';
const TTS_MODELS = new Set([
  DEFAULT_TTS_MODEL,
  'gemini-2.5-flash-tts',
  'gemini-2.5-flash-preview-tts',
]);
const DEFAULT_ELEVENLABS_MODEL = 'eleven_multilingual_v2';
const ELEVENLABS_V1_BASE_URL = 'https://api.elevenlabs.io/v1';
const ELEVENLABS_V2_BASE_URL = 'https://api.elevenlabs.io/v2';

const DEFAULT_SETTINGS: AppSettings = {
  provider: 'google-gemini',
  ttsModel: DEFAULT_TTS_MODEL,
  voiceName: '',
  outputFormat: 'mp3',
  basePrompt: '',
  autoGenerateAfterSplit: false,
  stopOnFirstError: false,
  temperature: 0.7,
  cooldownSeconds: 5,
  // ElevenLabs defaults
  elevenLabsVoiceId: '',
  elevenLabsModelId: DEFAULT_ELEVENLABS_MODEL,
  elevenLabsStability: 0.5,
  elevenLabsSimilarityBoost: 0.75,
  elevenLabsStyle: 0.0,
  elevenLabsSpeed: 1.0,
  elevenLabsSpeakerBoost: true,
};

const isMp4File = (filePath: string) =>
  path.extname(filePath).toLowerCase() === '.mp4';

const isJsonFile = (filePath: string) =>
  path.extname(filePath).toLowerCase() === '.json';

const isFileAccessible = (filePath: string) => {
  try {
    const stats = fs.statSync(filePath);
    return stats.isFile();
  } catch {
    return false;
  }
};

const validateMp4Path = (filePath: string) => {
  if (!filePath) {
    throw new Error('No file path provided.');
  }
  if (!isFileAccessible(filePath)) {
    throw new Error('Selected file does not exist.');
  }
  if (!isMp4File(filePath)) {
    throw new Error('Only .mp4 files are supported.');
  }
};

const validateJsonPath = (filePath: string) => {
  if (!filePath) {
    throw new Error('No file path provided.');
  }
  if (!isFileAccessible(filePath)) {
    throw new Error('Selected file does not exist.');
  }
  if (!isJsonFile(filePath)) {
    throw new Error('Only .json files are supported.');
  }
};

const readTextFile = (filePath: string) => fs.readFileSync(filePath, 'utf-8');

const getSettingsFilePath = () => {
  const settingsDir = path.join(app.getPath('appData'), SETTINGS_DIR_NAME);
  fs.mkdirSync(settingsDir, { recursive: true });
  return path.join(settingsDir, SETTINGS_FILE_NAME);
};

const clampTemperature = (value: unknown) => {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) {
    return DEFAULT_SETTINGS.temperature;
  }
  return Math.min(1.5, Math.max(0, num));
};

const clampCooldownSeconds = (value: unknown) => {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) {
    return DEFAULT_SETTINGS.cooldownSeconds;
  }
  return Math.min(300, Math.max(0, num));
};

const clampUnit = (value: unknown, defaultVal: number) => {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return defaultVal;
  return Math.min(1, Math.max(0, num));
};

const clampSpeed = (value: unknown) => {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return DEFAULT_SETTINGS.elevenLabsSpeed;
  return Math.min(4.0, Math.max(0.7, num));
};

const normalizeSettings = (value: Partial<AppSettings> | null | undefined): AppSettings => {
  const outputFormat = value?.outputFormat === 'wav' ? 'wav' : 'mp3';
  const requestedModel = typeof value?.ttsModel === 'string' ? value.ttsModel : '';
  const ttsModel = TTS_MODELS.has(requestedModel) ? requestedModel : DEFAULT_TTS_MODEL;
  const provider: 'google-gemini' | 'elevenlabs' =
    value?.provider === 'elevenlabs' ? 'elevenlabs' : 'google-gemini';
  return {
    provider,
    ttsModel,
    voiceName: typeof value?.voiceName === 'string' ? value.voiceName : '',
    outputFormat,
    basePrompt: typeof value?.basePrompt === 'string' ? value.basePrompt : '',
    autoGenerateAfterSplit: Boolean(value?.autoGenerateAfterSplit),
    stopOnFirstError: Boolean(value?.stopOnFirstError),
    temperature: clampTemperature(value?.temperature),
    cooldownSeconds: clampCooldownSeconds(value?.cooldownSeconds),
    elevenLabsVoiceId: typeof value?.elevenLabsVoiceId === 'string' ? value.elevenLabsVoiceId : '',
    elevenLabsModelId:
      typeof value?.elevenLabsModelId === 'string' && value.elevenLabsModelId.trim()
        ? value.elevenLabsModelId
        : DEFAULT_ELEVENLABS_MODEL,
    elevenLabsStability: clampUnit(value?.elevenLabsStability, DEFAULT_SETTINGS.elevenLabsStability),
    elevenLabsSimilarityBoost: clampUnit(value?.elevenLabsSimilarityBoost, DEFAULT_SETTINGS.elevenLabsSimilarityBoost),
    elevenLabsStyle: clampUnit(value?.elevenLabsStyle, DEFAULT_SETTINGS.elevenLabsStyle),
    elevenLabsSpeed: clampSpeed(value?.elevenLabsSpeed),
    elevenLabsSpeakerBoost: value?.elevenLabsSpeakerBoost !== undefined
      ? Boolean(value.elevenLabsSpeakerBoost)
      : DEFAULT_SETTINGS.elevenLabsSpeakerBoost,
  };
};

const loadSettings = () => {
  const settingsPath = getSettingsFilePath();
  if (!fs.existsSync(settingsPath)) {
    return DEFAULT_SETTINGS;
  }

  try {
    const raw = fs.readFileSync(settingsPath, 'utf-8');
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...normalizeSettings(parsed) };
  } catch {
    return DEFAULT_SETTINGS;
  }
};

const saveSettings = (value: Partial<AppSettings>) => {
  const settingsPath = getSettingsFilePath();
  const normalized = { ...DEFAULT_SETTINGS, ...normalizeSettings(value) };
  fs.writeFileSync(settingsPath, JSON.stringify(normalized, null, 2), 'utf-8');
  return normalized;
};

const testGeminiKey = async (apiKey: string) => {
  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(url, { method: 'GET', signal: controller.signal });
    if (!response.ok) {
      return { ok: false, error: `Request failed (${response.status}).` };
    }
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Network error.';
    return { ok: true, message: `Key stored. Network check skipped (${message}).` };
  } finally {
    clearTimeout(timeout);
  }
};

const sanitizeProjectId = (projectId: string) =>
  projectId.trim().replace(/[^a-zA-Z0-9-_]/g, '_');

const resolveOutputDir = (projectId: string | undefined) => {
  const desktopPath = app.getPath('desktop');
  const baseDir = path.join(desktopPath, 'video-dub-studio-exports');
  const safeId = projectId && projectId.trim()
    ? sanitizeProjectId(projectId)
    : `project-${Date.now()}`;
  return {
    outputDir: path.join(baseDir, safeId),
    projectId: safeId,
  };
};

const formatTimestamp = (seconds: number) => {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const sec = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const min = totalMin % 60;
  const hours = Math.floor(totalMin / 60);
  const pad = (value: number, size: number) => value.toString().padStart(size, '0');
  return `${pad(hours, 2)}:${pad(min, 2)}:${pad(sec, 2)}.${pad(ms, 3)}`;
};

const sendSplitLog = (message: string) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('split-log', message);
  }
};

const sendSplitProgress = (payload: SplitProgress) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('split-progress', payload);
  }
};

const sendAudioLog = (message: string) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('audio-log', message);
  }
};

const sendAudioProgress = (payload: AudioProgress) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('audio-progress', payload);
  }
};

const sendAudioSegment = (payload: AudioSegmentUpdate) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('audio-segment', payload);
  }
};

const sendFinalLog = (message: string) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('final-log', message);
  }
};

const sendFinalProgress = (payload: FinalProgress) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('final-progress', payload);
  }
};

const normalizeSplitSegments = (segments: SplitSegmentInput[]) => {
  if (!Array.isArray(segments) || segments.length === 0) {
    throw new Error('Segments array is missing.');
  }

  const total = segments.length;
  const seen = new Set<number>();
  const parsed = segments.map((segment) => {
    const index = Number(segment.index);
    if (!Number.isInteger(index) || index < 1 || index > total) {
      throw new Error('Invalid segment index.');
    }
    if (seen.has(index)) {
      throw new Error('Duplicate segment index.');
    }

    const start = Number(segment.start);
    const end = Number(segment.end);
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      throw new Error('Invalid segment timing.');
    }
    if (start < 0 || start >= end) {
      throw new Error('Invalid segment timing.');
    }

    seen.add(index);

    return {
      index,
      start,
      end,
      text: typeof segment.text === 'string' ? segment.text : '',
      extraPrompt: typeof segment.extraPrompt === 'string' ? segment.extraPrompt : '',
    };
  });

  parsed.sort((a, b) => a.index - b.index);
  return parsed;
};

const normalizeResumeSegments = (segments: AudioSegmentResumeInput[]) => {
  const parsed = normalizeSplitSegments(segments);

  return parsed.map((segment) => {
    const match = segments.find((item) => Number(item.index) === segment.index);
    const audioStatus: AudioStatus | undefined =
      match?.audioStatus === 'success' ||
      match?.audioStatus === 'failed' ||
      match?.audioStatus === 'generating'
        ? match.audioStatus
        : 'pending';

    const audioPath = typeof match?.audioPath === 'string' ? match.audioPath : '';
    const audioDurationSec =
      typeof match?.audioDurationSec === 'number' ? match.audioDurationSec : undefined;

    return {
      ...segment,
      audioStatus,
      audioPath,
      audioDurationSec,
    };
  });
};

const normalizeSingleAudioSegment = (segment: AudioSegmentInput) => {
  if (!segment || typeof segment !== 'object') {
    throw new Error('Segment is missing.');
  }
  const index = Number(segment.index);
  if (!Number.isInteger(index) || index < 1) {
    throw new Error('Invalid segment index.');
  }

  const start = Number(segment.start);
  const end = Number(segment.end);
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    throw new Error('Invalid segment timing.');
  }
  if (start < 0 || start >= end) {
    throw new Error('Invalid segment timing.');
  }

  return {
    index,
    start,
    end,
    text: typeof segment.text === 'string' ? segment.text : '',
    extraPrompt: typeof segment.extraPrompt === 'string' ? segment.extraPrompt : '',
  };
};

const normalizeFinalSegments = (segments: FinalSegmentInput[]) => {
  if (!Array.isArray(segments) || segments.length === 0) {
    throw new Error('Segments array is missing.');
  }

  const total = segments.length;
  const seen = new Set<number>();
  const missingAudio: number[] = [];
  const missingParts: number[] = [];

  const parsed = segments.map((segment) => {
    const index = Number(segment.index);
    if (!Number.isInteger(index) || index < 1 || index > total) {
      throw new Error('Invalid segment index.');
    }
    if (seen.has(index)) {
      throw new Error('Duplicate segment index.');
    }

    const start = Number(segment.start);
    const end = Number(segment.end);
    const providedDuration = Number(segment.duration);
    const duration = Number.isFinite(providedDuration) && providedDuration > 0
      ? providedDuration
      : end - start;

    if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(duration)) {
      throw new Error('Invalid segment timing.');
    }
    if (start < 0 || start >= end || duration <= 0) {
      throw new Error('Invalid segment timing.');
    }

    const partPath = typeof segment.partPath === 'string' ? segment.partPath : '';
    if (!partPath || !isFileAccessible(partPath)) {
      missingParts.push(index);
    }

    const audioPath = typeof segment.audioPath === 'string' ? segment.audioPath : '';
    const audioStatus = segment.audioStatus;
    if (
      audioStatus !== 'success' ||
      !audioPath ||
      !isFileAccessible(audioPath)
    ) {
      missingAudio.push(index);
    }

    seen.add(index);

    return {
      index,
      start,
      end,
      duration,
      partPath,
      audioPath,
      audioDurationSec:
        typeof segment.audioDurationSec === 'number' ? segment.audioDurationSec : undefined,
    };
  });

  if (missingParts.length > 0) {
    throw new Error(`Missing part files for segments: ${missingParts.join(', ')}`);
  }
  if (missingAudio.length > 0) {
    throw new Error(`Missing or failed audio for segments: ${missingAudio.join(', ')}`);
  }

  parsed.sort((a, b) => a.index - b.index);
  return parsed;
};

const buildFfmpegArgs = (
  inputPath: string,
  outputPath: string,
  segment: SplitSegmentInput,
  mode: SplitMode
) => {
  const duration = Math.max(0, segment.end - segment.start);
  const start = segment.start.toString();
  const durationArg = duration.toString();

  if (mode === 'fast') {
    return [
      '-hide_banner',
      '-ss',
      start,
      '-i',
      inputPath,
      '-t',
      durationArg,
      '-an',
      '-c',
      'copy',
      '-y',
      outputPath,
    ];
  }

  return [
    '-hide_banner',
    '-i',
    inputPath,
    '-ss',
    start,
    '-t',
    durationArg,
    '-an',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-y',
    outputPath,
  ];
};

const runFfmpegSplit = (args: string[]) =>
  new Promise<void>((resolve, reject) => {
    if (!ffmpegStatic) {
      reject(new Error('ffmpeg binary not available.'));
      return;
    }

    const child = spawn(ffmpegStatic, args, { windowsHide: true });
    currentSplitProcess = child;
    let stderr = '';

    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    child.on('error', (error) => {
      currentSplitProcess = null;
      reject(error);
    });

    child.on('close', (code) => {
      currentSplitProcess = null;
      if (splitCancelled) {
        reject(new Error('Split cancelled.'));
        return;
      }
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(stderr || `ffmpeg exited with code ${code}`));
      }
    });
  });

const runProcess = (command: string, args: string[]) =>
  new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        const message = stderr || stdout || `Process failed with code ${code}`;
        reject(new Error(message));
      }
    });
  });

const probeWithFfprobe = async (filePath: string): Promise<VideoProbe> => {
  const ffprobePath = ffprobeStatic?.path;
  if (!ffprobePath) {
    throw new Error('ffprobe binary not available.');
  }

  const { stdout } = await runProcess(ffprobePath, [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'format=duration:stream=width,height',
    '-of',
    'json',
    filePath,
  ]);

  let payload: { format?: { duration?: string }; streams?: Array<{ width?: number; height?: number }> };
  try {
    payload = JSON.parse(stdout);
  } catch {
    throw new Error('Unable to parse ffprobe output.');
  }

  const durationSec = Number(payload.format?.duration);
  const stream = payload.streams?.[0];
  const width = Number(stream?.width);
  const height = Number(stream?.height);

  if (!Number.isFinite(durationSec) || !Number.isFinite(width) || !Number.isFinite(height)) {
    throw new Error('Incomplete video metadata.');
  }

  return { durationSec, width, height };
};

const parseFfmpegOutput = (output: string): VideoProbe => {
  const durationMatch = /Duration:\s+(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(output);
  const dimensionMatch = /Video:[\s\S]*?(\d{2,5})x(\d{2,5})/.exec(output);

  if (!durationMatch || !dimensionMatch) {
    throw new Error('Unable to parse ffmpeg output.');
  }

  const hours = Number(durationMatch[1]);
  const minutes = Number(durationMatch[2]);
  const seconds = Number(durationMatch[3]);
  const durationSec = hours * 3600 + minutes * 60 + seconds;
  const width = Number(dimensionMatch[1]);
  const height = Number(dimensionMatch[2]);

  if (!Number.isFinite(durationSec) || !Number.isFinite(width) || !Number.isFinite(height)) {
    throw new Error('Incomplete video metadata.');
  }

  return { durationSec, width, height };
};

const probeWithFfmpeg = async (filePath: string): Promise<VideoProbe> => {
  if (!ffmpegStatic) {
    throw new Error('ffmpeg binary not available.');
  }

  const { stderr } = await runProcess(ffmpegStatic, [
    '-hide_banner',
    '-i',
    filePath,
    '-f',
    'null',
    '-',
  ]);

  return parseFfmpegOutput(stderr);
};

const probeVideoFile = async (filePath: string): Promise<VideoProbe> => {
  if (ffprobeStatic?.path) {
    try {
      return await probeWithFfprobe(filePath);
    } catch (error) {
      if (!ffmpegStatic) {
        throw error;
      }
    }
  }
  if (ffmpegStatic) {
    return probeWithFfmpeg(filePath);
  }
  throw new Error('No ffprobe or ffmpeg binary available.');
};

const getManifestPath = (outputDir: string) =>
  path.join(outputDir, 'project.manifest.json');

const loadManifest = (outputDir: string) => {
  const manifestPath = getManifestPath(outputDir);
  if (!fs.existsSync(manifestPath)) {
    return {
      manifestPath,
      manifest: { outputDir, segments: [] as Array<Record<string, unknown>> },
    };
  }

  try {
    const raw = fs.readFileSync(manifestPath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Invalid manifest.');
    }
    return { manifestPath, manifest: parsed as Record<string, unknown> };
  } catch {
    return {
      manifestPath,
      manifest: { outputDir, segments: [] as Array<Record<string, unknown>> },
    };
  }
};

const writeManifest = (manifestPath: string, manifest: Record<string, unknown>) => {
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');
};

const summarizeExistingAudio = (segments: Array<{
  index: number;
  audioStatus?: AudioStatus;
  audioPath?: string;
  audioDurationSec?: number;
}>) => {
  let success = 0;
  let failed = 0;

  for (const segment of segments) {
    const isSuccess =
      segment.audioStatus === 'success' &&
      typeof segment.audioPath === 'string' &&
      segment.audioPath &&
      isFileAccessible(segment.audioPath);
    if (isSuccess) {
      success += 1;
      continue;
    }
    if (segment.audioStatus === 'failed') {
      failed += 1;
    }
  }

  return { success, failed, completed: success + failed };
};

const updateManifestSegment = (outputDir: string, update: AudioSegmentUpdate) => {
  const { manifestPath, manifest } = loadManifest(outputDir);
  const manifestSegments = Array.isArray(manifest.segments)
    ? (manifest.segments as Array<Record<string, unknown>>)
    : [];

  const targetIndex = manifestSegments.findIndex(
    (segment) => Number(segment.index) === update.index
  );
  const target =
    targetIndex >= 0
      ? manifestSegments[targetIndex]
      : ({ index: update.index } as Record<string, unknown>);

  if (targetIndex < 0) {
    manifestSegments.push(target);
  }

  target.audioStatus = update.audioStatus;
  if (typeof update.audioPath === 'string') {
    target.audioPath = update.audioPath;
  }
  if (typeof update.audioDurationSec === 'number') {
    target.audioDurationSec = update.audioDurationSec;
  }
  if (typeof update.attempts === 'number') {
    target.attempts = update.attempts;
  }
  if (typeof update.lastError === 'string') {
    target.lastError = update.lastError;
  } else if (update.audioStatus === 'success') {
    delete target.lastError;
  }

  manifest.segments = manifestSegments;
  if (!manifest.outputDir) {
    manifest.outputDir = outputDir;
  }
  writeManifest(manifestPath, manifest);
  return { manifestPath, manifest, segment: target };
};

const updateManifestFinalPart = (
  outputDir: string,
  update: {
    index: number;
    finalPartPath?: string;
    finalPartGeneratedAt?: string;
    finalDurationSec?: number;
  }
) => {
  const { manifestPath, manifest } = loadManifest(outputDir);
  const manifestSegments = Array.isArray(manifest.segments)
    ? (manifest.segments as Array<Record<string, unknown>>)
    : [];

  const targetIndex = manifestSegments.findIndex(
    (segment) => Number(segment.index) === update.index
  );
  const target =
    targetIndex >= 0
      ? manifestSegments[targetIndex]
      : ({ index: update.index } as Record<string, unknown>);

  if (targetIndex < 0) {
    manifestSegments.push(target);
  }

  if (typeof update.finalPartPath === 'string') {
    target.finalPartPath = update.finalPartPath;
  }
  if (typeof update.finalPartGeneratedAt === 'string') {
    target.finalPartGeneratedAt = update.finalPartGeneratedAt;
  }
  if (typeof update.finalDurationSec === 'number') {
    target.finalDurationSec = update.finalDurationSec;
  }

  manifest.segments = manifestSegments;
  if (!manifest.outputDir) {
    manifest.outputDir = outputDir;
  }
  writeManifest(manifestPath, manifest);
};

const updateManifestFinalVideo = (
  outputDir: string,
  payload: {
    finalVideoPath: string;
    finalPartsDir: string;
    finalGeneratedAt: string;
  }
) => {
  const { manifestPath, manifest } = loadManifest(outputDir);
  manifest.finalVideoPath = payload.finalVideoPath;
  manifest.finalPartsDir = payload.finalPartsDir;
  manifest.finalGeneratedAt = payload.finalGeneratedAt;
  if (!manifest.outputDir) {
    manifest.outputDir = outputDir;
  }
  writeManifest(manifestPath, manifest);
};

const parseFfmpegDurationSec = (output: string) => {
  const durationMatch = /Duration:\s+(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(output);
  if (!durationMatch) {
    throw new Error('Unable to parse duration.');
  }
  const hours = Number(durationMatch[1]);
  const minutes = Number(durationMatch[2]);
  const seconds = Number(durationMatch[3]);
  const durationSec = hours * 3600 + minutes * 60 + seconds;
  if (!Number.isFinite(durationSec)) {
    throw new Error('Invalid duration.');
  }
  return durationSec;
};

const probeAudioWithFfprobe = async (filePath: string) => {
  const ffprobePath = ffprobeStatic?.path;
  if (!ffprobePath) {
    throw new Error('ffprobe binary not available.');
  }

  const { stdout } = await runProcess(ffprobePath, [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'json',
    filePath,
  ]);

  let payload: { format?: { duration?: string } };
  try {
    payload = JSON.parse(stdout);
  } catch {
    throw new Error('Unable to parse ffprobe output.');
  }

  const durationSec = Number(payload.format?.duration);
  if (!Number.isFinite(durationSec)) {
    throw new Error('Invalid audio metadata.');
  }
  return durationSec;
};

const probeAudioWithFfmpeg = async (filePath: string) => {
  if (!ffmpegStatic) {
    throw new Error('ffmpeg binary not available.');
  }
  const { stderr } = await runProcess(ffmpegStatic, [
    '-hide_banner',
    '-i',
    filePath,
    '-f',
    'null',
    '-',
  ]);
  return parseFfmpegDurationSec(stderr);
};

const probeAudioDurationSec = async (filePath: string) => {
  if (ffprobeStatic?.path) {
    try {
      return await probeAudioWithFfprobe(filePath);
    } catch (error) {
      if (!ffmpegStatic) {
        throw error;
      }
    }
  }
  if (ffmpegStatic) {
    return probeAudioWithFfmpeg(filePath);
  }
  throw new Error('No ffprobe or ffmpeg binary available.');
};

const GEMINI_AUDIO_MODEL = DEFAULT_TTS_MODEL;

type RateLimitError = Error & { retryDelaySec: number };

// ─── ElevenLabs Service ───────────────────────────────────────────────────────

type ElevenLabsVoiceListResponse = {
  voices?: Array<{ voice_id?: unknown; name?: unknown }>;
  has_more?: boolean;
  next_page_token?: string | null;
};

type ElevenLabsModelResponse = {
  model_id?: unknown;
  name?: unknown;
  can_do_text_to_speech?: boolean;
};

type ElevenLabsErrorPayload = {
  detail?:
    | string
    | {
        type?: string;
        code?: string;
        status?: string;
        message?: string;
      };
  message?: string;
};

const sanitizeElevenLabsApiKey = (value: string) => {
  let key = value.trim().replace(/^["'`]+|["'`]+$/g, '').trim();

  const assignmentMatch = key.match(/^(?:ELEVENLABS_API_KEY|XI_API_KEY)\s*=\s*(.+)$/i);
  if (assignmentMatch) {
    key = assignmentMatch[1].trim();
  }

  const headerMatch = key.match(/^xi-api-key\s*:\s*(.+)$/i);
  if (headerMatch) {
    key = headerMatch[1].trim();
  }

  const bearerMatch = key.match(/^bearer\s+(.+)$/i);
  if (bearerMatch) {
    key = bearerMatch[1].trim();
  }

  return key.replace(/[\s\u200B-\u200D\uFEFF]+/g, '');
};

const readElevenLabsErrorMessage = async (response: Response) => {
  const raw = await response.text().catch(() => '');
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }

  try {
    const payload = JSON.parse(trimmed) as ElevenLabsErrorPayload;
    if (typeof payload.detail === 'string') {
      return payload.detail;
    }
    if (payload.detail && typeof payload.detail === 'object') {
      const status = payload.detail.status || payload.detail.code || payload.detail.type;
      const message = payload.detail.message;
      return [status, message].filter(Boolean).join(': ');
    }
    if (typeof payload.message === 'string') {
      return payload.message;
    }
  } catch {
    // Keep the original response body when ElevenLabs returns plain text.
  }

  return trimmed;
};

const parseElevenLabsRateLimitDelay = (response: Response) => {
  const header = response.headers.get('Retry-After');
  if (!header) return null;
  const num = Number(header);
  return Number.isFinite(num) && num > 0 ? num : null;
};

const throwElevenLabsResponseError = async (response: Response, action: string): Promise<never> => {
  const details = await readElevenLabsErrorMessage(response);

  if (response.status === 401) {
    throw new Error(
      details
        ? `ElevenLabs API key is invalid, expired, or missing: ${details}`
        : 'ElevenLabs API key is invalid, expired, or missing. Paste a new key and save it again.'
    );
  }

  if (response.status === 402) {
    throw new Error(
      details
        ? `ElevenLabs payment required (${details}). Free accounts cannot use library voices via API — use a default voice (e.g., Rachel, Adam, Bella, Antoni, Domi) or upgrade ElevenLabs.`
        : 'ElevenLabs: Free tier accounts cannot use community library voices via API. Please select a default voice or upgrade your ElevenLabs plan.'
    );
  }

  if (response.status === 403) {
    throw new Error(
      details
        ? `ElevenLabs API key cannot ${action}: ${details}`
        : `ElevenLabs API key cannot ${action}. Check key scopes or IP allowlist.`
    );
  }

  if (response.status === 429) {
    const retryDelaySec = parseElevenLabsRateLimitDelay(response) ?? 60;
    const error = new Error(
      details
        ? `ElevenLabs rate limit while trying to ${action}: ${details}`
        : `ElevenLabs rate limit while trying to ${action}. Please wait and retry.`
    );
    (error as RateLimitError).retryDelaySec = retryDelaySec;
    throw error;
  }

  if (response.status === 422) {
    throw new Error(
      details
        ? `ElevenLabs could not ${action}: ${details}`
        : `ElevenLabs could not ${action}. Check voice, model, and settings.`
    );
  }

  throw new Error(
    details
      ? `ElevenLabs could not ${action} (${response.status}): ${details}`
      : `ElevenLabs could not ${action} (${response.status}).`
  );
};

const fetchElevenLabsJson = async <T,>(url: string, apiKey: string, action: string, timeoutMs = 10000) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'xi-api-key': sanitizeElevenLabsApiKey(apiKey),
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      await throwElevenLabsResponseError(response, action);
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
};

const DEFAULT_ELEVENLABS_VOICES = [
  { voice_id: '21m00Tcm4TlvDq8ikWAM', name: 'Rachel (Calm & Professional)' },
  { voice_id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam (Deep & Versatile)' },
  { voice_id: 'EXAVITQu4vr4xnSDxMaL', name: 'Bella (Soft & Warm)' },
  { voice_id: 'ErXwobaYiN019PkySvjV', name: 'Antoni (Expressive)' },
  { voice_id: 'AZnzlk1XvdvUeBnXmlld', name: 'Domi (Strong & Energetic)' },
  { voice_id: 'MF3mGyEYCl7XYWbV9V6O', name: 'Elli (Emotional & Youthful)' },
  { voice_id: 'TxGEqnHWrfWFTfGW9XjX', name: 'Josh (Deep & Young)' },
  { voice_id: 'VR6AewLTigWG4xTKOwSm', name: 'Arnold (Crisp & Clear)' },
  { voice_id: 'yoZ06aMxZJJ28mfd3POQ', name: 'Sam (Raspy & Confident)' },
];

const DEFAULT_ELEVENLABS_MODELS = [
  { model_id: 'eleven_multilingual_v2', name: 'Eleven Multilingual v2' },
  { model_id: 'eleven_turbo_v2_5', name: 'Eleven Turbo v2.5' },
  { model_id: 'eleven_flash_v2_5', name: 'Eleven Flash v2.5' },
  { model_id: 'eleven_multilingual_v1', name: 'Eleven Multilingual v1' },
  { model_id: 'eleven_monolingual_v1', name: 'Eleven Monolingual v1' },
];

const testElevenLabsKey = async (apiKey: string) => {
  const sanitizedKey = sanitizeElevenLabsApiKey(apiKey);
  if (!sanitizedKey) {
    return { ok: false, error: 'ElevenLabs API key is required.' };
  }

  try {
    await fetchElevenLabsJson(`${ELEVENLABS_V1_BASE_URL}/user/subscription`, sanitizedKey, 'validate key');
    return { ok: true, message: 'ElevenLabs API key validated.' };
  } catch (err1) {
    try {
      await fetchElevenLabsModels(sanitizedKey);
      return { ok: true, message: 'ElevenLabs API key validated.' };
    } catch (err2) {
      const message = err1 instanceof Error ? err1.message : (err2 instanceof Error ? err2.message : 'ElevenLabs API key test failed.');
      if (/missing_permissions|voices_read/i.test(message)) {
        return { ok: true, message: 'ElevenLabs API key validated (Restricted scope).' };
      }
      return { ok: false, error: message };
    }
  }
};

const fetchElevenLabsVoices = async (apiKey: string, pageSize = 100, maxPages = 10) => {
  const voices: Array<{ voice_id: string; name: string }> = [];

  try {
    let nextPageToken: string | null = null;
    let pageCount = 0;

    do {
      const url = new URL(`${ELEVENLABS_V2_BASE_URL}/voices`);
      url.searchParams.set('page_size', String(Math.min(100, Math.max(1, pageSize))));
      if (nextPageToken) {
        url.searchParams.set('next_page_token', nextPageToken);
      }

      const data = await fetchElevenLabsJson<ElevenLabsVoiceListResponse>(
        url.toString(),
        apiKey,
        'fetch voices'
      );

      for (const voice of data.voices ?? []) {
        if (typeof voice.voice_id === 'string' && typeof voice.name === 'string') {
          voices.push({ voice_id: voice.voice_id, name: voice.name });
        }
      }

      nextPageToken = data.has_more && data.next_page_token ? data.next_page_token : null;
      pageCount += 1;
    } while (nextPageToken && pageCount < maxPages);

    if (voices.length > 0) {
      return voices;
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : '';
    if (/missing_permissions|voices_read|401|403/i.test(msg)) {
      sendAudioLog('ElevenLabs key lacks voice listing scope; using built-in default voices.');
      return DEFAULT_ELEVENLABS_VOICES;
    }
    throw error;
  }

  return DEFAULT_ELEVENLABS_VOICES;
};

const fetchElevenLabsModels = async (apiKey: string) => {
  try {
    const data = await fetchElevenLabsJson<ElevenLabsModelResponse[]>(
      `${ELEVENLABS_V1_BASE_URL}/models`,
      apiKey,
      'fetch models'
    );
    const models = Array.isArray(data) ? data : [];
    const filtered = models
      .filter(
        (m) =>
          m.can_do_text_to_speech !== false &&
          typeof m.model_id === 'string' &&
          typeof m.name === 'string'
      )
      .map((m) => ({ model_id: m.model_id as string, name: m.name as string }));

    return filtered.length > 0 ? filtered : DEFAULT_ELEVENLABS_MODELS;
  } catch {
    return DEFAULT_ELEVENLABS_MODELS;
  }
};

const requestElevenLabsAudio = async (
  text: string,
  settings: AppSettings,
  apiKey: string,
  signal: AbortSignal
) => {
  const voiceId = settings.elevenLabsVoiceId.trim();
  if (!voiceId) {
    throw new Error('ElevenLabs voice ID is not configured. Please select a voice in Settings.');
  }

  const modelId = settings.elevenLabsModelId.trim() || DEFAULT_ELEVENLABS_MODEL;
  const url = new URL(`${ELEVENLABS_V1_BASE_URL}/text-to-speech/${encodeURIComponent(voiceId)}`);
  url.searchParams.set('output_format', 'mp3_44100_128');

  const payload = {
    text,
    model_id: modelId,
    voice_settings: {
      stability: settings.elevenLabsStability,
      similarity_boost: settings.elevenLabsSimilarityBoost,
      style: settings.elevenLabsStyle,
      use_speaker_boost: settings.elevenLabsSpeakerBoost,
      speed: settings.elevenLabsSpeed,
    },
  };

  sendAudioLog(
    `ElevenLabs TTS | voice=${voiceId} model=${modelId} stability=${settings.elevenLabsStability} similarity=${settings.elevenLabsSimilarityBoost} style=${settings.elevenLabsStyle} speed=${settings.elevenLabsSpeed} speakerBoost=${settings.elevenLabsSpeakerBoost}`
  );

  const response = await fetch(url.toString(), {
    method: 'POST',
    headers: {
      'xi-api-key': sanitizeElevenLabsApiKey(apiKey),
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    const errorText = await response.text();
    const trimmed = errorText.trim();

    if (response.status === 401) {
      throw new Error('ElevenLabs API key is invalid, expired, or missing. Paste a new key and save it again.');
    }

    if (response.status === 429) {
      const retryDelaySec = parseElevenLabsRateLimitDelay(response);
      if (retryDelaySec !== null) {
        const error = new Error('Rate limited.');
        (error as RateLimitError).retryDelaySec = retryDelaySec;
        throw error;
      }
      const error = new Error('ElevenLabs: Rate limit exceeded. Please wait and retry.');
      (error as RateLimitError).retryDelaySec = 60;
      throw error;
    }

    if (response.status === 422) {
      throw new Error(`ElevenLabs: Invalid request — ${trimmed || 'check voice ID and settings.'}`);
    }

    throw new Error(
      trimmed
        ? `ElevenLabs request failed (${response.status}): ${trimmed}`
        : `ElevenLabs request failed (${response.status}).`
    );
  }

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
};

const previewElevenLabsVoice = async (
  voiceId: string,
  text: string,
  settings: AppSettings,
  apiKey: string
) => {
  const modelId = settings.elevenLabsModelId.trim() || DEFAULT_ELEVENLABS_MODEL;
  const url = new URL(`${ELEVENLABS_V1_BASE_URL}/text-to-speech/${encodeURIComponent(voiceId)}`);
  url.searchParams.set('output_format', 'mp3_44100_128');
  const payload = {
    text,
    model_id: modelId,
    voice_settings: {
      stability: settings.elevenLabsStability,
      similarity_boost: settings.elevenLabsSimilarityBoost,
      style: settings.elevenLabsStyle,
      use_speaker_boost: settings.elevenLabsSpeakerBoost,
      speed: settings.elevenLabsSpeed,
    },
  };

  const response = await fetch(url.toString(), {
    method: 'POST',
    headers: {
      'xi-api-key': sanitizeElevenLabsApiKey(apiKey),
      'Content-Type': 'application/json',
      Accept: 'audio/mpeg',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    await throwElevenLabsResponseError(response, 'preview voice');
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  return `data:audio/mp3;base64,${buffer.toString('base64')}`;
};

const buildGeminiAudioRequest = (
  text: string,
  settings: AppSettings
): Record<string, unknown> => {
  const voiceName =
    typeof settings.voiceName === 'string' && settings.voiceName.trim()
      ? settings.voiceName.trim()
      : 'Umbriel';

  return {
    contents: [
      {
        parts: [{ text }],
      },
    ],
    generationConfig: {
      responseModalities: ['AUDIO'],
      temperature: settings.temperature,
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  };
};

const maskApiKeyInUrl = (url: string) =>
  url.replace(/key=([^&]+)/, (_match, key) => {
    const trimmed = String(key);
    if (trimmed.length <= 4) {
      return 'key=****';
    }
    return `key=${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
  });

const parseRetryDelaySeconds = (value: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const match = /^(\d+(?:\.\d+)?)s$/.exec(trimmed);
    if (match) {
      const seconds = Number(match[1]);
      return Number.isFinite(seconds) ? seconds : null;
    }
    const asNumber = Number(trimmed);
    if (Number.isFinite(asNumber) && asNumber >= 0) {
      return asNumber;
    }
  }
  if (value && typeof value === 'object') {
    const maybeSeconds = (value as { seconds?: unknown }).seconds;
    if (typeof maybeSeconds === 'number' && Number.isFinite(maybeSeconds)) {
      return maybeSeconds;
    }
  }
  return null;
};

const extractRetryDelaySeconds = (payload: unknown) => {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const error = (payload as { error?: { details?: unknown } }).error;
  const details = Array.isArray(error?.details) ? error?.details : [];
  for (const entry of details) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const retryDelay = (entry as { retryDelay?: unknown }).retryDelay;
    const parsed = parseRetryDelaySeconds(retryDelay);
    if (parsed !== null) {
      return parsed;
    }
  }
  return null;
};

const getRetryAfterHeaderSeconds = (response: Response) => {
  const header = response.headers.get('Retry-After');
  if (!header) {
    return null;
  }
  return parseRetryDelaySeconds(header);
};

const requestGeminiAudio = async (
  text: string,
  settings: AppSettings,
  apiKey: string,
  signal: AbortSignal
) => {
  const model = settings.ttsModel || GEMINI_AUDIO_MODEL;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const payload = buildGeminiAudioRequest(text, settings);
  sendAudioLog(
    `Gemini TTS URL: ${maskApiKeyInUrl(url)} | model=${settings.ttsModel} voice=${(settings.voiceName || 'Umbriel').trim() || 'Umbriel'} temp=${settings.temperature} cooldown=${settings.cooldownSeconds}s`
  );
  sendAudioLog(`Gemini TTS payload: ${JSON.stringify(payload)}`);
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    const errorText = await response.text();
    const trimmed = errorText.trim();
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      parsed = null;
    }

    if (response.status === 429) {
      const retryDelaySec =
        extractRetryDelaySeconds(parsed) ?? getRetryAfterHeaderSeconds(response);
      if (retryDelaySec !== null) {
        const error = new Error('Rate limited.');
        (error as RateLimitError).retryDelaySec = retryDelaySec;
        throw error;
      }
    }

    throw new Error(
      trimmed
        ? `Gemini request failed (${response.status}): ${trimmed}`
        : `Gemini request failed (${response.status}).`
    );
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> };
    }>;
  };

  const part = data?.candidates?.[0]?.content?.parts?.[0];
  const inlineData = part?.inlineData;

  if (!inlineData?.data) {
    throw new Error('No audio data returned.');
  }

  return {
    buffer: Buffer.from(inlineData.data, 'base64'),
    mimeType: inlineData.mimeType ?? '',
  };
};

const buildAudioOutputPath = (outputDir: string, index: number, format: 'mp3' | 'wav') => {
  const basePath = buildAudioBasePath(outputDir, index);
  return `${basePath}.${format}`;
};

const buildAudioBasePath = (outputDir: string, index: number) => {
  const audioDir = path.join(outputDir, 'audios');
  fs.mkdirSync(audioDir, { recursive: true });
  const baseName = `audio_${String(index).padStart(3, '0')}`;
  return path.join(audioDir, baseName);
};

const buildFinalPrompt = (settings: AppSettings, segment: AudioSegmentInput) => {
  return (
    settings.basePrompt +
    '\n\nEXTRA STYLE:\n' +
    segment.extraPrompt +
    '\n\nTEXT:\n' +
    segment.text
  );
};

const getNextAudioAttempt = (outputDir: string, index: number) => {
  const { manifest } = loadManifest(outputDir);
  const manifestSegments = Array.isArray(manifest.segments)
    ? (manifest.segments as Array<Record<string, unknown>>)
    : [];
  const existing = manifestSegments.find((segment) => Number(segment.index) === index);
  const previousAttempts = existing ? Number(existing.attempts) : 0;
  return Number.isFinite(previousAttempts) && previousAttempts > 0 ? previousAttempts + 1 : 1;
};

const waitForRetry = async (delayMs: number) => {
  const started = Date.now();
  while (Date.now() - started < delayMs) {
    if (audioCancelled) {
      throw new Error('Audio generation cancelled.');
    }
    const remaining = delayMs - (Date.now() - started);
    const step = Math.min(500, Math.max(0, remaining));
    await new Promise((resolve) => setTimeout(resolve, step));
  }
};

const generateAudioForSegment = async (
  outputDir: string,
  segment: AudioSegmentInput,
  settings: AppSettings,
  apiKey: string
) => {
  // For ElevenLabs, apiKey is the EL key; for Gemini, the Gemini key.
  if (audioCancelled) {
    throw new Error('Audio generation cancelled.');
  }

  let attempts = getNextAudioAttempt(outputDir, segment.index);

  while (true) {
    const generatingUpdate: AudioSegmentUpdate = {
      index: segment.index,
      audioStatus: 'generating',
      attempts,
    };
    updateManifestSegment(outputDir, generatingUpdate);
    sendAudioSegment(generatingUpdate);
    sendAudioLog(`Generating audio for segment ${segment.index} (attempt ${attempts}).`);

    try {
      const cooldownMs = Math.max(0, Math.round(settings.cooldownSeconds * 1000));
      const sinceLast = Date.now() - lastAudioRequestAt;
      if (cooldownMs > 0 && sinceLast < cooldownMs) {
        const waitMs = cooldownMs - sinceLast;
        sendAudioLog(
          `Waiting ${Math.ceil(waitMs / 1000)}s before next request (cooldown).`
        );
        await waitForRetry(waitMs);
      }
      currentAudioAbort = new AbortController();
      lastAudioRequestAt = Date.now();

      if (settings.provider === 'elevenlabs') {
        // ── ElevenLabs path ───────────────────────────────────────────────
        sendAudioLog(`Sending request to ElevenLabs.`);
        const elText = settings.basePrompt
          ? `${settings.basePrompt}\n\n${segment.text}`
          : segment.text;
        const elBuffer = await requestElevenLabsAudio(
          elText,
          settings,
          apiKey,
          currentAudioAbort.signal
        );
        const audioPath = buildAudioOutputPath(outputDir, segment.index, 'mp3');
        fs.writeFileSync(audioPath, elBuffer);
        sendAudioLog(`ElevenLabs audio saved: ${audioPath} (${elBuffer.length} bytes)`);
        const durationSec = await probeAudioDurationSec(audioPath);
        sendAudioLog(`Audio duration: ${formatTimestamp(durationSec)}`);
        const successUpdate: AudioSegmentUpdate = {
          index: segment.index,
          audioStatus: 'success',
          audioPath,
          audioDurationSec: durationSec,
          attempts,
        };
        updateManifestSegment(outputDir, successUpdate);
        sendAudioSegment(successUpdate);
        return successUpdate;
      }

      // ── Gemini path ───────────────────────────────────────────────────
      const finalText = buildFinalPrompt(settings, segment);
      sendAudioLog(`Sending request to Gemini (${settings.outputFormat}).`);
      const { buffer, mimeType } = await requestGeminiAudio(
        finalText,
        settings,
        apiKey,
        currentAudioAbort.signal
      );

    sendAudioLog(
      `Gemini audio mimeType: ${mimeType || 'unknown'}, bytes: ${buffer.length}`
    );

    const normalizedMimeType = mimeType.toLowerCase();
    const isPcm =
      normalizedMimeType.startsWith('audio/l16') ||
      normalizedMimeType.includes('codec=pcm') ||
      normalizedMimeType.includes('audio/pcm');

    let audioPath = buildAudioOutputPath(outputDir, segment.index, settings.outputFormat);
    if (isPcm) {
      if (!ffmpegStatic) {
        throw new Error('ffmpeg binary not available.');
      }

      const basePath = buildAudioBasePath(outputDir, segment.index);
      const pcmPath = `${basePath}.pcm`;
      const wavPath = `${basePath}.wav`;

      fs.writeFileSync(pcmPath, buffer);
      sendAudioLog(`PCM saved: ${pcmPath}`);

      await runProcess(ffmpegStatic, [
        '-hide_banner',
        '-f',
        's16le',
        '-ar',
        '24000',
        '-ac',
        '1',
        '-i',
        pcmPath,
        '-y',
        wavPath,
      ]);
      sendAudioLog(`WAV converted: ${wavPath}`);

      if (settings.outputFormat === 'mp3') {
        const mp3Path = `${basePath}.mp3`;
        await runProcess(ffmpegStatic, [
          '-hide_banner',
          '-i',
          wavPath,
          '-y',
          mp3Path,
        ]);
        sendAudioLog(`MP3 converted: ${mp3Path}`);
        audioPath = mp3Path;
      } else {
        audioPath = wavPath;
      }
    } else {
      fs.writeFileSync(audioPath, buffer);
      sendAudioLog(`Audio saved: ${audioPath}`);
    }

    const durationSec = await probeAudioDurationSec(audioPath);
    sendAudioLog(`Audio duration: ${formatTimestamp(durationSec)}`);

      const successUpdate: AudioSegmentUpdate = {
        index: segment.index,
        audioStatus: 'success',
        audioPath,
        audioDurationSec: durationSec,
        attempts,
      };
      updateManifestSegment(outputDir, successUpdate);
      sendAudioSegment(successUpdate);
      return successUpdate;
    } catch (error) {
      const retryDelaySecRaw =
        typeof (error as RateLimitError).retryDelaySec === 'number'
          ? (error as RateLimitError).retryDelaySec
          : null;

      if (!audioCancelled && retryDelaySecRaw !== null) {
        const retryBaseSec = Math.max(5, retryDelaySecRaw);
        const delayMs = Math.max(1000, Math.round((retryBaseSec + 3) * 1000));
        const message = `Rate limited — retrying in ${Math.max(
          1,
          Math.ceil(delayMs / 1000)
        )}s`;
        sendAudioLog(message);
        await waitForRetry(delayMs);
        attempts += 1;
        continue;
      }

      const message =
        error instanceof Error ? error.message : 'Audio generation failed.';
      const lastErrorMessage = audioCancelled ? 'Audio generation cancelled.' : message;
      const failedUpdate: AudioSegmentUpdate = {
        index: segment.index,
        audioStatus: 'failed',
        attempts,
        lastError: audioCancelled ? 'Audio generation cancelled.' : lastErrorMessage,
      };
      updateManifestSegment(outputDir, failedUpdate);
      sendAudioSegment(failedUpdate);
      sendAudioLog(`Error on segment ${segment.index}: ${failedUpdate.lastError}`);
      return failedUpdate;
    } finally {
      currentAudioAbort = null;
    }
  }
};

const runFfmpegFinal = (args: string[]) =>
  new Promise<void>((resolve, reject) => {
    if (!ffmpegStatic) {
      reject(new Error('ffmpeg binary not available.'));
      return;
    }

    const child = spawn(ffmpegStatic, args, { windowsHide: true });
    currentFinalProcess = child;
    let stderr = '';

    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    child.on('error', (error) => {
      currentFinalProcess = null;
      reject(error);
    });

    child.on('close', (code) => {
      currentFinalProcess = null;
      if (finalCancelled) {
        reject(new Error('Final generation cancelled.'));
        return;
      }
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(stderr || `ffmpeg exited with code ${code}`));
      }
    });
  });

const buildFinalPartArgs = (
  segment: {
    duration: number;
    partPath: string;
    audioPath: string;
  },
  audioDurationSec: number,
  outputPath: string
) => {
  const ratio = audioDurationSec / segment.duration;
  if (!Number.isFinite(ratio) || ratio <= 0) {
    throw new Error('Invalid speed ratio.');
  }

  return [
    '-hide_banner',
    '-i',
    segment.partPath,
    '-i',
    segment.audioPath,
    '-filter_complex',
    `[0:v]setpts=PTS*${ratio}[v]`,
    '-map',
    '[v]',
    '-map',
    '1:a',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-shortest',
    '-movflags',
    '+faststart',
    '-y',
    outputPath,
  ];
};

const writeConcatList = (outputDir: string, partPaths: string[]) => {
  const listPath = path.join(outputDir, 'final_parts', 'concat_list.txt');
  const lines = partPaths
    .map((filePath) => `file '${path.resolve(filePath).replace(/\\\\/g, '/').replace(/\\\\/g, '/')}'`)
    .join('\n');
  fs.writeFileSync(listPath, lines, 'utf-8');
  return listPath;
};

const createWindow = () => {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 760,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#f4f2ee',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl);
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
};

app.whenReady().then(() => {
  ipcMain.handle('ping', async () => 'pong');
  ipcMain.handle('select-video', async (): Promise<VideoSelection | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Select MP4 Video',
      properties: ['openFile'],
      filters: [{ name: 'MP4 Video', extensions: ['mp4'] }],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    const filePath = result.filePaths[0];
    validateMp4Path(filePath);

    return {
      filePath,
      fileName: path.basename(filePath),
    };
  });
  ipcMain.handle('import-json', async (): Promise<JsonImportPayload | null> => {
    const result = await dialog.showOpenDialog({
      title: 'Import JSON',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    const filePath = result.filePaths[0];
    validateJsonPath(filePath);

    return {
      filePath,
      content: readTextFile(filePath),
    };
  });
  ipcMain.handle('settings-get', async (): Promise<AppSettings> => loadSettings());
  ipcMain.handle('settings-save', async (_event, settings: Partial<AppSettings>): Promise<AppSettings> => {
    return saveSettings(settings);
  });
  ipcMain.handle('ai-save-key', async (_event, apiKey: string) => {
    if (!apiKey || typeof apiKey !== 'string' || !apiKey.trim()) {
      throw new Error('API key is required.');
    }
    await keytar.setPassword(SETTINGS_SERVICE, API_KEY_ACCOUNT, apiKey.trim());
  });
  ipcMain.handle('ai-has-key', async () => {
    const storedKey = await keytar.getPassword(SETTINGS_SERVICE, API_KEY_ACCOUNT);
    return Boolean(storedKey);
  });
  ipcMain.handle('ai-test-key', async () => {
    const storedKey = await keytar.getPassword(SETTINGS_SERVICE, API_KEY_ACCOUNT);
    if (!storedKey) {
      return { ok: false, error: 'No API key saved.' };
    }
    return testGeminiKey(storedKey);
  });
  ipcMain.handle('ai-clear-key', async () => {
    await keytar.deletePassword(SETTINGS_SERVICE, API_KEY_ACCOUNT);
  });
  ipcMain.handle('probe-video', async (_event, filePath: string): Promise<VideoProbe> => {
    validateMp4Path(filePath);
    return probeVideoFile(filePath);
  });
  ipcMain.handle('split-video', async (_event, payload: SplitRequest): Promise<SplitResult> => {
    if (splitInProgress) {
      throw new Error('Split already in progress.');
    }

    splitInProgress = true;
    splitCancelled = false;

    try {
      if (!payload || typeof payload !== 'object') {
        throw new Error('Invalid split payload.');
      }

      validateMp4Path(payload.videoPath);
      const segments = normalizeSplitSegments(payload.segments);
      const mode: SplitMode = payload.mode === 'fast' ? 'fast' : 'accurate';
      const { outputDir } = resolveOutputDir(payload.outputDir);
      const partsDir = path.join(outputDir, 'parts');

      fs.mkdirSync(partsDir, { recursive: true });

      sendSplitLog(`Split started (${mode}).`);
      sendSplitLog(`Output directory: ${outputDir}`);
      sendSplitProgress({ completed: 0, total: segments.length, current: 0 });

      const outputSegments: SplitSegmentOutput[] = [];

      for (const segment of segments) {
        if (splitCancelled) {
          throw new Error('Split cancelled.');
        }

        const partName = `part_${String(segment.index).padStart(3, '0')}.mp4`;
        const partPath = path.join(partsDir, partName);

        sendSplitProgress({
          completed: outputSegments.length,
          total: segments.length,
          current: segment.index,
        });
        sendSplitLog(
          `Splitting ${partName} (${formatTimestamp(segment.start)} - ${formatTimestamp(segment.end)})`
        );

        const args = buildFfmpegArgs(payload.videoPath, partPath, segment, mode);
        await runFfmpegSplit(args);

        outputSegments.push({
          ...segment,
          duration: segment.end - segment.start,
          partPath,
          audioStatus: 'pending',
        });

        sendSplitProgress({
          completed: outputSegments.length,
          total: segments.length,
          current: segment.index,
        });
        sendSplitLog(`Saved ${partPath}`);
      }

      const manifestPath = path.join(outputDir, 'project.manifest.json');
      const manifest = {
        videoPath: payload.videoPath,
        outputDir,
        segments: outputSegments,
      };
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');
      sendSplitLog(`Manifest written: ${manifestPath}`);
      sendSplitLog('Split complete.');

      sendSplitProgress({
        completed: outputSegments.length,
        total: segments.length,
        current: segments.length,
      });

      return { outputDir, manifestPath, segments: outputSegments };
    } catch (error) {
      if (splitCancelled) {
        sendSplitLog('Split cancelled.');
      } else {
        const message = error instanceof Error ? error.message : 'Split failed.';
        sendSplitLog(`Error: ${message}`);
      }
      throw error;
    } finally {
      splitInProgress = false;
      splitCancelled = false;
      currentSplitProcess = null;
    }
  });
  ipcMain.handle('cancel-split', async () => {
    if (!splitInProgress) {
      return;
    }
    splitCancelled = true;
    if (currentSplitProcess) {
      currentSplitProcess.kill();
    }
    sendSplitLog('Cancellation requested.');
  });
  ipcMain.handle('audio-generate-all', async (_event, payload: AudioGenerateAllRequest) => {
    if (audioInProgress) {
      throw new Error('Audio generation already in progress.');
    }

    audioInProgress = true;
    audioCancelled = false;

    try {
      if (!payload || typeof payload !== 'object') {
        throw new Error('Invalid audio payload.');
      }
      if (!payload.outputDir || typeof payload.outputDir !== 'string') {
        throw new Error('Output directory is missing.');
      }

      const segments = normalizeSplitSegments(payload.segments);
      const settings = loadSettings();
      const apiKeyAccount = settings.provider === 'elevenlabs' ? ELEVENLABS_API_KEY_ACCOUNT : API_KEY_ACCOUNT;
      const apiKey = await keytar.getPassword(SETTINGS_SERVICE, apiKeyAccount);
      if (!apiKey) {
        throw new Error(
          settings.provider === 'elevenlabs'
            ? 'No ElevenLabs API key saved. Please add your key in Settings.'
            : 'No Gemini API key saved.'
        );
      }

      fs.mkdirSync(payload.outputDir, { recursive: true });

      sendAudioLog('Audio generation started.');
      sendAudioLog(`Output directory: ${payload.outputDir}`);
      sendAudioProgress({
        completed: 0,
        total: segments.length,
        current: 0,
        success: 0,
        failed: 0,
      });

      let completed = 0;
      let success = 0;
      let failed = 0;

      for (const segment of segments) {
        if (audioCancelled) {
          sendAudioLog('Audio generation cancelled.');
          break;
        }

        sendAudioProgress({
          completed,
          total: segments.length,
          current: segment.index,
          success,
          failed,
        });

        const update = await generateAudioForSegment(
          payload.outputDir,
          segment,
          settings,
          apiKey
        );

        if (update.audioStatus === 'success') {
          success += 1;
        } else {
          failed += 1;
        }
        completed += 1;

        sendAudioProgress({
          completed,
          total: segments.length,
          current: segment.index,
          success,
          failed,
        });

        if (audioCancelled) {
          sendAudioLog('Audio generation cancelled.');
          break;
        }
        if (settings.stopOnFirstError && update.audioStatus === 'failed') {
          sendAudioLog('Stopped after first error.');
          break;
        }
      }

      if (!audioCancelled) {
        sendAudioLog('Audio generation complete.');
      }

      return {
        completed,
        total: segments.length,
        current: audioCancelled ? 0 : segments[segments.length - 1]?.index ?? 0,
        success,
        failed,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Audio generation failed.';
      sendAudioLog(`Error: ${message}`);
      throw error;
    } finally {
      audioInProgress = false;
      audioCancelled = false;
      currentAudioAbort = null;
    }
  });
  ipcMain.handle('audio-resume', async (_event, payload: AudioResumeRequest) => {
    if (audioInProgress) {
      throw new Error('Audio generation already in progress.');
    }

    audioInProgress = true;
    audioCancelled = false;

    try {
      if (!payload || typeof payload !== 'object') {
        throw new Error('Invalid audio payload.');
      }
      if (!payload.outputDir || typeof payload.outputDir !== 'string') {
        throw new Error('Output directory is missing.');
      }

      const segmentsWithState = normalizeResumeSegments(payload.segments);
      const settings = loadSettings();
      const apiKeyAccount = settings.provider === 'elevenlabs' ? ELEVENLABS_API_KEY_ACCOUNT : API_KEY_ACCOUNT;
      const apiKey = await keytar.getPassword(SETTINGS_SERVICE, apiKeyAccount);
      if (!apiKey) {
        throw new Error(
          settings.provider === 'elevenlabs'
            ? 'No ElevenLabs API key saved. Please add your key in Settings.'
            : 'No Gemini API key saved.'
        );
      }

      const todoSegments = segmentsWithState.filter(
        (segment) =>
          segment.audioStatus !== 'success' ||
          !segment.audioPath ||
          !isFileAccessible(segment.audioPath)
      );

      const { success: successDone, failed: failedDone, completed: completedDone } =
        summarizeExistingAudio(segmentsWithState);

      fs.mkdirSync(payload.outputDir, { recursive: true });

      sendAudioLog(
        `Resume requested: ${completedDone}/${segmentsWithState.length} already processed.`
      );
      if (todoSegments.length === 0) {
        sendAudioLog('Nothing to resume. All segments already have audio.');
        sendAudioProgress({
          completed: completedDone,
          total: segmentsWithState.length,
          current: segmentsWithState.length > 0 ? segmentsWithState.length : 0,
          success: successDone,
          failed: failedDone,
        });
        return {
          completed: completedDone,
          total: segmentsWithState.length,
          current: segmentsWithState.length > 0 ? segmentsWithState.length : 0,
          success: successDone,
          failed: failedDone,
        };
      }

      sendAudioProgress({
        completed: completedDone,
        total: segmentsWithState.length,
        current: todoSegments[0].index,
        success: successDone,
        failed: failedDone,
      });

      let completed = completedDone;
      let success = successDone;
      let failed = failedDone;

      for (const segment of todoSegments) {
        if (audioCancelled) {
          sendAudioLog('Audio generation cancelled.');
          break;
        }

        sendAudioProgress({
          completed,
          total: segmentsWithState.length,
          current: segment.index,
          success,
          failed,
        });

        const update = await generateAudioForSegment(
          payload.outputDir,
          segment,
          settings,
          apiKey
        );

        if (update.audioStatus === 'success') {
          success += 1;
        } else {
          failed += 1;
        }
        completed += 1;

        sendAudioProgress({
          completed,
          total: segmentsWithState.length,
          current: segment.index,
          success,
          failed,
        });

        if (audioCancelled) {
          sendAudioLog('Audio generation cancelled.');
          break;
        }
        if (settings.stopOnFirstError && update.audioStatus === 'failed') {
          sendAudioLog('Stopped after first error.');
          break;
        }
      }

      if (!audioCancelled) {
        sendAudioLog('Resume complete.');
      }

      return {
        completed,
        total: segmentsWithState.length,
        current:
          audioCancelled && todoSegments.length > 0
            ? todoSegments[0].index
            : segmentsWithState[segmentsWithState.length - 1]?.index ?? 0,
        success,
        failed,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Audio resume failed.';
      sendAudioLog(`Error: ${message}`);
      throw error;
    } finally {
      audioInProgress = false;
      audioCancelled = false;
      currentAudioAbort = null;
    }
  });
  ipcMain.handle('audio-generate-one', async (_event, payload: AudioGenerateOneRequest) => {
    if (audioInProgress) {
      throw new Error('Audio generation already in progress.');
    }

    audioInProgress = true;
    audioCancelled = false;

    try {
      if (!payload || typeof payload !== 'object') {
        throw new Error('Invalid audio payload.');
      }
      if (!payload.outputDir || typeof payload.outputDir !== 'string') {
        throw new Error('Output directory is missing.');
      }
      if (!payload.segment) {
        throw new Error('Segment is missing.');
      }

      const segment = normalizeSingleAudioSegment(payload.segment);
      const settings = loadSettings();
      const apiKeyAccount = settings.provider === 'elevenlabs' ? ELEVENLABS_API_KEY_ACCOUNT : API_KEY_ACCOUNT;
      const apiKey = await keytar.getPassword(SETTINGS_SERVICE, apiKeyAccount);
      if (!apiKey) {
        throw new Error(
          settings.provider === 'elevenlabs'
            ? 'No ElevenLabs API key saved. Please add your key in Settings.'
            : 'No Gemini API key saved.'
        );
      }

      fs.mkdirSync(payload.outputDir, { recursive: true });

      sendAudioProgress({
        completed: 0,
        total: 1,
        current: segment.index,
        success: 0,
        failed: 0,
      });

      const update = await generateAudioForSegment(
        payload.outputDir,
        segment,
        settings,
        apiKey
      );

      sendAudioProgress({
        completed: 1,
        total: 1,
        current: segment.index,
        success: update.audioStatus === 'success' ? 1 : 0,
        failed: update.audioStatus === 'failed' ? 1 : 0,
      });

      return update;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Audio generation failed.';
      sendAudioLog(`Error: ${message}`);
      throw error;
    } finally {
      audioInProgress = false;
      audioCancelled = false;
      currentAudioAbort = null;
    }
  });
  ipcMain.handle('audio-cancel', async () => {
    if (!audioInProgress) {
      return;
    }
    audioCancelled = true;
    if (currentAudioAbort) {
      currentAudioAbort.abort();
    }
    sendAudioLog('Cancellation requested.');
  });
  ipcMain.handle('final-generate', async (_event, payload: FinalGenerateRequest) => {
    if (finalInProgress) {
      throw new Error('Final generation already in progress.');
    }

    finalInProgress = true;
    finalCancelled = false;

    try {
      if (!payload || typeof payload !== 'object') {
        throw new Error('Invalid final payload.');
      }
      if (!payload.outputDir || typeof payload.outputDir !== 'string') {
        throw new Error('Output directory is missing.');
      }

      const segments = normalizeFinalSegments(payload.segments);
      const finalPartsDir = path.join(payload.outputDir, 'final_parts');
      fs.mkdirSync(finalPartsDir, { recursive: true });

      sendFinalLog('Final generation started.');
      sendFinalLog(`Output directory: ${payload.outputDir}`);
      sendFinalProgress({ completed: 0, total: segments.length, current: 0 });

      const finalPartPaths: string[] = [];
      let completed = 0;

      for (const segment of segments) {
        if (finalCancelled) {
          throw new Error('Final generation cancelled.');
        }

        const audioDurationSec =
          typeof segment.audioDurationSec === 'number'
            ? segment.audioDurationSec
            : await probeAudioDurationSec(segment.audioPath);

        if (!Number.isFinite(audioDurationSec) || audioDurationSec <= 0) {
          throw new Error(`Invalid audio duration for segment ${segment.index}.`);
        }

        const outputPath = path.join(
          finalPartsDir,
          `final_part_${String(segment.index).padStart(3, '0')}.mp4`
        );

        sendFinalProgress({
          completed,
          total: segments.length,
          current: segment.index,
        });
        sendFinalLog(
          `Finalizing segment ${segment.index} (${formatTimestamp(segment.duration)} -> ${formatTimestamp(audioDurationSec)})`
        );

        const args = buildFinalPartArgs(
          {
            duration: segment.duration,
            partPath: segment.partPath,
            audioPath: segment.audioPath,
          },
          audioDurationSec,
          outputPath
        );
        await runFfmpegFinal(args);

        const generatedAt = new Date().toISOString();
        updateManifestFinalPart(payload.outputDir, {
          index: segment.index,
          finalPartPath: outputPath,
          finalPartGeneratedAt: generatedAt,
          finalDurationSec: audioDurationSec,
        });

        finalPartPaths.push(outputPath);
        completed += 1;

        sendFinalProgress({
          completed,
          total: segments.length,
          current: segment.index,
        });
        sendFinalLog(`Saved ${outputPath}`);
      }

      const finalVideoPath = path.join(payload.outputDir, 'final_video.mp4');
      sendFinalLog('Concatenating final parts.');
      const concatListPath = writeConcatList(payload.outputDir, finalPartPaths);
      await runFfmpegFinal([
        '-hide_banner',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        concatListPath,
        '-c',
        'copy',
        '-y',
        finalVideoPath,
      ]);

      const finalGeneratedAt = new Date().toISOString();
      updateManifestFinalVideo(payload.outputDir, {
        finalVideoPath,
        finalPartsDir,
        finalGeneratedAt,
      });

      sendFinalLog(`Final video saved: ${finalVideoPath}`);
      sendFinalLog('Final generation complete.');
      sendFinalProgress({
        completed: segments.length,
        total: segments.length,
        current: segments.length,
      });

      return { outputDir: payload.outputDir, finalPartsDir, finalVideoPath };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Final generation failed.';
      sendFinalLog(`Error: ${message}`);
      throw error;
    } finally {
      finalInProgress = false;
      finalCancelled = false;
      currentFinalProcess = null;
    }
  });
  ipcMain.handle('final-cancel', async () => {
    if (!finalInProgress) {
      return;
    }
    finalCancelled = true;
    if (currentFinalProcess) {
      currentFinalProcess.kill();
    }
    sendFinalLog('Cancellation requested.');
  });
  ipcMain.handle('reveal-file', async (_event, filePath: string) => {
    if (!filePath) {
      return;
    }
    shell.showItemInFolder(filePath);
  });

  ipcMain.handle('read-audio-data-url', async (_event, filePath: string) => {
    if (!filePath || typeof filePath !== 'string' || !fs.existsSync(filePath)) {
      throw new Error('Audio file not found.');
    }
    const buffer = fs.readFileSync(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const mimeType = ext === '.wav' ? 'audio/wav' : 'audio/mpeg';
    return `data:${mimeType};base64,${buffer.toString('base64')}`;
  });

  // ── ElevenLabs IPC handlers ───────────────────────────────────────────────
  ipcMain.handle('elevenlabs-save-key', async (_event, apiKey: string) => {
    if (!apiKey || typeof apiKey !== 'string') {
      throw new Error('API key is required.');
    }
    const sanitizedKey = sanitizeElevenLabsApiKey(apiKey);
    if (!sanitizedKey) {
      throw new Error('API key is required.');
    }
    const testResult = await testElevenLabsKey(sanitizedKey);
    if (!testResult.ok) {
      throw new Error(testResult.error ?? 'ElevenLabs API key test failed.');
    }
    await keytar.setPassword(SETTINGS_SERVICE, ELEVENLABS_API_KEY_ACCOUNT, sanitizedKey);
  });

  ipcMain.handle('elevenlabs-has-key', async () => {
    const storedKey = await keytar.getPassword(SETTINGS_SERVICE, ELEVENLABS_API_KEY_ACCOUNT);
    return Boolean(storedKey);
  });

  ipcMain.handle('elevenlabs-test-key', async () => {
    const storedKey = await keytar.getPassword(SETTINGS_SERVICE, ELEVENLABS_API_KEY_ACCOUNT);
    if (!storedKey) {
      return { ok: false, error: 'No ElevenLabs API key saved.' };
    }
    return testElevenLabsKey(storedKey);
  });

  ipcMain.handle('elevenlabs-clear-key', async () => {
    await keytar.deletePassword(SETTINGS_SERVICE, ELEVENLABS_API_KEY_ACCOUNT);
  });

  ipcMain.handle('elevenlabs-get-voices', async () => {
    const storedKey = await keytar.getPassword(SETTINGS_SERVICE, ELEVENLABS_API_KEY_ACCOUNT);
    if (!storedKey) {
      throw new Error('No ElevenLabs API key saved.');
    }
    return fetchElevenLabsVoices(storedKey);
  });

  ipcMain.handle('elevenlabs-get-models', async () => {
    const storedKey = await keytar.getPassword(SETTINGS_SERVICE, ELEVENLABS_API_KEY_ACCOUNT);
    if (!storedKey) {
      throw new Error('No ElevenLabs API key saved.');
    }
    return fetchElevenLabsModels(storedKey);
  });

  ipcMain.handle(
    'elevenlabs-preview-voice',
    async (_event, payload: { voiceId: string; text: string }) => {
      const storedKey = await keytar.getPassword(SETTINGS_SERVICE, ELEVENLABS_API_KEY_ACCOUNT);
      if (!storedKey) {
        throw new Error('No ElevenLabs API key saved.');
      }
      if (!payload?.voiceId) {
        throw new Error('Voice ID is required.');
      }
      const settings = loadSettings();
      const previewText = payload.text?.trim() || 'Hello! This is a voice preview.';
      return previewElevenLabsVoice(payload.voiceId, previewText, settings, storedKey);
    }
  );

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
