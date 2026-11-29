import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import DeviceDetailsRedirectPage from './page';

const replace = vi.fn();
vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'light-1' }), useRouter: () => ({ replace }) }));

describe('legacy device detail route', () => {
  it('preserves deep links by redirecting to the inline directory control', () => {
    render(<DeviceDetailsRedirectPage />);
    expect(replace).toHaveBeenCalledWith('/devices?device=light-1#device-control-light-1');
  });
});
