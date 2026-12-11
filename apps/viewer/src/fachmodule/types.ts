/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import type { DisciplineGroup } from '@/components/viewer/disciplines/definitions';
import type { FachmodulId } from './katalog';

/**
 * What a discipline module contributes: the groups of its ribbon tab. Its
 * name, intro and feature id come from `katalog.ts`, so the tab and the
 * deployment switch cannot disagree about what the module is called.
 */
export interface FachmodulDefinition {
  readonly id: FachmodulId;
  readonly groups: DisciplineGroup[];
}
