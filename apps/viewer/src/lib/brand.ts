/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Build-time brand of a deployment (`VITE_BRAND`).
 *
 * Unset: the fork as it is. `igbimbs`: the viewer of the IG BIM & Brandschutz
 * (ifc.bim-bs.ch). That build hides the fork's discipline registers and
 * names IFClite and its original in the status bar; which IFClite features
 * are on is set by the deployment config (`public/igbimbs/viewer-config.json`,
 * `VITE_VIEWER_CONFIG_URL`), not here.
 */

export type Brand = 'igbimbs';

export const BRAND: Brand | null = import.meta.env.VITE_BRAND === 'igbimbs' ? 'igbimbs' : null;

/** The fork's own registers and chips (discipline tabs, role chip, feature overview). */
export const SHOW_FORK_CHROME = BRAND === null;
