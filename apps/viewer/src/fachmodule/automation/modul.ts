/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { ADD_ELEMENT, PRODUCT_LIBRARY, roleGroup } from '@/components/viewer/disciplines/definitions';
import type { FachmodulDefinition } from '../types';

/** Automation: primary plant and room automation. */
export const AUTOMATION: FachmodulDefinition = {
  id: 'automation',
  groups: [
    roleGroup('automation'),
    { label: 'Devices', items: [ADD_ELEMENT, PRODUCT_LIBRARY] },
  ],
};
