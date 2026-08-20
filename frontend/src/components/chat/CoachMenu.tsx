'use client'

import React from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useTranslations } from 'next-intl'

interface Props {
  isOpen: boolean
  onClose: () => void
  onSelectStrategy: (strategyName: string) => void
}

const STRATEGIES = [
  { id: 'guess_test', name: 'Guess and Test', icon: '🎯' },
  { id: 'draw', name: 'Make a Drawing', icon: '✏️' },
  { id: 'equation', name: 'Solve an Equation', icon: '➗' },
  { id: 'pattern', name: 'Look for a Pattern', icon: '🧩' },
  { id: 'backwards', name: 'Work Backwards', icon: '⏪' },
  { id: 'list', name: 'Make a List', icon: '📋' },
  { id: 'extreme', name: 'Consider Extreme Cases', icon: '🌪️' },
  { id: 'simplify', name: 'Simplify the Problem', icon: '🔪' },
  { id: 'table', name: 'Use a Table', icon: '📊' },
  { id: 'act_out', name: 'Act it Out', icon: '🎭' },
  { id: 'variable', name: 'Use a Variable', icon: '🧮' },
  { id: 'model', name: 'Build a Model', icon: '🏗️' },
]

export default function CoachMenu({ isOpen, onClose, onSelectStrategy }: Props) {
  const t = useTranslations('chat')
  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/40 backdrop-blur-sm"
          />

          <motion.div
            initial={{ scale: 0.95, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.95, opacity: 0, y: 10 }}
            className="relative w-full max-w-2xl bg-[var(--bg-surface)] rounded-3xl shadow-2xl overflow-hidden border border-[var(--border-subtle)]"
          >
            <div className="p-6 border-b border-[var(--border-subtle)] flex items-center justify-between" style={{ background: 'linear-gradient(135deg, #4f46e510, #3b82f610)' }}>
              <div>
                <h3 className="text-xl font-bold text-blue-600 flex items-center gap-2">
                  <span className="text-2xl">🧠</span> {t('coach_title')}
                </h3>
                <p className="text-sm text-[var(--text-muted)] mt-1">
                  {t('coach_description')}
                </p>
              </div>
              <button 
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[var(--bg-elevated)] flex items-center justify-center hover:bg-[var(--bg-base)] transition-colors text-[var(--text-muted)]"
              >
                ✕
              </button>
            </div>

            <div className="p-6 grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[60vh] overflow-y-auto">
              {STRATEGIES.map((strategy) => (
                <button
                  key={strategy.id}
                  onClick={() => {
                    onSelectStrategy(t(`strategies.${strategy.id}`))
                    onClose()
                  }}
                  className="flex flex-col items-center justify-center text-center gap-2 p-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:bg-blue-500/10 hover:border-blue-500/50 transition-all group"
                >
                  <span className="text-3xl group-hover:scale-110 transition-transform">{strategy.icon}</span>
                  <span className="text-xs font-semibold text-[var(--text-primary)] leading-tight">
                    {t(`strategies.${strategy.id}`)}
                  </span>
                </button>
              ))}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}
