import { motion } from 'framer-motion';

interface WindowGeometryProps {
  windowRange: [number, number] | null | undefined;
  slotWidth: number;
  slotGap: number;
  itemCount: number;
  animDuration: number;
}

function computeSpan(
  windowRange: [number, number] | null | undefined,
  slotWidth: number,
  slotGap: number,
  itemCount: number
) {
  if (!windowRange || itemCount === 0) return null;
  const lo = Math.max(0, Math.min(windowRange[0], itemCount - 1));
  const hi = Math.max(lo, Math.min(windowRange[1], itemCount - 1));
  const left = lo * (slotWidth + slotGap) - 3;
  const width = (hi - lo + 1) * slotWidth + (hi - lo) * slotGap + 6;
  return { lo, hi, left, width };
}

/**
 * Translucent shaded span rendered behind active [left..right] array or string tiles.
 */
export function SlidingWindowBackdrop({
  windowRange,
  slotWidth,
  slotGap,
  itemCount,
  animDuration,
}: WindowGeometryProps) {
  const span = computeSpan(windowRange, slotWidth, slotGap, itemCount);
  if (!span) return null;

  return (
    <motion.div
      aria-hidden="true"
      initial={false}
      animate={{ left: span.left, width: span.width }}
      transition={{ duration: animDuration * 0.7 }}
      className="pointer-events-none absolute -top-1 bottom-7 rounded-xl border border-violet-400/50 bg-violet-500/10 dark:bg-violet-500/15"
    />
  );
}

/**
 * Crisp horizontal bracket spanning across active [left..right] subarray / substring tiles.
 */
export function SlidingWindowBracket({
  windowRange,
  slotWidth,
  slotGap,
  itemCount,
  animDuration,
}: WindowGeometryProps) {
  const span = computeSpan(windowRange, slotWidth, slotGap, itemCount);
  if (!span) return null;

  return (
    <div className="relative mt-0.5 h-6 w-full">
      <motion.div
        aria-label={`Sliding window [${span.lo}..${span.hi}]`}
        initial={false}
        animate={{ left: span.left, width: span.width }}
        transition={{ duration: animDuration * 0.7 }}
        className="absolute top-0 flex h-5 items-end justify-center rounded-b-lg border-x-2 border-b-2 border-violet-500/80 bg-violet-500/10"
      >
        <span className="translate-y-2 rounded-full bg-violet-600 px-2 py-0.5 font-mono text-[9.5px] font-semibold leading-none text-white shadow-xs whitespace-nowrap">
          window [{span.lo}..{span.hi}]
        </span>
      </motion.div>
    </div>
  );
}
