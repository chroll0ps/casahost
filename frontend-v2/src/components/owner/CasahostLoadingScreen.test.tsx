import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CasahostLoadingScreen } from './CasahostLoadingScreen';
import { OwnerState } from './OwnerUI';

afterEach(() => cleanup());

describe('CasahostLoadingScreen', () => {
  it('provides an accessible branded status without exposing implementation details', () => {
    render(<CasahostLoadingScreen />);
    expect(screen.getByRole('status', { name: 'Preparing your Casahost workspace' })).toBeTruthy();
    expect(screen.getByText('Casahost')).toBeTruthy();
    expect(screen.getByText('Preparing your Casahost workspace')).toHaveClass('sr-only');
  });

  it('is reused by the shared owner loading fallback', () => {
    render(<OwnerState type="loading" title="Loading" />);
    expect(screen.getByRole('status', { name: 'Preparing your Casahost workspace' })).toBeTruthy();
    expect(screen.queryByText('Loading')).toBeNull();
  });

  it('uses an isolated viewport overlay for route transitions and restores document scrolling afterwards', () => {
    const { unmount } = render(<CasahostLoadingScreen fullViewport />);

    expect(screen.getByRole('status')).toHaveClass('casahost-loading-screen--viewport');
    expect(document.documentElement).toHaveClass('casahost-route-loading');
    expect(document.body).toHaveClass('casahost-route-loading');

    unmount();

    expect(document.documentElement).not.toHaveClass('casahost-route-loading');
    expect(document.body).not.toHaveClass('casahost-route-loading');
  });
});
