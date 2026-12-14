import { Navigate, Outlet } from 'react-router';
import { canUseCleaner } from '../../domain/profile';
import { useMyRole } from './useMyRole';

/** The dry cleaner's screen. Only routing: every cleaner function in the database checks the role too. */
export function RequireCleaner() {
  const role = useMyRole();
  if (role === undefined) return null;
  if (role === null || !canUseCleaner(role)) return <Navigate to="/" replace />;
  return <Outlet />;
}
