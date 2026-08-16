import { useEffect, useRef, useState } from 'react';

type Provider = 'google-gemini' | 'elevenlabs';

type AppSettings = {
  provider: Provider;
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
};

type KeyStatus = 'unknown' | 'stored' | 'missing' | 'invalid';

type FeedbackState = {
  status: 'ok' | 'error';
  message: string;
} | null;

type ElevenLabsVoice = { voice_id: string; name: string };
type ElevenLabsModel = { model_id: string; name: string };

const DEFAULT_SETTINGS: AppSettings = {
  provider: 'google-gemini',
  ttsModel: 'gemini-2.5-pro-preview-tts',
  voiceName: '',
  outputFormat: 'mp3',
  basePrompt: '',
  autoGenerateAfterSplit: false,
  stopOnFirstError: false,
  temperature: 0.7,
  cooldownSeconds: 5,
  elevenLabsVoiceId: '',
  elevenLabsModelId: 'eleven_multilingual_v2',
  elevenLabsStability: 0.5,
  elevenLabsSimilarityBoost: 0.75,
  elevenLabsStyle: 0.0,
  elevenLabsSpeed: 1.0,
  elevenLabsSpeakerBoost: true,
};

const DEFAULT_ELEVENLABS_MODEL_OPTION: ElevenLabsModel = {
  model_id: 'eleven_multilingual_v2',
  name: 'eleven_multilingual_v2 (default)',
};

const getErrorMessage = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback;

const isElevenLabsAuthError = (message: string) =>
  /401|unauthorized|invalid|expired|missing|needs_authorization/i.test(message);

const SettingsPage = () => {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  // Gemini key state
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [geminiKeyStatus, setGeminiKeyStatus] = useState<KeyStatus>('unknown');
  const [geminiKeyFeedback, setGeminiKeyFeedback] = useState<FeedbackState>(null);
  const [geminiTestFeedback, setGeminiTestFeedback] = useState<FeedbackState>(null);
  const [isSavingGeminiKey, setIsSavingGeminiKey] = useState(false);
  const [isTestingGeminiKey, setIsTestingGeminiKey] = useState(false);

  // ElevenLabs key state
  const [elKeyInput, setElKeyInput] = useState('');
  const [elKeyStatus, setElKeyStatus] = useState<KeyStatus>('unknown');
  const [elKeyFeedback, setElKeyFeedback] = useState<FeedbackState>(null);
  const [elTestFeedback, setElTestFeedback] = useState<FeedbackState>(null);
  const [isSavingElKey, setIsSavingElKey] = useState(false);
  const [isTestingElKey, setIsTestingElKey] = useState(false);

  // ElevenLabs voice/model lists
  const [elVoices, setElVoices] = useState<ElevenLabsVoice[]>([]);
  const [elModels, setElModels] = useState<ElevenLabsModel[]>([]);
  const [isFetchingVoices, setIsFetchingVoices] = useState(false);
  const [voiceFetchError, setVoiceFetchError] = useState<string | null>(null);

  // ElevenLabs preview
  const [previewText, setPreviewText] = useState('Hello! This is a voice preview.');
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [previewFeedback, setPreviewFeedback] = useState<FeedbackState>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Settings save
  const [saveFeedback, setSaveFeedback] = useState<FeedbackState>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Load settings + key statuses on mount
  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        if (window.api?.settings?.getSettings) {
          const loaded = await window.api.settings.getSettings();
          if (active) setSettings({ ...DEFAULT_SETTINGS, ...loaded });
        }
        if (window.api?.ai?.hasApiKey) {
          const hasKey = await window.api.ai.hasApiKey();
          if (active) setGeminiKeyStatus(hasKey ? 'stored' : 'missing');
        }
        if (window.api?.elevenlabs?.hasApiKey) {
          const hasKey = await window.api.elevenlabs.hasApiKey();
          if (active) setElKeyStatus(hasKey ? 'stored' : 'missing');
        }
      } catch {
        if (active) {
          setGeminiKeyStatus('unknown');
          setElKeyStatus('unknown');
        }
      }
    };

    load();
    return () => { active = false; };
  }, []);

  // Auto-fetch voices & models when EL is selected and key is stored
  useEffect(() => {
    if (settings.provider === 'elevenlabs' && elKeyStatus === 'stored') {
      handleFetchVoicesAndModels();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.provider, elKeyStatus]);

  const updateSettings = (updates: Partial<AppSettings>) => {
    setSettings((prev) => ({
      ...prev,
      ...updates,
      temperature:
        typeof updates.temperature === 'number'
          ? Math.min(1.5, Math.max(0, updates.temperature))
          : prev.temperature,
      cooldownSeconds:
        typeof updates.cooldownSeconds === 'number'
          ? Math.min(300, Math.max(0, updates.cooldownSeconds))
          : prev.cooldownSeconds,
      elevenLabsStability:
        typeof updates.elevenLabsStability === 'number'
          ? Math.min(1, Math.max(0, updates.elevenLabsStability))
          : prev.elevenLabsStability,
      elevenLabsSimilarityBoost:
        typeof updates.elevenLabsSimilarityBoost === 'number'
          ? Math.min(1, Math.max(0, updates.elevenLabsSimilarityBoost))
          : prev.elevenLabsSimilarityBoost,
      elevenLabsStyle:
        typeof updates.elevenLabsStyle === 'number'
          ? Math.min(1, Math.max(0, updates.elevenLabsStyle))
          : prev.elevenLabsStyle,
      elevenLabsSpeed:
        typeof updates.elevenLabsSpeed === 'number'
          ? Math.min(4, Math.max(0.7, updates.elevenLabsSpeed))
          : prev.elevenLabsSpeed,
    }));
  };

  const handleSaveSettings = async () => {
    if (!window.api?.settings?.saveSettings) {
      setSaveFeedback({ status: 'error', message: 'Settings API unavailable.' });
      return;
    }
    setIsSaving(true);
    setSaveFeedback(null);
    try {
      const saved = await window.api.settings.saveSettings(settings);
      setSettings(saved);
      setSaveFeedback({ status: 'ok', message: 'Settings saved.' });
    } catch {
      setSaveFeedback({ status: 'error', message: 'Failed to save settings.' });
    } finally {
      setIsSaving(false);
    }
  };

  // ── Gemini key handlers ──────────────────────────────────────────────────
  const handleSaveGeminiKey = async () => {
    const trimmed = geminiKeyInput.trim();
    if (!trimmed) {
      setGeminiKeyFeedback({ status: 'error', message: 'API key is required.' });
      return;
    }
    setIsSavingGeminiKey(true);
    setGeminiKeyFeedback(null);
    try {
      await window.api.ai.saveApiKey(trimmed);
      setGeminiKeyInput('');
      setGeminiKeyStatus('stored');
      setGeminiKeyFeedback({ status: 'ok', message: 'Key saved to system keychain.' });
    } catch {
      setGeminiKeyFeedback({ status: 'error', message: 'Failed to save API key.' });
    } finally {
      setIsSavingGeminiKey(false);
    }
  };

  const handleTestGeminiKey = async () => {
    setIsTestingGeminiKey(true);
    setGeminiTestFeedback(null);
    try {
      const result = await window.api.ai.testApiKey();
      if (result.ok) {
        setGeminiTestFeedback({ status: 'ok', message: result.message ?? 'API key validated.' });
        setGeminiKeyStatus('stored');
      } else {
        setGeminiTestFeedback({ status: 'error', message: result.error ?? 'API key test failed.' });
      }
    } catch {
      setGeminiTestFeedback({ status: 'error', message: 'API key test failed.' });
    } finally {
      setIsTestingGeminiKey(false);
    }
  };

  const handleClearGeminiKey = async () => {
    try {
      await window.api.ai.clearApiKey();
      setGeminiKeyInput('');
      setGeminiKeyStatus('missing');
      setGeminiKeyFeedback({ status: 'ok', message: 'Gemini API key cleared.' });
      setGeminiTestFeedback(null);
    } catch {
      setGeminiKeyFeedback({ status: 'error', message: 'Failed to clear Gemini API key.' });
    }
  };

  // ── ElevenLabs key handlers ──────────────────────────────────────────────
  const handleSaveElKey = async () => {
    const trimmed = elKeyInput.trim();
    if (!trimmed) {
      setElKeyFeedback({ status: 'error', message: 'API key is required.' });
      return;
    }
    setIsSavingElKey(true);
    setElKeyFeedback(null);
    try {
      await window.api.elevenlabs.saveApiKey(trimmed);
      setElKeyInput('');
      setElKeyStatus('stored');
      setElKeyFeedback({ status: 'ok', message: 'Key validated and saved to system keychain.' });
      // Auto-fetch voices/models after saving key
      await handleFetchVoicesAndModels();
    } catch (err) {
      const message = getErrorMessage(err, 'Failed to save API key.');
      setElKeyStatus(isElevenLabsAuthError(message) ? 'invalid' : 'unknown');
      setElKeyFeedback({ status: 'error', message });
    } finally {
      setIsSavingElKey(false);
    }
  };

  const handleTestElKey = async () => {
    setIsTestingElKey(true);
    setElTestFeedback(null);
    try {
      const result = await window.api.elevenlabs.testApiKey();
      if (result.ok) {
        setElTestFeedback({ status: 'ok', message: result.message ?? 'API key validated.' });
        setElKeyStatus('stored');
      } else {
        const message = result.error ?? 'API key test failed.';
        setElKeyStatus(isElevenLabsAuthError(message) ? 'invalid' : 'unknown');
        setElTestFeedback({ status: 'error', message });
      }
    } catch (err) {
      const message = getErrorMessage(err, 'API key test failed.');
      setElKeyStatus(isElevenLabsAuthError(message) ? 'invalid' : 'unknown');
      setElTestFeedback({ status: 'error', message });
    } finally {
      setIsTestingElKey(false);
    }
  };

  const handleClearElKey = async () => {
    try {
      await window.api.elevenlabs.clearApiKey();
      setElKeyInput('');
      setElKeyStatus('missing');
      setElVoices([]);
      setElKeyFeedback({ status: 'ok', message: 'ElevenLabs API key cleared.' });
      setElTestFeedback(null);
    } catch {
      setElKeyFeedback({ status: 'error', message: 'Failed to clear ElevenLabs API key.' });
    }
  };

  // ── ElevenLabs voices / models ───────────────────────────────────────────
  const handleFetchVoicesAndModels = async () => {
    if (!window.api?.elevenlabs?.getVoices) return;
    setIsFetchingVoices(true);
    setVoiceFetchError(null);
    try {
      const voices = await window.api.elevenlabs.getVoices();
      let models: ElevenLabsModel[] = [];
      let modelsError: string | null = null;
      try {
        models = await window.api.elevenlabs.getModels();
      } catch (err) {
        modelsError = getErrorMessage(err, 'Failed to fetch models.');
      }

      setElVoices(voices);
      setElModels(models.length > 0 ? models : [DEFAULT_ELEVENLABS_MODEL_OPTION]);
      setElKeyStatus('stored');
      setSettings((prev) => {
        const selectedVoiceExists = voices.some((voice) => voice.voice_id === prev.elevenLabsVoiceId);
        const selectedModelExists = models.some((model) => model.model_id === prev.elevenLabsModelId);
        return {
          ...prev,
          elevenLabsVoiceId: selectedVoiceExists
            ? prev.elevenLabsVoiceId
            : voices[0]?.voice_id ?? prev.elevenLabsVoiceId,
          elevenLabsModelId: selectedModelExists
            ? prev.elevenLabsModelId
            : models.find((model) => model.model_id === DEFAULT_ELEVENLABS_MODEL_OPTION.model_id)?.model_id ??
              models[0]?.model_id ??
              DEFAULT_ELEVENLABS_MODEL_OPTION.model_id,
        };
      });
      if (modelsError) {
        setVoiceFetchError(`Voices loaded, but models refresh failed: ${modelsError}`);
      }
    } catch (err) {
      const message = getErrorMessage(err, 'Failed to fetch voices.');
      setElVoices([]);
      setVoiceFetchError(message);
      if (isElevenLabsAuthError(message)) {
        setElKeyStatus('invalid');
      }
    } finally {
      setIsFetchingVoices(false);
    }
  };

  // ── ElevenLabs preview ───────────────────────────────────────────────────
  const handlePreviewVoice = async () => {
    if (!settings.elevenLabsVoiceId) {
      setPreviewFeedback({ status: 'error', message: 'Please select a voice first.' });
      return;
    }
    setIsPreviewing(true);
    setPreviewFeedback(null);
    try {
      const dataUrl = await window.api.elevenlabs.previewVoice({
        voiceId: settings.elevenLabsVoiceId,
        text: previewText.trim() || 'Hello! This is a voice preview.',
      });
      // Stop any existing preview
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
      const audio = new Audio(dataUrl);
      previewAudioRef.current = audio;
      await audio.play();
      setPreviewFeedback({ status: 'ok', message: 'Playing preview...' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Preview failed.';
      setPreviewFeedback({ status: 'error', message });
    } finally {
      setIsPreviewing(false);
    }
  };

  // ── Render helpers ───────────────────────────────────────────────────────
  const renderKeyChip = (status: KeyStatus) => {
    if (status === 'stored') return <span className="chip success">Key stored</span>;
    if (status === 'invalid') return <span className="chip danger">Key invalid</span>;
    if (status === 'missing') return <span className="chip danger">Key missing</span>;
    return <span className="chip neutral">Key status unknown</span>;
  };

  const renderFeedback = (fb: FeedbackState) =>
    fb ? (
      <span className={fb.status === 'ok' ? 'status-text ok' : 'status-text error'}>
        {fb.message}
      </span>
    ) : null;

  const renderSlider = (
    label: string,
    helper: string,
    value: number,
    min: number,
    max: number,
    step: number,
    onChange: (v: number) => void
  ) => (
    <div className="field">
      <label className="field-label">
        {label} <span className="slider-value">{value.toFixed(2)}</span>
      </label>
      <input
        className="slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <p className="helper">{helper}</p>
    </div>
  );

  const isElevenLabs = settings.provider === 'elevenlabs';

  return (
    <div className="cards-grid">
      {/* ── TTS Engine Selector ── */}
      <section className="card wide">
        <div className="card-header">
          <h3>TTS Engine</h3>
          <span className="chip neutral">{isElevenLabs ? 'ElevenLabs' : 'Google Gemini'}</span>
        </div>
        <p className="card-subtitle">Choose the text-to-speech provider for audio generation.</p>
        <div className="provider-toggle" role="group" aria-label="TTS Engine">
          <button
            id="provider-gemini-btn"
            className={!isElevenLabs ? 'mode-button active' : 'mode-button'}
            type="button"
            onClick={() => updateSettings({ provider: 'google-gemini' })}
          >
            🔷 Google Gemini
          </button>
          <button
            id="provider-elevenlabs-btn"
            className={isElevenLabs ? 'mode-button active' : 'mode-button'}
            type="button"
            onClick={() => updateSettings({ provider: 'elevenlabs' })}
          >
            🎙️ ElevenLabs
          </button>
        </div>
      </section>

      {/* ── Gemini Settings (visible only when Gemini is selected) ── */}
      {!isElevenLabs && (
        <>
          <section className="card">
            <div className="card-header">
              <h3>Gemini API Key</h3>
              {renderKeyChip(geminiKeyStatus)}
            </div>
            <div className="field">
              <label className="field-label">API Key</label>
              <div className="field-row">
                <input
                  id="gemini-api-key-input"
                  className="input"
                  type="password"
                  placeholder="Paste your Gemini API key"
                  value={geminiKeyInput}
                  onChange={(e) => setGeminiKeyInput(e.target.value)}
                />
                <button
                  className="secondary-button"
                  type="button"
                  onClick={handleSaveGeminiKey}
                  disabled={isSavingGeminiKey}
                >
                  {isSavingGeminiKey ? 'Saving...' : 'Save Key'}
                </button>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={handleTestGeminiKey}
                  disabled={isTestingGeminiKey}
                >
                  {isTestingGeminiKey ? 'Testing...' : 'Test Key'}
                </button>
                {geminiKeyStatus === 'stored' && (
                  <button
                    className="secondary-button danger"
                    type="button"
                    onClick={handleClearGeminiKey}
                  >
                    Clear Key
                  </button>
                )}
              </div>
              <div className="status-row">
                {renderKeyChip(geminiKeyStatus)}
                {renderFeedback(geminiKeyFeedback)}
                {renderFeedback(geminiTestFeedback)}
              </div>
              <p className="helper">
                Your key is stored securely in the OS keychain and never sent back to the UI.
              </p>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h3>Gemini Voice Settings</h3>
            </div>
            <div className="field">
              <label className="field-label">TTS Model</label>
              <select
                id="gemini-tts-model-select"
                className="input"
                value={settings.ttsModel}
                onChange={(e) => updateSettings({ ttsModel: e.target.value })}
              >
                <option value="gemini-2.5-pro-preview-tts">gemini-2.5-pro-preview-tts</option>
                <option value="gemini-2.5-flash-tts">gemini-2.5-flash-tts</option>
                <option value="gemini-2.5-flash-preview-tts">gemini-2.5-flash-preview-tts</option>
              </select>
              <p className="helper">Select the Gemini model for text-to-speech.</p>
            </div>
            <div className="field">
              <label className="field-label">Voice Name</label>
              <input
                id="gemini-voice-name-input"
                className="input"
                type="text"
                placeholder="e.g., Umbriel"
                value={settings.voiceName}
                onChange={(e) => updateSettings({ voiceName: e.target.value })}
              />
              <p className="helper">Choose a Gemini voice identifier (default: Umbriel).</p>
            </div>
            <div className="field">
              <label className="field-label">Output Audio Format</label>
              <select
                id="gemini-output-format-select"
                className="input"
                value={settings.outputFormat}
                onChange={(e) =>
                  updateSettings({ outputFormat: e.target.value === 'wav' ? 'wav' : 'mp3' })
                }
              >
                <option value="mp3">mp3</option>
                <option value="wav">wav</option>
              </select>
              <p className="helper">Audio output format for generated files.</p>
            </div>
            <div className="field">
              <label className="field-label">Temperature</label>
              <input
                id="gemini-temperature-input"
                className="input"
                type="number"
                step="0.1"
                min="0"
                max="1.5"
                value={settings.temperature}
                onChange={(e) => updateSettings({ temperature: Number(e.target.value) || 0 })}
              />
              <p className="helper">Controls randomness. 0 = deterministic, higher = more variation.</p>
            </div>
            <div className="field">
              <label className="field-label">Cooldown between requests (seconds)</label>
              <input
                id="gemini-cooldown-input"
                className="input"
                type="number"
                step="1"
                min="0"
                max="300"
                value={settings.cooldownSeconds}
                onChange={(e) => updateSettings({ cooldownSeconds: Number(e.target.value) || 0 })}
              />
              <p className="helper">
                Wait time before next TTS call. Set 0 to disable; increase if you hit rate limits.
              </p>
            </div>
          </section>
        </>
      )}

      {/* ── ElevenLabs Settings (visible only when ElevenLabs is selected) ── */}
      {isElevenLabs && (
        <>
          <section className="card">
            <div className="card-header">
              <h3>ElevenLabs API Key</h3>
              {renderKeyChip(elKeyStatus)}
            </div>
            <div className="field">
              <label className="field-label">API Key</label>
              <div className="field-row">
                <input
                  id="el-api-key-input"
                  className="input"
                  type="password"
                  placeholder="Paste your ElevenLabs API key"
                  value={elKeyInput}
                  onChange={(e) => setElKeyInput(e.target.value)}
                />
                <button
                  className="secondary-button"
                  type="button"
                  onClick={handleSaveElKey}
                  disabled={isSavingElKey}
                >
                  {isSavingElKey ? 'Saving...' : 'Save Key'}
                </button>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={handleTestElKey}
                  disabled={isTestingElKey}
                >
                  {isTestingElKey ? 'Testing...' : 'Test Key'}
                </button>
                {(elKeyStatus === 'stored' || elKeyStatus === 'invalid') && (
                  <button
                    className="secondary-button danger"
                    type="button"
                    onClick={handleClearElKey}
                  >
                    Clear Key
                  </button>
                )}
              </div>
              <div className="status-row">
                {renderKeyChip(elKeyStatus)}
                {renderFeedback(elKeyFeedback)}
                {renderFeedback(elTestFeedback)}
              </div>
              <p className="helper">
                Your ElevenLabs key is stored securely in the OS keychain — separate from the Gemini key.
              </p>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h3>Voice &amp; Model</h3>
              <button
                id="el-refresh-voices-btn"
                className="secondary-button small"
                type="button"
                onClick={handleFetchVoicesAndModels}
                disabled={isFetchingVoices || elKeyStatus !== 'stored'}
              >
                {isFetchingVoices ? 'Fetching...' : '↺ Refresh'}
              </button>
            </div>

            {voiceFetchError && (
              <p className="error-text" style={{ marginBottom: '0.75rem' }}>{voiceFetchError}</p>
            )}

            <div className="field">
              <label className="field-label">Voice</label>
              <select
                id="el-voice-select"
                className="input"
                value={settings.elevenLabsVoiceId}
                onChange={(e) => updateSettings({ elevenLabsVoiceId: e.target.value })}
                disabled={elVoices.length === 0}
              >
                <option value="">
                  {elVoices.length === 0
                    ? elKeyStatus === 'stored'
                      ? 'Loading voices...'
                      : '— Save your API key first —'
                    : '— Select a voice —'}
                </option>
                {elVoices.map((v) => (
                  <option key={v.voice_id} value={v.voice_id}>
                    {v.name}
                  </option>
                ))}
              </select>
              <p className="helper">Choose an ElevenLabs voice for TTS generation.</p>
            </div>

            <div className="field">
              <label className="field-label">Custom Voice ID (or select above)</label>
              <input
                id="el-custom-voice-id-input"
                className="input"
                type="text"
                placeholder="e.g. 21m00Tcm4TlvDq8ikWAM or custom cloned voice ID"
                value={settings.elevenLabsVoiceId}
                onChange={(e) => updateSettings({ elevenLabsVoiceId: e.target.value })}
              />
              <p className="helper">Enter your target ElevenLabs Voice ID directly or select one from the list above.</p>
            </div>

            <div className="field">
              <label className="field-label">Model</label>
              <select
                id="el-model-select"
                className="input"
                value={settings.elevenLabsModelId}
                onChange={(e) => updateSettings({ elevenLabsModelId: e.target.value })}
              >
                {elModels.length === 0 && (
                  <option value="eleven_multilingual_v2">eleven_multilingual_v2 (default)</option>
                )}
                {elModels.map((m) => (
                  <option key={m.model_id} value={m.model_id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <p className="helper">Select the ElevenLabs TTS model.</p>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h3>Voice Settings</h3>
            </div>

            {renderSlider(
              'Stability',
              'Higher = more consistent, lower = more expressive.',
              settings.elevenLabsStability,
              0, 1, 0.01,
              (v) => updateSettings({ elevenLabsStability: v })
            )}
            {renderSlider(
              'Similarity / Clarity',
              'Higher = closer to original voice, may reduce noise.',
              settings.elevenLabsSimilarityBoost,
              0, 1, 0.01,
              (v) => updateSettings({ elevenLabsSimilarityBoost: v })
            )}
            {renderSlider(
              'Style',
              'Amplifies the style of the original speaker (0 for most stability).',
              settings.elevenLabsStyle,
              0, 1, 0.01,
              (v) => updateSettings({ elevenLabsStyle: v })
            )}
            {renderSlider(
              'Speed',
              'Playback speed of the generated audio (0.7 – 4.0).',
              settings.elevenLabsSpeed,
              0.7, 4.0, 0.05,
              (v) => updateSettings({ elevenLabsSpeed: v })
            )}

            <div className="field">
              <label className="toggle-row" style={{ cursor: 'pointer' }}>
                <span>
                  Speaker Boost
                  <span className="helper">Boosts similarity to the original speaker.</span>
                </span>
                <input
                  id="el-speaker-boost-toggle"
                  type="checkbox"
                  checked={settings.elevenLabsSpeakerBoost}
                  onChange={() => updateSettings({ elevenLabsSpeakerBoost: !settings.elevenLabsSpeakerBoost })}
                />
              </label>
            </div>
          </section>

          <section className="card">
            <div className="card-header">
              <h3>Voice Preview</h3>
            </div>
            <p className="card-subtitle">
              Generate a sample audio clip to hear how the selected voice sounds with current settings.
            </p>
            <div className="field">
              <label className="field-label">Preview Text</label>
              <input
                id="el-preview-text-input"
                className="input"
                type="text"
                placeholder="Enter text to preview..."
                value={previewText}
                onChange={(e) => setPreviewText(e.target.value)}
              />
            </div>
            <div className="field-row" style={{ marginTop: '0.5rem' }}>
              <button
                id="el-preview-btn"
                className="primary-button"
                type="button"
                onClick={handlePreviewVoice}
                disabled={isPreviewing || !settings.elevenLabsVoiceId || elKeyStatus !== 'stored'}
              >
                {isPreviewing ? '⏳ Generating...' : '▶ Preview Voice'}
              </button>
              {renderFeedback(previewFeedback)}
            </div>
            {!settings.elevenLabsVoiceId && (
              <p className="helper" style={{ color: 'var(--color-warning, #f59e0b)', marginTop: '0.5rem' }}>
                ⚠ Select a voice above to enable preview.
              </p>
            )}
          </section>
        </>
      )}

      {/* ── Base Prompt & Workflow Toggles (always visible) ── */}
      <section className="card wide">
        <div className="card-header">
          <h3>Base Prompt &amp; Workflow</h3>
        </div>
        <div className="field">
          <label className="field-label">Global Prompt</label>
          <textarea
            id="base-prompt-textarea"
            className="input textarea"
            rows={5}
            placeholder="Add a global instruction that will be prepended to every segment."
            value={settings.basePrompt}
            onChange={(e) => updateSettings({ basePrompt: e.target.value })}
          />
          <p className="helper">Applies to all segments unless overridden.</p>
        </div>
        <div className="toggle-list">
          <label className="toggle-row">
            <span>
              Auto-generate after split
              <span className="helper">Start generation automatically once splitting completes.</span>
            </span>
            <input
              id="auto-generate-toggle"
              type="checkbox"
              checked={settings.autoGenerateAfterSplit}
              onChange={() => updateSettings({ autoGenerateAfterSplit: !settings.autoGenerateAfterSplit })}
            />
          </label>
          <label className="toggle-row">
            <span>
              Stop on first error
              <span className="helper">Abort processing when the first error is encountered.</span>
            </span>
            <input
              id="stop-on-error-toggle"
              type="checkbox"
              checked={settings.stopOnFirstError}
              onChange={() => updateSettings({ stopOnFirstError: !settings.stopOnFirstError })}
            />
          </label>
        </div>
        <div className="settings-actions">
          <button
            id="save-settings-btn"
            className="primary-button"
            type="button"
            onClick={handleSaveSettings}
            disabled={isSaving}
          >
            {isSaving ? 'Saving...' : 'Save Settings'}
          </button>
          {renderFeedback(saveFeedback)}
        </div>
      </section>
    </div>
  );
};

export default SettingsPage;
