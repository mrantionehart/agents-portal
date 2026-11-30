'use client'

import { useRouter } from 'next/navigation'
import { useAuth } from '../providers'
import Link from 'next/link'
import { BookOpen, Play, Clock, FileText, CheckCircle2, Lock, ChevronDown, ChevronRight, Globe, ClipboardCheck, Award, X } from 'lucide-react'
import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { supabase } from '@/lib/supabase'
import { VAULT_BASE_URL } from '@/lib/vault-client'
import { getQuizForModule } from '@/app/data/quizzes'
import { completedModulesFromEvidence, type QuizEvidenceRow } from '@/lib/training/evidence'
import type { Quiz } from '@/app/data/quizzes'
import QuizModal from '@/app/components/QuizModal'
import ReadingLesson from '@/app/components/ReadingLesson'
import { hasMedia, isReadingLesson, readingLessonStatus } from '@/lib/training/reading-lessons'

type Lang = 'en' | 'es'

interface TrainingModule {
  id: string
  volume: number
  module_num: number
  title_en: string
  title_es: string
  sort_order: number
}

interface TrainingVideo {
  id: string
  module_id: string
  volume: number
  module_num: number
  video_num: string
  title_en: string | null
  title_es: string | null
  youtube_id_en: string | null
  youtube_id_es: string | null
  r2_key_en: string | null
  r2_key_es: string | null
  duration_en_sec: number | null
  duration_es_sec: number | null
  sort_order: number
  body_markdown?: string | null
  certification_id?: string | null
}

interface VideoProgress {
  video_id: string
  watched_seconds: number
  completed: boolean
}

interface TrainingProgress {
  volume: string
  completed_modules: number[] | null
  test_scores: Record<string, number> | null
  volume_completed: boolean
}

interface QuizResult {
  volume: number
  module_num: number
  score: number
  passed: boolean
  attempt_num: number
}

function formatDuration(sec: number | null): string {
  if (!sec) return '—'
  const m = Math.floor(sec / 60)
  const s = Math.round(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

export default function TrainingPage() {
  const { user, loading, signOut, trainingGate, role } = useAuth()
  const router = useRouter()

  const [lang, setLang] = useState<Lang>('en')
  const [modules, setModules] = useState<TrainingModule[]>([])
  const [videos, setVideos] = useState<TrainingVideo[]>([])
  const [progress, setProgress] = useState<Record<string, VideoProgress>>({})
  const [dataLoading, setDataLoading] = useState(true)
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({})
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null)
  const [selectedVolume, setSelectedVolume] = useState<1 | 2 | 3>(1)
  const [r2SignedUrl, setR2SignedUrl] = useState<string | null>(null)

  // Quiz & progression state
  const [trainingProgress, setTrainingProgress] = useState<TrainingProgress[]>([])
  const [quizResults, setQuizResults] = useState<QuizResult[]>([])
  const [activeQuiz, setActiveQuiz] = useState<{ quiz: Quiz; volume: number; moduleNum: number } | null>(null)

  // Celebration video state
  const [showCelebration, setShowCelebration] = useState(false)
  const [celebrationDismissed, setCelebrationDismissed] = useState(false)
  const celebrationVideoRef = useRef<HTMLVideoElement>(null)

  const loadProgressData = useCallback(async () => {
    try {
      const resp = await fetch('/api/training/progress')
      if (!resp.ok) return
      const data = await resp.json()
      if (data.trainingProgress) setTrainingProgress(data.trainingProgress)
      if (data.quizResults) setQuizResults(data.quizResults)
    } catch (err) {
      console.error('Failed to load progress:', err)
    }
  }, [])

  useEffect(() => {
    if (user) {
      loadTrainingData()
      loadProgressData()
    }
  }, [user])

  const loadTrainingData = async () => {
    try {
      setDataLoading(true)

      const resp = await fetch('/api/training/catalog')
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
      const { modules: mods, videos: vids, progress: prog } = await resp.json()

      if (mods) setModules(mods as TrainingModule[])
      if (vids) {
        setVideos(vids as TrainingVideo[])
        // Auto-expand first module & select first playable video
        const firstMod = (mods || [])[0]
        if (firstMod) {
          setExpandedModules({ [firstMod.id]: true })
        }
        const firstPlayable = (vids as TrainingVideo[]).find(
          v => hasMedia(v) || isReadingLesson(v)
        )
        if (firstPlayable) setSelectedVideoId(firstPlayable.id)
      }

      if (prog) {
        const map: Record<string, VideoProgress> = {}
        for (const p of prog as VideoProgress[]) {
          map[p.video_id] = p
        }
        setProgress(map)
      }
    } catch (err) {
      console.error('Failed to load training data:', err)
    } finally {
      setDataLoading(false)
    }
  }

  const markVideoStarted = async (videoId: string) => {
    if (!user) return
    try {
      await supabase.from('training_video_progress').upsert(
        {
          user_id: user.id,
          video_id: videoId,
          watched_seconds: 0,
          completed: false,
          last_watched_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,video_id' }
      )
    } catch (err) {
      console.error('Failed to mark video started:', err)
    }
  }

  const markVideoCompleted = async (videoId: string) => {
    if (!user) return
    try {
      await supabase.from('training_video_progress').upsert(
        {
          user_id: user.id,
          video_id: videoId,
          watched_seconds: 0,
          completed: true,
          last_watched_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,video_id' }
      )
      setProgress(prev => ({
        ...prev,
        [videoId]: { video_id: videoId, watched_seconds: 0, completed: true },
      }))
    } catch (err) {
      console.error('Failed to mark video completed:', err)
    }
  }

  // D6 reading lessons: completion is the learner's own training_video_progress
  // row, the same record video lessons use. Only a confirmed write marks it
  // done on screen, so the quiz never unlocks on a save that failed.
  const [savingLessonId, setSavingLessonId] = useState<string | null>(null)
  const [lessonError, setLessonError] = useState<string | null>(null)
  const markLessonRead = async (videoId: string) => {
    if (!user) return
    setSavingLessonId(videoId)
    setLessonError(null)
    try {
      const { error } = await supabase.from('training_video_progress').upsert(
        {
          user_id: user.id,
          video_id: videoId,
          watched_seconds: 0,
          completed: true,
          last_watched_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,video_id' }
      )
      if (error) throw error
      setProgress(prev => ({
        ...prev,
        [videoId]: { video_id: videoId, watched_seconds: 0, completed: true },
      }))
    } catch (err) {
      console.error('Failed to record lesson completion:', err)
      setLessonError('Your progress could not be saved. Please try again.')
    } finally {
      setSavingLessonId(null)
    }
  }

  const handleSignOut = async () => {
    await signOut()
    router.push('/login')
  }

  // ── Quiz & Progression helpers ──

  // Get completed modules for a given volume number
  const getCompletedModules = useCallback(
    (vol: number): number[] =>
      // HR-PROGRESS-INTEGRITY — a module WITH a quiz is complete only on a
      // PASSED graded quiz row; the learner-written completed_modules list is
      // kept only for modules that have no quiz (nothing to grade).
      completedModulesFromEvidence(
        vol,
        (quizResults || []) as unknown as QuizEvidenceRow[],
        trainingProgress.find(p => p.volume === `volume-${vol}`)?.completed_modules,
        (m) => getQuizForModule(vol, m) !== null,
      ),
    [trainingProgress, quizResults]
  )

  // Check if a module is unlocked. Module rule: first module of each volume
  // is always unlocked; subsequent modules require the previous module's quiz
  // to be passed (i.e. the previous module_num is in completed_modules).
  // Modules that are always unlocked (accessible without progression)
  const ALWAYS_UNLOCKED: Record<number, number[]> = {
    1: [10], // Module 10 (New Agent Playbook) — always open
  }

  const isModuleUnlocked = useCallback(
    (vol: number, moduleNum: number, allModuleNums: number[]): boolean => {
      // Check if this module is always unlocked
      if (ALWAYS_UNLOCKED[vol]?.includes(moduleNum)) return true
      const sorted = [...allModuleNums].sort((a, b) => a - b)
      if (sorted.length === 0) return false
      // First module is always unlocked
      if (moduleNum === sorted[0]) return true
      const idx = sorted.indexOf(moduleNum)
      if (idx <= 0) return true
      const prevModule = sorted[idx - 1]
      return getCompletedModules(vol).includes(prevModule)
    },
    [getCompletedModules]
  )

  const isModuleCompleted = useCallback(
    (vol: number, moduleNum: number): boolean => {
      return getCompletedModules(vol).includes(moduleNum)
    },
    [getCompletedModules]
  )

  const openQuiz = (vol: number, moduleNum: number) => {
    const quiz = getQuizForModule(vol, moduleNum)
    if (quiz) {
      setActiveQuiz({ quiz, volume: vol, moduleNum })
    }
  }

  const handleQuizComplete = (result: { score: number; passed: boolean }) => {
    setActiveQuiz(null)
    // Refresh progress to pick up the new completed module
    loadProgressData()
  }

  // EASE Training module IDs are role-specific — filter by user role
  const EASE_ROLE_MODULES: Record<string, string> = {
    'm_v4_broker': 'broker',
    'm_v4_admin': 'admin',
    'm_v4_agent': 'agent',
  }

  // Filtered modules/videos by selected volume + role
  const volumeModules = useMemo(
    () => modules.filter(m => {
      if (m.volume !== selectedVolume) return false
      const requiredRole = EASE_ROLE_MODULES[m.id]
      if (requiredRole && requiredRole !== role) return false
      return true
    }),
    [modules, selectedVolume, role]
  )
  const videosByModule = useMemo(() => {
    const map: Record<string, TrainingVideo[]> = {}
    for (const v of videos) {
      if (!map[v.module_id]) map[v.module_id] = []
      map[v.module_id].push(v)
    }
    return map
  }, [videos])

  const lessonStatusFor = useCallback(
    (moduleId: string) => readingLessonStatus(videosByModule[moduleId] || [], progress),
    [videosByModule, progress]
  )

  // All module numbers for the current volume (used for lock logic)
  const volumeModuleNums = useMemo(
    () => volumeModules.map(m => m.module_num).sort((a, b) => a - b),
    [volumeModules]
  )

  const selectedVideo = useMemo(
    () => videos.find(v => v.id === selectedVideoId) || null,
    [videos, selectedVideoId]
  )

  const currentYouTubeId = useMemo(() => {
    if (!selectedVideo) return null
    return lang === 'en'
      ? selectedVideo.youtube_id_en || selectedVideo.youtube_id_es
      : selectedVideo.youtube_id_es || selectedVideo.youtube_id_en
  }, [selectedVideo, lang])

  // R2 key for current video (used when no YouTube ID but R2 key exists)
  const currentR2Key = useMemo(() => {
    if (!selectedVideo) return null
    if (currentYouTubeId) return null // YouTube takes priority
    return lang === 'en'
      ? selectedVideo.r2_key_en || selectedVideo.r2_key_es
      : selectedVideo.r2_key_es || selectedVideo.r2_key_en
  }, [selectedVideo, lang, currentYouTubeId])

  // Fetch signed R2 URL when R2 key changes
  useEffect(() => {
    if (!currentR2Key) {
      setR2SignedUrl(null)
      return
    }
    let cancelled = false
    ;(async () => {
      try {
        const resp = await fetch(`/api/training/sign-video?key=${encodeURIComponent(currentR2Key)}`)
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
        const data = await resp.json()
        if (!cancelled) setR2SignedUrl(data.url)
      } catch (err) {
        console.error('Failed to get signed R2 URL:', err)
        if (!cancelled) setR2SignedUrl(null)
      }
    })()
    return () => { cancelled = true }
  }, [currentR2Key])

  const hasPlayableVideo = !!(currentYouTubeId || currentR2Key)

  const totalVideos = videos.length
  const completedCount = Object.values(progress).filter(p => p.completed).length

  // Vol 1 completion check
  const vol1ModuleIds = useMemo(() => new Set(modules.filter(m => m.volume === 1).map(m => m.id)), [modules])
  const vol1Videos = useMemo(() => videos.filter(v => vol1ModuleIds.has(v.module_id)), [videos, vol1ModuleIds])
  const vol1CompletedCount = vol1Videos.filter(v => progress[v.id]?.completed).length
  const vol1Complete = vol1Videos.length > 0 && vol1CompletedCount === vol1Videos.length

  if (loading) {
    return <div className="flex items-center justify-center min-h-screen">Loading...</div>
  }

  if (!user) {
    router.push('/login')
    return null
  }

  const isGated = role === 'agent' && !trainingGate.gateOpen

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100">
      {/* Training Gate Banner — shown when app is locked */}
      {isGated && (
        <div className="bg-amber-500/10 border-b-2 border-amber-400">
          <div className="max-w-7xl mx-auto px-6 py-4">
            <div className="flex items-start gap-3">
              <Lock className="w-6 h-6 text-amber-600 mt-0.5 flex-shrink-0" />
              <div className="flex-1">
                <h3 className="text-lg font-bold text-amber-900">Complete Volume 1 Training to Unlock Your Portal</h3>
                <p className="text-amber-400 text-sm mt-1">
                  Finish all 9 modules below to unlock Deals, Leads, Chat, Calendar, and all other portal features.
                  You have completed {trainingGate.vol1.completed.length} of {trainingGate.vol1.total} modules.
                </p>
                <div className="mt-3 w-full bg-amber-200 rounded-full h-3 overflow-hidden">
                  <div
                    className="h-full bg-amber-500/100 rounded-full transition-all duration-500"
                    style={{ width: `${trainingGate.vol1.total > 0 ? Math.round((trainingGate.vol1.completed.length / trainingGate.vol1.total) * 100) : 0}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="bg-[#0a0a0f] border-b border-[#1a1a2e]">
        {/* Wraps on a phone: unwrapped, the ES toggle and Sign Out were cut off
            at 390px and the whole page scrolled sideways. */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap justify-between items-center gap-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {isGated ? (
              <span className="text-gray-400 font-medium">Portal locked until training complete</span>
            ) : (
              <Link href="/dashboard" className="text-blue-600 hover:text-blue-400 font-medium">
                ← Dashboard
              </Link>
            )}
            <h1 className="text-xl sm:text-2xl font-bold text-white">HartFelt Ready Training</h1>
          </div>
          <div className="flex items-center gap-3">
            {/* Language toggle */}
            <div className="inline-flex rounded-lg border border-[#1a1a2e] bg-[#0a0a0f] overflow-hidden">
              <button
                onClick={() => setLang('en')}
                className={`px-3 py-1.5 text-sm font-medium flex items-center gap-1 ${
                  lang === 'en' ? 'bg-blue-600 text-white' : 'text-gray-200 hover:bg-[#0a0a0f]'
                }`}
              >
                <Globe className="w-4 h-4" /> EN
              </button>
              <button
                onClick={() => setLang('es')}
                className={`px-3 py-1.5 text-sm font-medium ${
                  lang === 'es' ? 'bg-blue-600 text-white' : 'text-gray-200 hover:bg-[#0a0a0f]'
                }`}
              >
                ES
              </button>
            </div>
            <button
              onClick={handleSignOut}
              className="bg-red-600 text-white px-4 py-2 rounded-lg hover:bg-red-700 transition"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-6 py-8">
        {/* Brokerage Policy Manual */}
        <section className="mb-8">
          <div className="bg-[#0a0a0f] rounded-lg shadow p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="flex-1">
                <div className="flex items-center gap-2 mb-2">
                  <FileText className="w-6 h-6 text-blue-600" />
                  <h3 className="text-xl font-bold text-white">Brokerage Policy Manual</h3>
                </div>
                <p className="text-gray-400 mb-4">
                  Essential reference guide with HartFelt policies, procedures, commission structures, and compliance requirements.
                </p>
                <div className="flex items-center gap-3 flex-wrap">
                  <a
                    href="/training/brokerage-policy-manual.pdf"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 bg-blue-600 text-white px-5 py-2.5 rounded-lg hover:bg-blue-700 transition font-medium"
                  >
                    <FileText className="w-5 h-5" />
                    Policy Manual (PDF)
                  </a>
                  <a
                    href="/training/HartFelt_Agent_Training_Manual.pdf"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 bg-amber-600 text-white px-5 py-2.5 rounded-lg hover:bg-amber-700 transition font-medium"
                  >
                    <FileText className="w-5 h-5" />
                    EASE & Portal Manual (PDF)
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Volume tabs + progress summary */}
        <section className="mb-6">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="inline-flex rounded-lg border border-[#1a1a2e] bg-[#0a0a0f] overflow-hidden">
              <button
                onClick={() => setSelectedVolume(1)}
                className={`px-5 py-2 font-medium ${
                  selectedVolume === 1
                    ? 'bg-blue-600 text-white'
                    : 'text-gray-200 hover:bg-[#0a0a0f]'
                }`}
              >
                Vol 1 — Foundations
              </button>
              <button
                onClick={() => setSelectedVolume(2)}
                className={`px-5 py-2 font-medium ${
                  selectedVolume === 2
                    ? 'bg-blue-600 text-white'
                    : 'text-gray-200 hover:bg-[#0a0a0f]'
                }`}
              >
                Vol 2 — Elite
              </button>
              <button
                onClick={() => setSelectedVolume(3)}
                className={`px-5 py-2 font-medium ${
                  selectedVolume === 3
                    ? 'bg-purple-600 text-white'
                    : 'text-gray-200 hover:bg-[#0a0a0f]'
                }`}
              >
                AI Training
              </button>
            </div>
            <div className="text-sm text-gray-400">
              <span className="font-semibold text-white">{completedCount}</span>
              {' '}of {totalVideos} videos completed
            </div>
          </div>
        </section>

        {/* Vol 1 Completion Celebration Card */}
        {vol1Complete && (
          <section className="mb-6">
            <div className="bg-gradient-to-r from-[#0a0a0f] to-[#111118] rounded-lg border border-[#C9A84C]/30 p-5 flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-[#C9A84C]/20 flex items-center justify-center">
                  <Award className="text-[#C9A84C]" size={24} />
                </div>
                <div>
                  <p className="text-white font-semibold text-lg">Vol 1 — Foundations Complete</p>
                  <p className="text-gray-400 text-sm">You&apos;ve completed all {vol1Videos.length} videos</p>
                </div>
              </div>
              <button
                onClick={() => { setCelebrationDismissed(false); setShowCelebration(true) }}
                className="inline-flex items-center gap-2 bg-[#C9A84C]/20 text-[#C9A84C] hover:bg-[#C9A84C]/30 border border-[#C9A84C]/30 px-4 py-2 rounded-lg font-medium text-sm transition"
              >
                <Play size={14} /> Watch Celebration
              </button>
            </div>
          </section>
        )}

        {/* Vol 1 Celebration Video Modal */}
        {showCelebration && (
          <div className="fixed inset-0 bg-black/90 z-[60] flex items-center justify-center p-4">
            <div className="relative max-w-3xl w-full">
              <button
                onClick={() => { setShowCelebration(false); setCelebrationDismissed(true) }}
                className="absolute -top-12 right-0 text-white/70 hover:text-white p-2 z-10"
              >
                <X size={24} />
              </button>
              <div className="text-center mb-6">
                <div className="inline-flex items-center gap-2 bg-[#C9A84C]/20 text-[#C9A84C] px-4 py-1.5 rounded-full text-sm font-semibold mb-3">
                  <Award size={16} />
                  Volume 1 Complete
                </div>
                <h2 className="text-3xl font-bold text-white">
                  Congratulations!
                </h2>
                <p className="text-gray-400 mt-2">
                  You&apos;ve completed HartFelt Ready™ — Foundations. Welcome to the team.
                </p>
              </div>
              <div className="rounded-2xl overflow-hidden border border-gray-700 bg-black">
                <video
                  ref={celebrationVideoRef}
                  src={`${VAULT_BASE_URL}/videos/vol1-complete-web.mp4`}
                  controls
                  autoPlay
                  playsInline
                  className="w-full"
                  onEnded={() => { setShowCelebration(false); setCelebrationDismissed(true) }}
                />
              </div>
              <div className="text-center mt-6">
                <button
                  onClick={() => { setShowCelebration(false); setCelebrationDismissed(true) }}
                  className="bg-[#C9A84C] hover:bg-[#b8963f] text-black font-semibold px-8 py-3 rounded-xl transition-colors"
                >
                  Continue
                </button>
              </div>
            </div>
          </div>
        )}

        {dataLoading ? (
          <div className="flex items-center justify-center py-16">
            <p className="text-gray-400">Loading training library...</p>
          </div>
        ) : modules.length === 0 ? (
          <div className="bg-yellow-500/10 border border-yellow-500/20 rounded-lg p-6">
            <p className="text-yellow-900 font-medium mb-1">Training library not yet seeded.</p>
            <p className="text-yellow-400 text-sm">
              Run the <code className="bg-yellow-500/15 px-1 rounded">018_training_videos.sql</code>{' '}
              migration in Supabase, then refresh this page.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Player column */}
            <div className="lg:col-span-2">
              {selectedVideo && isReadingLesson(selectedVideo) && !hasMedia(selectedVideo) ? null : (
              <div className="bg-black rounded-lg overflow-hidden shadow-lg shadow-black/20 aspect-video">
                {currentYouTubeId ? (
                  <iframe
                    key={currentYouTubeId}
                    src={`https://www.youtube.com/embed/${currentYouTubeId}?modestbranding=1&rel=0`}
                    title={selectedVideo?.title_en || 'Training video'}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    className="w-full h-full"
                    onLoad={() => selectedVideo && markVideoStarted(selectedVideo.id)}
                  />
                ) : r2SignedUrl ? (
                  <video
                    key={currentR2Key}
                    src={r2SignedUrl}
                    controls
                    autoPlay={false}
                    className="w-full h-full"
                    onPlay={() => selectedVideo && markVideoStarted(selectedVideo.id)}
                  />
                ) : currentR2Key ? (
                  <div className="w-full h-full flex items-center justify-center text-white text-center p-8">
                    <div>
                      <Play className="w-12 h-12 mx-auto mb-3 opacity-60 animate-pulse" />
                      <p className="font-semibold mb-1">Loading video...</p>
                    </div>
                  </div>
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-white text-center p-8">
                    <div>
                      <Lock className="w-12 h-12 mx-auto mb-3 opacity-60" />
                      <p className="font-semibold mb-1">Video coming soon</p>
                      <p className="text-sm opacity-70">
                        This lesson hasn&apos;t been uploaded yet.
                      </p>
                    </div>
                  </div>
                )}
              </div>
              )}

              {selectedVideo && isReadingLesson(selectedVideo) && (
                <div className={hasMedia(selectedVideo) ? 'mt-4' : ''}>
                  <ReadingLesson
                    title={(lang === 'en' ? selectedVideo.title_en || selectedVideo.title_es : selectedVideo.title_es || selectedVideo.title_en) || `Lesson ${selectedVideo.video_num}`}
                    lessonNumber={selectedVideo.video_num}
                    body={selectedVideo.body_markdown as string}
                    completed={!!progress[selectedVideo.id]?.completed}
                    saving={savingLessonId === selectedVideo.id}
                    onComplete={() => markLessonRead(selectedVideo.id)}
                  />
                  {lessonError && (
                    <p role="alert" className="mt-2 text-sm text-red-400">{lessonError}</p>
                  )}
                </div>
              )}

              {/* Selected video details */}
              {selectedVideo && (
                <div className="bg-[#0a0a0f] rounded-lg shadow mt-4 p-6">
                  {!(isReadingLesson(selectedVideo) && !hasMedia(selectedVideo)) && (
                  <div className="flex items-start justify-between gap-4 mb-3">
                    <div className="flex-1">
                      <div className="text-xs font-semibold text-blue-600 mb-1">
                        Video {selectedVideo.video_num}
                      </div>
                      <h2 className="text-xl font-bold text-white">
                        {lang === 'en'
                          ? selectedVideo.title_en || selectedVideo.title_es
                          : selectedVideo.title_es || selectedVideo.title_en}
                      </h2>
                    </div>
                    <div className="flex items-center gap-2 text-sm text-gray-400 whitespace-nowrap">
                      <Clock className="w-4 h-4" />
                      {formatDuration(
                        lang === 'en'
                          ? selectedVideo.duration_en_sec
                          : selectedVideo.duration_es_sec
                      )}
                    </div>
                  </div>
                  )}

                  <div className="flex items-center gap-3 flex-wrap">
                    {hasPlayableVideo && (
                      <button
                        onClick={() => markVideoCompleted(selectedVideo.id)}
                        disabled={progress[selectedVideo.id]?.completed}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm transition ${
                          progress[selectedVideo.id]?.completed
                            ? 'bg-green-500/15 text-green-400 cursor-default'
                            : 'bg-blue-600 text-white hover:bg-blue-700'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {progress[selectedVideo.id]?.completed
                          ? 'Completed'
                          : 'Mark as complete'}
                      </button>
                    )}
                    {/* Show Take Quiz button if a quiz exists for this module */}
                    {getQuizForModule(selectedVolume, selectedVideo.module_num) && !lessonStatusFor(selectedVideo.module_id).complete && (
                      <QuizLocked status={lessonStatusFor(selectedVideo.module_id)} />
                    )}
                    {getQuizForModule(selectedVolume, selectedVideo.module_num) && lessonStatusFor(selectedVideo.module_id).complete && (
                      <button
                        onClick={() => openQuiz(selectedVolume, selectedVideo.module_num)}
                        className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm transition ${
                          isModuleCompleted(selectedVolume, selectedVideo.module_num)
                            ? 'bg-green-500/10 text-green-400 border border-green-500/20 hover:bg-green-500/15'
                            : 'bg-indigo-600 text-white hover:bg-indigo-700'
                        }`}
                      >
                        <ClipboardCheck className="w-4 h-4" />
                        {isModuleCompleted(selectedVolume, selectedVideo.module_num)
                          ? 'Quiz Passed — Retake'
                          : 'Take Module Quiz'}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Module tree column */}
            <aside className="bg-[#0a0a0f] rounded-lg shadow overflow-hidden">
              <div className="px-4 py-3 border-b bg-[#050507]">
                <h3 className="font-semibold text-white flex items-center gap-2">
                  <BookOpen className="w-4 h-4" />
                  {selectedVolume === 3 ? 'AI Training' : `Volume ${selectedVolume}`} modules
                </h3>
              </div>
              <div className="divide-y max-h-[70vh] overflow-y-auto">
                {volumeModules.map(mod => {
                  const modVideos = videosByModule[mod.id] || []
                  const expanded = expandedModules[mod.id]
                  const moduleTitle = lang === 'en' ? mod.title_en : mod.title_es
                  const modVideosDone = modVideos.filter(v => progress[v.id]?.completed).length

                  const unlocked = isModuleUnlocked(selectedVolume, mod.module_num, volumeModuleNums)
                  const completed = isModuleCompleted(selectedVolume, mod.module_num)
                  const hasQuiz = !!getQuizForModule(selectedVolume, mod.module_num)

                  return (
                    <div key={mod.id}>
                      <button
                        onClick={() => {
                          if (!unlocked) return
                          setExpandedModules(prev => ({ ...prev, [mod.id]: !prev[mod.id] }))
                        }}
                        className={`w-full flex items-center justify-between px-4 py-3 text-left transition ${
                          unlocked ? 'hover:bg-[#0a0a0f]' : 'opacity-60 cursor-not-allowed'
                        }`}
                      >
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          {!unlocked ? (
                            <Lock className="w-4 h-4 text-gray-400 flex-shrink-0" />
                          ) : completed ? (
                            <CheckCircle2 className="w-4 h-4 text-green-600 flex-shrink-0" />
                          ) : expanded ? (
                            <ChevronDown className="w-4 h-4 text-gray-400 flex-shrink-0" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs text-gray-400">
                              Module {mod.module_num}
                              {completed && (
                                <span className="ml-1.5 text-green-600 font-medium">Passed</span>
                              )}
                            </div>
                            <div className={`font-semibold text-sm truncate ${unlocked ? 'text-white' : 'text-gray-400'}`}>
                              {moduleTitle}
                            </div>
                            {!unlocked && (
                              <div className="text-xs text-gray-400 mt-0.5">
                                Complete previous module quiz to unlock
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="text-xs text-gray-400 ml-2 whitespace-nowrap">
                          {modVideosDone}/{modVideos.length}
                        </div>
                      </button>
                      {expanded && unlocked && (
                        <>
                          <ul className="bg-[#050507]/50 border-t">
                            {modVideos.map(v => {
                              const isSelected = v.id === selectedVideoId
                              const isVidCompleted = progress[v.id]?.completed
                              const hasVideo = hasMedia(v)
                              const isReading = isReadingLesson(v)
                              const videoTitle =
                                (lang === 'en' ? v.title_en : v.title_es) ||
                                v.title_en ||
                                v.title_es ||
                                `Video ${v.video_num}`
                              return (
                                <li key={v.id}>
                                  <button
                                    onClick={() => setSelectedVideoId(v.id)}
                                    className={`w-full flex items-center gap-3 px-6 py-2.5 text-left text-sm hover:bg-[#111] transition ${
                                      isSelected ? 'bg-blue-500/10 border-l-4 border-blue-600' : ''
                                    }`}
                                  >
                                    {isVidCompleted ? (
                                      <CheckCircle2 className="w-4 h-4 text-green-600 flex-shrink-0" />
                                    ) : hasVideo ? (
                                      <Play className="w-4 h-4 text-gray-400 flex-shrink-0" />
                                    ) : isReading ? (
                                      <FileText className="w-4 h-4 text-gray-400 flex-shrink-0" aria-hidden="true" />
                                    ) : (
                                      <Lock className="w-4 h-4 text-gray-400 flex-shrink-0" />
                                    )}
                                    <div className="flex-1 min-w-0">
                                      <div className="text-xs text-gray-400">
                                        {v.video_num}
                                      </div>
                                      <div
                                        className={`truncate ${
                                          isSelected
                                            ? 'font-semibold text-white'
                                            : 'text-gray-200'
                                        }`}
                                      >
                                        {videoTitle}
                                      </div>
                                    </div>
                                    <span className="text-xs text-gray-400 whitespace-nowrap">
                                      {isReading && !hasVideo
                                        ? 'Reading'
                                        : formatDuration(lang === 'en' ? v.duration_en_sec : v.duration_es_sec)}
                                    </span>
                                  </button>
                                </li>
                              )
                            })}
                          </ul>
                          {/* Quiz button for this module */}
                          {hasQuiz && !lessonStatusFor(mod.id).complete && (
                            <div className="border-t bg-[#050507] px-4 py-2.5">
                              <QuizLocked status={lessonStatusFor(mod.id)} />
                            </div>
                          )}
                          {hasQuiz && lessonStatusFor(mod.id).complete && (
                            <div className="border-t bg-[#050507] px-4 py-2.5">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation()
                                  openQuiz(selectedVolume, mod.module_num)
                                }}
                                className={`w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition ${
                                  completed
                                    ? 'bg-green-500/15 text-green-400 hover:bg-green-200'
                                    : 'bg-blue-600 text-white hover:bg-blue-700'
                                }`}
                              >
                                <ClipboardCheck className="w-4 h-4" />
                                {completed ? 'Retake Quiz' : 'Take Quiz'}
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            </aside>
          </div>
        )}
      </main>

      {/* Quiz Modal */}
      {activeQuiz && (
        <QuizModal
          quiz={activeQuiz.quiz}
          volume={activeQuiz.volume}
          moduleNum={activeQuiz.moduleNum}
          onComplete={handleQuizComplete}
          onClose={() => setActiveQuiz(null)}
        />
      )}
    </div>
  )
}


// D6: shown instead of the quiz button while a module's reading lessons are
// incomplete. The server and the database refuse the quiz in that state too.
function QuizLocked({ status }: { status: { required: number; done: number } }) {
  return (
    <div
      role="status"
      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-gray-800 text-gray-300"
    >
      <Lock className="w-4 h-4" aria-hidden="true" />
      Quiz locked — {status.done} of {status.required} lessons read
    </div>
  )
}
