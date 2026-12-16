import type { ReactElement } from 'react';
import type { TabDef } from '../components/BottomTabs.js';
import { KidHome } from '../screens/kid/KidHome.js';
import { NewInvoice } from '../screens/kid/NewInvoice.js';
import { InvoiceNegotiation } from '../screens/kid/InvoiceNegotiation.js';
import { KidInvoices } from '../screens/kid/KidInvoices.js';
import { KidProfiles } from '../screens/kid/KidProfiles.js';
import { KidAvatar } from '../screens/kid/KidAvatar.js';
import { KidMap } from '../screens/kid/KidMap.js';
import { KidIdeas } from '../screens/kid/KidIdeas.js';

export interface RouteDef { path: string; element: ReactElement }

// Tasks 4, 5, 8 and 9 append here. Paths are RELATIVE: KidShell renders
// inside the parent route `/kid/*`, so '' is the kid home and 'new' is
// /kid/new. Tab `to` values stay absolute, because NavLink needs a real URL.
export const KID_TABS: TabDef[] = [
  // exact: /kid is a prefix of every kid page
  { to: '/kid', labelKey: 'kidNav.home', icon: '🏠', end: true },
  { to: '/kid/map', labelKey: 'kidNav.map', icon: '🗺️' },
  { to: '/kid/new', labelKey: 'kidNav.new', icon: '📷' },
  // an invoice is opened from this list, so its page belongs to this tab
  { to: '/kid/invoices', labelKey: 'kidNav.invoices', icon: '📋', alsoActiveOn: ['/kid/invoice/'] },
];

export const kidRoutes: RouteDef[] = [
  { path: '', element: <KidHome /> },
  { path: 'map', element: <KidMap /> },
  { path: 'new', element: <NewInvoice /> },
  { path: 'invoices', element: <KidInvoices /> },
  // no tab: reached from the history list
  { path: 'invoice/:invoiceId', element: <InvoiceNegotiation /> },
  // no tab: reached from the header's "switch kid" button
  { path: 'profiles', element: <KidProfiles /> },
  // no tab: reached by tapping your picture on the home screen
  { path: 'avatar', element: <KidAvatar /> },
  // no tab: reached from "✨ Más ideas" on the home screen and the map
  { path: 'ideas', element: <KidIdeas /> },
];
