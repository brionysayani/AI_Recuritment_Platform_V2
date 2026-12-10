import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, Camera, CheckCircle2, ChevronDown, Clock, HelpCircle, Loader2, Mic, Monitor, Play, RotateCcw, ShieldCheck, Video, Volume2, X } from 'lucide-react';
import fixWebmDuration from 'fix-webm-duration';

import styles from './AIInterviewRoom.module.css';
import {
  completeInterviewSession,
  fetchInterviewContextByToken,
  buildOpeningInterviewTurn,
  generateTransition,
  saveInterviewMessage,
  startInterviewSession,
  uploadInterviewRecording,
  markInterviewIncomplete,
  type InterviewContext,
} from '../../services/aiInterview';
import type { AiInterviewMessage, AiInterviewSession, InterviewAnalysis } from '../../types/database';

type FlowStep =
  | 'language'
  | 'welcome'
  | 'prescreening'
  | 'cheating'
  | 'instructions'
  | 'loading'
  | 'audio-video'
  | 'camera-test'
  | 'interview'
  | 'complete';

type InterviewPhase = 'loading' | 'ready' | 'speaking' | 'recording' | 'processing' | 'done';

interface QA {
  question: string;
  answer: string;
}

interface InterviewQuestion {
  id: string | null;
  text: string;
}

const POST_TTS_SILENCE_MS = 300;
const SILENCE_THRESHOLD = 3;
const SILENCE_TRIP_MS = 6000;
const SILENCE_POLL_MS = 100;
const MIN_ANSWER_MS = 2000;
const RECORDING_UPLOAD_TIMEOUT_MS = 300000; // Increased to 300 seconds (5 minutes) for large video files
const RECORDING_CHUNK_WAIT_MS = 1200;

const LANGUAGE_OPTIONS = [
  { code: 'en-IN', label: 'English (India)', promptLabel: 'English, with a natural Indian business tone' },
  { code: 'en', label: 'English', promptLabel: 'English' },
] as const;

type InterviewLanguage = (typeof LANGUAGE_OPTIONS)[number]['code'];

function formatTime(totalSeconds: number) {
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function buildFallbackQuestions(context: InterviewContext): InterviewQuestion[] {
  const fallback = [
    'Tell us a little about yourself and your professional background.',
    `Why are you interested in this ${context.project.title} role, and how does it align with your career goals?`,
    'Walk us through one project or responsibility from your resume that best matches this role.',
    'Describe a challenging stakeholder, deadline, or ambiguity you handled. What was your approach and outcome?',
    'Describe a time you used data, metrics, or feedback to improve your work. What was the measurable impact?',
  ];

  const source = context.questions.length
    ? context.questions.map((question) => ({ id: question.id, text: question.question_text }))
    : fallback.map((text) => ({ id: null, text }));

  return source.filter((question) => question.text.trim());
}

function buildQAFromMessages(messages: AiInterviewMessage[]): QA[] {
  const qa: QA[] = [];
  let lastQuestion = '';

  for (const message of messages) {
    if (message.role === 'ai') {
      lastQuestion = message.content;
      continue;
    }

    if (message.role === 'candidate' && lastQuestion) {
      qa.push({ question: lastQuestion, answer: message.content });
      lastQuestion = '';
    }
  }

  return qa;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string) {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`${label} timed out`)), timeoutMs);
    promise
      .then(resolve)
      .catch(reject)
      .finally(() => window.clearTimeout(timer));
  });
}

function compactTranscriptPreview(text: string) {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 140 ? `${clean.slice(0, 140)}...` : clean;
}

function OnboardingShell({
  context,
  onBack,
  children,
}: {
  context: InterviewContext;
  onBack?: () => void;
  children: React.ReactNode;
}) {
  const durationMinutes = context.interviewSet?.duration_minutes ?? 15;
  const [helpOpen, setHelpOpen] = useState(false);

  return (
    <div className={styles.onboardingPage}>
      <section className={styles.brandPanel}>
        <div className={styles.brandOverlay} />
        <div className={styles.brandCard}>
          <span className={styles.brandPrimary}>AI</span>
          <span className={styles.brandAccent}>Recruit</span>
          <div className={styles.inviteCopy}>
            <strong>{context.project.department || 'Hiring Team'}</strong>
            <span>has invited you to take an AI Interview</span>
          </div>
          <div className={styles.factBox}>
            <div>
              <span>Duration</span>
              <strong>{durationMinutes} mins</strong>
            </div>
            <div>
              <span>Position</span>
              <strong>{context.project.title}</strong>
            </div>
          </div>
        </div>
        <footer className={styles.leftFooter}>
          <strong>AI</strong>
          <span>Recruit</span>
        </footer>
      </section>

      <section className={styles.stepPanel}>
        {onBack && (
          <button className={styles.backButton} onClick={onBack} aria-label="Back">
            <ChevronDown size={18} />
          </button>
        )}
        <div className={styles.stepBody}>{children}</div>
        <footer className={styles.computerNote}>
          <Monitor size={17} />
          <span>This AI Interview works best on computers.</span>
        </footer>
      </section>
      <button className={styles.needHelp} onClick={() => {
        setHelpOpen(true);
      }}>
        <HelpCircle size={15} />
        Need help?
      </button>
      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
    </div>
  );
}

function HelpModal({ onClose }: { onClose: () => void }) {
  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={styles.helpModal} onClick={(event) => event.stopPropagation()}>
        <button className={styles.closeButton} onClick={onClose} aria-label="Close help">
          <X size={17} />
        </button>
        <h3>Interview help</h3>
        <ul>
          <li>Allow camera and microphone permissions in your browser.</li>
          <li>Use a quiet place and keep your face visible during the interview.</li>
          <li>If audio playback fails, read the question on screen and continue.</li>
          <li>If speech capture fails, use the typed answer option to submit your response.</li>
        </ul>
      </div>
    </div>
  );
}

function LogoCard({ speaking, processing }: { speaking: boolean; processing: boolean }) {
  return (
    <div className={styles.logoCardWrap}>
      {speaking && <div className={styles.logoGlow} />}
      <div className={styles.logoCard}>
        {speaking && <span className={styles.speakingDot} />}
        {processing && <span className={styles.processingRing} />}
        <span className={styles.logoPrimary}>AI</span>
        <span className={styles.logoAccent}>Recruit</span>
        {speaking && (
          <div className={styles.waveBars}>
            {Array.from({ length: 11 }).map((_, index) => (
              <i key={index} style={{ animationDelay: `${index * 0.06}s` }} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CompletionSummary({ analysis, status }: { analysis: InterviewAnalysis | null; status: 'submitted' | 'incomplete' }) {
  if (status === 'incomplete') {
    return <p>Your interview was ended before any answers were submitted. Please contact the hiring team if you need a new link.</p>;
  }

  return (
    <>
      <p>Your interview has been submitted successfully. The hiring team can now review your transcript and recording.</p>
      {analysis ? <p className={styles.privateNote}>Evaluation is complete and visible only to the hiring team.</p> : null}
    </>
  );
}

export default function AIInterviewRoom() {
  const { token } = useParams<{ token: string }>();
  const [context, setContext] = useState<InterviewContext | null>(null);
  const [session, setSession] = useState<AiInterviewSession | null>(null);
  const [messages, setMessages] = useState<AiInterviewMessage[]>([]);
  const [step, setStep] = useState<FlowStep>('language');
  const [phase, setPhaseState] = useState<InterviewPhase>('loading');
  const [qIndex, setQIndex] = useState(0);
  const [currentQuestion, setCurrentQuestion] = useState('');
  const [spokenText, setSpokenText] = useState('');
  const [lastTranscript, setLastTranscript] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [streamReady, setStreamReady] = useState(false);
  const [started, setStarted] = useState(false);
  const [showLangSettings, setShowLangSettings] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [ttsUnavailable, setTtsUnavailable] = useState(false);
  const [interviewLanguage, setInterviewLanguage] = useState<InterviewLanguage>('en-IN');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [deviceStatus, setDeviceStatus] = useState<'idle' | 'checking' | 'ready' | 'blocked'>('idle');
  const [micLevel, setMicLevel] = useState(0);
  const [silenceCountdown, setSilenceCountdown] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<InterviewAnalysis | null>(null);
  const [completionStatus, setCompletionStatus] = useState<'submitted' | 'incomplete'>('submitted');
  const [availableCameras, setAvailableCameras] = useState<MediaDeviceInfo[]>([]);
  const [availableMics, setAvailableMics] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [selectedMicId, setSelectedMicId] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const sessionRecorderRef = useRef<MediaRecorder | null>(null);
  const sessionChunksRef = useRef<Blob[]>([]);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsAudioCacheRef = useRef<Map<string, Promise<ArrayBuffer>>>(new Map());
  const serverTtsUnavailableRef = useRef(false);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const answerAudioContextRef = useRef<AudioContext | null>(null);
  // Shared AudioContext for routing TTS into the session recording
  const ttsAudioContextRef = useRef<AudioContext | null>(null);
  const sessionAudioContextRef = useRef<AudioContext | null>(null);
  const sessionAudioDestinationRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const silenceMsRef = useRef(0);
  const answerStartRef = useRef(0);
  const micLevelTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const previewAudioContextRef = useRef<AudioContext | null>(null);
  const qaRef = useRef<QA[]>([]);
  const phaseRef = useRef<InterviewPhase>('loading');
  const playingRef = useRef(false);
  const nextSpeakTextRef = useRef<string | null>(null);
  const qIndexRef = useRef(0);
  const sessionRef = useRef<AiInterviewSession | null>(null);
  const messagesRef = useRef<AiInterviewMessage[]>([]);
  const completedRef = useRef(false);
  const questionsRef = useRef<InterviewQuestion[]>([]);
  const recordingStartTimeRef = useRef<number | null>(null);
  const sessionRecordingErrorRef = useRef<string | null>(null);

  useEffect(() => {
    if (step === 'loading') {
      const timer = setTimeout(() => setStep('audio-video'), 1500);
      return () => clearTimeout(timer);
    }
  }, [step]);

  useEffect(() => {
    if (ttsUnavailable) {
      const timer = setTimeout(() => setTtsUnavailable(false), 8000);
      return () => clearTimeout(timer);
    }
  }, [ttsUnavailable]);

  const questions = useMemo(() => (context ? buildFallbackQuestions(context) : []), [context]);
  useEffect(() => {
    questionsRef.current = questions;
  }, [questions]);

  const durationMinutes = context?.interviewSet?.duration_minutes ?? 15;
  const remainingSeconds = Math.max(0, durationMinutes * 60 - elapsed);
  const selectedInterviewLanguage = LANGUAGE_OPTIONS.find((language) => language.code === interviewLanguage) ?? LANGUAGE_OPTIONS[0];
  const transcriptionLanguage = interviewLanguage.startsWith('en') ? 'en' : undefined;

  const setPhase = useCallback((value: InterviewPhase) => {
    phaseRef.current = value;
    setPhaseState(value);
  }, []);

  const advanceQuestion = useCallback((index: number) => {
    qIndexRef.current = index;
    setQIndex(index);
  }, []);

  const stopSilence = useCallback(() => {
    if (silenceTimerRef.current) clearInterval(silenceTimerRef.current);
    silenceTimerRef.current = null;
    silenceMsRef.current = 0;
    setSilenceCountdown(null);
  }, []);

  const stopMicPreview = useCallback(() => {
    if (micLevelTimerRef.current) clearInterval(micLevelTimerRef.current);
    micLevelTimerRef.current = null;
    void previewAudioContextRef.current?.close().catch(() => undefined);
    previewAudioContextRef.current = null;
    setMicLevel(0);
  }, []);

  const muteMic = useCallback(() => {
    streamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = false;
    });
  }, []);

  const unmuteMic = useCallback(() => {
    streamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = true;
    });
  }, []);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    async function load() {
      if (!token) return;
      setLoading(true);
      setError(null);
      try {
        const interviewContext = await fetchInterviewContextByToken(token);
        setContext(interviewContext);
        setSession(interviewContext.session);
        setMessages(interviewContext.messages);
        messagesRef.current = interviewContext.messages;
        qaRef.current = buildQAFromMessages(interviewContext.messages);
        if (interviewContext.session?.analysis) setAnalysis(interviewContext.session.analysis);
        if (interviewContext.invite.status === 'Completed') setStep('complete');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load this interview.');
      } finally {
        setLoading(false);
      }
    }

    const ttsAudio = ttsAudioRef.current;
    load();
    return () => {
      stopSilence();
      stopMicPreview();
      ttsAudio?.pause();
      void answerAudioContextRef.current?.close();
      void ttsAudioContextRef.current?.close();
      void sessionAudioContextRef.current?.close();
      ttsAudioContextRef.current = null;
      sessionAudioContextRef.current = null;
      sessionAudioDestinationRef.current = null;
      if (sessionRecorderRef.current?.state === 'recording') sessionRecorderRef.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, [stopMicPreview, stopSilence, token]);

  const startMicPreview = useCallback((stream: MediaStream) => {
    stopMicPreview();
    const audioTracks = stream.getAudioTracks();
    if (!audioTracks.length) return;

    try {
      const audioContext = new AudioContext();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      audioContext.createMediaStreamSource(new MediaStream(audioTracks)).connect(analyser);
      previewAudioContextRef.current = audioContext;
      const buffer = new Uint8Array(analyser.frequencyBinCount);
      micLevelTimerRef.current = setInterval(() => {
        analyser.getByteFrequencyData(buffer);
        const average = buffer.reduce((sum, value) => sum + value, 0) / buffer.length;
        setMicLevel(Math.min(100, Math.round((average / 80) * 100)));
      }, 160);
    } catch {
      setMicLevel(0);
    }
  }, [stopMicPreview]);

  const refreshDevices = useCallback(async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cameras = devices.filter(d => d.kind === 'videoinput');
      const mics = devices.filter(d => d.kind === 'audioinput');
      setAvailableCameras(cameras);
      setAvailableMics(mics);
      
      setSelectedCameraId(prev => {
        if (prev && cameras.some(c => c.deviceId === prev)) return prev;
        return cameras[0]?.deviceId || '';
      });
      setSelectedMicId(prev => {
        if (prev && mics.some(m => m.deviceId === prev)) return prev;
        return mics[0]?.deviceId || '';
      });
    } catch (err) {
      console.warn('Could not enumerate devices', err);
    }
  }, []);

  const requestDeviceAccess = useCallback(async (cameraId?: string, micId?: string) => {
    setDeviceStatus('checking');
    setError(null);
    try {
      const videoConstraint = cameraId ? { deviceId: { exact: cameraId }, width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' };
      const audioConstraint = micId ? { deviceId: { exact: micId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true } : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraint,
        audio: audioConstraint,
      });
      
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
      }
      
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      startMicPreview(stream);
      setStreamReady(true);
      setDeviceStatus('ready');
      await refreshDevices();
      return true;
    } catch {
      setStreamReady(false);
      setDeviceStatus('blocked');
      setError('Camera and microphone access is required. Allow permissions in your browser, then retry the device check.');
      return false;
    }
  }, [startMicPreview, refreshDevices]);

  useEffect(() => {
    if (!started || phase === 'done' || phase === 'ready' || phase === 'loading') return undefined;
    const interval = window.setInterval(() => setElapsed((seconds) => seconds + 1), 1000);
    return () => window.clearInterval(interval);
  }, [phase, started]);

  useEffect(() => {
    if (step !== 'interview') return undefined;
    let mounted = true;

    async function setupStream() {
      try {
        const videoConstraint = selectedCameraId ? { deviceId: { exact: selectedCameraId }, width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' };
        const audioConstraint = selectedMicId ? { deviceId: { exact: selectedMicId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true } : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

        const stream = streamRef.current ?? await navigator.mediaDevices.getUserMedia({
          video: videoConstraint,
          audio: audioConstraint,
        });
        if (!mounted) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        stopMicPreview();
        muteMic();
        if (videoRef.current) videoRef.current.srcObject = stream;
        setStreamReady(true);
        setDeviceStatus('ready');
        setPhase('ready');
      } catch {
        if (mounted) {
          setStreamReady(false);
          setError('Camera and microphone permission are required to continue. Please allow access and refresh the page.');
          setPhase('ready');
        }
      }
    }

    setupStream();
    return () => {
      mounted = false;
      stopSilence();
      void answerAudioContextRef.current?.close();
      answerAudioContextRef.current = null;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, [muteMic, setPhase, step, stopMicPreview, stopSilence, selectedCameraId, selectedMicId]);

  const fetchTTSAudio = useCallback((text: string) => {
    const cleanText = text.trim();
    if (!cleanText) return Promise.reject(new Error('No text provided'));
    if (serverTtsUnavailableRef.current) return Promise.reject(new Error('Server TTS is unavailable.'));

    const cached = ttsAudioCacheRef.current.get(cleanText);
    if (cached) return cached;

    const request = fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: cleanText }),
    }).then(async (response) => {
      if (!response.ok) {
        const errData = await response.json().catch(() => null);
        serverTtsUnavailableRef.current = true;
        throw new Error(errData?.error || 'TTS request failed.');
      }
      return response.arrayBuffer();
    }).catch((error) => {
      ttsAudioCacheRef.current.delete(cleanText);
      throw error;
    });

    ttsAudioCacheRef.current.set(cleanText, request);
    return request;
  }, []);

  const prefetchTTS = useCallback((text?: string) => {
    const cleanText = text?.trim();
    if (serverTtsUnavailableRef.current) return;
    if (!cleanText || ttsAudioCacheRef.current.has(cleanText)) return;
    void fetchTTSAudio(cleanText).catch(() => undefined);
  }, [fetchTTSAudio]);

  const playBrowserSpeech = useCallback((text: string) => {
    return new Promise<boolean>((resolve) => {
      if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
        resolve(false);
        return;
      }

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = interviewLanguage;
      utterance.rate = 0.95;
      utterance.pitch = 1;
      utterance.onend = () => resolve(true);
      utterance.onerror = () => resolve(false);
      window.speechSynthesis.speak(utterance);
    });
  }, [interviewLanguage]);

  const playTTS = useCallback(async (text: string) => {
    try {
      const arrayBuffer = await fetchTTSAudio(text);

      // Lazily create a shared AudioContext for TTS so AI voice is captured in session recording
      if (!ttsAudioContextRef.current || ttsAudioContextRef.current.state === 'closed') {
        const ctx = new AudioContext();
        ttsAudioContextRef.current = ctx;
      }
      const ctx = ttsAudioContextRef.current;

      const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      // Play the AI voice to the candidate and copy it into the active recording mix.
      source.connect(ctx.destination);
      if (sessionAudioDestinationRef.current) {
        const recordingAudioBuffer = await sessionAudioContextRef.current!.decodeAudioData(arrayBuffer.slice(0));
        const recordingSource = sessionAudioContextRef.current!.createBufferSource();
        recordingSource.buffer = recordingAudioBuffer;
        recordingSource.connect(sessionAudioDestinationRef.current);
        recordingSource.start(0);
      }

      await new Promise<void>((resolve) => {
        const maxPlaybackMs = Math.min(45000, Math.max(8000, text.length * 70));
        const fallbackTimer = window.setTimeout(resolve, maxPlaybackMs);
        source.onended = () => { window.clearTimeout(fallbackTimer); resolve(); };
        source.start(0);
      });

      setTtsUnavailable(false);
      return true;
    } catch (err) {
      console.error('TTS Playback Failed:', err);
      const fallbackPlayed = await playBrowserSpeech(text);
      setTtsUnavailable(!fallbackPlayed);
      return fallbackPlayed;
    }
  }, [fetchTTSAudio, playBrowserSpeech]);

  const playInterviewTurn = useCallback(async (spokenTurn: string, baseQuestion?: string) => {
    const cleanTurn = spokenTurn.trim();
    const cleanQuestion = baseQuestion?.trim();

    if (!cleanQuestion || cleanTurn === cleanQuestion || !cleanTurn.endsWith(cleanQuestion)) {
      return playTTS(cleanTurn);
    }

    const bridge = cleanTurn.slice(0, -cleanQuestion.length).trim();
    if (bridge) {
      const bridgePlayed = await playTTS(bridge);
      if (!bridgePlayed) return false;
    }

    return playTTS(cleanQuestion);
  }, [playTTS]);

  const startSessionRecording = useCallback(() => {
    if (!streamRef.current || sessionRecorderRef.current?.state === 'recording') {
      console.warn('[Recording] Cannot start: stream not available or already recording');
      return false;
    }
    if (!window.MediaRecorder) {
      console.error('[Recording] MediaRecorder API not supported in this browser');
      sessionRecordingErrorRef.current = 'This browser does not support interview recording.';
      return false;
    }

    try {
      sessionChunksRef.current = [];
      sessionRecordingErrorRef.current = null;
      const supportedMimeType = [
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9,opus',
        'video/webm',
      ].find((type) => MediaRecorder.isTypeSupported(type));
      console.log('[Recording] Starting session recording with mimeType:', supportedMimeType || 'browser default');

      const recordingStream = new MediaStream();
      const videoTrack = streamRef.current.getVideoTracks()[0];
      const audioTrack = streamRef.current.getAudioTracks()[0];

      if (!videoTrack && !audioTrack) {
        sessionRecordingErrorRef.current = 'No camera or microphone tracks are available for recording.';
        return false;
      }

      if (videoTrack) recordingStream.addTrack(videoTrack);
      if (audioTrack) {
        void sessionAudioContextRef.current?.close();
        const sessionAudioContext = new AudioContext();
        const sessionAudioDestination = sessionAudioContext.createMediaStreamDestination();
        sessionAudioContext.createMediaStreamSource(new MediaStream([audioTrack])).connect(sessionAudioDestination);
        sessionAudioContextRef.current = sessionAudioContext;
        sessionAudioDestinationRef.current = sessionAudioDestination;

        const mixedAudioTrack = sessionAudioDestination.stream.getAudioTracks()[0];
        if (mixedAudioTrack) recordingStream.addTrack(mixedAudioTrack);
      }

      const options: MediaRecorderOptions = {};
      if (supportedMimeType) options.mimeType = supportedMimeType;
      if (videoTrack) options.videoBitsPerSecond = 450000;
      if (audioTrack) options.audioBitsPerSecond = 64000;

      const recorder = new MediaRecorder(recordingStream, options);
      console.log('[Recording] Configured with videoBitsPerSecond: 450 kbps, audioBitsPerSecond: 64 kbps');
      
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          sessionChunksRef.current.push(event.data);
          console.log(`[Recording] Chunk received: ${(event.data.size / 1024).toFixed(2)} KB, total chunks: ${sessionChunksRef.current.length}`);
        }
      };
      recorder.onerror = (event) => {
        console.error('[Recording] MediaRecorder error:', event);
        sessionRecordingErrorRef.current = 'The browser recorder failed while capturing the interview.';
      };
      recorder.onstart = () => {
        console.log('[Recording] Session recording stream is active');
      };
      recorder.start(1000);
      sessionRecorderRef.current = recorder;
      recordingStartTimeRef.current = Date.now();
      console.log('[Recording] Session recording started successfully');
      return true;
    } catch (error) {
      console.error('[Recording] Failed to start session recording:', error);
      sessionRecorderRef.current = null;
      void sessionAudioContextRef.current?.close();
      sessionAudioContextRef.current = null;
      sessionAudioDestinationRef.current = null;
      sessionRecordingErrorRef.current = error instanceof Error ? error.message : 'Could not start interview recording.';
      return false;
    }
  }, []);

  const stopSessionRecording = useCallback(async () => {
    console.log('[Recording] Stopping session recording...');
    const recorder = sessionRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      console.log('[Recording] Recorder already inactive, returning existing chunks');
      const blob = sessionChunksRef.current.length ? new Blob(sessionChunksRef.current, { type: 'video/webm' }) : null;
      if (blob) {
        console.log(`[Recording] Blob created from existing chunks: ${(blob.size / 1024 / 1024).toFixed(2)} MB`);
      }
      void sessionAudioContextRef.current?.close();
      sessionAudioContextRef.current = null;
      sessionAudioDestinationRef.current = null;
      return blob;
    }

    await new Promise<void>((resolve) => {
      const previousStop = recorder.onstop;
      recorder.onstop = (event) => {
        console.log('[Recording] Recorder stopped event fired');
        previousStop?.call(recorder, event);
        resolve();
      };
      try {
        if (recorder.state === 'recording') recorder.requestData();
      } catch (error) {
        console.warn('[Recording] Could not request final data chunk:', error);
      }
      recorder.stop();
    });

    sessionRecorderRef.current = null;
    void sessionAudioContextRef.current?.close();
    sessionAudioContextRef.current = null;
    sessionAudioDestinationRef.current = null;
    if (!sessionChunksRef.current.length) {
      await new Promise((resolve) => window.setTimeout(resolve, RECORDING_CHUNK_WAIT_MS));
    }
    const rawBlob = sessionChunksRef.current.length ? new Blob(sessionChunksRef.current, { type: 'video/webm' }) : null;
    
    if (rawBlob && recordingStartTimeRef.current) {
      const durationMs = Date.now() - recordingStartTimeRef.current;
      console.log(`[Recording] Fixing WebM duration metadata for: ${durationMs}ms`);
      try {
        const fixedBlob = await new Promise<Blob>((resolve) => {
          fixWebmDuration(rawBlob, durationMs, (fixed: Blob) => resolve(fixed));
        });
        console.log(`[Recording] Final blob created and fixed: ${(fixedBlob.size / 1024 / 1024).toFixed(2)} MB`);
        return fixedBlob;
      } catch (err) {
        console.error('[Recording] Failed to fix WebM duration, returning raw blob', err);
        return rawBlob;
      }
    }
    
    if (rawBlob) {
      console.log(`[Recording] Final blob created (unfixed): ${(rawBlob.size / 1024 / 1024).toFixed(2)} MB from ${sessionChunksRef.current.length} chunks`);
    } else {
      console.warn('[Recording] No chunks available to create blob', sessionRecordingErrorRef.current);
    }
    return rawBlob;
  }, []);

  const completeWithTranscript = useCallback(async (qa: QA[]) => {
    if (!context || !sessionRef.current || completedRef.current) return;
    completedRef.current = true;
    setWorking(true);
    setPhase('done');
    try {
      const latestMessages = messagesRef.current.length
        ? messagesRef.current
        : qa.flatMap((item, index) => [
          {
            id: `local-ai-${index}`,
            session_id: sessionRef.current?.id ?? '',
            role: 'ai' as const,
            content: item.question,
            question_id: null,
            sequence: index * 2 + 1,
            created_at: new Date().toISOString(),
          },
          {
            id: `local-candidate-${index}`,
            session_id: sessionRef.current?.id ?? '',
            role: 'candidate' as const,
            content: item.answer,
            question_id: null,
            sequence: index * 2 + 2,
            created_at: new Date().toISOString(),
          },
        ]);

      let recordingUrl: string | null = null;
      try {
        console.log('[Interview] Stopping session recording...');
        const recording = await stopSessionRecording();
        if (recording?.size) {
          console.log(`[Interview] Recording captured: ${(recording.size / 1024 / 1024).toFixed(2)} MB`);
          console.log('[Interview] Starting upload to Supabase Storage...');
          recordingUrl = await withTimeout(
            uploadInterviewRecording(sessionRef.current.id, context.invite.token, recording),
            RECORDING_UPLOAD_TIMEOUT_MS,
            'Recording upload'
          );
          console.log('[Interview] Recording uploaded successfully:', recordingUrl);
        } else {
          console.warn('[Interview] No recording data captured (size: 0)');
        }
      } catch (err) {
        console.error('[Interview] Recording upload failed:', err);
        throw new Error(err instanceof Error ? err.message : 'Recording upload failed. Please try submitting again.');
      }

      const result = await completeInterviewSession({
        context: { ...context, session: sessionRef.current },
        sessionId: sessionRef.current.id,
        messages: latestMessages,
        recordingUrl,
      });
      setAnalysis(result);
      setStep('complete');
    } catch (err) {
      completedRef.current = false;
      setError(err instanceof Error ? err.message : 'Failed to complete interview analysis.');
    } finally {
      setWorking(false);
    }
  }, [context, setPhase, stopSessionRecording]);

  useEffect(() => {
    if (!started || phase === 'done' || elapsed < durationMinutes * 60) return;
    if (qaRef.current.length) {
      void completeWithTranscript(qaRef.current);
    } else {
      setStep('complete');
    }
  }, [completeWithTranscript, durationMinutes, elapsed, phase, started]);

  const stopRecording = useCallback(() => {
    stopSilence();
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
  }, [stopSilence]);

  const beginRecordingAnswer = useCallback(() => {
    if (!streamRef.current) return null;
    chunksRef.current = [];

    // Create an audio-only stream from the master stream to prevent DOMException
    const audioTracks = streamRef.current.getAudioTracks();
    if (audioTracks.length === 0) return null;
    const audioOnlyStream = new MediaStream(audioTracks);

    const recorder = new MediaRecorder(audioOnlyStream, {
      mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : 'audio/webm',
    });
    recorderRef.current = recorder;
    return recorder;
  }, []);

  const processAnswerTranscript = useCallback(async (displayText: string, cleanTranscript: string) => {
    if (!context || !sessionRef.current) return;

    const next = qIndexRef.current + 1;
    const nextQuestion = questionsRef.current[next];
    const nextSpeakTextPromise = nextQuestion
      ? generateTransition(
        context,
        cleanTranscript,
        nextQuestion.text,
        selectedInterviewLanguage.promptLabel
      )
      : Promise.resolve('');

    const candidateMessagePromise = saveInterviewMessage({
      session_id: sessionRef.current.id,
      role: 'candidate',
      content: cleanTranscript,
      sequence: messagesRef.current.length + 1,
      token: context.invite.token,
    });

    const candidateMessage = await candidateMessagePromise;
    messagesRef.current = [...messagesRef.current, candidateMessage];
    setMessages(messagesRef.current);

    qaRef.current.push({ question: displayText, answer: cleanTranscript });

    if (next >= questionsRef.current.length) {
      advanceQuestion(next);
      window.setTimeout(() => {
        void completeWithTranscript(qaRef.current);
      }, 1200);
      return;
    }

    const nextSpeakText = await nextSpeakTextPromise;
    if (nextQuestion) prefetchTTS(nextSpeakText || nextQuestion.text);

    nextSpeakTextRef.current = nextSpeakText;
    advanceQuestion(next);
  }, [advanceQuestion, completeWithTranscript, context, prefetchTTS, selectedInterviewLanguage.promptLabel]);

  const runQuestion = useCallback(async (speakText: string, questionId: string | null) => {
    if (!context || playingRef.current || !sessionRef.current) return;
    playingRef.current = true;
    setLastTranscript('');

    try {
      const displayText = speakText.trim();
      setCurrentQuestion(displayText);
      setSpokenText(displayText);
      setError(null);
      const nextQuestion = questionsRef.current[qIndexRef.current + 1];
      prefetchTTS(nextQuestion?.text);
      muteMic();
      setPhase('speaking');

      const lastMessage = messagesRef.current.at(-1);
      if (lastMessage?.role !== 'ai' || lastMessage.content.trim() !== displayText) {
        const aiMessage = await saveInterviewMessage({
          session_id: sessionRef.current.id,
          role: 'ai',
          content: displayText,
          question_id: questionId,
          sequence: messagesRef.current.length + 1,
          token: context.invite.token,
        });
        messagesRef.current = [...messagesRef.current, aiMessage];
        setMessages(messagesRef.current);
      }

      await playInterviewTurn(speakText, questionsRef.current[qIndexRef.current]?.text);
      unmuteMic();
      await new Promise((resolve) => window.setTimeout(resolve, POST_TTS_SILENCE_MS));

      if (!streamRef.current) {
        return; // finally block resets playingRef
      }

      try {
        await answerAudioContextRef.current?.close().catch(() => undefined);
        const audioContext = new AudioContext();
        answerAudioContextRef.current = audioContext;
        const source = audioContext.createMediaStreamSource(streamRef.current);
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        analyserRef.current = analyser;
      } catch {
        setError('Microphone permission is required to record your answer.');
        setPhase('ready');
        return;
      }

      answerStartRef.current = Date.now();

      const recorder = beginRecordingAnswer();
      if (!recorder) {
        setError('Could not start audio recording.');
        setPhase('ready');
        return;
      }

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onstop = async () => {
        setLastTranscript('');
        muteMic();
        stopSilence();
        setPhase('processing');
        
        void answerAudioContextRef.current?.close();
        answerAudioContextRef.current = null;

        let transcript = '';
        try {
          const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
          const formData = new FormData();
          formData.append('audio', blob, 'answer.webm');
          if (transcriptionLanguage) formData.append('language', transcriptionLanguage);
          const response = await fetch('/api/transcribe', { method: 'POST', body: formData });
          if (!response.ok) {
            const errData = await response.json().catch(() => null);
            throw new Error(errData?.error || 'Transcription request failed.');
          }
          const data = await response.json();
          transcript = data.transcript ?? '';
        } catch (err) {
          console.error('Transcription failed:', err);
          transcript = '';
        }
        setLastTranscript(transcript);

        const cleanTranscript = transcript.trim();
        if (!cleanTranscript) {
          setError('We could not clearly capture that answer. Please check your microphone and answer the question again.');
          setPhase('ready');
          return;
        }

        try {
          await processAnswerTranscript(displayText, cleanTranscript);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not save your answer. Please try again.');
          setPhase('ready');
        }
      };

      recorder.start(500);
      setPhase('recording');

      silenceMsRef.current = 0;
      silenceTimerRef.current = setInterval(() => {
        if (phaseRef.current !== 'recording') {
          stopSilence();
          return;
        }
        if (Date.now() - answerStartRef.current < MIN_ANSWER_MS) return;

        const analyser = analyserRef.current;
        if (!analyser) return;
        const buffer = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(buffer);
        const average = buffer.reduce((sum, value) => sum + value, 0) / buffer.length;

        if (average < SILENCE_THRESHOLD) {
          silenceMsRef.current += SILENCE_POLL_MS;
          const remaining = Math.ceil((SILENCE_TRIP_MS - silenceMsRef.current) / 1000);
          setSilenceCountdown(remaining <= 3 && remaining > 0 ? remaining : null);
          if (silenceMsRef.current >= SILENCE_TRIP_MS) stopRecording();
        } else {
          silenceMsRef.current = 0;
          setSilenceCountdown(null);
        }
      }, SILENCE_POLL_MS);

    } finally {
      playingRef.current = false;
    }
  }, [beginRecordingAnswer, context, muteMic, playInterviewTurn, prefetchTTS, processAnswerTranscript, setPhase, stopRecording, stopSilence, transcriptionLanguage, unmuteMic]);

  useEffect(() => {
    if (!started || !streamReady || phaseRef.current === 'done') return;
    const question = questions[qIndex];
    if (!question) return;
    let cancelled = false;
    async function prepareAndRunQuestion() {
      let speakText = nextSpeakTextRef.current;
      if (!speakText) {
        const candidateAnswers = messagesRef.current.filter((message) => message.role === 'candidate').length;
        speakText = qIndexRef.current === 0 && candidateAnswers === 0 && context
          ? buildOpeningInterviewTurn(context.candidate.full_name, context.project.title, question.text)
          : question.text;
      }
      nextSpeakTextRef.current = null;
      if (!cancelled) void runQuestion(speakText, question.id);
    }
    void prepareAndRunQuestion();
    return () => {
      cancelled = true;
    };
  }, [context, qIndex, questions, runQuestion, started, streamReady]);

  async function enterInterviewRoom() {
    if (!context) return;
    setWorking(true);
    setError(null);
    try {
      if (!streamReady) {
        const ready = await requestDeviceAccess();
        if (!ready) return;
      }
      const activeSession = session ?? await startInterviewSession(context);
      setSession(activeSession);
      sessionRef.current = activeSession;
      qaRef.current = buildQAFromMessages(messagesRef.current);
      const candidateAnswers = messagesRef.current.filter((message) => message.role === 'candidate').length;
      advanceQuestion(Math.min(candidateAnswers, questions.length));
      prefetchTTS(questions[Math.min(candidateAnswers, questions.length - 1)]?.text);
      setStep('interview');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the interview.');
    } finally {
      setWorking(false);
    }
  }

  async function endEarly() {
    const confirmed = window.confirm('End this interview now? If you have not answered any questions, it will be marked incomplete.');
    if (!confirmed) return;
    stopRecording();
    if (qaRef.current.length) {
      void completeWithTranscript(qaRef.current);
    } else {
      if (sessionRef.current && context) {
        try {
          await markInterviewIncomplete({
            sessionId: sessionRef.current.id,
            inviteId: context.invite.id,
            token: context.invite.token,
            transcript: 'Candidate ended the interview before answering any questions.',
          });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Could not end this interview. Please try again.');
          return;
        }
      }
      setCompletionStatus('incomplete');
      setStep('complete');
    }
  }

  function startInterview() {
    if (!consentAccepted) {
      setError('Please confirm the recording and AI analysis notice before starting.');
      return;
    }
    const recordingStarted = startSessionRecording();
    if (!recordingStarted) {
      setError(sessionRecordingErrorRef.current || 'Could not start the interview recording. Please retry the device check or use a supported browser.');
      return;
    }
    setStarted(true);
  }

  function retryCurrentQuestion() {
    setError(null);
    const question = questionsRef.current[qIndex];
    void runQuestion(spokenText, question?.id ?? null);
  }

  if (loading) {
    return (
      <div className={styles.statePage}>
        <Loader2 className={styles.spinner} size={38} />
        <h1>Loading interview</h1>
        <p>Preparing your secure AI interview room.</p>
      </div>
    );
  }

  if (error && !context) {
    return (
      <div className={styles.statePage}>
        <AlertTriangle size={42} />
        <h1>Interview unavailable</h1>
        <p>{error}</p>
      </div>
    );
  }

  if (!context) return null;

  if (step === 'complete') {
    return (
      <div className={styles.completePage}>
        <div className={styles.completeCard}>
          <CheckCircle2 size={44} />
          <h1>{completionStatus === 'incomplete' ? 'Interview Ended' : 'Interview Complete'}</h1>
          <CompletionSummary analysis={analysis} status={completionStatus} />
        </div>
      </div>
    );
  }

  if (['language', 'welcome', 'prescreening', 'cheating', 'instructions', 'loading', 'audio-video'].includes(step)) {
    return (
      <OnboardingShell context={context}>
        <div className={styles.prepStep}>
          <div className={styles.prepHeader}>
            <div className={styles.stepEyebrow}>
              <ShieldCheck size={16} />
              <span>Step 1 of 2</span>
            </div>
            <div className={styles.stepIntro}>
              <h1>Interview readiness</h1>
              <p>Confirm the essentials before we test your camera and microphone.</p>
            </div>
          </div>

          <div className={styles.readinessShell}>
            <div className={styles.readinessMain}>
              <div className={styles.roleSummary}>
                <div>
                  <span>Candidate</span>
                  <strong>{context.candidate.full_name}</strong>
                </div>
                <div>
                  <span>Role</span>
                  <strong>{context.project.title}</strong>
                </div>
                <div>
                  <span>Duration</span>
                  <strong>{durationMinutes} mins</strong>
                </div>
              </div>

              <label className={styles.languageField}>
                <span>Interview language</span>
                <select className={styles.selectLike} value={interviewLanguage} onChange={(event) => setInterviewLanguage(event.target.value as InterviewLanguage)}>
                  {LANGUAGE_OPTIONS.map((language) => <option key={language.code} value={language.code}>{language.label}</option>)}
                </select>
              </label>
            </div>

            <div className={styles.guidelineGrid}>
              <article>
                <span className={styles.stepIcon}><Video size={20} /></span>
                <div>
                  <h2>Recorded interview</h2>
                  <p>Camera, microphone, answers, and transcript are saved for hiring review.</p>
                </div>
              </article>
              <article>
                <span className={styles.warningIcon}><AlertTriangle size={20} /></span>
                <div>
                  <h2>Integrity required</h2>
                  <p>No external help, prepared scripts, or leaving the screen during active questions.</p>
                </div>
              </article>
              <article>
                <span className={styles.stepIcon}><Clock size={20} /></span>
                <div>
                  <h2>Conversation flow</h2>
                  <p>Mira asks one question at a time. Answer naturally, then pause when finished.</p>
                </div>
              </article>
            </div>
          </div>

          <div className={styles.readyActions}>
            <label className={styles.consentCheck}>
              <input type="checkbox" checked={consentAccepted} onChange={(event) => setConsentAccepted(event.target.checked)} />
              <span>I understand and agree to continue with this recorded AI interview.</span>
            </label>

            <button className={styles.primaryButton} onClick={() => {
              setStep('camera-test');
              window.setTimeout(() => void requestDeviceAccess(), 0);
            }} disabled={!consentAccepted}>
              Continue to device check
            </button>
          </div>

          {error && <p className={styles.error}>{error}</p>}
        </div>
      </OnboardingShell>
    );
  }

  if (step === 'camera-test') {
    return (
      <OnboardingShell context={context} onBack={() => setStep('language')}>
        <div className={styles.deviceStep}>
          <div className={styles.stepEyebrow}>
            <Camera size={16} />
            <span>Step 2 of 2</span>
          </div>
          <div className={styles.stepIntro}>
            <h1>Camera and microphone check</h1>
            <p>Confirm that your face is visible and your microphone responds clearly before entering the live interview room.</p>
          </div>

          <div className={styles.deviceCheckCard}>
            <div className={styles.videoPreviewWrap}>
              <video ref={videoRef} autoPlay muted playsInline />
              <span className={styles.previewBadge}>
                {deviceStatus === 'ready' ? <CheckCircle2 size={14} /> : deviceStatus === 'checking' ? <Loader2 className={styles.spinner} size={14} /> : <Camera size={14} />}
                {deviceStatus === 'ready' ? 'Ready' : deviceStatus === 'checking' ? 'Checking' : deviceStatus === 'blocked' ? 'Blocked' : 'Preview'}
              </span>
            </div>

            <div className={styles.deviceControls}>
              <div className={styles.micStatus}>
                <div>
                  <span><Mic size={16} /> Microphone level</span>
                  <strong>{micLevel > 8 ? 'Signal detected' : 'Speak to test your mic'}</strong>
                </div>
                <div className={styles.micMeter} aria-label="Microphone input level">
                  <span style={{ width: `${micLevel}%` }} />
                </div>
              </div>

              {(availableCameras.length > 0 || availableMics.length > 0) && (
                <div className={styles.deviceSelectors}>
                  {availableCameras.length > 0 && (
                    <label>
                      Camera
                      <select
                        className={styles.selectLike}
                        value={selectedCameraId}
                        onChange={(e) => {
                          const newId = e.target.value;
                          setSelectedCameraId(newId);
                          void requestDeviceAccess(newId, selectedMicId);
                        }}
                      >
                        {availableCameras.map(c => <option key={c.deviceId} value={c.deviceId}>{c.label || 'Camera'}</option>)}
                      </select>
                    </label>
                  )}
                  {availableMics.length > 0 && (
                    <label>
                      Microphone
                      <select
                        className={styles.selectLike}
                        value={selectedMicId}
                        onChange={(e) => {
                          const newId = e.target.value;
                          setSelectedMicId(newId);
                          void requestDeviceAccess(selectedCameraId, newId);
                        }}
                      >
                        {availableMics.map(m => <option key={m.deviceId} value={m.deviceId}>{m.label || 'Microphone'}</option>)}
                      </select>
                    </label>
                  )}
                </div>
              )}

              <div className={styles.deviceStatusRow}>
                <span>
                  {deviceStatus === 'ready' ? 'Camera and microphone are ready' : deviceStatus === 'checking' ? 'Checking your devices...' : deviceStatus === 'blocked' ? 'Permission blocked' : 'Device check not started'}
                </span>
              </div>
            </div>
          </div>
          {error && <p className={styles.error}>{error}</p>}
          <div className={styles.deviceActions}>
            <button className={styles.secondarySetupButton} onClick={() => void requestDeviceAccess()} disabled={deviceStatus === 'checking'}>
              {deviceStatus === 'checking' ? <Loader2 className={styles.spinner} size={16} /> : <RotateCcw size={16} />}
              Retry device check
            </button>
            <button className={styles.primaryButton} onClick={enterInterviewRoom} disabled={working || deviceStatus !== 'ready'}>
            {working ? <Loader2 className={styles.spinner} size={16} /> : null}
            Enter interview room
            </button>
          </div>
        </div>
      </OnboardingShell>
    );
  }

  const isSpeaking = phase === 'speaking';
  const isRecording = phase === 'recording';
  const isProcessing = phase === 'processing';

  return (
    <div className={styles.roomPage}>
      <div className={styles.roomOverlay} />
      <header className={styles.topBar}>
        <div className={styles.deviceInfo}>
          <span><Mic size={13} /> Microphone (Default)</span>
          <span><Video size={13} /> Camera (Default)</span>
          <span><Volume2 size={13} /> {selectedInterviewLanguage.label}</span>
        </div>
        <div className={styles.topActions}>
          <button onClick={() => setShowLangSettings(true)}>Language Settings</button>
          <button onClick={() => void endEarly()}>End Interview Early</button>
        </div>
      </header>

      {(error || ttsUnavailable) && (
        <div className={styles.roomError}>
          {error || 'Audio playback is unavailable. Please read the question on screen and continue.'}
        </div>
      )}

      <main className={styles.interviewStage}>
        <div className={styles.videoTile}>
          <video ref={videoRef} autoPlay muted playsInline />
          {phase === 'loading' && <span className={styles.videoLoading}><Loader2 className={styles.spinner} size={24} /></span>}
          {isRecording && <span className={styles.recBadge}>REC</span>}
        </div>
        <LogoCard speaking={isSpeaking} processing={isProcessing} />
      </main>

      <footer className={styles.bottomBar}>
          {started && currentQuestion && phase !== 'done' && (
          <div className={`${styles.questionPill} ${isProcessing ? styles.processingPill : isRecording ? styles.listeningPill : ''}`}>
            {isProcessing ? (
              <span className={styles.thinkingText}>
                <span className={styles.thinkingIndicator} />
                Just a moment... We're saving your response.
                {lastTranscript ? <small>Captured: {compactTranscriptPreview(lastTranscript)}</small> : null}
              </span>
            ) : isRecording ? (
              <span className={styles.listeningText}>
                <Mic size={16} className={styles.listeningIcon} />
                {silenceCountdown ? `Submitting in ${silenceCountdown}...` : 'Listening...'}
              </span>
            ) : (
              spokenText || currentQuestion
            )}
          </div>
        )}

        <div className={styles.actionRow}>
          {!started && phase === 'ready' && (
            <>
              <span className={styles.startHint}>Click to start interview</span>
              <span className={styles.durationPill}><Clock size={15} /> {durationMinutes}:00</span>
              <button className={styles.startButton} onClick={startInterview} disabled={!streamReady}>
                <Play size={17} />
                Start Interview
              </button>
              {currentQuestion && (
                <button className={styles.secondaryButton} onClick={retryCurrentQuestion} disabled={!streamReady}>
                  <RotateCcw size={16} />
                  Retry question
                </button>
              )}
            </>
          )}
          {phase === 'loading' && <span className={styles.loadingPill}><Loader2 className={styles.spinner} size={15} /> Setting up your camera...</span>}
          {started && phase !== 'done' && (
            <>
              <span className={styles.timerPill}>Time left {formatTime(remainingSeconds)}</span>
              {spokenText && !isRecording && !isProcessing && (
                <button className={styles.secondaryButton} onClick={() => void playTTS(spokenText)}>
                  <Volume2 size={16} />
                  Replay question
                </button>
              )}
              {isRecording && (
                <button className={styles.submitButton} onClick={stopRecording}>
                  <CheckCircle2 size={17} />
                  Submit your response
                </button>
              )}
            </>
          )}
        </div>
      </footer>

      <div className={styles.roomBrand}>
        <strong>AI</strong>
        <span>Recruit</span>
      </div>
      <button className={styles.roomHelp} onClick={() => setShowHelp(true)}><HelpCircle size={14} /> Need help?</button>

      {phase === 'done' && (
        <div className={styles.doneOverlay}>
          <div className={styles.doneCard}>
            <CheckCircle2 size={42} />
            <h2>Interview Complete!</h2>
            <p>Submitting your interview...</p>
            <div className={styles.progressLine}><i /></div>
            <span>This usually takes a few seconds. Your transcript is already saved.</span>
          </div>
        </div>
      )}

      {showLangSettings && (
        <div className={styles.modalBackdrop} onClick={() => setShowLangSettings(false)}>
          <div className={styles.languageModal} onClick={(event) => event.stopPropagation()}>
            <h3>Language Settings</h3>
            <label>
              Interview language
              <select value={interviewLanguage} onChange={(event) => setInterviewLanguage(event.target.value as InterviewLanguage)}>
                {LANGUAGE_OPTIONS.map((language) => <option key={language.code} value={language.code}>{language.label}</option>)}
              </select>
            </label>
            <p>Changing the interview language mid-session will apply to upcoming questions only.</p>
            <button onClick={() => setShowLangSettings(false)}>Save & Close</button>
          </div>
        </div>
      )}

      {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
    </div>
  );
}
