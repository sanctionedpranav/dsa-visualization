import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import '../../client/index.css';
import { VisualizerCanvas } from '../../client/components/visualizers/VisualizerCanvas';
import type { DetectedScene, TraceFrame } from '../../client/types/trace';

const mountNode = document.getElementById('probe-root')!;
const root = createRoot(mountNode);

declare global {
  interface Window {
    __RENDER_SCENE__: (scene: DetectedScene, frame: TraceFrame) => void;
    __PROBE_READY__?: boolean;
  }
}

window.__RENDER_SCENE__ = (scene: DetectedScene, frame: TraceFrame) => {
  flushSync(() => {
    root.render(
      <div
        style={{
          width: '830px',
          height: '620px',
          marginLeft: 'auto',
          overflow: 'hidden',
          border: '1px solid var(--border-subtle)',
        }}
      >
        <VisualizerCanvas scene={scene} frame={frame} speedMs={200} isRunning={false} />
      </div>
    );
  });
};

window.__PROBE_READY__ = true;

