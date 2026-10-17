import type { BoKind, BoPayload, BoImportGroup } from "./backoffice";

export function normalizeHeader(value: string): string;
export function readBookmarkletTable(group?: BoImportGroup | "auto"): { headers: string[]; rows: string[][] };
export function detectColumns(payload: BoPayload): { accCol: number; amtCol: number };
export function guessKind(title: string): BoKind;
export function isFloatingRow(payload: BoPayload, row: string[], accCol: number): boolean;
export function filledDate(payload: BoPayload, row: string[]): string;
export function includeRow(payload: BoPayload, row: string[], kind: BoKind): boolean;