export {};

declare global {
  interface Window {
    api: {
      ping: () => Promise<string>;
      selectVideo: () => Promise<{ filePath: string; fileName: string } | null>;
      importJson: () => Promise<{ filePath: string; content: string } | null>;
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
      }) => Promise<{
        outputDir: string;
        manifestPath: string;
        segments: Array<{
          index: number;
          start: number;
          end: number;
          duration: number;
          text: string;
          extraPrompt: string;
          partPath: string;
          audioStatus: 'pending' | 'generating' | 'success' | 'failed';
          audioPath?: string;
          audioDurationSec?: number;
          attempts?: number;
          lastError?: string;
        }>;
      }>;
      cancelSplit: () => Promise<void>;
      onSplitProgress: (
        callback: (payload: { completed: number; total: number; current: number }) => void
      ) => () => void;
      onSplitLog: (callback: (message: string) => void) => () => void;
      revealFile: (filePath: string) => Promise<void>;
      readAudioDataUrl: (filePath: string) => Promise<string>;
      settings: {
        getSettings: () => Promise<{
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
        }>;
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
        }) => Promise<{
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
        }>;
      };
      ai: {
        saveApiKey: (key: string) => Promise<void>;
        hasApiKey: () => Promise<boolean>;
        testApiKey: () => Promise<{ ok: boolean; error?: string; message?: string }>;
        clearApiKey: () => Promise<void>;
      };
      elevenlabs: {
        saveApiKey: (key: string) => Promise<void>;
        hasApiKey: () => Promise<boolean>;
        testApiKey: () => Promise<{ ok: boolean; error?: string; message?: string }>;
        clearApiKey: () => Promise<void>;
        getVoices: () => Promise<Array<{ voice_id: string; name: string }>>;
        getModels: () => Promise<Array<{ model_id: string; name: string }>>;
        previewVoice: (payload: { voiceId: string; text: string }) => Promise<string>;
      };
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
        }) => Promise<{
          completed: number;
          total: number;
          current: number;
          success: number;
          failed: number;
        }>;
        generateSegment: (payload: {
          outputDir: string;
          segment: {
            index: number;
            start: number;
            end: number;
            text: string;
            extraPrompt: string;
          };
        }) => Promise<{
          index: number;
          audioStatus: 'pending' | 'generating' | 'success' | 'failed';
          audioPath?: string;
          audioDurationSec?: number;
          attempts?: number;
          lastError?: string;
        }>;
        cancelGeneration: () => Promise<void>;
        onAudioProgress: (
          callback: (payload: {
            completed: number;
            total: number;
            current: number;
            success: number;
            failed: number;
          }) => void
        ) => () => void;
        onAudioLog: (callback: (message: string) => void) => () => void;
        onAudioSegment: (
          callback: (payload: {
            index: number;
            audioStatus: 'pending' | 'generating' | 'success' | 'failed';
            audioPath?: string;
            audioDurationSec?: number;
            attempts?: number;
            lastError?: string;
          }) => void
        ) => () => void;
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
        }) => Promise<{
          completed: number;
          total: number;
          current: number;
          success: number;
          failed: number;
        }>;
      };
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
        }) => Promise<{
          outputDir: string;
          finalPartsDir: string;
          finalVideoPath: string;
        }>;
        cancelFinal: () => Promise<void>;
        onFinalProgress: (
          callback: (payload: { completed: number; total: number; current: number }) => void
        ) => () => void;
        onFinalLog: (callback: (message: string) => void) => () => void;
      };
      probeVideo: (filePath: string) => Promise<{
        durationSec: number;
        width: number;
        height: number;
      }>;
    };
  }
}
