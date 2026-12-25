'use client'

import React, { useEffect, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useTranslations } from 'next-intl'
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

// ── Slides: visuals here, text in messages/*.json under "guide.<id>" ───────────

export interface GuideSlide {
  id: 'welcome' | CardPhase
  icon: React.ReactNode
  iconBg: string
  accentColor: string
}

const SLIDES: GuideSlide[] = [
  {
    id: 'welcome',
    icon: '✨',
    iconBg: '#6366f1',
    accentColor: '#6366f1',
  },
  {
    id: 'understand',
    icon: <Search size={22} />,
    iconBg: '#5B7C99',
    accentColor: '#5B7C99',
  },
  {
    id: 'decompose',
    icon: <Puzzle size={22} />,
    iconBg: '#C98A3D',
    accentColor: '#C98A3D',
  },
  {
    id: 'structure',
    icon: <LayoutList size={22} />,
    iconBg: '#5C8A62',
    accentColor: '#5C8A62',
  },
  {
    id: 'transfer_generalize',
    icon: <Repeat2 size={22} />,
    iconBg: '#8B5D8F',
    accentColor: '#8B5D8F',
  },
  {
    id: 'communicate',
    icon: <MessageSquare size={22} />,
    iconBg: '#4C9A94',
    accentColor: '#4C9A94',
  },
  {
    id: 'evaluate_improve',
    icon: <Wrench size={22} />,
    iconBg: '#B85C4A',
    accentColor: '#B85C4A',
  },
  {
    id: 'metacognition',
    icon: <Brain size={22} />,
    iconBg: '#5F5A8C',
    accentColor: '#5F5A8C',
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
  const t = useTranslations('guide')
  const slides = mode === 'full-intro' ? SLIDES : phase ? [PHASE_SLIDE_MAP[phase]] : []
  const [step, setStep] = React.useState(0)
  const contentRef = useRef<HTMLDivElement>(null)

  // Reset step when modal opens (adjusting state during render, not in an effect)
  const [wasOpen, setWasOpen] = React.useState(isOpen)
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen)
    if (isOpen) setStep(0)
  }

  // Scroll content to top on step change
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [step])

  if (slides.length === 0) return null

  const slide = slides[step]
  const current = {
    ...slide,
    title: t(`${slide.id}.title`),
    objective: t(`${slide.id}.objective`),
    howTo: t(`${slide.id}.howTo`),
    whyRate: t(`${slide.id}.whyRate`),
    buttonLabel: t(`${slide.id}.buttonLabel`),
  }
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
                aria-label={t('close')}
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
                    aria-label={t('go_to_slide', { n: i + 1 })}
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
                  {t('objective_label')}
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
                  {t('how_to_label')}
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
                  {t('why_rate_label')}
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
                  {t('back')}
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
