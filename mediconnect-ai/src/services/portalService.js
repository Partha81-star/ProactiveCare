import api from './api';

/**
 * PORTAL SERVICE — self-service endpoints for patients and doctors.
 * Staff can also read doctors and live slot availability through these.
 */

export const registerPatientAccount = (data) => api.post('/portal/register', data);
export const getMyProfile = () => api.get('/portal/me');
export const getPortalDoctors = () => api.get('/portal/doctors');

/** Live 30-minute slots for one doctor and day: { slots: [{ time: 'HH:MM', label, status, available }] }. */
export const getDoctorSlots = (doctorId, date) =>
  api.get(`/portal/doctors/${doctorId}/slots`, { params: { date } });

/** Patients: own appointments. Doctors: own schedule (with patient details). */
export const getMyAppointments = () => api.get('/portal/appointments');

export const bookMyAppointment = (data) => api.post('/portal/appointments', data);

/** Patients: { status: 'Cancelled' } or { appointment_time }. Doctors: { status, notes }. */
export const updateMyAppointment = (id, data) => api.patch(`/portal/appointments/${id}`, data);

export const setMyAvailability = (availability) => api.patch('/portal/availability', { availability });

/** Admin only: create or reset a doctor's portal password (their email is the username). */
export const setDoctorLogin = (doctorId, password) => api.put(`/doctors/${doctorId}/login`, { password });
export const removeDoctorLogin = (doctorId) => api.delete(`/doctors/${doctorId}/login`);
