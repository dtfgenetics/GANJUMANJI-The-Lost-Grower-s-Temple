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
  saveStatus.textContent = 'Fresh expedition · entrance checkpoint secured';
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

function dispatch(action: GameAction | null) {
  if (!action) return;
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
    if (previousRegion !== state.regionId) persistCheckpoint('Region entrance checkpoint secured');
    else if (state.visitedCheckpoints.length > previousCheckpointCount) persistCheckpoint('Sanctuary checkpoint secured');
  }
  finishRun(previousStatus);
  renderState(cue);
}

function shadeColor(hex: number, factor: number): number {
  const r = Math.min(255, Math.max(0, Math.round(((hex >> 16) & 0xff) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((hex >> 8) & 0xff) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((hex & 0xff) * factor)));
  return (r << 16) | (g << 8) | b;
}

class TempleScene extends Phaser.Scene {
  private bgGraphics!: Phaser.GameObjects.Graphics;
  private entityGraphics!: Phaser.GameObjects.Graphics;
  private fxGraphics!: Phaser.GameObjects.Graphics;
  private player!: Phaser.GameObjects.Container;
  private wardRing!: Phaser.GameObjects.Arc;
  private lastRegionId: RegionId | null = null;
  private lastPlayer: { x: number; y: number } | null = null;
  private reducedMotion = false;
  private bobPhase = 0;

  constructor() { super('temple'); }

  create() {
    sceneRef = this;
    this.reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.bgGraphics = this.add.graphics().setDepth(0);
    this.entityGraphics = this.add.graphics().setDepth(2);
    this.fxGraphics = this.add.graphics().setDepth(5);
    this.player = this.createSeedExplorer();

    this.input.keyboard?.on('keydown', (event: KeyboardEvent) => {
      if (journalPanel.dataset.open === 'true') return;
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
    this.bobPhase += delta * 0.004;
    const bobOffset = Math.sin(this.bobPhase) * 1.8;
    const sprite = this.player.getByName('bodyGroup') as Phaser.GameObjects.Container | null;
    if (sprite) sprite.y = bobOffset;
    if (this.wardRing && this.wardRing.visible) {
      this.wardRing.setScale(1 + Math.sin(this.bobPhase * 1.4) * 0.05);
    }
  }

  private createSeedExplorer() {
    const shadow = this.add.ellipse(0, 20, 34, 11, 0x050b07, 0.5);
    this.wardRing = this.add.circle(0, 0, 27, 0xe8b54c, 0.1).setStrokeStyle(2.5, 0xffe28a, 0.85).setVisible(false);
    const stem = this.add.rectangle(0, -22, 4, 11, 0x458042).setRotation(-0.08);
    const leafLeft = this.add.ellipse(-7, -28, 14, 7.5, 0x5ca655).setRotation(-0.42);
    const leafRight = this.add.ellipse(7, -29, 14, 7.5, 0x74c26b).setRotation(0.35);
    const leafShine = this.add.ellipse(6, -30, 8, 2.5, 0xb8f0aa, 0.65).setRotation(0.35);
    const body = this.add.ellipse(0, 2, 32, 40, 0xb47b4d).setStrokeStyle(3, 0x26180f);
    const bodyShade = this.add.ellipse(-4, 6, 18, 24, 0x8f5d35, 0.38);
    const belly = this.add.ellipse(4, 3, 16, 23, 0xdfad7b, 0.58);
    const eyeLeft = this.add.circle(-6, -3, 2.5, 0x15100c);
    const eyeRight = this.add.circle(6, -3, 2.5, 0x15100c);
    const glintL = this.add.circle(-5, -4, 0.9, 0xffffff, 0.9);
    const glintR = this.add.circle(7, -4, 0.9, 0xffffff, 0.9);
    const blushL = this.add.ellipse(-10, 2, 5, 3, 0xd97d6a, 0.35);
    const blushR = this.add.ellipse(10, 2, 5, 3, 0xd97d6a, 0.35);
    const smile = this.add.arc(0, 1, 6, 20, 160, false, 0x000000, 0).setStrokeStyle(2, 0x26180f);
    const bodyGroup = this.add.container(0, 0, [stem, leafLeft, leafRight, leafShine, body, bodyShade, belly, blushL, blushR, eyeLeft, eyeRight, glintL, glintR, smile]);
    bodyGroup.setName('bodyGroup');
    return this.add.container(0, 0, [shadow, this.wardRing, bodyGroup]).setDepth(4);
  }

  private drawWallTile(g: Phaser.GameObjects.Graphics, x: number, y: number, wallColor: number, accent: number) {
    const px = x * TILE;
    const py = y * TILE;
    const topColor = shadeColor(wallColor, 1.38);
    const faceColor = shadeColor(wallColor, 0.78);
    const edgeColor = shadeColor(wallColor, 1.72);

    // Base recess shadow
    g.fillStyle(0x050b07, 0.85).fillRect(px, py, TILE, TILE);
    // Lower stone face
    g.fillStyle(faceColor, 1).fillRoundedRect(px + 1, py + 12, TILE - 2, TILE - 13, 3);
    // Raised bevel cap
    g.fillStyle(topColor, 1).fillRoundedRect(px + 2, py + 2, TILE - 4, TILE - 14, 4);
    // Subtle carved highlight along top rim
    g.lineStyle(1.5, edgeColor, 0.42).strokeRoundedRect(px + 3, py + 3, TILE - 6, TILE - 16, 3);
    // Subtle brick seam
    g.lineStyle(1, shadeColor(wallColor, 0.55), 0.55).beginPath().moveTo(px + 4, py + TILE / 2 - 4).lineTo(px + TILE - 4, py + TILE / 2 - 4).strokePath();
    if ((x + y) % 3 === 0) {
      g.fillStyle(accent, 0.14).fillEllipse(px + 18, py + 16, 12, 6);
    }
  }

  private drawFloorTile(g: Phaser.GameObjects.Graphics, regionId: RegionId, x: number, y: number, floorColor: number, accent: number) {
    const px = x * TILE;
    const py = y * TILE;
    const cx = px + TILE / 2;
    const cy = py + TILE / 2;

    // Grout base
    g.fillStyle(shadeColor(floorColor, 0.55), 1).fillRect(px, py, TILE, TILE);
    // Main flagstone tile
    g.fillStyle(floorColor, 1).fillRoundedRect(px + 1.5, py + 1.5, TILE - 3, TILE - 3, 4);
    // Subtle inner top-left light edge
    g.lineStyle(1, shadeColor(floorColor, 1.28), 0.28).strokeRoundedRect(px + 3, py + 3, TILE - 6, TILE - 6, 3);

    // Region-specific carved motifs
    if (regionId === 'root_halls' && (x * 3 + y) % 5 === 0) {
      g.lineStyle(2, 0x5c8f58, 0.38).beginPath().moveTo(cx - 18, cy + 20).lineTo(cx - 6, cy + 7).lineTo(cx + 6, cy + 12).strokePath();
      g.fillStyle(0x74aa68, 0.35).fillEllipse(cx - 7, cy + 6, 11, 5.5);
      g.fillStyle(0x74aa68, 0.28).fillEllipse(cx + 5, cy + 12, 8, 4.5);
    } else if (regionId === 'sunken_archive' && (x + y * 2) % 4 === 0) {
      g.lineStyle(1.8, 0x89d6db, 0.28).strokeEllipse(cx, cy + 13, 32, 9);
      g.lineStyle(1.4, 0x89d6db, 0.22).strokeEllipse(cx, cy + 13, 18, 5);
    } else if (regionId === 'vault_heart' && (x + y) % 3 === 0) {
      g.lineStyle(1.6, accent, 0.26).strokeRect(cx - 9, cy - 9, 18, 18);
      g.fillStyle(accent, 0.26).fillCircle(cx, cy, 3.5);
    } else if (regionId === 'glasshouse_ruins' && (x * 2 + y) % 4 === 0) {
      g.lineStyle(1.6, 0xb6efc0, 0.24).beginPath().moveTo(cx - 18, cy + 16).lineTo(cx, cy - 16).lineTo(cx + 18, cy + 16).strokePath();
      g.fillStyle(0x82c48c, 0.24).fillEllipse(cx, cy + 10, 24, 8);
    } else if (regionId === 'seed_throne' && (x + y * 3) % 4 === 0) {
      g.lineStyle(1.6, accent, 0.28).strokeCircle(cx, cy, 12);
      g.lineStyle(1.2, accent, 0.18).strokeCircle(cx, cy, 20);
      g.fillStyle(accent, 0.28).fillCircle(cx, cy, 4);
    }
  }

  private drawRelic(g: Phaser.GameObjects.Graphics, cx: number, cy: number) {
    // Soft outer halo
    g.fillStyle(0xf0d267, 0.18).fillCircle(cx, cy, 25);
    g.lineStyle(2, 0xfff3b5, 0.55).strokeCircle(cx, cy, 20);
    // Ground shadow
    g.fillStyle(0x050b07, 0.45).fillEllipse(cx, cy + 15, 22, 7);
    // Seed-pod relic silhouette
    g.fillStyle(0xcfa132, 1).fillEllipse(cx, cy + 2, 20, 24);
    g.fillStyle(0xf5d976, 1).fillEllipse(cx - 2, cy, 14, 18);
    g.fillStyle(0xfff8d6, 0.85).fillEllipse(cx - 4, cy - 5, 5, 7);
    g.lineStyle(2.2, 0x5c3e08, 0.85).strokeEllipse(cx, cy + 2, 20, 24);
    // Sprout crown
    g.fillStyle(0x7fd470, 1).fillEllipse(cx - 4, cy - 13, 8, 4.5);
    g.fillStyle(0x9be68c, 1).fillEllipse(cx + 4, cy - 13, 8, 4.5);
  }

  private drawHazard(g: Phaser.GameObjects.Graphics, px: number, py: number, cx: number, cy: number) {
    // Recessed bronze danger plate
    g.fillStyle(0x1f0d0c, 0.9).fillRoundedRect(px + 8, py + 12, 48, 42, 7);
    g.lineStyle(2, 0x8e3a32, 0.72).strokeRoundedRect(px + 8, py + 12, 48, 42, 7);
    // Three sharp crimson/steel spikes
    g.fillStyle(0x9e3028, 1).fillTriangle(px + 13, py + 47, px + 21, py + 23, px + 29, py + 47);
    g.fillStyle(0xd95146, 1).fillTriangle(cx - 10, py + 48, cx, py + 15, cx + 10, py + 48);
    g.fillStyle(0x9e3028, 1).fillTriangle(px + 35, py + 47, px + 43, py + 23, px + 51, py + 47);
    // Metallic highlights on spike edges
    g.fillStyle(0xffc9b8, 0.75).fillTriangle(cx - 1, py + 17, cx + 2, py + 17, cx + 6, py + 44);
  }

  private drawWard(g: Phaser.GameObjects.Graphics, cx: number, cy: number) {
    g.fillStyle(0xe8ab3c, 0.16).fillCircle(cx, cy, 24);
    g.fillStyle(0x050b07, 0.4).fillEllipse(cx, cy + 16, 26, 7);
    // Ornate shield / resin amulet
    g.fillStyle(0xb97a1e, 1).fillRoundedRect(cx - 15, cy - 15, 30, 30, 8);
    g.fillStyle(0xe8ad44, 1).fillRoundedRect(cx - 11, cy - 11, 22, 22, 6);
    g.lineStyle(2.5, 0xffe696, 1).strokeRoundedRect(cx - 15, cy - 15, 30, 30, 8);
    // Inner glowing amber core
    g.fillStyle(0xfff4c4, 0.92).fillCircle(cx, cy - 1, 5.5);
    g.fillStyle(0x7a4b0b, 0.65).fillCircle(cx, cy - 1, 2.2);
  }

  private drawKit(g: Phaser.GameObjects.Graphics, px: number, py: number, cx: number) {
    g.fillStyle(0x5ec9c5, 0.14).fillCircle(cx, py + 32, 24);
    g.fillStyle(0x050b07, 0.42).fillEllipse(cx, py + 49, 32, 8);
    // Handle
    g.lineStyle(3.5, 0xc3f5f0, 1).strokeRoundedRect(cx - 9, py + 13, 18, 10, 3);
    // Satchel body
    g.fillStyle(0x3a8486, 1).fillRoundedRect(px + 13, py + 20, 38, 28, 6);
    g.fillStyle(0x56a8ab, 1).fillRoundedRect(px + 13, py + 20, 38, 13, 5);
    g.lineStyle(2.5, 0xbef5ef, 1).strokeRoundedRect(px + 13, py + 20, 38, 28, 6);
    // Brass clasp & botanical cross badge
    g.fillStyle(0xf0d680, 1).fillRect(cx - 5, py + 29, 10, 6);
    g.fillStyle(0xdcfcf7, 0.95).fillRect(cx - 2, py + 38, 4, 7);
    g.fillStyle(0xdcfcf7, 0.95).fillRect(cx - 5, py + 40, 10, 3);
  }

  private drawGuardian(g: Phaser.GameObjects.Graphics, cx: number, cy: number) {
    // Menacing aura
    g.fillStyle(0xa855d4, 0.18).fillCircle(cx, cy, 27);
    g.fillStyle(0x050b07, 0.5).fillEllipse(cx, cy + 20, 34, 9);
    // Outer runic ring
    g.lineStyle(2.5, 0xe1a6f5, 0.85).strokeCircle(cx, cy, 23);
    // Body
    g.fillStyle(0x4a2057, 1).fillCircle(cx, cy, 19);
    g.fillStyle(0x703482, 1).fillCircle(cx - 2, cy - 2, 14);
    // Glowing eye slit + vertical pupil
    g.fillStyle(0xfbe0ff, 1).fillEllipse(cx, cy, 24, 11);
    g.fillStyle(0xb642e0, 0.7).fillCircle(cx, cy, 5.5);
    g.fillStyle(0x1e0926, 1).fillEllipse(cx, cy, 4, 9);
    // Corner sigil pips
    g.fillStyle(0xf2c6ff, 0.9).fillCircle(cx, cy - 23, 2.5);
    g.fillStyle(0xf2c6ff, 0.9).fillCircle(cx, cy + 23, 2.5);
    g.fillStyle(0xf2c6ff, 0.9).fillCircle(cx - 23, cy, 2.5);
    g.fillStyle(0xf2c6ff, 0.9).fillCircle(cx + 23, cy, 2.5);
  }

  private drawCheckpoint(g: Phaser.GameObjects.Graphics, cx: number, cy: number, visited: boolean) {
    const rim = visited ? 0x7fd6ac : 0x9fe7ff;
    const pool = visited ? 0x2a6953 : 0x2c7894;
    const inner = visited ? 0x439c7b : 0x4ca9c7;
    g.fillStyle(rim, 0.16).fillCircle(cx, cy, 26);
    g.fillStyle(0x142426, 0.9).fillCircle(cx, cy, 23);
    g.fillStyle(pool, 1).fillCircle(cx, cy, 19);
    g.fillStyle(inner, 1).fillCircle(cx - 2, cy - 2, 13);
    g.lineStyle(3, rim, 0.95).strokeCircle(cx, cy, 21);
    if (visited) {
      g.lineStyle(3, 0xd8ffeb, 1).beginPath().moveTo(cx - 7, cy).lineTo(cx - 2, cy + 6).lineTo(cx + 8, cy - 6).strokePath();
    } else {
      // Shimmering spring plus rune
      g.fillStyle(0xdcf7ff, 0.92).fillRect(cx - 2, cy - 8, 4, 16);
      g.fillStyle(0xdcf7ff, 0.92).fillRect(cx - 8, cy - 2, 16, 4);
    }
  }

  private drawExit(g: Phaser.GameObjects.Graphics, px: number, py: number, cx: number, cy: number, accent: number, unlocked: boolean) {
    if (unlocked) {
      g.fillStyle(0x88f09c, 0.24).fillCircle(cx, cy, 30);
      g.fillStyle(accent, 0.35).fillRoundedRect(px + 6, py + 4, 52, 56, 12);
      g.fillStyle(0x2d6e43, 1).fillRoundedRect(px + 10, py + 8, 44, 48, 10);
      g.fillStyle(0x7be090, 0.92).fillRoundedRect(px + 15, py + 13, 34, 38, 8);
      g.fillStyle(0xe8ffd1, 0.95).fillEllipse(cx, cy, 16, 26);
      g.lineStyle(3.5, 0xfff3b0, 1).strokeRoundedRect(px + 10, py + 8, 44, 48, 10);
    } else {
      // Sealed bronze temple door with lock crossbars
      g.fillStyle(0x14120c, 0.9).fillRoundedRect(px + 9, py + 7, 46, 50, 9);
      g.fillStyle(shadeColor(accent, 0.42), 1).fillRoundedRect(px + 13, py + 11, 38, 42, 7);
      g.lineStyle(3, shadeColor(accent, 0.85), 0.85).strokeRoundedRect(px + 12, py + 10, 40, 44, 7);
      // Crossbars
      g.lineStyle(3, 0x2a1f10, 0.9).beginPath()
        .moveTo(px + 14, py + 24).lineTo(px + 50, py + 24)
        .moveTo(px + 14, py + 40).lineTo(px + 50, py + 40)
        .strokePath();
      // Dim keyhole seal
      g.fillStyle(0xfff0b0, 0.8).fillCircle(cx, cy - 2, 5);
      g.fillStyle(0x2a1f10, 0.9).fillCircle(cx, cy - 2, 2.2);
    }
  }

  private playFeedbackRing(next: TempleState, cue: AudioCue) {
    if (this.reducedMotion) return;
    const cx = next.player.x * TILE + TILE / 2;
    const cy = next.player.y * TILE + TILE / 2;
    const color = cue === 'damage' ? 0xf0655b : cue === 'relic' ? 0xffe985 : cue === 'checkpoint' ? 0x8ef0c0 : cue === 'guardian' ? 0xe1a6f5 : 0x9be5de;
    const ring = this.add.circle(cx, cy, 10, color, 0).setStrokeStyle(4, color, 0.95).setDepth(6);
    this.tweens.add({
      targets: ring,
      radius: 36,
      alpha: 0,
      duration: 280,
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
      this.tweens.add({ targets: this.player, x, y, duration: 110, ease: 'Sine.Out' });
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
    if (!this.bgGraphics || !this.entityGraphics || !this.player) return;
    const region = getRegion(next);
    const exitUnlocked = next.collected >= next.relicGoal;
    const surgeMoves = movesUntilSurge(next);

    this.bgGraphics.clear();
    this.entityGraphics.clear();
    this.fxGraphics.clear();

    for (let y = 0; y < next.height; y += 1) {
      for (let x = 0; x < next.width; x += 1) {
        const kind = tileKind(next, { x, y });
        const px = x * TILE;
        const py = y * TILE;
        const cx = px + TILE / 2;
        const cy = py + TILE / 2;
        const floorColor = (x + y) % 2 ? region.palette.floorA : region.palette.floorB;

        if (kind === 'wall') {
          this.drawWallTile(this.bgGraphics, x, y, region.palette.wall, region.palette.accent);
        } else {
          this.drawFloorTile(this.bgGraphics, next.regionId, x, y, floorColor, region.palette.accent);
        }

        if (kind === 'relic') this.drawRelic(this.entityGraphics, cx, cy);
        else if (kind === 'hazard') this.drawHazard(this.entityGraphics, px, py, cx, cy);
        else if (kind === 'ward') this.drawWard(this.entityGraphics, cx, cy);
        else if (kind === 'tool') this.drawKit(this.entityGraphics, px, py, cx);
        else if (kind === 'guardian') this.drawGuardian(this.entityGraphics, cx, cy);
        else if (kind === 'checkpoint') {
          const visited = next.visitedCheckpoints.some((point) => point.x === x && point.y === y);
          this.drawCheckpoint(this.entityGraphics, cx, cy, visited);
        } else if (kind === 'exit') {
          this.drawExit(this.entityGraphics, px, py, cx, cy, region.palette.accent, exitUnlocked);
        }
      }
    }

    // Subtle edge pulse when a temple surge is imminent (1 move left)
    if (surgeMoves <= 1 && next.status === 'playing') {
      this.fxGraphics.lineStyle(8, 0xe05d4e, 0.52).strokeRect(4, 4, BOARD_W - 8, BOARD_H - 8);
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
  backgroundColor: '#122018',
  pixelArt: false,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: TempleScene
});

audioButton.addEventListener('click', () => { audio.toggle(); syncAudioButton(); });
restartButton.addEventListener('click', restartGame);
playAgainButton.addEventListener('click', restartGame);
continueResultButton.addEventListener('click', continueFromCheckpoint);
saveButton.addEventListener('click', () => persistState());
continueButton.addEventListener('click', continueGame);
document.querySelectorAll<HTMLButtonElement>('[data-move]').forEach((button) => button.addEventListener('click', () => dispatch(actionFromMoveControl(button.dataset.move))));

if (!loadCheckpoint(storage) && !loadExpedition(storage)) saveCheckpoint(storage, state);
syncHud();
