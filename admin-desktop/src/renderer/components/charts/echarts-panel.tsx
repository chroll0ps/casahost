import * as echarts from 'echarts';
import { useEffect, useRef } from 'react';

export function EChartsPanel({
  option,
  ariaLabel,
  className = '',
}: {
  readonly option: echarts.EChartsCoreOption;
  readonly ariaLabel: string;
  readonly className?: string;
}) {
  const elementRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = elementRef.current;
    if (!element || import.meta.env.MODE === 'test') return undefined;

    const chart = echarts.init(element, undefined, { renderer: 'canvas' });
    chart.setOption(option, { notMerge: true });
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(element);

    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [option]);

  return <div ref={elementRef} className={className} role="img" aria-label={ariaLabel} />;
}
