'use client'

import React from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useTranslations } from 'next-intl'

interface Props {
  isOpen: boolean
  onClose: () => void
  content: string
  isLoading?: boolean
}

export default function FacilitatorModal({ isOpen, onClose, content, isLoading }: Props) {
  const t = useTranslations('facilitator')

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 pointer-events-none">
          {/* Backdrop (interactive) */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/20 backdrop-blur-sm pointer-events-auto"
          />

          {/* Modal */}
          <motion.div
            initial={{ scale: 0.9, opacity: 0, y: 20 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.9, opacity: 0, y: 20 }}
            transition={{ type: 'spring', damping: 20, stiffness: 300 }}
            className="relative w-full max-w-lg bg-[var(--bg-surface)] rounded-2xl shadow-2xl overflow-hidden pointer-events-auto border border-[var(--border-subtle)]"
          >
            {/* Header */}
            <div className="bg-emerald-500/10 p-4 border-b border-emerald-500/20 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-emerald-500 flex items-center justify-center text-xl shadow-lg shadow-emerald-500/30 text-white">
                👋
              </div>
              <div>
                <h3 className="font-bold text-emerald-600 dark:text-emerald-400">
                  {t('title')}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  {t('subtitle')}
                </p>
              </div>
            </div>

            {/* Content */}
            <div className="p-6 text-[var(--text-primary)] min-h-[100px]">
              {isLoading ? (
                <div className="flex items-center gap-3 text-emerald-500">
                  <div className="w-5 h-5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                  <span className="text-sm font-medium">
                    {t('preparing_step')}
                  </span>
                </div>
              ) : (
                <div className="prose prose-sm max-w-none text-base">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {content}
                  </ReactMarkdown>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 bg-[var(--bg-elevated)] border-t border-[var(--border-subtle)] flex justify-end">
              <button
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl font-bold text-white transition-all shadow-lg hover:scale-105 active:scale-95"
                style={{ background: 'linear-gradient(135deg, #10b981, #059669)' }}
              >
                {t('confirm_btn')}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  )
}