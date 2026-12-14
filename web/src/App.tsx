import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { LoginScreen } from './features/innlogging/LoginScreen';
import { RequireAuth } from './features/innlogging/RequireAuth';
import { RequireDriver } from './features/innlogging/RequireDriver';
import { RequireAdmin } from './features/innlogging/RequireAdmin';
import { RequireCleaner } from './features/innlogging/RequireCleaner';
import { CleanerScreen } from './features/renseri/CleanerScreen';
import { RoleHome } from './features/innlogging/RoleHome';
import { OrderDraftLayout } from './features/bestilling/OrderDraftLayout';
import { ChooseWashScreen } from './features/bestilling/ChooseWashScreen';
import { ChooseTimeScreen } from './features/bestilling/ChooseTimeScreen';
import { PlacementScreen } from './features/bestilling/PlacementScreen';
import { SummaryScreen } from './features/bestilling/SummaryScreen';
import { SubmittingScreen } from './features/bestilling/SubmittingScreen';
import { TrackOrderScreen } from './features/oversikt/TrackOrderScreen';
import { ProfileScreen } from './features/profil/ProfileScreen';
import { ReelsScreen } from './features/reels/ReelsScreen';
import { StopsScreen } from './features/sjafor/StopsScreen';
import { StopScreen } from './features/sjafor/StopScreen';
import { AdminLayout } from './features/admin/AdminLayout';
import { OverviewScreen } from './features/admin/OverviewScreen';
import { OrdersScreen } from './features/admin/OrdersScreen';
import { OrderScreen } from './features/admin/OrderScreen';
import { AreasScreen } from './features/admin/AreasScreen';

// Routes are the seam between the two halves:
//   /bestill/*  → person A (order flow)
//   /, /ordre/* → person B (home and tracking)
//   /reels, /profil → bottom navigation
//   /sjafor/*   → drivers and admins (the founders do both in the pilot)
//   /admin/*    → admins
//   /renseri    → the dry cleaner, and admins
export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/logg-inn" element={<LoginScreen />} />
        <Route element={<RequireAuth />}>
          <Route path="/" element={<RoleHome />} />
          <Route path="/ordre/:id" element={<TrackOrderScreen />} />
          <Route path="/reels" element={<ReelsScreen />} />
          <Route path="/profil" element={<ProfileScreen />} />
          <Route path="/bestill" element={<OrderDraftLayout />}>
            <Route index element={<ChooseWashScreen />} />
            <Route path="tid" element={<ChooseTimeScreen />} />
            <Route path="plassering" element={<PlacementScreen />} />
            <Route path="oppsummering" element={<SummaryScreen />} />
            <Route path="sender" element={<SubmittingScreen />} />
          </Route>
          <Route element={<RequireDriver />}>
            <Route path="/sjafor" element={<StopsScreen />} />
            <Route path="/sjafor/stopp/:id" element={<StopScreen />} />
          </Route>
          <Route element={<RequireCleaner />}>
            <Route path="/renseri" element={<CleanerScreen />} />
          </Route>
          <Route element={<RequireAdmin />}>
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<OverviewScreen />} />
              <Route path="ordre" element={<OrdersScreen />} />
              <Route path="ordre/:id" element={<OrderScreen />} />
              <Route path="omrader" element={<AreasScreen />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
