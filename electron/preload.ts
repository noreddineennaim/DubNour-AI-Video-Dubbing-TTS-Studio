import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
  ping: () => ipcRenderer.invoke('ping'),
  selectVideo: () => ipcRenderer.invoke('select-video'),
  probeVideo: (filePath: string) => ipcRenderer.invoke('probe-video', filePath),
  importJson: () => ipcRenderer.invoke('import-json'),
  splitVideoFromJson: (payload: {
    videoPath: string;
    segments: Array<{
      index: number;
      start: number;
      end: number;
      text: string;
      extraPrompt: string;
    }>;
    outputDir: string;
    mode: 'accurate' | 'fast';
  }) => ipcRenderer.invoke('split-video', payload),
  cancelSplit: () => ipcRenderer.invoke('cancel-split'),
  onSplitProgress: (
    callback: (payload: { completed: number; total: number; current: number }) => void
  ) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: {
      completed: number;
      total: number;
      current: number;
    }) => {
      callback(payload);
    };
    ipcRenderer.on('split-progress', handler);
    return () => {
      ipcRenderer.removeListener('split-progress', handler);
    };
  },
  onSplitLog: (callback: (message: string) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, message: string) => {
      callback(message);
    };
    ipcRenderer.on('split-log', handler);
    return () => {
      ipcRenderer.removeListener('split-log', handler);
    };
  },
  revealFile: (filePath: string) => ipcRenderer.invoke('reveal-file', filePath),
  readAudioDataUrl: (filePath: string) => ipcRenderer.invoke('read-audio-data-url', filePath),
  settings: {
    getSettings: () => ipcRenderer.invoke('settings-get'),
    saveSettings: (settings: {
      provider: 'google-gemini' | 'elevenlabs';
      ttsModel: string;
      voiceName: string;
      outputFormat: 'mp3' | 'wav';
      basePrompt: string;
      autoGenerateAfterSplit: boolean;
      stopOnFirstError: boolean;
      temperature: number;
      cooldownSeconds: number;
      elevenLabsVoiceId: string;
      elevenLabsModelId: string;
      elevenLabsStability: number;
      elevenLabsSimilarityBoost: number;
      elevenLabsStyle: number;
      elevenLabsSpeed: number;
      elevenLabsSpeakerBoost: boolean;
    }) => ipcRenderer.invoke('settings-save', settings),
  },
  ai: {
    saveApiKey: (key: string) => ipcRenderer.invoke('ai-save-key', key),
    hasApiKey: () => ipcRenderer.invoke('ai-has-key'),
    testApiKey: () => ipcRenderer.invoke('ai-test-key'),
    clearApiKey: () => ipcRenderer.invoke('ai-clear-key'),
  },
  elevenlabs: {
    saveApiKey: (key: string) => ipcRenderer.invoke('elevenlabs-save-key', key),
    hasApiKey: () => ipcRenderer.invoke('elevenlabs-has-key'),
    testApiKey: () => ipcRenderer.invoke('elevenlabs-test-key'),
    clearApiKey: () => ipcRenderer.invoke('elevenlabs-clear-key'),
    getVoices: () => ipcRenderer.invoke('elevenlabs-get-voices'),
    getModels: () => ipcRenderer.invoke('elevenlabs-get-models'),
    previewVoice: (payload: { voiceId: string; text: string }) =>
      ipcRenderer.invoke('elevenlabs-preview-voice', payload),
  },
  audio: {
    generateAll: (payload: {
      outputDir: string;
      segments: Array<{
        index: number;
        start: number;
        end: number;
        text: string;
        extraPrompt: string;
      }>;
    }) => ipcRenderer.invoke('audio-generate-all', payload),
    resumeGeneration: (payload: {
      outputDir: string;
      segments: Array<{
        index: number;
        start: number;
        end: number;
        text: string;
        extraPrompt: string;
        audioStatus?: 'pending' | 'generating' | 'success' | 'failed';
        audioPath?: string;
        audioDurationSec?: number;
      }>;
    }) => ipcRenderer.invoke('audio-resume', payload),
    generateSegment: (payload: {
      outputDir: string;
      segment: {
        index: number;
        start: number;
        end: number;
        text: string;
        extraPrompt: string;
      };
    }) => ipcRenderer.invoke('audio-generate-one', payload),
    cancelGeneration: () => ipcRenderer.invoke('audio-cancel'),
    onAudioProgress: (
      callback: (payload: {
        completed: number;
        total: number;
        current: number;
        success: number;
        failed: number;
      }) => void
    ) => {
      const handler = (
        _event: Electron.IpcRendererEvent,
        payload: {
          completed: number;
          total: number;
          current: number;
          success: number;
          failed: number;
        }
      ) => {
        callback(payload);
      };
      ipcRenderer.on('audio-progress', handler);
      return () => {
        ipcRenderer.removeListener('audio-progress', handler);
      };
    },
    onAudioLog: (callback: (message: string) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, message: string) => {
        callback(message);
      };
      ipcRenderer.on('audio-log', handler);
      return () => {
        ipcRenderer.removeListener('audio-log', handler);
      };
    },
    onAudioSegment: (
      callback: (payload: {
        index: number;
        audioStatus: 'pending' | 'generating' | 'success' | 'failed';
        audioPath?: string;
        audioDurationSec?: number;
        attempts?: number;
        lastError?: string;
      }) => void
    ) => {
      const handler = (
        _event: Electron.IpcRendererEvent,
        payload: {
          index: number;
          audioStatus: 'pending' | 'generating' | 'success' | 'failed';
          audioPath?: string;
          audioDurationSec?: number;
          attempts?: number;
          lastError?: string;
        }
      ) => {
        callback(payload);
      };
      ipcRenderer.on('audio-segment', handler);
      return () => {
        ipcRenderer.removeListener('audio-segment', handler);
      };
    },
  },
  final: {
    generateFinal: (payload: {
      outputDir: string;
      segments: Array<{
        index: number;
        start: number;
        end: number;
        duration: number;
        partPath: string;
        audioPath: string;
        audioDurationSec?: number;
        audioStatus?: 'pending' | 'generating' | 'success' | 'failed';
      }>;
    }) => ipcRenderer.invoke('final-generate', payload),
    cancelFinal: () => ipcRenderer.invoke('final-cancel'),
    onFinalProgress: (
      callback: (payload: { completed: number; total: number; current: number }) => void
    ) => {
      const handler = (
        _event: Electron.IpcRendererEvent,
        payload: { completed: number; total: number; current: number }
      ) => {
        callback(payload);
      };
      ipcRenderer.on('final-progress', handler);
      return () => {
        ipcRenderer.removeListener('final-progress', handler);
      };
    },
    onFinalLog: (callback: (message: string) => void) => {
      const handler = (_event: Electron.IpcRendererEvent, message: string) => {
        callback(message);
      };
      ipcRenderer.on('final-log', handler);
      return () => {
        ipcRenderer.removeListener('final-log', handler);
      };
    },
  },
});
