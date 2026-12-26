import { Routes, Route, Navigate } from 'react-router-dom';
import { lazy, Suspense } from 'react';

import MainLayout from '../components/layout/MainLayout';
import ProtectedRoute from '../components/common/ProtectedRoute';
import Login from '../pages/Login';
import NotFound from '../pages/NotFound';
import { useAuth } from '../context/useAuth';
import { ROUTES, STAFF_ROLES, homeFor } from '../utils/constants';

const Register = lazy(() => import('../pages/Register'));
const PatientPortal = lazy(() => import('../pages/PatientPortal'));
const DoctorSchedule = lazy(() => import('../pages/DoctorSchedule'));
const Dashboard = lazy(() => import('../pages/Dashboard'));
const PatientRegistration = lazy(() => import('../pages/PatientRegistration'));
const DoctorManagement = lazy(() => import('../pages/DoctorManagement'));
const AppointmentBooking = lazy(() => import('../pages/AppointmentBooking'));
const AiNotifications = lazy(() => import('../pages/AiNotifications'));
const NotificationHistory = lazy(() => import('../pages/NotificationHistory'));
const Analytics = lazy(() => import('../pages/Analytics'));
const Settings = lazy(() => import('../pages/Settings'));

const Home = () => {
  const { user } = useAuth();
  return <Navigate to={user ? homeFor(user.role) : ROUTES.LOGIN} replace />;
};

const AppRoutes = () => (
  <Suspense fallback={<div className="p-6 text-slate-500">Loading page…</div>}>
    <Routes>
      {/* Public */}
      <Route path={ROUTES.HOME} element={<Home />} />
      <Route path={ROUTES.LOGIN} element={<Login />} />
      <Route path={ROUTES.REGISTER} element={<Register />} />

      {/* Patients */}
      <Route element={<ProtectedRoute roles={['patient']} />}>
        <Route path={ROUTES.PATIENT_PORTAL} element={<PatientPortal />} />
      </Route>

      {/* Hospital staff, including doctors */}
      <Route element={<ProtectedRoute roles={STAFF_ROLES} />}>
        <Route element={<MainLayout />}>
          <Route path={ROUTES.MY_SCHEDULE}      element={<DoctorSchedule />} />
          <Route path={ROUTES.DASHBOARD}        element={<Dashboard />} />
          <Route path={ROUTES.PATIENTS}         element={<PatientRegistration />} />
          <Route path={ROUTES.DOCTORS}          element={<DoctorManagement />} />
          <Route path={ROUTES.APPOINTMENTS}     element={<AppointmentBooking />} />
          <Route path={ROUTES.AI_NOTIFICATIONS} element={<AiNotifications />} />
          <Route path={ROUTES.NOTIFICATIONS}    element={<NotificationHistory />} />
          <Route path={ROUTES.ANALYTICS}        element={<Analytics />} />
          <Route path={ROUTES.SETTINGS}         element={<Settings />} />
        </Route>
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  </Suspense>
);

export default AppRoutes;
