/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { Waypoints } from 'lucide-react';
import { COMPARTMENTS, DOOR_NUMBERS } from '@/components/viewer/disciplines/definitions';
import type { FachmodulDefinition } from '../types';

/**
 * Brandschutzkonzept: the fire-safety concept — compartments, escape routes
 * and what they require. The detection installation that serves it is the
 * Brandmeldeanlage module.
 */
export const BRANDSCHUTZKONZEPT: FachmodulDefinition = {
  id: 'brandschutzkonzept',
  groups: [
    { label: 'Compartments', items: [COMPARTMENTS] },
    {
      label: 'Escape',
      items: [
        {
          id: 'spaceGraph',
          kind: 'toggle',
          label: 'SpatialGraph',
          ribbonLabel: 'Spatial­Graph',
          tooltip: 'Räume als Punkte, Türen als Linien, dazu die Anzahl Türen bis ins Sichere — die Grundlage von Fluchtwegen und Türnummern, sichtbar gemacht',
          icon: Waypoints,
          needsModel: true,
          read: (s) => s.showSpaceGraph,
          write: (s, next) => s.setShowSpaceGraph(next),
        },
        DOOR_NUMBERS,
      ],
    },
  ],
};
