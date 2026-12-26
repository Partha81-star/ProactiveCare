import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/useAuth';
import { ROUTES, homeFor } from '../../utils/constants';

/** Requires a signed-in user; with `roles`, sends other roles to their own home. */
const ProtectedRoute = ({ roles }) => {
  const { user } = useAuth();
  if (!user) return <Navigate to={ROUTES.LOGIN} replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return <Outlet />;
};

export default ProtectedRoute;
