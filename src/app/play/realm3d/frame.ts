/**
 * frame.ts: what the top-down engine tells the 3D view each frame (docs/handoff/realm-3d.md). The world, its rules, saves
 * and room server stay the engine's; the view only draws. Positions are the engine's own world px, feet on the ground.
 */
import type { Ground } from '../td/td-art';

/** Metres to one world px: a 16-px tile is 0.8 m, so a grown person is about 37 px tall. */
export const U = 1 / 20;
export const TILE_M = 16 * U;

export type FigureKind = 'hero' | 'peer' | 'keeper' | 'folk' | 'mob' | 'corpse';
export interface FigureIn {
  /** The engine's own object: the view remembers a body by it. */
  ref: object;
  kind: FigureKind;
  /** What it is: a creature's id, a keeper's id. */
  id: string;
  x: number; y: number;
  /** Which way it looks when it stands still (-1 left, 1 right on the old screen). */
  face: 1 | -1;
  /** Its life now: when it drops, it bleeds. */
  hp?: number;
  /** Counts up with each blow it strikes. */
  blow?: number;
}
/** A thing that stands in the world, by the engine's sprite key (`tree:oak:3`, `boulder-1`, `lamp`). */
export interface ThingIn { key: string; x: number; y: number }

/** A light a spell makes: where (world px), how high (m), its colour, strength 0–1, breadth (m), sparks a frame. */
export interface GlowIn { x: number; y: number; up: number; color: string; k: number; size: number; sparks: number }

export interface FrameIn {
  /** The view in iso px: its left and top, its size, and device px to one iso px. */
  cam: { x: number; y: number; w: number; h: number };
  /** Level id: a new one clears the stage. */
  level: string;
  ground(c: number, r: number): Ground;
  things: readonly ThingIn[];
  glows: readonly GlowIn[];
  figures: readonly FigureIn[];
  hero: { x: number; y: number };
  /** 0 noon … 1 deep night. */
  dark: number;
  /** Under the ground: no moon, the Keeper's light and what burns there. */
  under: boolean;
  time: number;
  dt: number;
}
