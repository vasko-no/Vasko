import { NavLink, Outlet, useNavigate } from 'react-router';
import { Logo } from '../../components/Logo';
import { RoleSwitch } from '../../components/RoleSwitch';
import { signOut } from '../../data/profile';
import './admin.css';

/** Desktop-first frame for the admin screens: logo, sections, the switch to the driver view and log out. */
export function AdminLayout() {
  const navigate = useNavigate();
  const logOut = () => void signOut().then(() => navigate('/logg-inn', { replace: true }));

  return (
    <div className="admin">
      <header className="admin__bar">
        <Logo />
        <nav className="admin__nav" aria-label="Admin">
          <NavLink to="/admin" end>
            Oversikt
          </NavLink>
          <NavLink to="/admin/ordre">Ordre</NavLink>
          <NavLink to="/admin/omrader">Områder</NavLink>
        </nav>
        <div className="admin__bar-end">
          <RoleSwitch current="admin" />
          <button type="button" className="admin__logout" onClick={logOut}>
            Logg ut
          </button>
        </div>
      </header>
      <main className="admin__main">
        <Outlet />
      </main>
    </div>
  );
}
