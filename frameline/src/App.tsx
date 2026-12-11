import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Film,
  KeyRound,
  Loader2,
  Mic,
  Monitor,
  PenLine,
  Play,
  Smartphone,
  Sparkles,
  Square,
  Wand2,
} from 'lucide-react';
import { SceneStrip } from './components/SceneStrip';
import { SettingsModal } from './components/SettingsModal';
import { VideoPlayer } from './components/VideoPlayer';
import { VoiceoverStudio } from './components/VoiceoverStudio';
import { analyzeWavSpeechBounds, decodeWavBase64, syncScenesToOneMinute } from './lib/audioSync';
import {
  ASPECT_RATIOS,
  SAMPLE_SCRIPTS,
  VISUAL_STYLES,
  VOICE_PROFILES,
} from './lib/presets';
import { apiFetch, getStoredApiKey } from './lib/apiKey';
import { exportProjectVideo } from './lib/videoExporter';
import type {
  AspectRatio,
  CustomMediaAsset,
  MotionPreset,
  StoryboardSceneInput,
  VideoProject,
  VisualStyle,
  VoiceId,
  VoicePersonality,
} from './types/video';

const VOICE_PERSONALITY_LABELS: Record<VoicePersonality, string> = {
  happy: 'Energetic & Playful',
  dark: 'Deep & Suspenseful',
  sad: 'Soft & Emotional',
  action: 'Powerful & Intense',
  mystery: 'Curious & Intriguing',
  epic: 'Confident & Epic',
};

type StudioTab = 'clip' | 'voiceover';

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  const runWorker = async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  };

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<StudioTab>('clip');
  const [showSettings, setShowSettings] = useState(false);
  const [hasApiKey, setHasApiKey] = useState(() => Boolean(getStoredApiKey()));

  const [script, setScript] = useState(SAMPLE_SCRIPTS[0].script);
  const [artDirection, setArtDirection] = useState('');
  const [showArtDirection, setShowArtDirection] = useState(false);
  const [topicInput, setTopicInput] = useState('');
  const [showTopicBar, setShowTopicBar] = useState(false);

  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [visualStyle, setVisualStyle] = useState<VisualStyle>('anime2d');
  const [voiceId, setVoiceId] = useState<VoiceId>('Kore');
  const [deliveryStyle, setDeliveryStyle] = useState('Natural documentary pacing');
  const [showCaptions, setShowCaptions] = useState(true);
  const [ambientScore, setAmbientScore] = useState(true);

  const [isDrafting, setIsDrafting] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [genStatus, setGenStatus] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [project, setProject] = useState<VideoProject | null>(null);
  const [activeSceneId, setActiveSceneId] = useState<string | null>(null);
  const [seekTrigger, setSeekTrigger] = useState<{ timeSec: number; nonce: number } | null>(null);

  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [exportStage, setExportStage] = useState('');

  const decodeCtxRef = useRef<AudioContext | null>(null);

  const wordCount = useMemo(() => {
    return script.trim() ? script.trim().split(/\s+/).length : 0;
  }, [script]);

  const estimatedSeconds = useMemo(() => {
    return Math.round(wordCount / 2.45);
  }, [wordCount]);

  const getDecodeContext = () => {
    if (!decodeCtxRef.current || decodeCtxRef.current.state === 'closed') {
      decodeCtxRef.current = new AudioContext();
    }
    return decodeCtxRef.current;
  };

  const selectedVoiceProfile = useMemo(
    () => VOICE_PROFILES.find((v) => v.id === voiceId) ?? VOICE_PROFILES[0],
    [voiceId],
  );

  const styles2D = useMemo(() => VISUAL_STYLES.filter((s) => s.dimension === '2D'), []);
  const styles3D = useMemo(() => VISUAL_STYLES.filter((s) => s.dimension === '3D'), []);

  const handleDraftOrFitScript = async (mode: 'draft' | 'fit-60s') => {
    setErrorMsg(null);
    setIsDrafting(true);
    try {
      const res = await apiFetch('/api/script/draft', {
        method: 'POST',
        body: JSON.stringify({
          mode,
          topic: topicInput,
          existingScript: script,
        }),
      });
      const data = (await res.json()) as { script?: string; error?: string };
      if (!res.ok || !data.script) {
        throw new Error(data.error || 'Could not write script.');
      }
      setScript(data.script);
      if (mode === 'draft') {
        setShowTopicBar(false);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to draft script.');
    } finally {
      setIsDrafting(false);
    }
  };

  const generateVoiceForScene = async (
    text: string,
    voiceName: VoiceId,
    voiceDirection?: string,
    autoDetect = false,
  ): Promise<{
    audioBase64: string;
    rawAudioDuration: number;
    audioTrimStart: number;
    audioTrimEnd: number;
  }> => {
    const res = await apiFetch('/api/voiceover', {
      method: 'POST',
      body: JSON.stringify({
        text,
        voiceName,
        voiceStyle: voiceDirection?.trim() || undefined,
        autoDetect,
      }),
    });
    const data = (await res.json()) as { audioBase64?: string; error?: string };
    if (!res.ok || !data.audioBase64) {
      throw new Error(data.error || 'Failed to generate voiceover audio.');
    }

    const ctx = getDecodeContext();
    const decoded = await decodeWavBase64(data.audioBase64, ctx);
    const bounds = analyzeWavSpeechBounds(decoded);
    return {
      audioBase64: data.audioBase64,
      rawAudioDuration: bounds.activeDuration,
      audioTrimStart: bounds.trimStart,
      audioTrimEnd: bounds.trimEnd,
    };
  };

  const handleGenerateVideo = async () => {
    if (!script.trim()) {
      setErrorMsg('Please enter a script or topic first.');
      return;
    }

    setErrorMsg(null);
    setIsGenerating(true);

    try {
      let activeScript = script.trim();
      const inputWords = activeScript.split(/\s+/).filter(Boolean).length;

      // Fully Automatic Topic-to-Video: if user typed only a short topic (< 22 words), write the 1-min anime lore script first
      if (inputWords < 22) {
        setGenStatus('Writing 1-minute anime lore script...');
        const draftRes = await apiFetch('/api/script/draft', {
          method: 'POST',
          body: JSON.stringify({
            mode: 'draft',
            topic: activeScript,
          }),
        });
        const draftData = (await draftRes.json()) as { script?: string; error?: string };
        if (!draftRes.ok || !draftData.script) {
          throw new Error(draftData.error || 'Could not draft lore script from topic.');
        }
        activeScript = draftData.script.trim();
        setScript(activeScript);
      }

      setGenStatus('Analyzing story emotions, scenes & direction...');
      const sbRes = await apiFetch('/api/storyboard', {
        method: 'POST',
        body: JSON.stringify({
          script: activeScript,
          artDirection,
          visualStyle,
          aspectRatio,
        }),
      });
      const sbData = (await sbRes.json()) as {
        title?: string;
        narratorVoice?: VoiceId;
        voicePersonality?: VoicePersonality;
        scenes?: StoryboardSceneInput[];
        error?: string;
      };
      if (!sbRes.ok || !sbData.scenes?.length) {
        throw new Error(sbData.error || 'Failed to create storyboard.');
      }

      const autoVoiceId: VoiceId =
        sbData.narratorVoice && VOICE_PROFILES.some((v) => v.id === sbData.narratorVoice)
          ? sbData.narratorVoice
          : 'Kore';
      const autoVoiceProfile =
        VOICE_PROFILES.find((v) => v.id === autoVoiceId) ?? VOICE_PROFILES[0];
      const detectedPersonality: VoicePersonality = sbData.voicePersonality ?? 'mystery';
      setVoiceId(autoVoiceId);

      const rawStoryboard = sbData.scenes;
      let completedCount = 0;
      setGenStatus(
        `Recording ${autoVoiceProfile.name} (${VOICE_PERSONALITY_LABELS[detectedPersonality]}) (0/${rawStoryboard.length})...`,
      );

      const voicedScenes = await mapWithConcurrency(rawStoryboard, 3, async (scene) => {
        const audio = await generateVoiceForScene(
          scene.narration,
          autoVoiceId,
          scene.voiceDirection,
          !scene.voiceDirection,
        );
        completedCount += 1;
        setGenStatus(
          `Recording ${autoVoiceProfile.name} with emotional transitions (${completedCount}/${rawStoryboard.length})...`,
        );
        return {
          ...scene,
          audioBase64: audio.audioBase64,
          rawAudioDuration: audio.rawAudioDuration,
          audioTrimStart: audio.audioTrimStart,
          audioTrimEnd: audio.audioTrimEnd,
        };
      });

      setGenStatus('Syncing voiceover timing to 1-minute limit...');
      const synced = syncScenesToOneMinute(voicedScenes);

      const newProject: VideoProject = {
        id: `proj-${Date.now()}`,
        title: sbData.title || 'Untitled 1-Minute Video',
        script: activeScript,
        artDirection,
        aspectRatio,
        visualStyle,
        generatedStyle: visualStyle,
        voiceId: autoVoiceId,
        voicePersonality: detectedPersonality,
        showCaptions,
        ambientScore,
        scenes: synced.scenes,
        totalDuration: synced.totalDuration,
        rawSpeechDuration: synced.rawSpeechDuration,
        globalPlaybackRate: synced.globalPlaybackRate,
        createdAt: Date.now(),
      };

      setProject(newProject);
      setActiveSceneId(synced.scenes[0]?.id ?? null);
      setSeekTrigger({ timeSec: 0, nonce: Date.now() });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Video generation failed.');
    } finally {
      setIsGenerating(false);
      setGenStatus('');
    }
  };

  const handleApplyNewVoiceToProject = async () => {
    if (!project) return;
    setErrorMsg(null);
    setIsGenerating(true);
    let completed = 0;
    setGenStatus(`Re-voicing with ${selectedVoiceProfile.name} (0/${project.scenes.length})...`);

    try {
      const updated = await mapWithConcurrency(project.scenes, 3, async (scene) => {
        const customOverride = deliveryStyle.trim()
          ? `${scene.voiceDirection || selectedVoiceProfile.stylePrompt} Additional nuance: ${deliveryStyle.trim()}`
          : scene.voiceDirection;
        const audio = await generateVoiceForScene(
          scene.narration,
          selectedVoiceProfile.id,
          customOverride,
          !customOverride,
        );
        completed += 1;
        setGenStatus(
          `Re-voicing with ${selectedVoiceProfile.name} (${completed}/${project.scenes.length})...`,
        );
        return {
          ...scene,
          audioBase64: audio.audioBase64,
          rawAudioDuration: audio.rawAudioDuration,
          audioTrimStart: audio.audioTrimStart,
          audioTrimEnd: audio.audioTrimEnd,
        };
      });

      const synced = syncScenesToOneMinute(updated);
      setProject((prev) =>
        prev
          ? {
              ...prev,
              voiceId,
              scenes: synced.scenes,
              totalDuration: synced.totalDuration,
              rawSpeechDuration: synced.rawSpeechDuration,
              globalPlaybackRate: synced.globalPlaybackRate,
            }
          : null,
      );
      setSeekTrigger({ timeSec: 0, nonce: Date.now() });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not update voiceover.');
    } finally {
      setIsGenerating(false);
      setGenStatus('');
    }
  };

  const handleRevoiceSingleScene = async (sceneId: string, newNarration: string) => {
    if (!project) return;
    setErrorMsg(null);
    try {
      const targetScene = project.scenes.find((s) => s.id === sceneId);
      const audio = await generateVoiceForScene(
        newNarration,
        project.voiceId,
        targetScene?.voiceDirection,
        true,
      );
      const updatedRaw = project.scenes.map((s) =>
        s.id === sceneId
          ? {
              ...s,
              narration: newNarration,
              audioBase64: audio.audioBase64,
              rawAudioDuration: audio.rawAudioDuration,
              audioTrimStart: audio.audioTrimStart,
              audioTrimEnd: audio.audioTrimEnd,
            }
          : s,
      );
      const synced = syncScenesToOneMinute(updatedRaw);
      setProject((prev) =>
        prev
          ? {
              ...prev,
              scenes: synced.scenes,
              totalDuration: synced.totalDuration,
              rawSpeechDuration: synced.rawSpeechDuration,
              globalPlaybackRate: synced.globalPlaybackRate,
            }
          : null,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to re-voice scene.');
    }
  };

  const handleUpdateSceneMotion = (sceneId: string, motion: MotionPreset) => {
    setProject((prev) =>
      prev
        ? {
            ...prev,
            scenes: prev.scenes.map((s) => (s.id === sceneId ? { ...s, motion } : s)),
          }
        : null,
    );
  };

  const handleUploadSceneMedia = (sceneId: string, media: CustomMediaAsset | undefined) => {
    setProject((prev) =>
      prev
        ? {
            ...prev,
            scenes: prev.scenes.map((s) => (s.id === sceneId ? { ...s, customMedia: media } : s)),
          }
        : null,
    );
  };

  const handleToggleProjectFormat = (nextAspect: AspectRatio) => {
    setAspectRatio(nextAspect);
    setProject((prev) => (prev ? { ...prev, aspectRatio: nextAspect } : null));
  };

  const handleToggleProjectStyle = (nextStyle: VisualStyle) => {
    setVisualStyle(nextStyle);
    setProject((prev) => (prev ? { ...prev, visualStyle: nextStyle } : null));
  };

  const handleToggleCaptions = () => {
    setShowCaptions((c) => {
      const next = !c;
      setProject((prev) => (prev ? { ...prev, showCaptions: next } : null));
      return next;
    });
  };

  const handleToggleAmbient = () => {
    setAmbientScore((a) => {
      const next = !a;
      setProject((prev) => (prev ? { ...prev, ambientScore: next } : null));
      return next;
    });
  };

  const handleExportVideo = async () => {
    if (!project || isExporting) return;
    setErrorMsg(null);
    setIsExporting(true);
    setExportProgress(2);
    setExportStage('Starting export...');

    try {
      const result = await exportProjectVideo(project, (pct, stage) => {
        setExportProgress(pct);
        setExportStage(stage);
      });

      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Video export failed.');
    } finally {
      setIsExporting(false);
      setExportProgress(0);
      setExportStage('');
    }
  };

  const handleTimeUpdate = useCallback((_timeSec: number, currentSceneId: string | null) => {
    setActiveSceneId(currentSceneId);
  }, []);

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const selectedStyleObj = VISUAL_STYLES.find((s) => s.id === visualStyle) ?? VISUAL_STYLES[0];
  const selectedFormatObj =
    ASPECT_RATIOS.find((r) => r.id === (project?.aspectRatio ?? aspectRatio)) ?? ASPECT_RATIOS[0];

  return (
    <div className="min-h-screen bg-[#0B0C10] text-zinc-100 flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-[#0B0C10]/95 backdrop-blur-md border-b border-zinc-800/80">
        <div className="max-w-[1440px] mx-auto h-16 px-6 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-xl font-bold tracking-tight text-zinc-100 whitespace-nowrap shrink-0"
          >
            FrameLine
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-400">
            <button
              type="button"
              onClick={() => {
                setActiveTab('clip');
                scrollToSection('studio-panel');
              }}
              className={`transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'clip' ? 'text-zinc-100' : 'hover:text-zinc-100'
              }`}
            >
              Clip Maker
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('voiceover');
                scrollToSection('studio-panel');
              }}
              className={`transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'voiceover' ? 'text-zinc-100' : 'hover:text-zinc-100'
              }`}
            >
              Voiceover
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('preview-section')}
              className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0"
            >
              Preview
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('storyboard-section')}
              className="hover:text-zinc-100 transition-colors whitespace-nowrap shrink-0"
            >
              Storyboard
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setHasApiKey(Boolean(getStoredApiKey()));
                setShowSettings(true);
              }}
              aria-label="Settings"
              title="API key settings"
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                hasApiKey
                  ? 'border-zinc-800 bg-transparent text-zinc-400 hover:text-zinc-100'
                  : 'border-amber-500/60 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
              }`}
            >
              <KeyRound className="w-4 h-4" />
              <span className="hidden sm:inline">{hasApiKey ? 'Settings' : 'Add API Key'}</span>
            </button>
            {project ? (
              <button
                type="button"
                onClick={handleExportVideo}
                disabled={isExporting || isGenerating}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {isExporting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>{isExporting ? `Exporting ${exportProgress}%` : 'Download MP4'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleGenerateVideo}
                disabled={isGenerating || !script.trim()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {isGenerating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Film className="w-4 h-4" />
                )}
                <span>{isGenerating ? 'Generating...' : 'Create 1-Min Video'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Studio Split Layout */}
      <main
        id="top"
        className="flex-1 max-w-[1440px] w-full mx-auto px-6 py-6 grid grid-cols-1 lg:grid-cols-[440px_1fr] gap-8 items-start"
      >
        {/* Left Studio Panel: Cleanly Separated Clip Maker vs Voiceover Studio */}
        <aside
          id="studio-panel"
          className="flex flex-col gap-5 bg-[#13151C] border border-zinc-800/80 rounded-2xl p-5"
        >
          {/* Dedicated Section Switcher */}
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#0B0C10] border border-zinc-800/90 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('clip')}
              className={`inline-flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'clip'
                  ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>Clip Maker</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('voiceover')}
              className={`inline-flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'voiceover'
                  ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Voiceover Studio</span>
            </button>
          </div>

          {activeTab === 'clip' ? (
            /* ================= CLIP MAKING SECTION ================= */
            <div className="flex flex-col gap-5">
              {/* Script Section */}
              <section id="script-section" className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <h1 className="font-display text-lg font-semibold text-zinc-100">
                    1-Minute Script
                  </h1>
                  <button
                    type="button"
                    onClick={() => setShowTopicBar((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    <span>{showTopicBar ? 'Close AI Writer' : 'Write from Idea'}</span>
                  </button>
                </div>

                {showTopicBar && (
                  <div className="flex items-center gap-2 p-2 rounded-lg bg-[#0B0C10] border border-zinc-800">
                    <input
                      type="text"
                      value={topicInput}
                      onChange={(e) => setTopicInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && handleDraftOrFitScript('draft')}
                      placeholder="Enter any topic (e.g. How solar panels work)..."
                      className="flex-1 min-w-0 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 px-2 py-1 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleDraftOrFitScript('draft')}
                      disabled={isDrafting}
                      className="px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      {isDrafting ? 'Writing...' : 'Draft 1m Script'}
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-1 p-1 bg-[#0B0C10] border border-zinc-800/90 rounded-lg overflow-x-auto">
                  {SAMPLE_SCRIPTS.map((sample) => {
                    const active = script.trim() === sample.script.trim();
                    return (
                      <button
                        key={sample.id}
                        type="button"
                        onClick={() => {
                          setScript(sample.script);
                          setArtDirection('');
                          if (sample.id === 'moonlit-episode') {
                            handleToggleProjectStyle('anime2d');
                          }
                        }}
                        className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-zinc-800 text-zinc-100'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {sample.label}
                      </button>
                    );
                  })}
                </div>

                <textarea
                  rows={7}
                  value={script}
                  onChange={(e) => setScript(e.target.value)}
                  placeholder="Paste any script (even 200+ words) OR just type a topic (e.g. 'The dark tragedy of Tokyo Ghoul' or 'Why Zoro never loses')—the AI director builds everything automatically..."
                  className="w-full bg-[#0B0C10] border border-zinc-800 focus:border-amber-500/70 focus:outline-none rounded-xl p-3.5 text-sm text-zinc-100 leading-relaxed resize-y placeholder:text-zinc-600"
                />

                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-zinc-400 font-mono tabular-nums">
                    <span>{wordCount} words</span>
                    <span aria-hidden="true">·</span>
                    {wordCount > 165 ? (
                      <span className="text-sky-400">
                        story auto-distills to 1m
                      </span>
                    ) : wordCount > 0 && wordCount < 22 ? (
                      <span className="text-amber-400">
                        topic auto-scripts to 1m lore
                      </span>
                    ) : (
                      <span
                        className={
                          estimatedSeconds >= 45
                            ? 'text-emerald-400'
                            : 'text-zinc-400'
                        }
                      >
                        ~{estimatedSeconds}s spoken
                      </span>
                    )}
                  </div>

                  {(wordCount > 165 || (wordCount >= 22 && wordCount < 100)) && (
                    <button
                      type="button"
                      onClick={() => handleDraftOrFitScript('fit-60s')}
                      disabled={isDrafting}
                      className="inline-flex items-center gap-1 text-xs font-medium text-amber-400 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>
                        {isDrafting
                          ? 'Extracting...'
                          : wordCount > 165
                            ? 'Preview Story (1m)'
                            : 'Fit to 1 Min'}
                      </span>
                    </button>
                  )}
                </div>
              </section>

              <hr className="border-zinc-800/80" />

              {/* Video Format */}
              <section className="flex flex-col gap-2">
                <span className="text-xs font-medium text-zinc-400">Video Format</span>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#0B0C10] border border-zinc-800/90 rounded-lg">
                  {ASPECT_RATIOS.map((ratio) => {
                    const Icon =
                      ratio.id === '9:16' ? Smartphone : ratio.id === '1:1' ? Square : Monitor;
                    return (
                      <button
                        key={ratio.id}
                        type="button"
                        onClick={() => handleToggleProjectFormat(ratio.id)}
                        className={`inline-flex items-center justify-center gap-1.5 px-2 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          aspectRatio === ratio.id
                            ? 'bg-zinc-800 text-zinc-100'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{ratio.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 6 Curated Visual Styles: 3 in 2D + 3 in 3D */}
              <section className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-400">Visual Style</span>
                  <span className="text-xs text-zinc-500 truncate">{selectedStyleObj.summary}</span>
                </div>

                {/* 2D Styles */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-mono text-zinc-500">2D Illustration</span>
                  <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#0B0C10] border border-zinc-800/90 rounded-lg">
                    {styles2D.map((style) => (
                      <button
                        key={style.id}
                        type="button"
                        onClick={() => handleToggleProjectStyle(style.id)}
                        className={`flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          visualStyle === style.id
                            ? 'bg-zinc-800 text-zinc-100'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: style.swatch }}
                        />
                        <span className="truncate">{style.label.replace('2D ', '')}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 3D Styles */}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-mono text-zinc-500">3D Rendered</span>
                  <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#0B0C10] border border-zinc-800/90 rounded-lg">
                    {styles3D.map((style) => (
                      <button
                        key={style.id}
                        type="button"
                        onClick={() => handleToggleProjectStyle(style.id)}
                        className={`flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          visualStyle === style.id
                            ? 'bg-zinc-800 text-zinc-100'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: style.swatch }}
                        />
                        <span className="truncate">{style.label.replace('3D ', '')}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Collapsible Art & Character Consistency Notes */}
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowArtDirection((v) => !v)}
                      className="text-xs font-medium text-amber-400 hover:text-amber-300 transition-colors text-left"
                    >
                      {showArtDirection
                        ? 'Hide art & character instructions'
                        : '+ Art & character direction (optional)'}
                    </button>
                    {artDirection.trim() && !showArtDirection && (
                      <span className="text-[11px] font-mono text-zinc-500">Active</span>
                    )}
                  </div>

                  {showArtDirection && (
                    <textarea
                      rows={3}
                      value={artDirection}
                      onChange={(e) => setArtDirection(e.target.value)}
                      placeholder="Paste art style, character designs (e.g. Cubone & Marowak), environment, or consistency rules..."
                      className="w-full bg-[#0B0C10] border border-zinc-800 focus:border-amber-500/70 focus:outline-none rounded-xl p-3 text-xs text-zinc-200 leading-relaxed resize-y placeholder:text-zinc-600"
                    />
                  )}
                </div>
              </section>

              <hr className="border-zinc-800/80" />

              {/* Captions, Score & Quick Link to Voiceover Studio */}
              <section className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleToggleCaptions}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-lg border text-xs font-medium transition-colors ${
                      showCaptions
                        ? 'border-amber-500/50 bg-amber-500/10 text-zinc-100'
                        : 'border-zinc-800 bg-[#0B0C10] text-zinc-400'
                    }`}
                  >
                    <span>Synced Captions</span>
                    <Check className={`w-3.5 h-3.5 ${showCaptions ? 'text-amber-400' : 'opacity-20'}`} />
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleAmbient}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-lg border text-xs font-medium transition-colors ${
                      ambientScore
                        ? 'border-amber-500/50 bg-amber-500/10 text-zinc-100'
                        : 'border-zinc-800 bg-[#0B0C10] text-zinc-400'
                    }`}
                  >
                    <span>Ambient Score</span>
                    <Check className={`w-3.5 h-3.5 ${ambientScore ? 'text-amber-400' : 'opacity-20'}`} />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0B0C10] border border-zinc-800/80 text-xs">
                  <div className="min-w-0 truncate text-zinc-400">
                    {project ? (
                      <>
                        Narrator:{' '}
                        <span className="text-zinc-200 font-medium">{project.voiceId}</span>{' '}
                        <span aria-hidden="true">·</span>{' '}
                        {VOICE_PERSONALITY_LABELS[project.voicePersonality ?? 'mystery']}
                      </>
                    ) : (
                      <span>Voiceover: Auto-matched to story emotions & pacing</span>
                    )}
                  </div>
                </div>
              </section>

              {errorMsg && (
                <div className="flex items-start gap-2.5 p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-200">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                type="button"
                onClick={handleGenerateVideo}
                disabled={isGenerating || !script.trim()}
                className="w-full h-12 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{genStatus || 'Creating your 1-minute video...'}</span>
                  </>
                ) : (
                  <>
                    <Film className="w-4 h-4" />
                    <span>{project ? 'Regenerate 1-Minute Video' : 'Create 1-Minute Video'}</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            /* ================= SEPARATE VOICEOVER STUDIO SECTION ================= */
            <VoiceoverStudio
              selectedVoice={voiceId}
              onSelectVoice={setVoiceId}
              deliveryStyle={deliveryStyle}
              onChangeDeliveryStyle={setDeliveryStyle}
              mainScript={script}
              hasProject={Boolean(project)}
              projectVoiceId={project?.voiceId}
              isGeneratingVideo={isGenerating}
              onApplyVoiceToVideo={handleApplyNewVoiceToProject}
              onSwitchToClipMaker={() => setActiveTab('clip')}
            />
          )}
        </aside>

        {/* Right Stage: Live Video Player, Export Bar & Editable Scene Storyboard */}
        <div id="preview-section" className="flex flex-col gap-6 min-w-0">
          {project ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-zinc-800/80">
                <div className="min-w-0 flex-1 flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <PenLine className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <input
                      type="text"
                      value={project.title}
                      onChange={(e) =>
                        setProject((prev) => (prev ? { ...prev, title: e.target.value } : null))
                      }
                      aria-label="Video title"
                      className="font-display text-xl font-bold text-zinc-100 bg-transparent focus:outline-none focus:text-amber-300 w-full truncate"
                    />
                  </div>
                  <div className="flex items-center gap-2 text-xs text-zinc-400 font-mono tabular-nums">
                    <span>{selectedFormatObj.dimensions}</span>
                    <span aria-hidden="true">·</span>
                    <span>{project.totalDuration.toFixed(1)}s runtime</span>
                    <span aria-hidden="true">·</span>
                    <span>{project.voiceId} narrator</span>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={handleExportVideo}
                    disabled={isExporting || isGenerating}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {isExporting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    <span>{isExporting ? `${exportProgress}%` : 'Export MP4'}</span>
                  </button>
                </div>
              </div>

              {isExporting && (
                <div className="flex flex-col gap-1.5 bg-[#13151C] border border-zinc-800 rounded-xl px-4 py-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-200 font-medium">{exportStage}</span>
                    <span className="font-mono tabular-nums text-amber-400">{exportProgress}%</span>
                  </div>
                  <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-500 transition-all duration-150"
                      style={{ width: `${exportProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <VideoPlayer
                project={project}
                activeSceneId={activeSceneId}
                onTimeUpdate={handleTimeUpdate}
                seekTrigger={seekTrigger}
              />

              <SceneStrip
                scenes={project.scenes}
                visualStyle={project.visualStyle}
                generatedStyle={project.generatedStyle}
                activeSceneId={activeSceneId}
                onJumpToScene={(scene) =>
                  setSeekTrigger({ timeSec: scene.startTime + 0.02, nonce: Date.now() })
                }
                onUpdateSceneMotion={handleUpdateSceneMotion}
                onRevoiceScene={handleRevoiceSingleScene}
                onUploadSceneMedia={handleUploadSceneMedia}
              />
            </>
          ) : (
            <div className="bg-[#13151C] border border-zinc-800/80 rounded-2xl p-8 sm:p-12 flex flex-col items-center justify-center text-center min-h-[540px] gap-8">
              <div className="max-w-lg flex flex-col items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                  <Film className="w-7 h-7" />
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-100 text-balance">
                  Turn any script into a 1-minute narrated video
                </h2>
                <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
                  Build your clip in the Clip Maker, fine-tune or test narration in the Voiceover
                  Studio, and export a ready-to-share HD video in seconds.
                </p>
              </div>

              <div className="w-full max-w-2xl grid grid-cols-1 sm:grid-cols-3 gap-4 text-left border-t border-b border-zinc-800/80 py-6">
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-xs text-amber-400">01. Clip Maker</span>
                  <span className="text-sm font-semibold text-zinc-200">2D & 3D visual styles</span>
                  <span className="text-xs text-zinc-400">
                    Pick 16:9, Phone 9:16, or 1:1 with 6 curated styles.
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-xs text-amber-400">02. Voiceover</span>
                  <span className="text-sm font-semibold text-zinc-200">Emotion-synced narration</span>
                  <span className="text-xs text-zinc-400">
                    Automatically adapts voice energy, speed & tone to every scene.
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-xs text-amber-400">03. Export</span>
                  <span className="text-sm font-semibold text-zinc-200">Seamless 1-min MP4</span>
                  <span className="text-xs text-zinc-400">
                    Silence-trimmed cuts, synced captions, instant download.
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGenerateVideo}
                disabled={isGenerating || !script.trim()}
                className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 font-semibold text-sm transition-colors disabled:opacity-50"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{genStatus || 'Building video...'}</span>
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    <span>Generate Sample Video Now</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </main>

      <SettingsModal
        open={showSettings}
        onClose={() => {
          setShowSettings(false);
          setHasApiKey(Boolean(getStoredApiKey()));
        }}
      />
    </div>
  );
}
