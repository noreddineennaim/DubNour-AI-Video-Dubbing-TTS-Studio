import { useEffect, useRef, useState } from 'react';

type VideoSelection = {
  filePath: string;
  fileName: string;
};

type VideoProbe = {
  durationSec: number;
  width: number;
  height: number;
};

type Segment = {
  index: number;
  start: number;
  end: number;
  duration: number;
  text: string;
  extraPrompt: string;
  partPath?: string;
  audioStatus?: AudioStatus;
  audioPath?: string;
  audioDurationSec?: number;
  attempts?: number;
  lastError?: string;
};

type JsonStatus = 'loaded' | 'invalid' | null;

type SplitMode = 'accurate' | 'fast';

type SplitProgress = {
  completed: number;
  total: number;
  current: number;
};

type AudioStatus = 'pending' | 'generating' | 'success' | 'failed';

type AudioProgress = {
  completed: number;
  total: number;
  current: number;
  success: number;
  failed: number;
};

type FinalProgress = {
  completed: number;
  total: number;
  current: number;
};

type AppSettingsState = {
  provider: 'google-gemini' | 'elevenlabs';
  ttsModel: string;
  voiceName: string;
  elevenLabsVoiceId: string;
  elevenLabsModelId: string;
  elevenLabsSpeed: number;
} | null;

const MainPage = () => {
  const [appSettings, setAppSettings] = useState<AppSettingsState>(null);
  const [pingResult, setPingResult] = useState<string>('Not pinged yet.');
  const [isLoading, setIsLoading] = useState(false);
  const [videoSelection, setVideoSelection] = useState<VideoSelection | null>(null);
  const [videoProbe, setVideoProbe] = useState<VideoProbe | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [isVideoLoading, setIsVideoLoading] = useState(false);
  const [jsonStatus, setJsonStatus] = useState<JsonStatus>(null);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [isJsonLoading, setIsJsonLoading] = useState(false);
  const [splitMode, setSplitMode] = useState<SplitMode>('accurate');
  const [splitProgress, setSplitProgress] = useState<SplitProgress>({
    completed: 0,
    total: 0,
    current: 0,
  });
  const [splitLogs, setSplitLogs] = useState<string[]>([]);
  const [isSplitting, setIsSplitting] = useState(false);
  const [splitComplete, setSplitComplete] = useState(false);
  const [splitOutputDir, setSplitOutputDir] = useState<string | null>(null);
  const [audioProgress, setAudioProgress] = useState<AudioProgress>({
    completed: 0,
    total: 0,
    current: 0,
    success: 0,
    failed: 0,
  });
  const [audioLogs, setAudioLogs] = useState<string[]>([]);
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioStatusMessage, setAudioStatusMessage] = useState<string | null>(null);
  const [finalProgress, setFinalProgress] = useState<FinalProgress>({
    completed: 0,
    total: 0,
    current: 0,
  });
  const [finalLogs, setFinalLogs] = useState<string[]>([]);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [finalError, setFinalError] = useState<string | null>(null);

  // Load app settings to display active TTS provider & voice details
  useEffect(() => {
    let active = true;
    const fetchSettings = async () => {
      try {
        if (window.api?.settings?.getSettings) {
          const s = await window.api.settings.getSettings();
          if (active) {
            setAppSettings({
              provider: s.provider,
              ttsModel: s.ttsModel,
              voiceName: s.voiceName,
              elevenLabsVoiceId: s.elevenLabsVoiceId,
              elevenLabsModelId: s.elevenLabsModelId,
              elevenLabsSpeed: s.elevenLabsSpeed,
            });
          }
        }
      } catch {
        // Fallback silently if settings fail to load
      }
    };
    fetchSettings();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!window.api?.onSplitProgress || !window.api?.onSplitLog) {
      return;
    }

    const unsubscribeProgress = window.api.onSplitProgress((payload) => {
      setSplitProgress(payload);
    });
    const unsubscribeLog = window.api.onSplitLog((message) => {
      setSplitLogs((prev) => [...prev, message]);
    });

    return () => {
      unsubscribeProgress?.();
      unsubscribeLog?.();
    };
  }, []);

  useEffect(() => {
    if (
      !window.api?.audio?.onAudioProgress ||
      !window.api?.audio?.onAudioLog ||
      !window.api?.audio?.onAudioSegment
    ) {
      return;
    }

    const unsubscribeProgress = window.api.audio.onAudioProgress((payload) => {
      setAudioProgress(payload);
    });
    const unsubscribeLog = window.api.audio.onAudioLog((message) => {
      setAudioLogs((prev) => [...prev, message]);
      if (message.startsWith('Rate limited')) {
        setAudioStatusMessage(message);
      } else if (
        message.startsWith('Generating audio for segment') ||
        message.startsWith('Audio generation complete.') ||
        message.startsWith('Audio generation cancelled.') ||
        message.startsWith('Error on segment')
      ) {
        setAudioStatusMessage(null);
      }
    });
    const unsubscribeSegment = window.api.audio.onAudioSegment((payload) => {
      setSegments((prev) =>
        prev.map((segment) => {
          if (segment.index !== payload.index) {
            return segment;
          }

          const nextLastError =
            typeof payload.lastError === 'string'
              ? payload.lastError
              : payload.audioStatus === 'success'
              ? undefined
              : segment.lastError;

          return {
            ...segment,
            audioStatus: payload.audioStatus,
            audioPath: payload.audioPath ?? segment.audioPath,
            audioDurationSec:
              typeof payload.audioDurationSec === 'number'
                ? payload.audioDurationSec
                : segment.audioDurationSec,
            attempts:
              typeof payload.attempts === 'number' ? payload.attempts : segment.attempts,
            lastError: nextLastError,
          };
        })
      );
    });

    return () => {
      unsubscribeProgress?.();
      unsubscribeLog?.();
      unsubscribeSegment?.();
    };
  }, []);

  useEffect(() => {
    if (!window.api?.final?.onFinalProgress || !window.api?.final?.onFinalLog) {
      return;
    }

    const unsubscribeProgress = window.api.final.onFinalProgress((payload) => {
      setFinalProgress(payload);
    });
    const unsubscribeLog = window.api.final.onFinalLog((message) => {
      setFinalLogs((prev) => [...prev, message]);
    });

    return () => {
      unsubscribeProgress?.();
      unsubscribeLog?.();
    };
  }, []);

  const handlePing = async () => {
    setIsLoading(true);

    try {
      if (!window.api?.ping) {
        setPingResult('API unavailable in this context.');
        return;
      }

      const response = await window.api.ping();
      setPingResult(response);
    } catch {
      setPingResult('Ping failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const formatDuration = (durationSec: number | null) => {
    if (durationSec === null || !Number.isFinite(durationSec)) {
      return '--';
    }

    const totalMs = Math.round(durationSec * 1000);
    const ms = totalMs % 1000;
    const totalSec = Math.floor(totalMs / 1000);
    const seconds = totalSec % 60;
    const totalMinutes = Math.floor(totalSec / 60);
    const minutes = totalMinutes % 60;
    const hours = Math.floor(totalMinutes / 60);

    const pad = (value: number, size: number) => value.toString().padStart(size, '0');
    return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(ms, 3)}`;
  };

  const formatResolution = (probe: VideoProbe | null) => {
    if (!probe || !Number.isFinite(probe.width) || !Number.isFinite(probe.height)) {
      return '--';
    }
    return `${probe.width}x${probe.height}`;
  };

  const previewText = (value: string, limit = 52) => {
    const trimmed = value.trim();
    if (!trimmed) {
      return '--';
    }
    return trimmed.length > limit ? `${trimmed.slice(0, limit)}...` : trimmed;
  };

  const formatSignedSeconds = (value: number) => {
    const sign = value >= 0 ? '+' : '-';
    return `${sign}${Math.abs(value).toFixed(2)}s`;
  };

  const getAudioMismatch = (segment: Segment) => {
    if (typeof segment.audioDurationSec !== 'number') {
      return null;
    }
    const diff = segment.audioDurationSec - segment.duration;
    return { diff, good: Math.abs(diff) <= 1 };
  };

  const toFileUrl = (filePath: string) => {
    const normalized = filePath.replace(/\\/g, '/');
    const prefix = normalized.startsWith('/') ? '' : '/';
    return encodeURI(`file://${prefix}${normalized}`);
  };

  const renderAudioStatus = (status?: AudioStatus) => {
    const value: AudioStatus = status ?? 'pending';
    if (value === 'success') {
      return <span className="chip success">✅ success</span>;
    }
    if (value === 'failed') {
      return <span className="chip danger">❌ failed</span>;
    }
    if (value === 'generating') {
      return <span className="chip neutral">generating</span>;
    }
    return <span className="chip">pending</span>;
  };

  const renderAudioMismatch = (segment: Segment) => {
    const mismatch = getAudioMismatch(segment);
    if (!mismatch) {
      return <span className="muted-text">--</span>;
    }
    if (mismatch.good) {
      return <span className="chip success">✅ Good</span>;
    }
    return (
      <span className="chip warning">
        ⚠️ Mismatch {formatSignedSeconds(mismatch.diff)}
      </span>
    );
  };

  const getMissingAudioIndices = () =>
    segments
      .filter((segment) => segment.audioStatus !== 'success' || !segment.audioPath)
      .map((segment) => segment.index);

  const parseSegments = (payload: unknown) => {
    if (!payload || typeof payload !== 'object') {
      throw new Error('Invalid JSON structure.');
    }

    const segmentsValue = (payload as { segments?: unknown }).segments;
    if (!Array.isArray(segmentsValue) || segmentsValue.length === 0) {
      throw new Error('Segments array is missing.');
    }

    const total = segmentsValue.length;
    const seen = new Set<number>();
    const parsed = segmentsValue.map((segment) => {
      const record = segment as {
        index?: unknown;
        start?: unknown;
        end?: unknown;
        text?: unknown;
        extraPrompt?: unknown;
      };
      const index = Number(record.index);
      if (!Number.isInteger(index) || index < 1 || index > total) {
        throw new Error('Invalid segment index.');
      }
      if (seen.has(index)) {
        throw new Error('Duplicate segment index.');
      }

      const start = Number(record.start);
      const end = Number(record.end);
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
        duration: end - start,
        text: typeof record.text === 'string' ? record.text : '',
        extraPrompt: typeof record.extraPrompt === 'string' ? record.extraPrompt : '',
      };
    });

    parsed.sort((a, b) => a.index - b.index);

    return parsed;
  };

  const resetAudioState = () => {
    setAudioProgress({
      completed: 0,
      total: 0,
      current: 0,
      success: 0,
      failed: 0,
    });
    setAudioLogs([]);
    setIsGeneratingAudio(false);
    setAudioStatusMessage(null);
  };

  const resetFinalState = () => {
    setFinalProgress({ completed: 0, total: 0, current: 0 });
    setFinalLogs([]);
    setIsFinalizing(false);
    setFinalError(null);
  };

  const resetSplitState = () => {
    setSplitComplete(false);
    setSplitOutputDir(null);
    setSplitProgress({ completed: 0, total: 0, current: 0 });
    setSplitLogs([]);
    resetAudioState();
    resetFinalState();
  };

  const createProjectId = () => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    return `project-${stamp}`;
  };

  const handleImportJson = async () => {
    setIsJsonLoading(true);

    try {
      if (!window.api?.importJson) {
        setJsonStatus('invalid');
        setSegments([]);
        resetSplitState();
        return;
      }

      const result = await window.api.importJson();
      if (!result) {
        return;
      }

      const parsed = parseSegments(JSON.parse(result.content));
      setSegments(parsed);
      setJsonStatus('loaded');
      resetSplitState();
    } catch {
      setJsonStatus('invalid');
      setSegments([]);
      resetSplitState();
    } finally {
      setIsJsonLoading(false);
    }
  };

  const handleSelectVideo = async () => {
    setIsVideoLoading(true);
    setVideoError(null);

    try {
      if (!window.api?.selectVideo || !window.api?.probeVideo) {
        setVideoError('Video selection unavailable in this context.');
        return;
      }

      const selection = await window.api.selectVideo();
      if (!selection) {
        return;
      }

      setVideoSelection(selection);
      setVideoProbe(null);
      resetSplitState();

      const probe = await window.api.probeVideo(selection.filePath);
      setVideoProbe(probe);
    } catch {
      setVideoError('Unable to load video metadata.');
      setVideoProbe(null);
    } finally {
      setIsVideoLoading(false);
    }
  };

  const handleSplit = async () => {
    if (!videoSelection || jsonStatus !== 'loaded' || segments.length === 0) {
      return;
    }
    if (!window.api?.splitVideoFromJson) {
      return;
    }

    setIsSplitting(true);
    setSplitComplete(false);
    setSplitLogs([]);
    setSplitProgress({ completed: 0, total: segments.length, current: 0 });
    resetAudioState();

    try {
      const payload = {
        videoPath: videoSelection.filePath,
        segments: segments.map((segment) => ({
          index: segment.index,
          start: segment.start,
          end: segment.end,
          text: segment.text,
          extraPrompt: segment.extraPrompt,
        })),
        outputDir: createProjectId(),
        mode: splitMode,
      };

      const result = await window.api.splitVideoFromJson(payload);
      setSegments(result.segments);
      setSplitOutputDir(result.outputDir);
      setSplitComplete(true);
    } catch {
      setSplitComplete(false);
    } finally {
      setIsSplitting(false);
    }
  };

  const handleCancelSplit = async () => {
    if (!window.api?.cancelSplit) {
      return;
    }
    await window.api.cancelSplit();
  };

  const handleGenerateAllAudio = async () => {
    if (!splitOutputDir || !window.api?.audio?.generateAll) {
      return;
    }

    setIsGeneratingAudio(true);
    setAudioLogs([]);
    setAudioStatusMessage(null);
    setAudioProgress({
      completed: 0,
      total: segments.length,
      current: 0,
      success: 0,
      failed: 0,
    });

    try {
      await window.api.audio.generateAll({
        outputDir: splitOutputDir,
        segments: segments.map((segment) => ({
          index: segment.index,
          start: segment.start,
          end: segment.end,
          text: segment.text,
          extraPrompt: segment.extraPrompt,
        })),
      });
    } finally {
      setIsGeneratingAudio(false);
    }
  };

  const handleCancelAudio = async () => {
    if (!window.api?.audio?.cancelGeneration) {
      return;
    }
    await window.api.audio.cancelGeneration();
    setIsGeneratingAudio(false);
  };

  const handleResumeAudio = async () => {
    if (!splitOutputDir || !window.api?.audio?.resumeGeneration) {
      return;
    }

    setIsGeneratingAudio(true);
    setAudioStatusMessage(null);

    try {
      await window.api.audio.resumeGeneration({
        outputDir: splitOutputDir,
        segments: segments.map((segment) => ({
          index: segment.index,
          start: segment.start,
          end: segment.end,
          text: segment.text,
          extraPrompt: segment.extraPrompt,
          audioStatus: segment.audioStatus,
          audioPath: segment.audioPath,
          audioDurationSec: segment.audioDurationSec,
        })),
      });
    } finally {
      setIsGeneratingAudio(false);
    }
  };

  const handleGenerateSegment = async (segment: Segment) => {
    if (!splitOutputDir || !window.api?.audio?.generateSegment) {
      return;
    }

    setIsGeneratingAudio(true);
    setAudioStatusMessage(null);

    try {
      await window.api.audio.generateSegment({
        outputDir: splitOutputDir,
        segment: {
          index: segment.index,
          start: segment.start,
          end: segment.end,
          text: segment.text,
          extraPrompt: segment.extraPrompt,
        },
      });
    } finally {
      setIsGeneratingAudio(false);
    }
  };

  const handlePlayAudio = async (audioPath?: string) => {
    if (!audioPath) {
      return;
    }
    try {
      const dataUrl = await window.api.readAudioDataUrl(audioPath);
      if (audioRef.current) {
        audioRef.current.pause();
      }
      const audio = new Audio(dataUrl);
      audioRef.current = audio;
      await audio.play();
    } catch {
      // Playback failures are non-fatal
    }
  };

  const handleGenerateFinal = async () => {
    if (!window.api?.final?.generateFinal) {
      return;
    }

    const missingIndices = getMissingAudioIndices();
    if (missingIndices.length > 0) {
      setFinalError(`Missing or failed audio for segments: ${missingIndices.join(', ')}`);
      return;
    }
    if (!splitOutputDir) {
      setFinalError('Output directory not available.');
      return;
    }

    setFinalError(null);
    setIsFinalizing(true);
    setFinalLogs([]);
    setFinalProgress({ completed: 0, total: segments.length, current: 0 });

    try {
      await window.api.final.generateFinal({
        outputDir: splitOutputDir,
        segments: segments.map((segment) => ({
          index: segment.index,
          start: segment.start,
          end: segment.end,
          duration: segment.duration,
          partPath: segment.partPath ?? '',
          audioPath: segment.audioPath ?? '',
          audioDurationSec: segment.audioDurationSec,
          audioStatus: segment.audioStatus,
        })),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Final generation failed.';
      setFinalError(message);
    } finally {
      setIsFinalizing(false);
    }
  };

  const handleCancelFinal = async () => {
    if (!window.api?.final?.cancelFinal) {
      return;
    }
    await window.api.final.cancelFinal();
    setIsFinalizing(false);
  };

  const handleReveal = async (filePath?: string) => {
    if (!filePath || !window.api?.revealFile) {
      return;
    }
    await window.api.revealFile(filePath);
  };

  const handleSegmentUpdate = (
    index: number,
    field: 'text' | 'extraPrompt',
    value: string
  ) => {
    setSegments((prev) =>
      prev.map((segment) =>
        segment.index === index ? { ...segment, [field]: value } : segment
      )
    );
  };

  const canSplit =
    !!videoSelection && jsonStatus === 'loaded' && segments.length > 0 && !isSplitting;
  const canGenerateAudio =
    !!splitOutputDir && splitComplete && segments.length > 0 && !isGeneratingAudio;
  const missingAudioIndices = getMissingAudioIndices();
  const canResumeAudio =
    !!splitOutputDir &&
    splitComplete &&
    segments.length > 0 &&
    !isGeneratingAudio &&
    missingAudioIndices.length > 0;
  const audioTotal = audioProgress.total || segments.length;
  const audioCurrent = audioProgress.current > 0 ? audioProgress.current : '--';
  const canGenerateFinal =
    !!splitOutputDir &&
    splitComplete &&
    segments.length > 0 &&
    missingAudioIndices.length === 0 &&
    !isFinalizing;
  const showPreview = jsonStatus === 'loaded' && segments.length > 0 && !splitComplete;
  const showSegmentsTable = splitComplete && segments.length > 0;
  const progressLabel = isSplitting && splitProgress.total > 0
    ? `Splitting ${splitProgress.current}/${splitProgress.total}`
    : splitComplete
    ? 'Split complete.'
    : 'Idle';

  return (
    <div className="cards-grid">
      <section className="card">
        <div className="card-header">
          <h3>Video Input</h3>
          <span className="chip">MP4</span>
        </div>
        <p className="card-subtitle">
          Select an MP4 file to inspect its metadata before processing.
        </p>
        <button className="primary-button" type="button" onClick={handleSelectVideo}>
          {isVideoLoading ? 'Selecting...' : 'Select Video'}
        </button>
        {videoError ? <p className="error-text">{videoError}</p> : null}
        <div className="meta-list">
          <div className="meta-row">
            <span className="meta-label">File name</span>
            <span className="meta-value">
              {videoSelection?.fileName ?? 'Not selected'}
            </span>
          </div>
          <div className="meta-row">
            <span className="meta-label">Full path</span>
            <span className="meta-value meta-path">
              {videoSelection?.filePath ?? 'Not selected'}
            </span>
          </div>
          <div className="meta-row">
            <span className="meta-label">Duration</span>
            <span className="meta-value">
              {formatDuration(videoProbe?.durationSec ?? null)}
            </span>
          </div>
          <div className="meta-row">
            <span className="meta-label">Resolution</span>
            <span className="meta-value">{formatResolution(videoProbe)}</span>
          </div>
        </div>
      </section>
      <section className="card">
        <div className="card-header">
          <h3>JSON Import</h3>
          {jsonStatus ? (
            <span className={jsonStatus === 'loaded' ? 'chip success' : 'chip danger'}>
              {jsonStatus === 'loaded' ? 'JSON Loaded ✅' : 'Invalid JSON ❌'}
            </span>
          ) : null}
        </div>
        <p className="card-subtitle">
          Import a JSON file to load segment timings and prompts.
        </p>
        <button className="primary-button" type="button" onClick={handleImportJson}>
          {isJsonLoading ? 'Importing...' : 'Import JSON'}
        </button>
      </section>
      <section className="card wide">
        <div className="card-header">
          <h3>Split</h3>
          <span className="chip neutral">FFmpeg</span>
        </div>
        <p className="card-subtitle">
          Split the selected video into silent parts using JSON timings.
        </p>
        <div className="split-toolbar">
          <div className="mode-toggle" role="group" aria-label="Split mode">
            <button
              className={splitMode === 'accurate' ? 'mode-button active' : 'mode-button'}
              type="button"
              onClick={() => setSplitMode('accurate')}
              disabled={isSplitting}
            >
              Accurate
            </button>
            <button
              className={splitMode === 'fast' ? 'mode-button active' : 'mode-button'}
              type="button"
              onClick={() => setSplitMode('fast')}
              disabled={isSplitting}
            >
              Fast
            </button>
          </div>
          <button
            className="primary-button"
            type="button"
            onClick={handleSplit}
            disabled={!canSplit}
          >
            {isSplitting ? 'Splitting...' : 'Split'}
          </button>
          <button
            className="secondary-button"
            type="button"
            onClick={handleCancelSplit}
            disabled={!isSplitting}
          >
            Cancel
          </button>
        </div>
        <div className="progress-row">
          <progress
            className="progress"
            value={splitProgress.completed}
            max={Math.max(splitProgress.total, 1)}
          />
          <span className="progress-count">
            {splitProgress.completed}/{splitProgress.total}
          </span>
        </div>
        <p className="split-status">{progressLabel}</p>
        <div className="log-panel">
          {splitLogs.length === 0 ? (
            <span className="log-empty">No logs yet.</span>
          ) : (
            splitLogs.map((line, index) => (
              <div className="log-line" key={`${line}-${index}`}>
                {line}
              </div>
            ))
          )}
        </div>
      </section>
      <section className="card wide">
        <div className="card-header">
          <h3>Audio Generation</h3>
          <span className={appSettings?.provider === 'elevenlabs' ? 'chip success' : 'chip neutral'}>
            {appSettings?.provider === 'elevenlabs' ? '🎙️ ElevenLabs' : '🔷 Google Gemini'}
          </span>
        </div>
        <p className="card-subtitle">
          Generate speech audio sequentially using {appSettings?.provider === 'elevenlabs' ? 'ElevenLabs' : 'Google Gemini'}.
          {appSettings && (
            <span style={{ display: 'block', marginTop: '4px', fontSize: '0.84rem', color: 'var(--accent-strong)' }}>
              {appSettings.provider === 'elevenlabs'
                ? `Active Voice: ${appSettings.elevenLabsVoiceId || 'Default'} | Model: ${appSettings.elevenLabsModelId || 'eleven_multilingual_v2'} | Speed: ${appSettings.elevenLabsSpeed}x`
                : `Active Voice: ${appSettings.voiceName || 'Umbriel'} | Model: ${appSettings.ttsModel || 'gemini-2.5-pro-preview-tts'}`}
            </span>
          )}
        </p>
        <div className="audio-toolbar">
          <button
            className="primary-button"
            type="button"
            onClick={handleGenerateAllAudio}
            disabled={!canGenerateAudio}
          >
            {isGeneratingAudio ? 'Generating...' : 'Generate Audios (All)'}
          </button>
          <button
            className="secondary-button"
            type="button"
            onClick={handleResumeAudio}
            disabled={!canResumeAudio}
          >
            Resume / Continue
          </button>
          <button
            className="secondary-button"
            type="button"
            onClick={handleCancelAudio}
            disabled={!isGeneratingAudio}
          >
            Cancel Generation
          </button>
          <div className="audio-summary">
            <span>Total {audioTotal}</span>
            <span>Success {audioProgress.success}</span>
            <span>Failed {audioProgress.failed}</span>
            <span>Current {audioCurrent}</span>
          </div>
        </div>
        {audioStatusMessage ? (
          <div className="audio-status">
            <span className="chip warning">{audioStatusMessage}</span>
          </div>
        ) : null}
        <div className="log-panel">
          {audioLogs.length === 0 ? (
            <span className="log-empty">No logs yet.</span>
          ) : (
            audioLogs.map((line, index) => (
              <div className="log-line" key={`${line}-${index}`}>
                {line}
              </div>
            ))
          )}
        </div>
      </section>
      <section className="card wide">
        <div className="card-header">
          <h3>Final Export</h3>
          <span className="chip neutral">MP4</span>
        </div>
        <p className="card-subtitle">
          Merge generated audio with parts and export the final video.
        </p>
        <div className="final-toolbar">
          <button
            className="primary-button"
            type="button"
            onClick={handleGenerateFinal}
            disabled={!canGenerateFinal}
          >
            {isFinalizing ? 'Generating...' : 'Generate Final Video'}
          </button>
          <button
            className="secondary-button"
            type="button"
            onClick={handleCancelFinal}
            disabled={!isFinalizing}
          >
            Cancel
          </button>
        </div>
        {splitComplete && missingAudioIndices.length > 0 ? (
          <p className="error-text">
            Missing or failed audio for segments: {missingAudioIndices.join(', ')}
          </p>
        ) : null}
        {finalError ? <p className="error-text">{finalError}</p> : null}
        <div className="progress-row">
          <progress
            className="progress"
            value={finalProgress.completed}
            max={Math.max(finalProgress.total, 1)}
          />
          <span className="progress-count">
            {finalProgress.completed}/{finalProgress.total}
          </span>
        </div>
        <p className="split-status">
          {isFinalizing && finalProgress.total > 0
            ? `Finalizing ${finalProgress.current}/${finalProgress.total}`
            : finalProgress.total > 0
            ? 'Final export complete.'
            : 'Idle'}
        </p>
        <div className="log-panel">
          {finalLogs.length === 0 ? (
            <span className="log-empty">No logs yet.</span>
          ) : (
            finalLogs.map((line, index) => (
              <div className="log-line" key={`${line}-${index}`}>
                {line}
              </div>
            ))
          )}
        </div>
      </section>
      {showPreview ? (
        <section className="card wide">
          <div className="card-header">
            <h3>Segments Preview</h3>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Start</th>
                  <th>End</th>
                  <th>Duration</th>
                  <th>Text</th>
                  <th>Extra Prompt</th>
                </tr>
              </thead>
              <tbody>
                {segments.map((segment) => (
                  <tr key={segment.index}>
                    <td>{segment.index}</td>
                    <td>{formatDuration(segment.start)}</td>
                    <td>{formatDuration(segment.end)}</td>
                    <td>{formatDuration(segment.duration)}</td>
                    <td>{previewText(segment.text)}</td>
                    <td>{previewText(segment.extraPrompt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      {showSegmentsTable ? (
        <section className="card wide">
          <div className="card-header">
            <h3>Segments Table</h3>
          </div>
          <div className="table-wrap">
            <table className="table segments-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Start</th>
                  <th>End</th>
                  <th>Duration</th>
                  <th>Part file path</th>
                  <th>Reveal</th>
                  <th>Text</th>
                  <th>Extra Prompt</th>
                  <th>Audio status</th>
                  <th>Audio duration</th>
                  <th>Mismatch</th>
                  <th>Audio actions</th>
                </tr>
              </thead>
              <tbody>
                {segments.map((segment) => (
                  <tr key={segment.index}>
                    <td>{segment.index}</td>
                    <td>{formatDuration(segment.start)}</td>
                    <td>{formatDuration(segment.end)}</td>
                    <td>{formatDuration(segment.duration)}</td>
                    <td>
                      <span className="path-text">{segment.partPath ?? '--'}</span>
                    </td>
                    <td>
                      <button
                        className="secondary-button compact"
                        type="button"
                        onClick={() => handleReveal(segment.partPath)}
                        disabled={!segment.partPath}
                      >
                        Reveal
                      </button>
                    </td>
                    <td>
                      <textarea
                        value={segment.text}
                        onChange={(event) =>
                          handleSegmentUpdate(segment.index, 'text', event.target.value)
                        }
                        rows={3}
                      />
                    </td>
                    <td>
                      <textarea
                        value={segment.extraPrompt}
                        onChange={(event) =>
                          handleSegmentUpdate(segment.index, 'extraPrompt', event.target.value)
                        }
                        rows={3}
                      />
                    </td>
                    <td>{renderAudioStatus(segment.audioStatus)}</td>
                    <td>{formatDuration(segment.audioDurationSec ?? null)}</td>
                    <td>{renderAudioMismatch(segment)}</td>
                    <td>
                      <div className="audio-actions">
                        <button
                          className="secondary-button compact"
                          type="button"
                          onClick={() => handleGenerateSegment(segment)}
                          disabled={!canGenerateAudio}
                        >
                          Generate
                        </button>
                        <button
                          className="secondary-button compact"
                          type="button"
                          onClick={() => handleGenerateSegment(segment)}
                          disabled={!canGenerateAudio}
                        >
                          Regenerate
                        </button>
                        <button
                          className="secondary-button compact"
                          type="button"
                          onClick={() => handlePlayAudio(segment.audioPath)}
                          disabled={!segment.audioPath}
                        >
                          Play
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      <section className="card">
        <div className="card-header">
          <h3>System Check</h3>
          <span className="chip">IPC</span>
        </div>
        <p className="card-subtitle">
          Verify the secure main-process bridge is responding.
        </p>
        <button className="primary-button" type="button" onClick={handlePing}>
          {isLoading ? 'Pinging...' : 'Ping Main Process'}
        </button>
        <div className="result-row">
          <span className="result-label">Result</span>
          <span className="result-value">{pingResult}</span>
        </div>
      </section>
      <section className="card">
        <div className="card-header">
          <h3>Workflow Queue</h3>
          <span className="chip neutral">Draft</span>
        </div>
        <p className="card-subtitle">
          Upcoming projects will appear here as they move through the pipeline.
        </p>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Project</th>
                <th>Status</th>
                <th>Owner</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Episode 12 - EN Dub</td>
                <td>Queued</td>
                <td>Studio A</td>
              </tr>
              <tr>
                <td>Feature Cut - Mixdown</td>
                <td>Review</td>
                <td>Sound Team</td>
              </tr>
              <tr>
                <td>Trailer - Voice Cast</td>
                <td>Drafting</td>
                <td>Talent Ops</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

export default MainPage;

