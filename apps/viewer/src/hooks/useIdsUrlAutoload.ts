/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Load an IDS from the page URL and run it once a model is open.
 *
 *   ?ids=<url>                         an IDS file on an allowed host
 *   ?template=<id>&datadrop=<id>       shortcut for a SwissDD DataDrop:
 *                                      https://data-dictionary.ch/v1/ids/<template>/<datadrop>.ids
 *
 * The IDS is fetched on mount and shown in the validation panel. As soon as a
 * model has finished loading (dropped in by the user, or via `?model=`), the
 * validation runs once, so a link from the IG BIM&BS checker lands the user
 * one drag-and-drop away from the result.
 *
 * SECURITY: `?ids=` is attacker-controllable. Only same-origin URLs and the
 * hosts in `ALLOWED_IDS_HOSTS` are fetched, over https; anything else is
 * refused. An IDS is data only (parsed XML, no code), and it never leaves
 * the browser.
 */

import { useEffect, useRef } from 'react';
import { useViewerStore } from '@/store';
import { loadIdsContent } from '@/hooks/ids/loadIdsContent';

/** Hosts an `?ids=` link may point to besides this origin. */
export const ALLOWED_IDS_HOSTS = ['data-dictionary.ch', 'www.data-dictionary.ch'];

const SWISSDD_BASE = 'https://data-dictionary.ch/v1/ids/';
const SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;

/** The IDS URL this page asks for, or null. Exported for tests. */
export function idsUrlFromSearch(search: string, baseUrl: string): URL | null {
  const params = new URLSearchParams(search);
  const raw = params.get('ids');
  if (raw) {
    let url: URL;
    try {
      url = new URL(raw, baseUrl);
    } catch {
      return null;
    }
    const base = new URL(baseUrl);
    if (url.origin === base.origin) return url;
    if (url.protocol === 'https:' && ALLOWED_IDS_HOSTS.includes(url.hostname)) return url;
    return null;
  }
  const template = params.get('template');
  const datadrop = params.get('datadrop');
  if (template && datadrop && SEGMENT.test(template) && SEGMENT.test(datadrop)) {
    return new URL(`${template}/${datadrop}.ids`, SWISSDD_BASE);
  }
  return null;
}

function modelReady(): boolean {
  const s = useViewerStore.getState();
  return [...s.models.values()].some((m) => m.ifcDataStore) && !s.loading && !s.geometryStreamingActive;
}

export function useIdsUrlAutoload(): void {
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    const url = idsUrlFromSearch(window.location.search, window.location.href);
    if (!url) return;
    startedRef.current = true;

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    const run = async () => {
      const store = useViewerStore;
      store.getState().showWorkspacePanel('validation');
      store.getState().setIdsPanelVisible(true);
      let xml: string;
      try {
        const res = await fetch(url.href, { credentials: 'omit' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        xml = await res.text();
      } catch (err) {
        if (!cancelled) store.getState().setIdsError(`IDS konnte nicht geladen werden (${url.href}): ${(err as Error).message}`);
        return;
      }
      if (cancelled) return;
      await loadIdsContent(store, xml);
      if (cancelled || !store.getState().idsDocument) return;

      // Run once, as soon as a model is there.
      const tryRun = () => {
        if (!modelReady()) return false;
        store.getState().showWorkspacePanel('validation');
        store.getState().setIdsRunRequested(true);
        return true;
      };
      if (tryRun()) return;
      unsubscribe = store.subscribe(() => {
        if (tryRun()) {
          unsubscribe?.();
          unsubscribe = null;
        }
      });
    };
    void run();

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, []);
}
