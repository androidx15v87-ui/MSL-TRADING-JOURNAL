import React from 'react';
import { motion } from 'motion/react';

export const NOX_EASE = [0.22, 1, 0.36, 1] as const;

export const NOX_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 34,
  mass: 0.8,
};

interface NoxRevealProps {
  children: React.ReactNode;
  delay?: number;
  y?: number;
  className?: string;
}

/**
 * Lightweight GPU-only entrance reveal matching the N.O.X motion curve.
 */
export const NoxReveal: React.FC<NoxRevealProps> = ({
  children,
  delay = 0,
  y = 10,
  className,
}) => (
  <motion.div
    initial={{ opacity: 0, y }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.24, delay, ease: NOX_EASE }}
    className={className}
  >
    {children}
  </motion.div>
);
