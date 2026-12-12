import { useSyncExternalStore, type ReactNode } from 'react';
import { sound } from '../audio/sound';
import type { Game, UiState } from '../core/game';
import { Icon } from './icons';

function B(p: { label: string; on?: boolean; click: () => void; children: ReactNode }) {
  return <button className="ic" aria-label={p.label} title={p.label} aria-pressed={p.on} onClick={p.click}>{p.children}</button>;
}

export function Toolbar({ game, ui, sandboxOpen, toggleSandbox, onLeave }: { game: Game; ui: UiState; sandboxOpen: boolean; toggleSandbox: () => void; onLeave: () => void }) {
  const muted = useSyncExternalStore(sound.subscribe, sound.isMuted);
  return (
    <div className="card" id="controls" role="toolbar" aria-label="Simulation controls">
      <B label="Menu: restart or leave this island" click={onLeave}><Icon.home /></B>
      <span className="sep" />
      <B label="Pause" on={ui.speed === 0} click={() => game.setSpeed(0)}><Icon.pause /></B>
      <B label="Normal speed" on={ui.speed === 1} click={() => game.setSpeed(1)}><Icon.play /></B>
      <B label="Fast forward" on={ui.speed === 6} click={() => game.setSpeed(6)}><Icon.fast /></B>
      <span className="sep" />
      <B label="Zoom out" click={() => game.zoom(1 / 1.4)}><Icon.zoomOut /></B>
      <B label="Zoom in" click={() => game.zoom(1.4)}><Icon.zoomIn /></B>
      <B label="Follow selected skink" on={ui.follow} click={() => game.toggleFollow()}><Icon.follow /></B>
      <B label={muted ? 'Turn sound on (M)' : 'Mute sound (M)'} click={() => sound.setMuted(!muted)}>{muted ? <Icon.soundOff /> : <Icon.soundOn />}</B>
      {ui.mode === 'sandbox' && <><span className="sep" /><B label="Sandbox controls" on={sandboxOpen} click={toggleSandbox}><Icon.sliders /></B></>}
    </div>
  );
}
