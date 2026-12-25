'use client'

import React, { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useTranslations } from 'next-intl'
import { replyToAgentConversation, concludeAgentConversation } from '@/lib/api'
import type { ChatMessage } from '@/lib/api'

export type AgentRoleType = 'coach' | 'creativity' | null

interface Props {
  isOpen: boolean
  onClose: () => void
  agentType: AgentRoleType
  /** Initial message from the agent (first Socratic question) */
  initialMessage: string
  conversationId: string
  token: string
}

export default function AgentResponseDrawer({
  isOpen,
  onClose,
  agentType,
  initialMessage,
  conversationId,
  token,
}: Props) {
  const t = useTranslations('chat')
  const theme = agentType === 'coach' ? {
    title: t('coach_title'),
    icon: '🧠',
    gradient: 'linear-gradient(135deg, #4f46e5, #3b82f6)',
    border: 'rgba(59, 130, 246, 0.3)',
    shadow: '0 4px 30px rgba(59, 130, 246, 0.2)',
    bubble: { bg: '#eef2ff', text: '#1e1b4b' },
  } : {
    title: t('creativity_title'),
    icon: '💡',
    gradient: 'linear-gradient(135deg, #f59e0b, #ea580c)',
    border: 'rgba(245, 158, 11, 0.3)',
    shadow: '0 4px 30px rgba(245, 158, 11, 0.2)',
    bubble: { bg: '#fffbeb', text: '#78350f' },
  }

  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [concluding, setConcluding] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  // Initialise chat with the first question when the drawer opens (or the
  // first question changes while open). Done during render, not in an effect.
  const openKey = isOpen && initialMessage ? initialMessage : null
  const [prevOpenKey, setPrevOpenKey] = useState<string | null>(null)
  if (openKey !== prevOpenKey) {
    setPrevOpenKey(openKey)
    if (openKey) {
      setMessages([{ role: 'assistant', content: openKey }])
      setInput('')
    }
  }

  // Scroll to bottom whenever messages change
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  async function handleSend() {
    const text = input.trim()
    if (!text || sending) return

    setMessages(prev => [...prev, { role: 'human', content: text }])
    setInput('')
    setSending(true)

    try {
      const { message } = await replyToAgentConversation(token, conversationId, text)
      setMessages(prev => [...prev, { role: 'assistant', content: message }])
    } catch {
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: t('error'),
      }])
    } finally {
      setSending(false)
      inputRef.current?.focus()
    }
  }

  async function handleGotIt() {
    setConcluding(true)
    try {
      await concludeAgentConversation(token, conversationId)
    } catch {
      // Non-critical — close anyway
    } finally {
      setConcluding(false)
      onClose()
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleGotIt}
            className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm"
          />

          {/* Drawer */}
          <motion.div
            initial={{ x: '100%', opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '100%', opacity: 0 }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed right-0 top-0 bottom-0 w-full max-w-md z-[101] flex flex-col shadow-2xl"
            style={{
              background: 'var(--bg-surface)',
              borderLeft: `1px solid ${theme.border}`,
              boxShadow: theme.shadow,
            }}
          >
            {/* Header */}
            <div
              className="p-5 text-white flex items-center justify-between flex-shrink-0"
              style={{ background: theme.gradient }}
            >
              <div className="flex items-center gap-3">
                <span className="text-2xl">{theme.icon}</span>
                <div>
                  <h2 className="font-bold text-lg leading-tight">{theme.title}</h2>
                  <p className="text-xs opacity-80">{t('socratic_dialogue')}</p>
                </div>
              </div>
              <button
                onClick={handleGotIt}
                className="w-8 h-8 flex items-center justify-center rounded-full bg-black/20 hover:bg-black/40 transition-colors text-sm"
              >
                ✕
              </button>
            </div>

            {/* Chat messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {messages.map((msg, i) => (
                <motion.div
                  key={i}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`flex ${msg.role === 'human' ? 'justify-end' : 'justify-start'}`}
                >
                  {msg.role === 'assistant' && (
                    <span className="text-xl mr-2 mt-1 flex-shrink-0">{theme.icon}</span>
                  )}
                  <div
                    className="max-w-[82%] px-4 py-3 rounded-2xl text-sm leading-relaxed"
                    style={
                      msg.role === 'assistant'
                        ? {
                            background: theme.bubble.bg,
                            color: theme.bubble.text,
                            borderBottomLeftRadius: 4,
                          }
                        : {
                            background: 'linear-gradient(135deg, #6366f1, #4f46e5)',
                            color: '#fff',
                            borderBottomRightRadius: 4,
                          }
                    }
                  >
                    {msg.role === 'assistant' ? (
                      <div className="prose prose-sm max-w-none" style={{ color: theme.bubble.text }}>
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                      </div>
                    ) : (
                      <p>{msg.content}</p>
                    )}
                  </div>
                </motion.div>
              ))}

              {/* Typing indicator */}
              {sending && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="flex justify-start items-center gap-2"
                >
                  <span className="text-xl">{theme.icon}</span>
                  <div
                    className="px-4 py-3 rounded-2xl rounded-bl-sm"
                    style={{ background: theme.bubble.bg }}
                  >
                    <div className="flex gap-1">
                      {[0, 1, 2].map(i => (
                        <motion.div
                          key={i}
                          className="w-2 h-2 rounded-full"
                          style={{ background: theme.bubble.text, opacity: 0.5 }}
                          animate={{ opacity: [0.3, 1, 0.3] }}
                          transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.2 }}
                        />
                      ))}
                    </div>
                  </div>
                </motion.div>
              )}
              <div ref={bottomRef} />
            </div>

            {/* Input area */}
            <div
              className="flex-shrink-0 p-4 border-t space-y-3"
              style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
            >
              <div className="flex gap-2 items-end">
                <textarea
                  ref={inputRef}
                  rows={2}
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={t('reply_placeholder')}
                  disabled={sending}
                  className="flex-1 resize-none rounded-xl px-3 py-2.5 text-sm outline-none transition-all"
                  style={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border-muted)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  onClick={handleSend}
                  disabled={!input.trim() || sending}
                  className="px-3 py-2.5 rounded-xl font-semibold text-white text-sm flex-shrink-0 disabled:opacity-40 transition-all hover:scale-105 active:scale-95"
                  style={{ background: theme.gradient }}
                >
                  ↑
                </button>
              </div>

              {/* Got it now button */}
              <button
                onClick={handleGotIt}
                disabled={concluding}
                className="w-full py-2.5 rounded-xl font-bold text-sm transition-all hover:scale-[1.02] active:scale-95 disabled:opacity-50"
                style={{
                  background: 'linear-gradient(135deg, #10b981, #059669)',
                  color: '#fff',
                  boxShadow: '0 2px 12px rgba(16, 185, 129, 0.3)',
                }}
              >
                {concluding ? t('saving') : `✓ ${t('got_it')}`}
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}
