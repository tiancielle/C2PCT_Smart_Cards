'use client';

import React, { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ChatMessage, AgentType } from '@/hooks/useAgentChat';
import StrategyCard from './StrategyCard';

interface AgentChatPanelProps {
  isOpen: boolean;
  onClose: () => void;
  messages: ChatMessage[];
  isTyping: boolean;
}

const getAgentTheme = (type?: AgentType) => {
  switch (type) {
    case 'facilitator':
      return {
        bg: 'bg-blue-50/80 dark:bg-blue-900/20',
        border: 'border-blue-200 dark:border-blue-800',
        text: 'text-blue-900 dark:text-blue-100',
        icon: '🔵',
        name: 'Facilitateur',
      };
    case 'creativity':
      return {
        bg: 'bg-yellow-50/80 dark:bg-yellow-900/20',
        border: 'border-yellow-200 dark:border-yellow-800',
        text: 'text-yellow-900 dark:text-yellow-100',
        icon: '💡',
        name: 'Agent Créativité',
      };
    case 'coach':
    default:
      return {
        bg: 'bg-emerald-50/80 dark:bg-emerald-900/20',
        border: 'border-emerald-200 dark:border-emerald-800',
        text: 'text-emerald-900 dark:text-emerald-100',
        icon: '🧠',
        name: 'Coach Cognitif',
      };
  }
};

const renderContentWithStrategies = (content: string) => {
  // Regex to match [STRATEGY: Name]
  const strategyRegex = /(\[STRATEGY:\s*[^\]]+\])/g;
  const parts = content.split(strategyRegex);

  return parts.map((part, index) => {
    const strategyMatch = part.match(/\[STRATEGY:\s*([^\]]+)\]/);
    if (strategyMatch) {
      return <StrategyCard key={index} strategyName={strategyMatch[1].trim()} />;
    }
    return (
      <ReactMarkdown key={index} remarkPlugins={[remarkGfm]}>
        {part}
      </ReactMarkdown>
    );
  });
};

export default function AgentChatPanel({
  isOpen,
  onClose,
  messages,
  isTyping,
}: AgentChatPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isTyping, isOpen]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ x: '100%', opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: '100%', opacity: 0 }}
          transition={{ type: 'spring', damping: 25, stiffness: 200 }}
          className="fixed bottom-0 right-0 top-0 z-50 flex w-full flex-col border-l bg-[var(--paper)] shadow-2xl sm:w-[400px]"
          style={{ borderColor: 'var(--line)' }}
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b p-4" style={{ borderColor: 'var(--line)' }}>
            <h2 className="text-lg font-bold" style={{ fontFamily: 'var(--font-display)', color: 'var(--ink)' }}>
              C2PCT AI Support
            </h2>
            <button
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-gray-100 dark:hover:bg-gray-800"
            >
              ✕
            </button>
          </div>

          {/* Chat History */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-6">
            {messages.length === 0 && !isTyping ? (
              <div className="flex h-full flex-col items-center justify-center text-center opacity-50">
                <div className="mb-2 text-4xl">🤖</div>
                <p>Vos agents d'apprentissage apparaîtront ici.</p>
              </div>
            ) : null}

            {messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex flex-col items-end">
                    <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[var(--ink)] px-4 py-3 text-sm text-[var(--cream)] shadow-sm">
                      {msg.content}
                    </div>
                  </div>
                );
              }

              // Assistant message
              const theme = getAgentTheme(msg.agentType);
              
              return (
                <div key={msg.id} className="flex flex-col items-start">
                  <div className="mb-1 flex items-center gap-2 text-xs font-semibold" className={theme.text}>
                    <span>{theme.icon}</span>
                    <span>{theme.name}</span>
                    {msg.isStreaming && (
                      <span className="flex gap-1">
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current"></span>
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current" style={{ animationDelay: '0.15s' }}></span>
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current" style={{ animationDelay: '0.3s' }}></span>
                      </span>
                    )}
                  </div>
                  <div
                    className={`max-w-[90%] rounded-2xl rounded-tl-sm border px-4 py-3 text-sm shadow-sm ${theme.bg} ${theme.border} ${theme.text}`}
                  >
                    <div className="prose prose-sm dark:prose-invert max-w-none">
                      {renderContentWithStrategies(msg.content)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
