import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RecommendationCard, recommendationExplanation } from './RecommendationCard';
import { OwnerRecommendation } from '@/types/recommendation';

const recommendation: OwnerRecommendation = {
  id: '42',
  type: 'SCHEDULE_OPPORTUNITY',
  normalizedAction: 'POWER',
  normalizedValue: 'ON',
  suggestedLocalTime: '19:02:00',
  explanation: { observed_on_n_days: 5 },
  status: 'GENERATED',
};

describe('RecommendationCard', () => {
  beforeEach(() => cleanup());
  it('uses Owner-safe deterministic language without model internals', () => {
    expect(recommendationExplanation(recommendation)).toContain('turn on');
    render(<RecommendationCard recommendation={recommendation} onPresented={vi.fn()} onAccept={vi.fn()} onDismiss={vi.fn()} />);
    expect(screen.getByText('Smart suggestion')).toBeInTheDocument();
    expect(screen.getByText(/You often turn on this around 7:02 PM across 5 days/)).toBeInTheDocument();
    expect(screen.queryByText(/model|confidence|FastAPI|DATA_NOT_READY/i)).not.toBeInTheDocument();
  });

  it('keeps explicit actions separate and disables no action from passive viewing', () => {
    const onAccept = vi.fn();
    const onDismiss = vi.fn();
    render(<RecommendationCard recommendation={recommendation} onPresented={vi.fn()} onAccept={onAccept} onDismiss={onDismiss} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create schedule' }));
    fireEvent.click(screen.getByRole('button', { name: /Not interested/i }));
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
