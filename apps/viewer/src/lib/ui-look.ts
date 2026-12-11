/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Fork: which look the viewer wears (`VITE_UI_LOOK`).
 *
 * - `classic` (default): the fork's v7.0 look and rail, kept over upstream's
 *   IFClite brand redesign — see `styles/classic-look.css`.
 * - `ifclite`: upstream's look unchanged.
 *
 * A build-time switch per deployment, like `VITE_BRAND`. Applied as
 * `<html data-ui-look>` so the CSS layer can key on it.
 */

export type UiLook = 'classic' | 'ifclite';

export const UI_LOOK: UiLook = import.meta.env.VITE_UI_LOOK === 'ifclite' ? 'ifclite' : 'classic';

/** Upstream's curated six-pin rail; the classic rail fills by height instead. */
export const CURATED_RAIL_ENABLED = UI_LOOK === 'ifclite';

export function applyUiLook(root: HTMLElement = document.documentElement): void {
  root.dataset.uiLook = UI_LOOK;
}
