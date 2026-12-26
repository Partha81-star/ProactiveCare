import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  RiCalendarTodoLine, RiPhoneLine, RiCheckLine, RiCheckDoubleLine, RiCloseLine,
  RiStickyNoteLine, RiTranslate2, RiInformationLine,
} from 'react-icons/ri';
import { useAuth } from '../context/useAuth';
import Toast from '../components/common/Toast';
import { useToast } from '../components/common/useToast';
import LiveBadge from '../components/common/LiveBadge';
import { getMyAppointments, getMyProfile, setMyAvailability, updateMyAppointment } from '../services/portalService';
import { subscribeAppointments, subscribeEvents } from '../services/realtime';
import { ROUTES } from '../utils/constants';
import { ACTIVE_STATUSES, STATUS_STYLE, formatDate, formatTime, localDateString } from '../utils/format';

const FILTERS = ['Today', 'Upcoming', 'Past', 'All'];
const AVAILABILITY = ['On Duty', 'Off Duty', 'On Leave'];

const Stat = ({ label, value, color = 'text-slate-800' }) => (
  <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-xs">
    <p className={`text-xl font-bold ${color}`}>{value}</p>
    <p className="text-[11px] text-slate-400 font-medium mt-0.5">{label}</p>
  </div>
);

const DoctorSchedule = () => {
  const { user } = useAuth();
  const [profile, setProfile] = useState(null);
  const [appointments, setAppointments] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('Today');
  const [noteTarget, setNoteTarget] = useState(null);
  const [noteText, setNoteText] = useState('');
  const [busy, setBusy] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [toast, showToast] = useToast();
  const ownChanges = useRef(new Set());
  const doctorId = user?.doctor_id;

  const load = useCallback(async () => {
    if (!doctorId) return;
    try {
      const [me, mine] = await Promise.all([getMyProfile(), getMyAppointments()]);
      setProfile(me);
      setAppointments(mine);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, [doctorId]);

  useEffect(() => {
    // State is set after the awaited network response, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    return subscribeAppointments(load);
  }, [load]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  // Alert the doctor about bookings and cancellations made by others.
  useEffect(() => subscribeEvents((event) => {
    if (!doctorId || Number(event.doctor_id) !== Number(doctorId)) return;
    if (ownChanges.current.delete(event.appointment_id)) return; // the doctor's own action
    if (event.type === 'appointment.created') {
      showToast('info', `New booking: ${event.patient_name}, ${formatDate(event.time)} at ${formatTime(event.time)}`);
    } else if (event.type === 'appointment.updated' && ['Cancelled', 'Rescheduled'].includes(event.status)) {
      showToast('info', event.message);
    }
  }), [doctorId, showToast]);

  const today = localDateString(new Date(now));
  const visible = useMemo(() => {
    const list = appointments || [];
    const time = (a) => new Date(a.appointment_time).getTime();
    const active = (a) => ACTIVE_STATUSES.includes(a.status);
    if (filter === 'Today') return list.filter((a) => a.appointment_time.slice(0, 10) === today);
    if (filter === 'Upcoming') return list.filter((a) => time(a) >= now && active(a));
    if (filter === 'Past') return list.filter((a) => time(a) < now || !active(a)).reverse();
    return list;
  }, [appointments, filter, now, today]);

  const grouped = useMemo(() => visible.reduce((days, a) => {
    const day = a.appointment_time.slice(0, 10);
    (days[day] ||= []).push(a);
    return days;
  }, {}), [visible]);

  const stats = useMemo(() => {
    const list = appointments || [];
    const todays = list.filter((a) => a.appointment_time.slice(0, 10) === today && a.status !== 'Cancelled');
    return {
      today: todays.length,
      remaining: todays.filter((a) => ACTIVE_STATUSES.includes(a.status) && new Date(a.appointment_time).getTime() >= now).length,
      upcoming: list.filter((a) => ACTIVE_STATUSES.includes(a.status) && new Date(a.appointment_time).getTime() >= now).length,
      completed: list.filter((a) => a.status === 'Completed').length,
    };
  }, [appointments, now, today]);

  const change = async (appointment, data, message) => {
    setBusy(appointment.id);
    ownChanges.current.add(appointment.id);
    try {
      await updateMyAppointment(appointment.id, data);
      showToast('success', message);
      load();
    } catch (err) {
      ownChanges.current.delete(appointment.id);
      showToast('error', err.message);
    } finally {
      setBusy(null);
    }
  };

  const changeAvailability = async (availability) => {
    try {
      await setMyAvailability(availability);
      setProfile((p) => ({ ...p, doctor: { ...p.doctor, availability } }));
      showToast('success', availability === 'On Duty'
        ? 'You are on duty. Patients can book your open slots.'
        : `You are ${availability.toLowerCase()}. New bookings are paused.`);
    } catch (err) {
      showToast('error', err.message);
    }
  };

  if (!doctorId) {
    return (
      <div className="max-w-xl bg-white border border-slate-200 rounded-xl p-6 shadow-xs space-y-2">
        <h1 className="text-lg font-bold text-slate-800 flex items-center gap-2"><RiInformationLine className="text-blue-600" /> No doctor profile linked</h1>
        <p className="text-sm text-slate-500">
          This sign-in is not connected to a doctor in the roster. An administrator can give each doctor their own login
          from <Link to={ROUTES.DOCTORS} className="text-blue-600 font-semibold">Doctor Management</Link> → <b>Portal login</b>.
        </p>
      </div>
    );
  }

  const doctor = profile?.doctor;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <RiCalendarTodoLine className="text-blue-600" /> My Schedule <LiveBadge />
          </h1>
          <p className="text-slate-500 text-sm mt-0.5">{doctor ? `${doctor.name} · ${doctor.department}` : 'Loading profile…'}</p>
        </div>
        {doctor && (
          <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-1 shadow-xs" role="group" aria-label="Availability">
            {AVAILABILITY.map((option) => (
              <button key={option} onClick={() => option !== doctor.availability && changeAvailability(option)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-all
                  ${doctor.availability === option
                    ? option === 'On Duty' ? 'bg-green-600 text-white' : 'bg-amber-500 text-white'
                    : 'text-slate-500 hover:bg-slate-50'}`}>
                {option}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="Patients today" value={stats.today} />
        <Stat label="Still to see today" value={stats.remaining} color="text-blue-600" />
        <Stat label="Upcoming (all days)" value={stats.upcoming} color="text-indigo-600" />
        <Stat label="Completed visits" value={stats.completed} color="text-green-600" />
      </div>

      <div className="bg-white border border-slate-200 rounded-xl shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-slate-100">
          <div className="flex gap-1">
            {FILTERS.map((f) => (
              <button key={f} onClick={() => setFilter(f)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${filter === f ? 'bg-blue-50 text-blue-700' : 'text-slate-500 hover:bg-slate-50'}`}>
                {f}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-400">New bookings appear here instantly.</p>
        </div>

        {error && <p className="px-5 py-4 text-sm text-red-600">{error}</p>}
        {appointments === null && !error && <p className="px-5 py-8 text-center text-sm text-slate-400 animate-pulse">Loading schedule…</p>}
        {appointments && !visible.length && (
          <p className="px-5 py-10 text-center text-sm text-slate-400">
            {filter === 'Today' ? 'No appointments today.' : 'Nothing to show for this filter.'}
          </p>
        )}

        {Object.entries(grouped).map(([day, items]) => (
          <div key={day}>
            <p className="px-5 py-2 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 border-y border-slate-100">
              {day === today ? 'Today' : formatDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}
            </p>
            <div className="divide-y divide-slate-100">
              {items.map((a) => {
                const active = ACTIVE_STATUSES.includes(a.status);
                return (
                  <div key={a.id} className={`flex flex-wrap items-start gap-4 px-5 py-3 ${busy === a.id ? 'opacity-50' : ''}`}>
                    <div className="w-16 flex-shrink-0">
                      <p className="text-sm font-bold text-slate-800">{formatTime(a.appointment_time)}</p>
                      <p className="text-[10px] text-slate-400">#{a.id}</p>
                    </div>
                    <div className="flex-1 min-w-[200px] space-y-1">
                      <p className="text-sm font-semibold text-slate-800">{a.patient?.name || 'Patient'}</p>
                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
                        {a.patient?.phone && <a href={`tel:${a.patient.phone}`} className="flex items-center gap-1 hover:text-blue-600"><RiPhoneLine />{a.patient.phone}</a>}
                        {a.patient?.preferred_language && <span className="flex items-center gap-1"><RiTranslate2 />{a.patient.preferred_language}</span>}
                      </div>
                      {a.notes && <p className="text-xs text-slate-600 bg-slate-50 rounded px-2 py-1">{a.notes}</p>}
                      {a.patient?.medical_history && <p className="text-[11px] text-slate-400">History: {a.patient.medical_history}</p>}
                    </div>
                    <div className="flex flex-col items-end gap-2">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${STATUS_STYLE[a.status] || ''}`}>{a.status}</span>
                      <div className="flex gap-1">
                        {active && a.status !== 'Confirmed' && (
                          <button disabled={busy === a.id} onClick={() => change(a, { status: 'Confirmed' }, `Confirmed ${a.patient?.name}.`)}
                            className="flex items-center gap-1 px-2 py-1 rounded-md border border-green-200 text-[11px] font-semibold text-green-700 hover:bg-green-50">
                            <RiCheckLine /> Confirm
                          </button>
                        )}
                        {active && (
                          <button disabled={busy === a.id} onClick={() => change(a, { status: 'Completed' }, `Marked ${a.patient?.name} as seen.`)}
                            className="flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-50">
                            <RiCheckDoubleLine /> Complete
                          </button>
                        )}
                        {active && (
                          <button disabled={busy === a.id} onClick={() => { setNoteTarget(a); setNoteText(a.notes || ''); }}
                            title="Add note" className="px-2 py-1 rounded-md border border-slate-200 text-[11px] text-slate-500 hover:bg-slate-50">
                            <RiStickyNoteLine />
                          </button>
                        )}
                        {active && (
                          <button disabled={busy === a.id} onClick={() => change(a, { status: 'Cancelled' }, 'Appointment cancelled. The slot is open again.')}
                            title="Cancel" className="px-2 py-1 rounded-md border border-red-100 text-[11px] text-red-600 hover:bg-red-50">
                            <RiCloseLine />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {noteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-lg p-5 space-y-3">
            <h3 className="text-slate-800 font-bold text-sm">Note for {noteTarget.patient?.name}</h3>
            <textarea rows={4} maxLength={1000} value={noteText} onChange={(e) => setNoteText(e.target.value)} autoFocus
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-800 focus:outline-none focus:border-blue-500 resize-none" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setNoteTarget(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 text-xs font-semibold">Cancel</button>
              <button onClick={() => { change(noteTarget, { notes: noteText }, 'Note saved.'); setNoteTarget(null); }}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold">Save note</button>
            </div>
          </div>
        </div>
      )}
      <Toast toast={toast} />
    </div>
  );
};

export default DoctorSchedule;
