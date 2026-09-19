'use client'

import React, { useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import type { CardPhase } from '@/types'
import {
  Search,
  Puzzle,
  LayoutList,
  Repeat2,
  MessageSquare,
  Wrench,
  Brain,
  ArrowRight,
  X,
} from 'lucide-react'

// ── Content data (from draft.md v1.1) ──────────────────────────────────────────

export interface GuideSlide {
  id: 'welcome' | CardPhase
  icon: React.ReactNode
  iconBg: string
  accentColor: string
  title: string
  objective: string
  howTo: string
  whyRate: string
  buttonLabel: string
}

const SLIDES: GuideSlide[] = [
  {
    id: 'welcome',
    icon: '✨',
    iconBg: '#6366f1',
    accentColor: '#6366f1',
    title: 'Welcome to C2PCT Card Deck',
    objective:
      'The C2PCT Card Deck is a structured thinking tool designed to help you solve complex problems step by step. You will move through **7 cognitive phases**, each with its own set of strategy cards.',
    howTo:
      'Each card contains a question that prompts you to reflect, analyze, or reframe the problem you\'re working on. Your job is to **read the card, answer the question to the best of your knowledge**, and evaluate whether it was helpful to you.',
    whyRate:
      '**Why rate the cards?** Your Like / Dislike ratings are valuable data. They help researchers understand which cognitive strategies are most effective for your discipline, experience level, and context. There are no wrong answers — only improvement.',
    buttonLabel: "Let's Start →",
  },
  {
    id: 'understand',
    icon: <Search size={22} />,
    iconBg: '#5B7C99',
    accentColor: '#5B7C99',
    title: 'Phase A — Understand the Problem',
    objective:
      'Before jumping to solutions, you need to deeply understand the problem presented. This phase is about stepping back, reading carefully, and identifying what is truly being asked and what data is involved.',
    howTo:
      'Each card presents a question that guides you in applying different strategies to define the problem you are working on more precisely. Read each question, reflect on it in relation to your specific challenge, and write your answer in the text field below the card.',
    whyRate:
      'Your rating tells us how useful the card was for you in this particular case. This data helps us personalize the deck for students, researchers and entrepreneurs like you.',
    buttonLabel: 'Got it, show me the cards →',
  },
  {
    id: 'decompose',
    icon: <Puzzle size={22} />,
    iconBg: '#C98A3D',
    accentColor: '#C98A3D',
    title: 'Phase B — Break It Down',
    objective:
      'Complex problems feel impossible because we see them as one huge mountain. This phase trains you to split the problem into smaller, manageable sub-problems you can tackle one by one.',
    howTo:
      'Each card suggests a decomposition strategy. Apply the strategy to your problem and write down the sub-problems or components you identify. Don\'t worry about solving them yet — just identify them.',
    whyRate:
      'Not every decomposition technique works for every type of problem. Your rating helps map which strategies work best for your domain.',
    buttonLabel: 'Start decomposing →',
  },
  {
    id: 'structure',
    icon: <LayoutList size={22} />,
    iconBg: '#5C8A62',
    accentColor: '#5C8A62',
    title: 'Phase C — Organize Your Ideas',
    objective:
      'You now have a collection of ideas, sub-problems, and observations. This phase helps you bring order and structure — organizing your thoughts into clear, logical steps before moving toward solutions.',
    howTo:
      'Each card proposes a structuring method (lists, hierarchies, diagrams, etc.). Use the suggested structure to organize the steps and ideas you gathered during the previous phases, expand on them, and write your structured notes below.',
    whyRate:
      'Structuring strategies are highly personal. Your feedback helps us understand which organizational methods are most effective for your thinking style.',
    buttonLabel: "Let's organize →",
  },
  {
    id: 'transfer_generalize',
    icon: <Repeat2 size={22} />,
    iconBg: '#8B5D8F',
    accentColor: '#8B5D8F',
    title: 'Phase D — Think Beyond This Problem',
    objective:
      'Every problem you solve teaches you something generalizable. This phase challenges you to connect what you\'ve learned here to other domains, past experiences, or broader principles — making your knowledge more durable.',
    howTo:
      'Each card prompts you to draw an analogy or find a parallel between this problem and something you already know. Answer to the best of your knowledge. Even loose connections are valuable insights.',
    whyRate:
      'Transfer is one of the most powerful — and most challenging — cognitive skills. Your ratings help us identify which prompts are most effective at triggering it.',
    buttonLabel: 'Start connecting →',
  },
  {
    id: 'communicate',
    icon: <MessageSquare size={22} />,
    iconBg: '#4C9A94',
    accentColor: '#4C9A94',
    title: 'Phase E — Present Your Perspective',
    objective:
      'A solution that cannot be explained is not yet fully understood. This phase challenges you to articulate your reasoning clearly — to an audience that may be unfamiliar with the problem\'s details.',
    howTo:
      'Each card gives you a communication challenge or constraint. Present your solution (or your current understanding) within that constraint, adapting your explanation to your target audience, and prepare to present it.',
    whyRate:
      'Communication strategies vary greatly in effectiveness depending on the audience and context. Your ratings help refine which prompts foster clearer thinking.',
    buttonLabel: 'Start presenting →',
  },
  {
    id: 'evaluate_improve',
    icon: <Wrench size={22} />,
    iconBg: '#B85C4A',
    accentColor: '#B85C4A',
    title: 'Phase F — Test and Refine',
    objective:
      'No solution is perfect. This phase trains you to critically examine your own work, identify its weaknesses, and systematically improve it — before presenting it as final.',
    howTo:
      'Each card suggests an evaluation lens or improvement technique. Apply it to your current solution and write what you would change, improve, or validate based on that perspective.',
    whyRate:
      'Critical self-evaluation is a skill that requires targeted practice. Your feedback shows which evaluation strategies prompt the most actionable improvements.',
    buttonLabel: "Let's improve →",
  },
  {
    id: 'metacognition',
    icon: <Brain size={22} />,
    iconBg: '#5F5A8C',
    accentColor: '#5F5A8C',
    title: 'Phase G — Reflect on Your Thinking',
    objective:
      'Metacognition is the ability to think about your own thinking. This final phase closes the loop — inviting you to step back and observe *how* you solved the problem, not just *what* you solved.',
    howTo:
      'Each card asks a reflective question about your reasoning processes throughout this session. There are no right or wrong answers — only honest reflection. Take your time with each one.',
    whyRate:
      'Metacognitive prompts vary in their ability to trigger genuine self-reflection. Your ratings help us identify which questions are most powerful for different types of thinkers.',
    buttonLabel: 'Begin reflection →',
  },
]

export const PHASE_SLIDE_MAP: Record<CardPhase, GuideSlide> = {
  understand: SLIDES[1],
  decompose: SLIDES[2],
  structure: SLIDES[3],
  transfer_generalize: SLIDES[4],
  communicate: SLIDES[5],
  evaluate_improve: SLIDES[6],
  metacognition: SLIDES[7],
}

// ── Markdown-lite renderer (bold only) ─────────────────────────────────────────

function RichText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g)
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith('**') && part.endsWith('**') ? (
          <strong key={i}>{part.slice(2, -2)}</strong>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        )
      )}
    </>
  )
}

// ── Props ──────────────────────────────────────────────────────────────────────

interface Props {
  /** Which mode to operate in */
  mode: 'full-intro' | 'phase-intro'
  /** For phase-intro mode: the current phase to show */
  phase?: CardPhase
  isOpen: boolean
  onClose: () => void
}

// ── Component ──────────────────────────────────────────────────────────────────

export default function IntroGuideModal({ mode, phase, isOpen, onClose }: Props) {
  const slides = mode === 'full-intro' ? SLIDES : phase ? [PHASE_SLIDE_MAP[phase]] : []
  const [step, setStep] = React.useState(0)
  const contentRef = useRef<HTMLDivElement>(null)

  // Reset step when modal opens
  useEffect(() => {
    if (isOpen) setStep(0)
  }, [isOpen])

  // Scroll content to top on step change
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [step])

  if (slides.length === 0) return null

  const current = slides[step]
  const isLast = step === slides.length - 1

  function handleNext() {
    if (isLast) {
      onClose()
    } else {
      setStep((s) => s + 1)
    }
  }

  const accent = current.accentColor

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/40 backdrop-blur-sm"
          />

          {/* Modal panel */}
          <motion.div
            key={step}
            initial={{ scale: 0.93, opacity: 0, y: 24 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.93, opacity: 0, y: 24 }}
            transition={{ type: 'spring', damping: 22, stiffness: 320 }}
            className="relative z-10 w-full max-w-[520px] rounded-3xl overflow-hidden shadow-2xl"
            style={{ background: 'var(--bg-surface, #fff)', border: '1px solid var(--border-subtle, #e5e7eb)' }}
          >
            {/* Coloured accent bar */}
            <div className="h-1.5 w-full" style={{ background: accent }} />

            {/* Header */}
            <div
              className="flex items-center justify-between px-6 py-4 border-b"
              style={{ background: `${accent}10`, borderColor: `${accent}22` }}
            >
              <div className="flex items-center gap-3">
                <div
                  className="w-10 h-10 rounded-2xl flex items-center justify-center text-white text-lg shadow-lg font-bold"
                  style={{ background: accent, boxShadow: `0 4px 16px ${accent}50` }}
                >
                  {typeof current.icon === 'string' ? current.icon : (
                    <span className="text-white">{current.icon}</span>
                  )}
                </div>
                <div>
                  <h2 className="font-bold text-[15px] leading-tight" style={{ color: 'var(--text-primary, #111)' }}>
                    {current.title}
                  </h2>
                  {mode === 'full-intro' && slides.length > 1 && (
                    <p className="text-[11px] font-semibold" style={{ color: accent }}>
                      {step + 1} / {slides.length}
                    </p>
                  )}
                </div>
              </div>
              <button
                onClick={onClose}
                className="w-8 h-8 flex items-center justify-center rounded-full transition-colors hover:bg-black/10"
                aria-label="Close guide"
              >
                <X size={16} style={{ color: 'var(--text-muted, #888)' }} />
              </button>
            </div>

            {/* Step indicator (dots) */}
            {mode === 'full-intro' && slides.length > 1 && (
              <div className="flex justify-center gap-1.5 pt-4 px-6">
                {slides.map((_, i) => (
                  <button
                    key={i}
                    onClick={() => setStep(i)}
                    className="rounded-full transition-all duration-300"
                    style={{
                      width: i === step ? 20 : 8,
                      height: 8,
                      background: i === step ? accent : `${accent}30`,
                    }}
                    aria-label={`Go to slide ${i + 1}`}
                  />
                ))}
              </div>
            )}

            {/* Scrollable content */}
            <div
              ref={contentRef}
              className="px-6 py-5 overflow-y-auto"
              style={{ maxHeight: '55vh' }}
            >
              {/* Objective */}
              <div className="mb-4">
                <span
                  className="inline-block text-[10px] font-bold uppercase tracking-widest mb-2 px-2 py-0.5 rounded-full"
                  style={{ background: `${accent}15`, color: accent }}
                >
                  Objective
                </span>
                <p className="text-sm leading-[1.65]" style={{ color: 'var(--text-primary, #111)' }}>
                  <RichText text={current.objective} />
                </p>
              </div>

              {/* How to use */}
              <div
                className="mb-4 rounded-2xl p-4"
                style={{ background: `${accent}08`, border: `1px solid ${accent}18` }}
              >
                <span
                  className="inline-block text-[10px] font-bold uppercase tracking-widest mb-2 px-2 py-0.5 rounded-full"
                  style={{ background: `${accent}15`, color: accent }}
                >
                  How to use the cards
                </span>
                <p className="text-sm leading-[1.65]" style={{ color: 'var(--text-primary, #111)' }}>
                  <RichText text={current.howTo} />
                </p>
              </div>

              {/* Why rate */}
              <div
                className="rounded-2xl p-4"
                style={{ background: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.15)' }}
              >
                <span className="inline-block text-[10px] font-bold uppercase tracking-widest mb-2 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-600">
                  Why rate?
                </span>
                <p className="text-sm leading-[1.65]" style={{ color: 'var(--text-primary, #111)' }}>
                  <RichText text={current.whyRate} />
                </p>
              </div>
            </div>

            {/* Footer */}
            <div
              className="px-6 py-4 border-t flex items-center justify-between gap-3"
              style={{ background: 'var(--bg-elevated, #f9fafb)', borderColor: 'var(--border-subtle, #e5e7eb)' }}
            >
              {/* Back button */}
              {mode === 'full-intro' && step > 0 ? (
                <button
                  onClick={() => setStep((s) => s - 1)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold transition-colors"
                  style={{ color: 'var(--text-muted, #888)', background: 'var(--bg-surface, #fff)', border: '1px solid var(--border-subtle, #e5e7eb)' }}
                >
                  ← Back
                </button>
              ) : (
                <div />
              )}

              {/* Next / confirm */}
              <motion.button
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                onClick={handleNext}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm text-white shadow-lg transition-all"
                style={{ background: accent, boxShadow: `0 4px 16px ${accent}45` }}
              >
                {current.buttonLabel}
                {!isLast && <ArrowRight size={15} />}
              </motion.button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
