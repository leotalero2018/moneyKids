import { useTranslation } from 'react-i18next';
import { guideFor } from '../lib/guideContent.js';
import styles from './Guide.module.css';

/** "Cómo funciona": what the app is for, the loop, every tab, and why. */
export function Guide() {
  const { i18n } = useTranslation();
  const guide = guideFor(i18n.language);
  return (
    <div className={styles.screen}>
      <h1>{guide.title}</h1>
      <p className={styles.intro}>{guide.intro}</p>
      {guide.sections.map((section, i) => (
        // the first two stay open: the idea and the steps are what a new parent needs
        <details key={section.id} className={styles.section} open={i < 2} data-testid={`guide-${section.id}`}>
          <summary>
            <span aria-hidden="true" className={styles.icon}>{section.icon}</span>
            {section.title}
          </summary>
          {section.items && (section.ordered ? (
            <ol className={styles.steps}>
              {section.items.map((item) => (
                <li key={item.lead}><strong>{item.lead}.</strong> {item.text}</li>
              ))}
            </ol>
          ) : (
            <ul className={styles.items}>
              {section.items.map((item) => (
                <li key={item.lead}><strong>{item.lead}:</strong> {item.text}</li>
              ))}
            </ul>
          ))}
          {section.body?.map((p) => <p key={p}>{p}</p>)}
        </details>
      ))}
    </div>
  );
}
