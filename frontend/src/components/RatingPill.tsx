'use client'

import { motion } from 'framer-motion'

export function RatingPill({
  active,
  disabled,
  label,
  icon,
  activeColor,
  onClick,
}: {
  active: boolean
  disabled: boolean
  label: string
  icon: React.ReactNode
  activeColor: string
  onClick: () => void
}) {
  return (
    <motion.button
      whileHover={disabled ? undefined : { scale: 1.04 }}
      whileTap={disabled ? undefined : { scale: 0.96 }}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
      className="flex flex-col items-center gap-1.5 rounded-[18px] border px-4 py-3 transition-all"
      style={{
        background: active ? `${activeColor}16` : 'var(--paper)',
        borderColor: active ? activeColor : 'var(--line)',
        color: active ? activeColor : 'var(--ink-soft)',
        boxShadow: active ? `0 0 18px ${activeColor}26` : 'none',
        opacity: disabled && !active ? 0.6 : 1,
      }}
    >
      <div className="flex items-center justify-center text-[22px] leading-none mb-0.5">{icon}</div>
      <span className="text-xs font-semibold">{label}</span>
    </motion.button>
  )
}
