import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ActivityOption, spokenActivity } from './ActivityOption.js';

describe('spokenActivity', () => {
  it('reads the title, then the description', () => {
    expect(spokenActivity('Lee un libro', 'Con un adulto')).toBe('Lee un libro. Con un adulto');
  });
  it('adds no second stop after a title that ends in one', () => {
    expect(spokenActivity('¡Ordena!', 'Tu cuarto')).toBe('¡Ordena! Tu cuarto');
  });
  it('reads only the title when the description is blank', () => {
    expect(spokenActivity('Lee', '  ')).toBe('Lee');
  });
});

describe('ActivityOption', () => {
  it('shows the title and the description, and says both', () => {
    render(
      <MemoryRouter>
        <ActivityOption to="/kid/new?activity=a1" title="Lee un libro" description="Léelo con un adulto"
          icon="book" category="learn" price={5000} />
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: 'Lee un libro' });
    expect(link).toHaveAttribute('href', '/kid/new?activity=a1');
    expect(link).toHaveAttribute('data-speak', 'Lee un libro. Léelo con un adulto');
    expect(screen.getByRole('heading', { name: 'Lee un libro' })).toBeInTheDocument();
    expect(screen.getByText('Léelo con un adulto')).toBeInTheDocument();
  });

  it('leaves the description out when there is none', () => {
    const { container } = render(
      <MemoryRouter>
        <ActivityOption to="/x" title="Pasea al perro" description="" category="help" price={3000} />
      </MemoryRouter>,
    );
    expect(container.querySelector('p')).toBeNull();
    expect(screen.getByRole('link')).toHaveAttribute('data-speak', 'Pasea al perro');
  });
});
