import Image from "next/image";
import type { ReactNode } from "react";
import styles from "../easy/page.module.css";

export function Material({ file, width, height, label, children, difficulty = "easy" }: {
  file: string; width: number; height: number; label: string; children?: ReactNode; difficulty?: "easy" | "normal" | "hard";
}) {
  const src = `/puzzle-explanations/${difficulty}/${file}.png`;
  return (
    <figure className={styles.material}>
      <a href={src} target="_blank" rel="noopener noreferrer" aria-label={`${label}を拡大して開く（新しいタブ）`}>
        <Image src={src} alt={label} width={width} height={height} unoptimized className={styles.materialImage} />
      </a>
      <figcaption>{label}<span>画像をタップして拡大 ↗</span>{children}</figcaption>
    </figure>
  );
}

export function Answer({ children }: { children: ReactNode }) {
  return <div className={styles.answer}><span>答え</span><strong>{children}</strong></div>;
}

export function Observation({ id, number, title, children }: {
  id: string; number: string; title: string; children: ReactNode;
}) {
  return (
    <section id={id} className={styles.card} aria-labelledby={`${id}-title`}>
      <div className={styles.sectionLabel}>大謎 / 観測記録2</div>
      <h2 id={`${id}-title`}><span className={styles.number}>{number}</span>{title}</h2>
      {children}
    </section>
  );
}
