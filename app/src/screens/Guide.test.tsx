import { describe, it, expect, beforeAll } from 'vitest';
import { render, screen } from '@testing-library/react';
import { initI18n } from '../i18n/index.js';
import { guideFor } from '../lib/guideContent.js';
import { Guide } from './Guide.js';

beforeAll(async () => { await initI18n('es'); });

describe('Guide', () => {
  it('explains the idea and the steps up front, and every tab', () => {
    render(<Guide />);
    expect(screen.getByRole('heading', { name: /cómo funciona money kids/i })).toBeInTheDocument();
    expect(screen.getByTestId('guide-idea')).toHaveAttribute('open');
    expect(screen.getByTestId('guide-loop')).toHaveAttribute('open');
    expect(screen.getByTestId('guide-safety')).not.toHaveAttribute('open');
    const tabs = screen.getByTestId('guide-screens');
    for (const tab of ['Facturas', 'Actividades', 'Niños', 'Progreso', 'Ajustes']) expect(tabs).toHaveTextContent(tab);
  });

  it('says the same things in both languages', () => {
    const es = guideFor('es');
    const en = guideFor('en');
    expect(en.sections.map((s) => s.id)).toEqual(es.sections.map((s) => s.id));
    es.sections.forEach((s, i) => {
      expect(en.sections[i]!.items?.length ?? 0).toBe(s.items?.length ?? 0);
      expect(en.sections[i]!.body?.length ?? 0).toBe(s.body?.length ?? 0);
    });
  });
});
