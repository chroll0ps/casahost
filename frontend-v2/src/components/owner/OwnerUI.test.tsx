import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PropertyImage } from './OwnerUI';

afterEach(() => cleanup());

describe('PropertyImage', () => {
  it('keeps an authoritative property image and provides a Casahost fallback', () => {
    const { rerender } = render(<PropertyImage src="/images/villa-malibu.png" alt="Villa" />);
    expect(screen.getByRole('img', { name: 'Villa' })).toHaveAttribute('src', '/images/villa-malibu.png');
    rerender(<PropertyImage alt="Villa" />);
    expect(screen.getByRole('img', { name: 'Villa' })).toHaveAttribute('src', '/images/villa-hero.png');
  });
});
