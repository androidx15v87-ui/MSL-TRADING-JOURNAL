import React from 'react';

export const NOX_ICON_SRC = '/assets/aistudio/Screenshot_20261230-100618_c6aa9761.png';

interface NoxIconProps {
  className?: string;
  alt?: string;
  variant?: 'tight' | 'full';
}

/**
 * Brand symbol for N.O.X — uses the user-supplied obsidian eye cube artwork.
 * `tight` zooms slightly onto the cube emblem so it stays bold at small icon sizes.
 */
export const NoxIcon: React.FC<NoxIconProps> = ({
  className = 'w-5 h-5',
  alt = 'N.O.X',
  variant = 'tight',
}) => {
  return (
    <span
      className={`relative inline-flex items-center justify-center overflow-hidden rounded-[22%] bg-[#0b0d10] ring-1 ring-white/10 shrink-0 ${className}`}
    >
      <img
        src={NOX_ICON_SRC}
        alt={alt}
        draggable={false}
        className={`h-full w-full object-cover select-none ${
          variant === 'tight' ? 'scale-[1.42]' : 'scale-100'
        }`}
      />
    </span>
  );
};
