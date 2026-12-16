import type { ReactElement } from 'react';
import type { TabDef } from './components/BottomTabs.js';

// Paths are RELATIVE: the parent shell renders inside App's `path="*"`
// route, and an absolute child path does not match under a splat — every tab
// but the first would bounce off the catch-all in a redirect loop. Tab `to`
// values stay absolute, because NavLink needs a real URL.
import { Kids } from './screens/Kids.js';
import { Settings } from './screens/Settings.js';
import { Activities } from './screens/Activities.js';
import { Inbox } from './screens/Inbox.js';
import { InvoiceDetail } from './screens/InvoiceDetail.js';
import { Navigate } from 'react-router-dom';
import { Progress } from './screens/Progress.js';
import { JoinParent } from './screens/JoinParent.js';
import { Guide } from './screens/Guide.js';
import { Ideas } from './screens/Ideas.js';

export interface RouteDef { path: string; element: ReactElement }

export const PARENT_TABS: TabDef[] = [
  // an invoice and the kids' idea requests are opened from the inbox, so
  // their pages belong to that tab
  { to: '/inbox', labelKey: 'nav.inbox', icon: '📋', alsoActiveOn: ['/invoice/', '/ideas'] },
  { to: '/activities', labelKey: 'nav.activities', icon: '⭐' },
  { to: '/kids', labelKey: 'nav.kids', icon: '🧒' },
  // the weekly report, with the wallet and payouts inside
  { to: '/progress', labelKey: 'nav.progress', icon: '📈' },
  { to: '/settings', labelKey: 'nav.settings', icon: '⚙️' },
];

export const parentRoutes: RouteDef[] = [
  { path: 'inbox', element: <Inbox /> },
  { path: 'invoice/:invoiceId', element: <InvoiceDetail /> },
  { path: 'activities', element: <Activities /> },
  { path: 'kids', element: <Kids /> },
  // no tab: reached from the Inbox card and the push a kid's request sends
  { path: 'ideas', element: <Ideas /> },
  { path: 'progress', element: <Progress /> },
  // the old Pagos address lands on Progreso, where payouts now live
  { path: 'payouts', element: <Navigate to="/progress" replace /> },
  { path: 'settings', element: <Settings /> },
  { path: 'join', element: <JoinParent /> },
  // no tab: linked from the header on every screen
  { path: 'help', element: <Guide /> },
];
