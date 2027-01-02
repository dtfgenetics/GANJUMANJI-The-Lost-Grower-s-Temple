import Phaser from 'phaser';
import './styles.css';
import { GameAudio, type AudioCue } from './game/audio';
import { CAMPAIGN_REGION_GOAL, REGIONS, type RegionId } from './game/content';
import { createGame, getRegion, move, movesUntilSurge, tileKind, type TempleState } from './game/model';
import { actionFromKeyboard, actionFromMoveControl, type GameAction } from './game/input';
import { readRecord, recordWin } from './game/records';
import { clearExpedition, loadCheckpoint, loadExpedition, saveCheckpoint, saveExpedition } from './game/storage';

const TILE = 64;
const BOARD_W = 11 * TILE;
const BOARD_H = 9 * TILE;
const REGION_ORDER = Object.keys(REGIONS) as RegionId[];
const ART_BASE = `${import.meta.env.BASE_URL}art/`;

const REGION_TINTS: Record<RegionId, { floor: number; wall: number; ambient: number }> = {
  root_halls: { floor: 0xf4fff2, wall: 0xecf2e1, ambient: 0x8ad68a },
  sunken_archive: { floor: 0xbde0e8, wall: 0xb8d7dc, ambient: 0x7fd8e8 },
  vault_heart: { floor: 0xeeddba, wall: 0xe5d3ad, ambient: 0xf5cc6b },
  glasshouse_ruins: { floor: 0xddf5de, wall: 0xd0e6cf, ambient: 0xa4eba8 },
  seed_throne: { floor: 0xdad0eb, wall: 0xd5c4e8, ambient: 0xf2d179 }
};

let state: TempleState = createGame();
let sceneRef: TempleScene | null = null;

const health = document.querySelector('#health') as HTMLElement;
const healthChip = document.querySelector('#healthChip') as HTMLElement;
const relics = document.querySelector('#relics') as HTMLElement;
const wards = document.querySelector('#wards') as HTMLElement;
const tools = document.querySelector('#tools') as HTMLElement;
const guardians = document.querySelector('#guardians') as HTMLElement;
const regions = document.querySelector('#regions') as HTMLElement;
const checkpoints = document.querySelector('#checkpoints') as HTMLElement;
const danger = document.querySelector('#danger') as HTMLElement;
const surgeMovesEl = document.querySelector('#surgeMoves') as HTMLElement;
const surgeChip = document.querySelector('#surgeChip') as HTMLElement;
const turns = document.querySelector('#turns') as HTMLElement;
const regionName = document.querySelector('#regionName') as HTMLElement;
const regionStepBadge = document.querySelector('#regionStepBadge') as HTMLElement;
const regionRelics = document.querySelector('#regionRelics') as HTMLElement;
const regionTitle = document.querySelector('#regionTitle') as HTMLElement;
const regionDescription = document.querySelector('#regionDescription') as HTMLElement;
const pressureHint = document.querySelector('#pressureHint') as HTMLElement;
const message = document.querySelector('#message') as HTMLElement;
const journalPanel = document.querySelector('#guidePanel') as HTMLElement;
const journalButton = document.querySelector('#journalButton') as HTMLButtonElement;
const journalBackdrop = document.querySelector('#journalBackdrop') as HTMLButtonElement;
const audioButton = document.querySelector('#audioButton') as HTMLButtonElement;
const restartButton = document.querySelector('#restartButton') as HTMLButtonElement;
const saveButton = document.querySelector('#saveButton') as HTMLButtonElement;
const continueButton = document.querySelector('#continueButton') as HTMLButtonElement;
const saveStatus = document.querySelector('#saveStatus') as HTMLElement;
const bestMoves = document.querySelector('#bestMoves') as HTMLElement;
const winCount = document.querySelector('#winCount') as HTMLElement;
const resultModal = document.querySelector('#resultModal') as HTMLElement;
const resultEyebrow = document.querySelector('#resultEyebrow') as HTMLElement;
const resultTitle = document.querySelector('#resultTitle') as HTMLElement;
const resultText = document.querySelector('#resultText') as HTMLElement;
const resultMoves = document.querySelector('#resultMoves') as HTMLElement;
const resultRelics = document.querySelector('#resultRelics') as HTMLElement;
const resultRegions = document.querySelector('#resultRegions') as HTMLElement;
const continueResultButton = document.querySelector('#continueResultButton') as HTMLButtonElement;
const playAgainButton = document.querySelector('#playAgainButton') as HTMLButtonElement;
const startModal = document.querySelector('#startModal') as HTMLElement;
const beginButton = document.querySelector('#beginButton') as HTMLButtonElement;
const continueStartButton = document.querySelector('#continueStartButton') as HTMLButtonElement;
let briefingOpen = true;

function getStorage(): Storage | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

const storage = getStorage();
const audio = new GameAudio(storage);

function closeJournalIfOpen() {
  if (journalPanel.dataset.open !== 'true') return;
  journalPanel.dataset.open = 'false';
  journalPanel.hidden = true;
  journalPanel.setAttribute('aria-hidden', 'true');
  journalButton.setAttribute('aria-expanded', 'false');
  journalBackdrop.hidden = true;
  document.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((button) => { button.disabled = false; });
}

function syncAudioButton() {
  const enabled = audio.isEnabled();
  audioButton.textContent = enabled ? 'Sound On' : 'Sound Off';
  audioButton.setAttribute('aria-pressed', String(enabled));
}

function syncRecord() {
  const record = readRecord(storage);
  bestMoves.textContent = record.bestMoves > 0 ? `${record.bestMoves} moves` : '—';
  winCount.textContent = `${record.wins} completed expedition${record.wins === 1 ? '' : 's'}`;
}

function syncResult() {
  const wasHidden = resultModal.hidden;
  const ended = state.status !== 'playing';
  resultModal.hidden = !ended;
  if (ended) startModal.hidden = true;
  if (!ended) {
    continueResultButton.hidden = true;
    return;
  }
  closeJournalIfOpen();
  const won = state.status === 'won';
  resultEyebrow.textContent = won ? 'Expedition Complete' : 'Expedition Lost';
  resultTitle.textContent = won ? 'Living Seed Reliquary Recovered' : 'The Temple Claimed This Run';
  const checkpointAvailable = !won && Boolean(loadCheckpoint(storage));
  resultText.textContent = won
    ? 'Every relic seed is secure. Your route is recorded—return and try to escape in fewer moves.'
    : checkpointAvailable
      ? 'Return to the last sanctuary or cleared-region entrance, or start a fresh expedition.'
      : 'No safe checkpoint is available. Start a fresh expedition and choose another route.';
  resultMoves.textContent = String(state.turn);
  resultRelics.textContent = `${state.campaignCollected} / ${state.campaignRelicGoal}`;
  resultRegions.textContent = `${state.regionsCleared.length} / ${CAMPAIGN_REGION_GOAL}`;
  continueResultButton.hidden = !checkpointAvailable;
  playAgainButton.textContent = won ? 'Start New Expedition' : 'Restart Expedition';
  if (wasHidden) {
    (checkpointAvailable ? continueResultButton : playAgainButton).focus();
  }
}

function syncHud() {
  const region = getRegion(state);
  const stageIndex = REGION_ORDER.indexOf(state.regionId) + 1;
  const surgeMoves = movesUntilSurge(state);
  const exitUnlocked = state.collected >= state.relicGoal;

  health.textContent = `${state.health} / ${state.maxHealth}`;
  healthChip.dataset.low = String(state.health <= 1);
  relics.textContent = `${state.campaignCollected} / ${state.campaignRelicGoal}`;
  wards.textContent = String(state.wards);
  tools.textContent = String(state.tools);
  guardians.textContent = String(state.guardians.length);
  regions.textContent = `${state.regionsCleared.length} / ${CAMPAIGN_REGION_GOAL}`;
  checkpoints.textContent = `${state.visitedCheckpoints.length} / ${state.checkpoints.length}`;
  danger.textContent = `${state.danger} / 10`;
  surgeMovesEl.textContent = String(surgeMoves);
  surgeChip.dataset.urgent = String(surgeMoves === 2);
  surgeChip.dataset.critical = String(surgeMoves <= 1);
  turns.textContent = String(state.turn);
  regionName.textContent = region.name;
  regionStepBadge.textContent = `${stageIndex} / ${CAMPAIGN_REGION_GOAL}`;
  regionRelics.textContent = exitUnlocked ? `${state.collected} / ${state.relicGoal} · OPEN` : `${state.collected} / ${state.relicGoal}`;
  regionRelics.dataset.unlocked = String(exitUnlocked);
  regionTitle.textContent = region.name;
  regionDescription.textContent = region.subtitle;
  pressureHint.textContent = `${region.pressureLabel} · next surge in ${surgeMoves} move${surgeMoves === 1 ? '' : 's'}`;
  message.textContent = state.message;
  restartButton.textContent = state.status === 'playing' ? 'Restart' : 'Play Again';
  saveButton.disabled = state.status !== 'playing';
  continueButton.disabled = !loadExpedition(storage);
  document.querySelectorAll<HTMLElement>('[data-region-step]').forEach((step) => {
    const id = step.dataset.regionStep as RegionId | undefined;
    if (!id) return;
    step.dataset.state = state.regionsCleared.includes(id) ? 'complete' : id === state.regionId ? 'current' : 'locked';
  });
  syncAudioButton();
  syncRecord();
  syncResult();
}

function renderState(cue?: AudioCue) {
  syncHud();
  sceneRef?.renderState(state, cue);
}

function persistState(label = 'Expedition saved') {
  if (state.status !== 'playing') return;
  const saved = saveExpedition(storage, state);
  saveStatus.textContent = saved ? label : 'Save unavailable in this browser';
  continueButton.disabled = !saved;
}

function persistCheckpoint(label: string) {
  if (state.status !== 'playing') return;
  const saved = saveCheckpoint(storage, state);
  if (saved) saveStatus.textContent = label;
}

function restartGame() {
  state = createGame();
  clearExpedition(storage);
  saveCheckpoint(storage, state);
  saveStatus.textContent = 'Checkpoint ready';
  renderState();
}

function continueGame() {
  const loaded = loadExpedition(storage);
  if (!loaded) {
    saveStatus.textContent = 'No saved expedition found';
    continueButton.disabled = true;
    return;
  }
  state = loaded;
  state.message = 'Latest autosave restored.';
  saveStatus.textContent = 'Autosave restored';
  renderState();
}

function continueFromCheckpoint() {
  const loaded = loadCheckpoint(storage);
  if (!loaded) {
    saveStatus.textContent = 'No sanctuary checkpoint found';
    continueResultButton.hidden = true;
    return;
  }
  state = loaded;
  state.message = 'Safe checkpoint restored. Choose a new route from here.';
  saveExpedition(storage, state);
  saveStatus.textContent = 'Safe checkpoint restored';
  renderState();
}

function finishRun(previousStatus: TempleState['status']) {
  if (previousStatus !== 'playing' || state.status === 'playing') return;
  if (state.status === 'won') {
    recordWin(storage, state.turn);
    clearExpedition(storage);
    saveStatus.textContent = 'Campaign complete';
    audio.play('win');
  } else {
    saveStatus.textContent = loadCheckpoint(storage) ? 'Safe checkpoint preserved' : 'No safe checkpoint available';
    audio.play('lose');
  }
}

function cueForMove(previous: TempleState, next: TempleState): AudioCue {
  if (previous.regionId !== next.regionId) return 'region';
  if (next.campaignCollected > previous.campaignCollected) return 'relic';
  if (next.tools > previous.tools) return 'tool';
  if (next.guardians.length < previous.guardians.length) return 'guardian';
  if (next.wards > previous.wards) return 'ward';
  if (next.visitedCheckpoints.length > previous.visitedCheckpoints.length) return 'checkpoint';
  if (next.health < previous.health || next.wards < previous.wards) return 'damage';
  return 'move';
}

function briefingIsOpen() {
  return briefingOpen && !startModal.hidden;
}

function setMoveControlsDisabled(disabled: boolean) {
  document.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((button) => { button.disabled = disabled; });
}

function syncStartModal() {
  const saved = Boolean(loadExpedition(storage));
  continueStartButton.hidden = !saved;
  startModal.hidden = !briefingOpen;
  if (briefingOpen) {
    closeJournalIfOpen();
    setMoveControlsDisabled(true);
    (saved ? continueStartButton : beginButton).focus();
  } else if (journalPanel.dataset.open !== 'true' && state.status === 'playing') {
    setMoveControlsDisabled(false);
  }
}

function dismissBriefing() {
  briefingOpen = false;
  syncStartModal();
}

function dispatch(action: GameAction | null) {
  if (!action) return;
  if (briefingIsOpen()) return;
  if (action.type === 'restart') { restartGame(); return; }
  if (state.status !== 'playing') return;
  const previous = structuredClone(state) as TempleState;
  const previousTurn = state.turn;
  const previousRegion = state.regionId;
  const previousCheckpointCount = state.visitedCheckpoints.length;
  const previousStatus = state.status;
  state = move(state, action.direction);
  let cue: AudioCue | undefined;
  if (state.turn !== previousTurn) {
    cue = cueForMove(previous, state);
    audio.play(cue);
  }
  if (state.turn !== previousTurn && state.status === 'playing') {
    persistState('Autosaved');
    if (previousRegion !== state.regionId) persistCheckpoint('Region checkpoint saved');
    else if (state.visitedCheckpoints.length > previousCheckpointCount) persistCheckpoint('Sanctuary saved');
  }
  finishRun(previousStatus);
  renderState(cue);
}

class TempleScene extends Phaser.Scene {
  private tileLayer!: Phaser.GameObjects.Container;
  private shadowGraphics!: Phaser.GameObjects.Graphics;
  private entityLayer!: Phaser.GameObjects.Container;
  private badgeGraphics!: Phaser.GameObjects.Graphics;
  private fxGraphics!: Phaser.GameObjects.Graphics;
  private player!: Phaser.GameObjects.Container;
  private wardRing!: Phaser.GameObjects.Arc;
  private playerSpriteGroup!: Phaser.GameObjects.Container;
  private pulsingObjects: Array<{ obj: Phaser.GameObjects.GameObject & { setScale(v: number): unknown; y: number }; baseY: number; baseScale: number; phase: number; ampY: number; ampScale: number }> = [];
  private lastRegionId: RegionId | null = null;
  private lastPlayer: { x: number; y: number } | null = null;
  private reducedMotion = false;
  private animPhase = 0;

  constructor() { super('temple'); }

  preload() {
    this.load.image('floor-a', `${ART_BASE}floor-a.webp`);
    this.load.image('floor-b', `${ART_BASE}floor-b.webp`);
    this.load.image('wall', `${ART_BASE}wall.webp`);
    this.load.image('hero-explorer', `${ART_BASE}hero-explorer.webp`);
    this.load.image('relic-seed', `${ART_BASE}relic-seed.webp`);
    this.load.image('ward-shield', `${ART_BASE}ward-shield.webp`);
    this.load.image('supply-kit', `${ART_BASE}supply-kit.webp`);
    this.load.image('guardian', `${ART_BASE}guardian.webp`);
    this.load.image('trap-spikes', `${ART_BASE}trap-spikes.webp`);
    this.load.image('sanctuary', `${ART_BASE}sanctuary.webp`);
    this.load.image('exit-locked', `${ART_BASE}exit-locked.webp`);
    this.load.image('exit-open', `${ART_BASE}exit-open.webp`);
  }

  create() {
    sceneRef = this;
    this.reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.tileLayer = this.add.container(0, 0).setDepth(0);
    this.shadowGraphics = this.add.graphics().setDepth(1);
    this.entityLayer = this.add.container(0, 0).setDepth(2);
    this.badgeGraphics = this.add.graphics().setDepth(3);
    this.fxGraphics = this.add.graphics().setDepth(5);
    this.player = this.createSeedExplorer();

    this.input.keyboard?.on('keydown', (event: KeyboardEvent) => {
      if (journalPanel.dataset.open === 'true' || briefingIsOpen()) return;
      const action = actionFromKeyboard(event);
      if (action?.type === 'move' && event.key.startsWith('Arrow')) {
        event.preventDefault();
      }
      dispatch(action);
    });

    this.renderState(state);
  }

  update(_time: number, delta: number) {
    if (this.reducedMotion || !this.player) return;
    this.animPhase += delta * 0.0038;
    if (this.playerSpriteGroup) {
      this.playerSpriteGroup.y = Math.sin(this.animPhase) * 2.1;
    }
    if (this.wardRing && this.wardRing.visible) {
      this.wardRing.setScale(1 + Math.sin(this.animPhase * 1.4) * 0.055);
    }
    for (const item of this.pulsingObjects) {
      if (!item.obj.active) continue;
      item.obj.y = item.baseY + Math.sin(this.animPhase * 1.15 + item.phase) * item.ampY;
      item.obj.setScale(item.baseScale * (1 + Math.sin(this.animPhase * 1.2 + item.phase) * item.ampScale));
    }
  }

  private createSeedExplorer() {
    const shadow = this.add.ellipse(0, 22, 38, 12, 0x030805, 0.62);
    this.wardRing = this.add.circle(0, 0, 29, 0xf2b949, 0.14).setStrokeStyle(2.8, 0xffe696, 0.92).setVisible(false);
    const sprite = this.add.image(0, -1, 'hero-explorer').setDisplaySize(TILE * 0.98, TILE * 0.98);
    this.playerSpriteGroup = this.add.container(0, 0, [sprite]);
    return this.add.container(0, 0, [shadow, this.wardRing, this.playerSpriteGroup]).setDepth(4);
  }

  private addGlowDisc(cx: number, cy: number, radius: number, color: number, alpha: number) {
    this.shadowGraphics.fillStyle(color, alpha * 0.42).fillCircle(cx, cy, radius * 1.16);
    this.shadowGraphics.fillStyle(color, alpha).fillCircle(cx, cy, radius * 0.78);
  }

  private addGroundShadow(cx: number, cy: number, rx = 38, ry = 12, alpha = 0.52) {
    this.shadowGraphics.fillStyle(0x030805, alpha).fillEllipse(cx, cy, rx, ry);
  }

  private addAnimatedSprite(key: string, cx: number, cy: number, displaySize: number, opts?: { ampY?: number; ampScale?: number; phase?: number; tint?: number }) {
    const img = this.add.image(cx, cy, key).setDisplaySize(displaySize, displaySize);
    if (opts?.tint) img.setTint(opts.tint);
    this.entityLayer.add(img);
    if (opts && ((opts.ampY ?? 0) > 0 || (opts.ampScale ?? 0) > 0)) {
      this.pulsingObjects.push({
        obj: img,
        baseY: cy,
        baseScale: img.scaleX,
        phase: opts.phase ?? 0,
        ampY: opts.ampY ?? 0,
        ampScale: opts.ampScale ?? 0
      });
    }
    return img;
  }

  private playFeedbackRing(next: TempleState, cue: AudioCue) {
    if (this.reducedMotion) return;
    const cx = next.player.x * TILE + TILE / 2;
    const cy = next.player.y * TILE + TILE / 2;
    const color = cue === 'damage' ? 0xf0655b : cue === 'relic' ? 0xffe985 : cue === 'checkpoint' ? 0x8ef0c0 : cue === 'guardian' ? 0xe1a6f5 : 0x9be5de;
    const ring = this.add.circle(cx, cy, 10, color, 0).setStrokeStyle(4, color, 0.95).setDepth(6);
    this.tweens.add({
      targets: ring,
      radius: 38,
      alpha: 0,
      duration: 290,
      ease: 'Cubic.Out',
      onComplete: () => ring.destroy()
    });
    if (cue === 'damage') {
      this.cameras.main.shake(120, 0.008);
    }
  }

  private positionPlayer(next: TempleState) {
    const x = next.player.x * TILE + TILE / 2;
    const y = next.player.y * TILE + TILE / 2;
    const changedRegion = this.lastRegionId !== null && this.lastRegionId !== next.regionId;
    const moved = this.lastPlayer !== null && (this.lastPlayer.x !== next.player.x || this.lastPlayer.y !== next.player.y);
    this.tweens.killTweensOf(this.player);
    this.wardRing.setVisible(next.wards > 0);
    if (!this.reducedMotion && moved && !changedRegion) {
      this.tweens.add({ targets: this.player, x, y, duration: 115, ease: 'Sine.Out' });
    } else {
      this.player.setPosition(x, y);
    }
    if (!this.reducedMotion && changedRegion) {
      this.cameras.main.flash(220, 232, 199, 102, false);
      this.player.setAlpha(0.25).setScale(0.75);
      this.tweens.add({ targets: this.player, alpha: 1, scale: 1, duration: 220, ease: 'Back.Out' });
    }
    this.lastRegionId = next.regionId;
    this.lastPlayer = { ...next.player };
  }

  renderState(next: TempleState, cue?: AudioCue) {
    if (!this.tileLayer || !this.entityLayer || !this.player) return;
    const regionTint = REGION_TINTS[next.regionId];
    const exitUnlocked = next.collected >= next.relicGoal;
    const surgeMoves = movesUntilSurge(next);

    this.tileLayer.removeAll(true);
    this.entityLayer.removeAll(true);
    this.shadowGraphics.clear();
    this.badgeGraphics.clear();
    this.fxGraphics.clear();
    this.pulsingObjects = [];

    // Pass 1: Floor & raised wall stone tiles
    for (let y = 0; y < next.height; y += 1) {
      for (let x = 0; x < next.width; x += 1) {
        const kind = tileKind(next, { x, y });
        const cx = x * TILE + TILE / 2;
        const cy = y * TILE + TILE / 2;

        if (kind === 'wall') {
          const wallImg = this.add.image(cx, cy, 'wall').setDisplaySize(TILE, TILE).setTint(regionTint.wall);
          this.tileLayer.add(wallImg);
          // Cast soft grounded wall shadow onto adjacent southern walkable floor tile
          if (y + 1 < next.height && tileKind(next, { x, y: y + 1 }) !== 'wall') {
            this.shadowGraphics.fillStyle(0x030805, 0.34).fillRect(x * TILE, (y + 1) * TILE, TILE, 10);
          }
        } else {
          const key = (x + y) % 2 === 0 ? 'floor-a' : 'floor-b';
          const floorImg = this.add.image(cx, cy, key).setDisplaySize(TILE, TILE).setTint(regionTint.floor);
          this.tileLayer.add(floorImg);
        }
      }
    }

    // Pass 2: Entities with grounded shadows, soft glows, and crisp silhouettes
    for (let y = 0; y < next.height; y += 1) {
      for (let x = 0; x < next.width; x += 1) {
        const kind = tileKind(next, { x, y });
        const cx = x * TILE + TILE / 2;
        const cy = y * TILE + TILE / 2;
        const phase = (x * 0.7 + y * 1.1);

        if (kind === 'relic') {
          this.addGlowDisc(cx, cy, 24, 0xffd75e, 0.24);
          this.addGroundShadow(cx, cy + 20, 30, 9, 0.45);
          this.addAnimatedSprite('relic-seed', cx, cy - 1, TILE * 0.84, { ampY: 2.2, phase });
        } else if (kind === 'hazard') {
          this.addGlowDisc(cx, cy + 3, 21, 0xd63e36, 0.14);
          this.addGroundShadow(cx, cy + 14, 46, 18, 0.42);
          this.addAnimatedSprite('trap-spikes', cx, cy, TILE * 0.9);
        } else if (kind === 'ward') {
          this.addGlowDisc(cx, cy, 22, 0xf2b544, 0.22);
          this.addGroundShadow(cx, cy + 20, 28, 9, 0.45);
          this.addAnimatedSprite('ward-shield', cx, cy - 1, TILE * 0.82, { ampY: 1.6, phase });
        } else if (kind === 'tool') {
          this.addGlowDisc(cx, cy, 21, 0x5bd4ca, 0.18);
          this.addGroundShadow(cx, cy + 20, 36, 10, 0.48);
          this.addAnimatedSprite('supply-kit', cx, cy - 1, TILE * 0.84);
        } else if (kind === 'guardian') {
          this.addGlowDisc(cx, cy, 26, 0xb852e8, 0.26);
          this.addGroundShadow(cx, cy + 22, 42, 12, 0.56);
          this.addAnimatedSprite('guardian', cx, cy - 1, TILE * 0.92, { ampY: 1.8, ampScale: 0.025, phase });
        } else if (kind === 'checkpoint') {
          const visited = next.visitedCheckpoints.some((point) => point.x === x && point.y === y);
          this.addGlowDisc(cx, cy, 25, visited ? 0x62db9e : 0x68e3ff, visited ? 0.16 : 0.24);
          this.addGroundShadow(cx, cy + 16, 48, 16, 0.44);
          this.addAnimatedSprite('sanctuary', cx, cy, TILE * 0.98, { tint: visited ? 0xb5e6c9 : undefined });
          if (visited) {
            this.badgeGraphics.fillStyle(0x133828, 0.92).fillCircle(cx + 18, cy - 18, 9);
            this.badgeGraphics.lineStyle(2, 0x8ef2b8, 1).strokeCircle(cx + 18, cy - 18, 9);
            this.badgeGraphics.lineStyle(2.2, 0xe8fff0, 1).beginPath()
              .moveTo(cx + 14, cy - 18).lineTo(cx + 17, cy - 15).lineTo(cx + 22, cy - 21)
              .strokePath();
          }
        } else if (kind === 'exit') {
          if (exitUnlocked) {
            this.addGlowDisc(cx, cy, 30, 0x7ef598, 0.34);
            this.addGroundShadow(cx, cy + 22, 48, 13, 0.5);
            this.addAnimatedSprite('exit-open', cx, cy - 2, TILE * 1.04, { ampScale: 0.035, phase: 0 });
          } else {
            this.addGlowDisc(cx, cy, 22, 0xe6ac47, 0.14);
            this.addGroundShadow(cx, cy + 22, 46, 13, 0.52);
            this.addAnimatedSprite('exit-locked', cx, cy - 2, TILE * 1.02);
          }
        }
      }
    }

    // Subtle atmospheric inner temple rim vignette + surge-imminent edge glow
    this.fxGraphics.lineStyle(6, 0x050e08, 0.32).strokeRect(3, 3, BOARD_W - 6, BOARD_H - 6);
    if (surgeMoves <= 1 && next.status === 'playing') {
      this.fxGraphics.lineStyle(7, 0xe85a4b, 0.62).strokeRect(3.5, 3.5, BOARD_W - 7, BOARD_H - 7);
    }

    this.positionPlayer(next);
    if (cue && cue !== 'move' && cue !== 'region') this.playFeedbackRing(next, cue);
  }
}

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: BOARD_W,
  height: BOARD_H,
  backgroundColor: '#12241a',
  pixelArt: false,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: TempleScene
});

audioButton.addEventListener('click', () => { audio.toggle(); syncAudioButton(); });
restartButton.addEventListener('click', () => { dismissBriefing(); restartGame(); });
playAgainButton.addEventListener('click', () => { dismissBriefing(); restartGame(); });
continueResultButton.addEventListener('click', continueFromCheckpoint);
saveButton.addEventListener('click', () => persistState());
continueButton.addEventListener('click', () => { dismissBriefing(); continueGame(); });
beginButton.addEventListener('click', () => { dismissBriefing(); restartGame(); });
continueStartButton.addEventListener('click', () => { dismissBriefing(); continueGame(); });
document.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((button) => button.addEventListener('click', () => dispatch(actionFromMoveControl(button.dataset.move))));

if (!loadCheckpoint(storage) && !loadExpedition(storage)) saveCheckpoint(storage, state);
syncHud();
syncStartModal();
