/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Fork: the discipline tabs the toolbars show — Data, then one tab per
 * discipline module (Fachmodul) the deployment has switched on.
 *
 * A module lives in its own folder (`fachmodule/<id>/modul.ts`) and is listed
 * twice: its id, name and feature text in `katalog.ts`, its tab content
 * below. Nothing outside `src/fachmodule/` changes when a module is added.
 *
 * Which modules are on is asked at render time (`isFeatureEnabled`), never at
 * import: the feature set is fixed only once the deployment config has been
 * applied, and a gate that ran earlier is an error there.
 */

import { isFeatureEnabled } from '@/lib/features';
import type { RibbonTabId } from '@/store';
import { DATA_TAB, type DisciplineTab } from '@/components/viewer/disciplines/definitions';
import { FACHMODULE, fachmodulFeatureId, type FachmodulId } from './katalog';
import type { FachmodulDefinition } from './types';
import { ARCHITEKTUR } from './architektur/modul';
import { AUTOMATION } from './automation/modul';
import { BRANDMELDEANLAGE } from './brandmeldeanlage/modul';
import { BRANDSCHUTZKONZEPT } from './brandschutzkonzept/modul';
import { INNENAUSBAU } from './innenausbau/modul';
import { SICHERHEITSTECHNIK } from './sicherheitstechnik/modul';

const DEFINITIONS: Readonly<Record<FachmodulId, FachmodulDefinition>> = {
  architektur: ARCHITEKTUR,
  automation: AUTOMATION,
  brandmeldeanlage: BRANDMELDEANLAGE,
  brandschutzkonzept: BRANDSCHUTZKONZEPT,
  innenausbau: INNENAUSBAU,
  sicherheitstechnik: SICHERHEITSTECHNIK,
};

/** One tab per module, in the catalogue's order. */
export const FACHMODUL_TABS: readonly (DisciplineTab & { id: FachmodulId })[] = FACHMODULE.map((info) => ({
  id: info.id,
  label: info.label,
  intro: info.intro,
  groups: DEFINITIONS[info.id].groups,
}));

/** Every discipline tab this build knows, whether switched on or not. */
export const DISCIPLINE_TABS: readonly DisciplineTab[] = [DATA_TAB, ...FACHMODUL_TABS];

function isShown(tab: DisciplineTab): boolean {
  return tab.id === 'data' || isFeatureEnabled(fachmodulFeatureId(tab.id));
}

/** The discipline tabs to render: Data and the modules that are switched on. */
export function visibleDisciplineTabs(): readonly DisciplineTab[] {
  return DISCIPLINE_TABS.filter(isShown);
}

/** The shown discipline tab with this id, or `null` for a base tab or a module that is off. */
export function disciplineTab(id: RibbonTabId): DisciplineTab | null {
  const tab = DISCIPLINE_TABS.find((candidate) => candidate.id === id);
  return tab && isShown(tab) ? tab : null;
}
