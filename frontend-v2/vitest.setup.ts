import '@testing-library/jest-dom/vitest';
import { vi, beforeEach } from 'vitest';
import { MockScenario } from './src/mocks/MockScenario';
// Tests opt into the explicit mock repository mode; production defaults to the real API.
process.env.NEXT_PUBLIC_USE_MOCK_API = 'true';
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation(query => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(), // deprecated
    removeListener: vi.fn(), // deprecated
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});

beforeEach(() => {
  MockScenario.reset();
});
