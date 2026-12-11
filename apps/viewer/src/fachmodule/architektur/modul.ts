/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { Brush, PenLine, Ruler } from 'lucide-react';
import { EDITOR_ROLE_ID } from '@/lib/roles/disciplineRoles';
import { DOOR_NUMBERS, PLAN_2D, PLAN_3D, ROOM_TRIAGE } from '@/components/viewer/disciplines/definitions';
import type { FachmodulDefinition } from '../types';

/** Architektur: the building itself — plan, rooms and zones, levels. */
export const ARCHITEKTUR: FachmodulDefinition = {
  id: 'architektur',
  groups: [
    {
      label: 'Role',
      items: [
        {
          id: `role:${EDITOR_ROLE_ID}`,
          kind: 'action',
          label: 'Editor',
          tooltip: 'Das Referenzmodell bearbeiten — Räume, Klassen, Zonen. Voller Zugriff, bewusst gewählt',
          icon: PenLine,
          run: (s) => s.setActiveDisciplineSystemId(EDITOR_ROLE_ID),
          isActive: (s) => s.activeDisciplineSystemId === EDITOR_ROLE_ID,
        },
      ],
    },
    { label: 'Plan', items: [PLAN_2D, PLAN_3D] },
    {
      label: 'Rooms',
      items: [
        {
          id: 'zonePaint',
          kind: 'tool',
          tool: 'zonePaint',
          label: 'Zones',
          tooltip: 'Zonen anlegen und Räume hineinmalen (IfcZone)',
          icon: Brush,
          needsModel: true,
        },
        ROOM_TRIAGE,
        DOOR_NUMBERS,
      ],
    },
    {
      label: 'Levels',
      items: [
        {
          id: 'heights',
          kind: 'panel',
          panel: 'heights',
          label: 'Höhen & Lage',
          tooltip: 'Geschosskoten, Stockwerkshöhen und die geltenden Einheiten dieses Projekts',
          icon: Ruler,
        },
      ],
    },
  ],
};
