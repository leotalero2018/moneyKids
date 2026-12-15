import { useContext } from 'react';
import { KidCtx } from '../kid/KidSessionContext.js';
import styles from './PictureLabel.module.css';

/**
 * The inside of a picture-only button. At 5-8 the words go under the picture
 * too, the same words the voice reads; older kids keep the bare picture.
 */
export function PictureLabel({ picture, label }: { picture: string; label: string }) {
  const showWords = useContext(KidCtx)?.ageMode === '5-8';
  if (!showWords) return <span aria-hidden="true">{picture}</span>;
  return (
    <span className={styles.stack}>
      <span aria-hidden="true">{picture}</span>
      <span className={styles.words}>{label}</span>
    </span>
  );
}
