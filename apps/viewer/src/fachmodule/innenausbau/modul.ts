/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import {
  ADD_ELEMENT,
  PLAN_2D,
  PLAN_3D,
  PRODUCT_LIBRARY,
  ROOM_TRIAGE,
} from '@/components/viewer/disciplines/definitions';
import type { FachmodulDefinition } from '../types';

/**
 * Innenausbau: fit-out per room, planned from the rooms (IfcSpace) of the
 * architectural model.
 *
 * For now the tab gathers the tools the work starts with: the plan, clean
 * rooms to plan in, and furniture and appliances placed from the product
 * library. The room planner itself (kitchen, utility room, bathroom) comes
 * from ADMP Interiors and joins this tab as its own panel.
 */
export const INNENAUSBAU: FachmodulDefinition = {
  id: 'innenausbau',
  groups: [
    { label: 'Plan', items: [PLAN_2D, PLAN_3D] },
    { label: 'Rooms', items: [ROOM_TRIAGE] },
    { label: 'Furnishing', items: [ADD_ELEMENT, PRODUCT_LIBRARY] },
  ],
};
