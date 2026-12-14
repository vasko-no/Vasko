import { Link } from 'react-router';

type Props = { current: 'admin' | 'sjafor' | 'renseri' };

/** For admins only: in the pilot the founders are admin and driver, and look in on the dry cleaner's screen. */
export function RoleSwitch({ current }: Props) {
  return (
    <nav className="role-switch" aria-label="Bytt visning">
      <Link to="/admin" aria-current={current === 'admin' ? 'page' : undefined}>
        Admin
      </Link>
      <Link to="/sjafor" aria-current={current === 'sjafor' ? 'page' : undefined}>
        Sjåfør
      </Link>
      <Link to="/renseri" aria-current={current === 'renseri' ? 'page' : undefined}>
        Renseri
      </Link>
    </nav>
  );
}
