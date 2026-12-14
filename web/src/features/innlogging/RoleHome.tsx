import { Navigate } from 'react-router';
import { canDrive } from '../../domain/profile';
import { HomeScreen } from '../oversikt/HomeScreen';
import { useMyRole } from './useMyRole';

/** The start page: admins to the overview, the dry cleaner to reception, drivers to today's route, customers home. */
export function RoleHome() {
  const role = useMyRole();
  if (role === undefined) return null;
  if (role === 'admin') return <Navigate to="/admin" replace />;
  if (role === 'renseri') return <Navigate to="/renseri" replace />;
  if (role !== null && canDrive(role)) return <Navigate to="/sjafor" replace />;
  return <HomeScreen />;
}
