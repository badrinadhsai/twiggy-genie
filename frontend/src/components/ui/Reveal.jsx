import { motion, useReducedMotion } from "motion/react";
import { cn } from "../../utils/cn";

/**
 * Subtle scroll-reveal wrapper. Falls back to a plain element when the user
 * prefers reduced motion.
 */
export function Reveal({ children, delay = 0, y = 26, className, once = true, amount = 0.18 }) {
  const reduceMotion = useReducedMotion();
  if (reduceMotion) return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once, amount }}
      transition={{ duration: 0.75, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

/** Image with consistent defaults: lazy loading (unless priority), async decode, warm placeholder. */
export function SmartImage({ src, alt = "", className, priority = false, ...rest }) {
  return (
    <img
      src={src}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      draggable="false"
      className={cn("bg-sand/60 object-cover", className)}
      {...rest}
    />
  );
}
