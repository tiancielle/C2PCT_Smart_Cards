'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslations } from 'next-intl';
import { useCurrentSessionStore } from '@/store/useSessionStore';

interface StrategyCardProps {
  strategyName: string;
}

export default function StrategyCard({ strategyName }: StrategyCardProps) {
  const useStore = useCurrentSessionStore();
  const { currentPhase, addCustomCard } = useStore();
  const [added, setAdded] = useState(false);
  const t = useTranslations('chat');

  const handleAdd = () => {
    addCustomCard(currentPhase, `Strategy: ${strategyName}`, null);
    setAdded(true);
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border bg-white dark:bg-black/20 shadow-sm" style={{ borderColor: 'var(--line)' }}>
      <div className="flex items-center justify-between p-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 dark:bg-emerald-900/50 text-emerald-600 dark:text-emerald-400">
            🧩
          </div>
          <span className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
            {strategyName}
          </span>
        </div>
        <motion.button
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          onClick={handleAdd}
          disabled={added}
          className="flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50"
          style={{
            background: added ? 'var(--line-soft)' : 'var(--ink)',
            color: added ? 'var(--text-muted)' : 'var(--cream)',
          }}
        >
          {added ? (
            <>
              <svg className="h-3 w-3" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
              </svg>
              {t('added')}
            </>
          ) : (
            <>
              <svg className="h-3 w-3" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M10 3a1 1 0 011 1v5h5a1 1 0 110 2h-5v5a1 1 0 11-2 0v-5H4a1 1 0 110-2h5V4a1 1 0 011-1z" clipRule="evenodd" />
              </svg>
              {t('use_strategy')}
            </>
          )}
        </motion.button>
      </div>
    </div>
  );
}
