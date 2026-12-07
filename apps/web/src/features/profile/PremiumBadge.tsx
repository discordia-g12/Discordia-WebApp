import styles from './PremiumBadge.module.css';

/** Insignia de Premium de un perfil: bloque dorado con un brillo que lo cruza cada tanto. */
export function PremiumBadge({ className }: { className?: string }) {
  return (
    <span className={className ? `${styles.badge} ${className}` : styles.badge}>
      <span aria-hidden="true">✦</span>
      <span>premium/</span>
    </span>
  );
}
