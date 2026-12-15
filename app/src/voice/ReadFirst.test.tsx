import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { MemoryRouter, Link, Route, Routes, useNavigate } from 'react-router-dom';
import { initI18n } from '../i18n/index.js';
import { VoiceProvider, useVoice, type VoicePlayer } from './VoiceContext.js';
import { ReadFirstZone, READ_FIRST_OFF } from './ReadFirst.js';
import { installFakeSpeech, uninstallFakeSpeech, type FakeSpeech } from '../test/fakeSpeech.js';

let fake: FakeSpeech;
const player: VoicePlayer = { play: async () => {}, stop: () => {} };

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
    clear: () => data.clear(),
  };
}

beforeEach(async () => {
  await initI18n('es');
  vi.stubGlobal('localStorage', memoryStorage());
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({}) })));
  fake = installFakeSpeech({ voices: [{ lang: 'es-CO', name: 'es' }] });
});
afterEach(() => { uninstallFakeSpeech(); vi.unstubAllGlobals(); });

function renderZone(children: ReactNode, { enabled = true, path = '/' } = {}) {
  return render(
    <VoiceProvider player={player}>
      <MemoryRouter initialEntries={[path]}>
        <ReadFirstZone enabled={enabled}>
          <Routes>
            <Route path="/" element={<>{children}</>} />
            <Route path="/other" element={<>{children}</>} />
            <Route path="/next" element={<p>NEXT</p>} />
          </Routes>
        </ReadFirstZone>
      </MemoryRouter>
    </VoiceProvider>,
  );
}

const spoken = () => fake.spoken.map((s) => s.text);

describe('ReadFirstZone', () => {
  it('first tap reads and does not choose', () => {
    const spy = vi.fn();
    renderZone(<button type="button" onClick={spy}>Mis facturas</button>);
    const b = screen.getByRole('button', { name: 'Mis facturas' });
    fireEvent.click(b);
    expect(spy).not.toHaveBeenCalled();
    expect(spoken()).toEqual(['Mis facturas']);
    expect(b).toHaveAttribute('data-armed', 'true');
  });

  it('second tap chooses', () => {
    const spy = vi.fn();
    renderZone(<button type="button" onClick={spy}>Mis facturas</button>);
    const b = screen.getByRole('button');
    fireEvent.click(b);
    fireEvent.click(b);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveAttribute('data-armed');
  });

  it('another option moves the ring', () => {
    const spy = vi.fn();
    renderZone(<>
      <button type="button" onClick={spy}>A</button>
      <button type="button" onClick={spy}>B</button>
    </>);
    fireEvent.click(screen.getByText('A'));
    fireEvent.click(screen.getByText('B'));
    expect(screen.getByText('B')).toHaveAttribute('data-armed', 'true');
    expect(screen.getByText('A')).not.toHaveAttribute('data-armed');
    expect(spoken()).toEqual(['A', 'B']);
    expect(spy).not.toHaveBeenCalled();
  });

  it('link navigates on the second tap', () => {
    renderZone(<Link to="/next">Ir</Link>);
    fireEvent.click(screen.getByText('Ir'));
    expect(screen.queryByText('NEXT')).toBeNull();
    fireEvent.click(screen.getByText('Ir'));
    expect(screen.getByText('NEXT')).toBeInTheDocument();
  });

  it('aria-label wins over text', () => {
    renderZone(<Link to="/next" aria-label="Lee un libro"><span aria-hidden="true">📚</span>$5.000</Link>);
    fireEvent.click(screen.getByRole('link'));
    expect(spoken()).toEqual(['Lee un libro']);
  });

  it('data-speak wins over aria-label', () => {
    renderZone(<Link to="/next" aria-label="Lee" data-speak="Lee. Con un adulto.">x</Link>);
    fireEvent.click(screen.getByRole('link'));
    expect(spoken()).toEqual(['Lee. Con un adulto.']);
  });

  it('opt-out acts at once', () => {
    const spy = vi.fn();
    renderZone(<span {...READ_FIRST_OFF}><button type="button" onClick={spy}>Silencio</button></span>);
    fireEvent.click(screen.getByRole('button'));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spoken()).toEqual([]);
  });

  it('disabled when not enabled', () => {
    const spy = vi.fn();
    renderZone(<button type="button" onClick={spy}>A</button>, { enabled: false });
    fireEvent.click(screen.getByRole('button'));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spoken()).toEqual([]);
  });

  it('muted chooses on first tap', () => {
    const spy = vi.fn();
    function Mute() {
      const { setMuted } = useVoice();
      return <span {...READ_FIRST_OFF}><button type="button" onClick={() => setMuted(true)}>mute</button></span>;
    }
    renderZone(<>
      <Mute />
      <button type="button" onClick={spy}>A</button>
      <button type="button" onClick={spy}>B</button>
    </>);
    fireEvent.click(screen.getByText('A'));
    fireEvent.click(screen.getByText('mute'));
    fireEvent.click(screen.getByText('A'));
    expect(spy).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('B'));
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('unlabelled control chooses', () => {
    const spy = vi.fn();
    renderZone(<button type="button" onClick={spy}><span aria-hidden="true">⬅️</span></button>);
    // the emoji is text content, but aria-hidden: nothing a voice should read
    fireEvent.click(screen.getByRole('button'));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spoken()).toEqual([]);
  });

  it('route change disarms', () => {
    const spy = vi.fn();
    function Go() {
      const navigate = useNavigate();
      return <span {...READ_FIRST_OFF}><button type="button" onClick={() => navigate('/other')}>go</button></span>;
    }
    renderZone(<><Go /><button type="button" onClick={spy}>A</button></>);
    fireEvent.click(screen.getByText('A'));
    fireEvent.click(screen.getByText('go'));
    fireEvent.click(screen.getByText('A'));
    expect(spy).not.toHaveBeenCalled();
    expect(spoken()).toEqual(['A', 'A']);
  });

  it('detached element is not armed', () => {
    const spy = vi.fn();
    function Swap() {
      const [n, setN] = useState(0);
      return <>
        <button key={n} type="button" onClick={spy}>A</button>
        <span {...READ_FIRST_OFF}><button type="button" onClick={() => setN(n + 1)}>swap</button></span>
      </>;
    }
    renderZone(<Swap />);
    fireEvent.click(screen.getByText('A'));
    act(() => { fireEvent.click(screen.getByText('swap')); });
    fireEvent.click(screen.getByText('A'));
    expect(spy).not.toHaveBeenCalled();
    expect(spoken()).toEqual(['A', 'A']);
  });

  it('disabled button stays silent', () => {
    renderZone(<button type="button" disabled>A</button>);
    fireEvent.click(screen.getByRole('button'));
    expect(spoken()).toEqual([]);
  });
});
