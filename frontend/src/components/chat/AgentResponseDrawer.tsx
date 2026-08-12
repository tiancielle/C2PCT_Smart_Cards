'use client'

import React from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

export type AgentRoleType = 'coach' | 'creativity' | null

interface Props {
  isOpen: boolean
  onClose: () => void
  agentType: AgentRoleType
  content: string
  isLoading?: boolean
}

export default function AgentResponseDrawer({ isOpen, onClose, agentType, content, isLoading }: Props) {
  // Theme configuration based on agent type
  const theme = {
    coach: {
      title: 'Coach Cognitif',
      icon: '🧠',
      gradient: 'linear-gradient(135deg, #4f46e5, #3b82f6)',
      border: 'rgba(59, 130, 246, 0.3)',
      shadow: '0 4px 30px rgba(59, 130, 246, 0.2)',
    },
    creativity: {
      title: 'Agent Créativité',
      icon: '💡',
      gradient: 'linear-gradient(135deg, #f59e0b, #ea580c)',
      border: 'rgba(245, 158, 11, 0.3)',
      shadow: '0 4px 30px rgba(245, 158, 11, 0.2)',
    }
  }

  const currentTheme = agentType ? theme[agentType] : theme.coach

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm"
          />

          {/* Drawer */}
          <motion.div
            initial={{ x: '100%', opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '100%', opacity: 0 }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed right-0 top-0 bottom-0 w-full max-w-md z-[101] bg-[var(--bg-surface)] border-l flex flex-col shadow-2xl"
            style={{ borderColor: currentTheme.border, boxShadow: currentTheme.shadow }}
          >
            {/* Header */}
            <div 
              className="p-5 text-white flex items-center justify-between"
              style={{ background: currentTheme.gradient }}
            >
              <div className="flex items-center gap-3">
                <span className="text-2xl">{currentTheme.icon}</span>
                <h2 className="font-bold text-lg">{currentTheme.title}</h2>
              </div>
              <button 
                onClick={onClose}
                className="w-8 h-8 flex items-center justify-center rounded-full bg-black/20 hover:bg-black/40 transition-colors"
              >
                ✕
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-6 text-[var(--text-primary)]">
              {isLoading ? (
                <div className="flex flex-col items-center justify-center h-full gap-4 text-[var(--text-muted)]">
                  <div className="w-8 h-8 border-4 border-[var(--text-muted)] border-t-transparent rounded-full animate-spin" />
                  <p>L&apos;agent réfléchit...</p>
                </div>
              ) : (
                <div className="prose prose-sm dark:prose-invert max-w-none">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {content}
                  </ReactMarkdown>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)] flex justify-end">
              <button
                onClick={onClose}
                className="px-4 py-2 rounded-lg font-semibold text-sm transition-colors bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--bg-base)]"
                style={{ color: 'var(--text-primary)' }}
              >
                Compris, merci !
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}
