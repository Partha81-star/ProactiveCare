import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  RiHospitalLine, RiLogoutBoxRLine, RiCalendarCheckLine, RiStethoscopeLine,
  RiCloseCircleLine, RiCalendarEventLine, RiArrowGoBackLine, RiTimeLine,
} from 'react-icons/ri';
import { useAuth } from '../context/useAuth';
import SlotPicker from '../components/booking/SlotPicker';
import Toast from '../components/common/Toast';
import { useToast } from '../components/common/useToast';
import LiveBadge from '../components/common/LiveBadge';
import {
  bookMyAppointment, getMyAppointments, getPortalDoctors, updateMyAppointment,
} from '../services/portalService';
import { subscribeAppointments, subscribeEvents } from '../services/realtime';
import { ROUTES } from '../utils/constants';
import {
  ACTIVE_STATUSES, STATUS_STYLE, addDays, formatDate, formatTime, initialsOf,
  localDateString, newRequestKey, slotLabel,
} from '../utils/format';

const DAYS_SHOWN = 14;
const AVAILABILITY_STYLE = {
  'On Duty': 'bg-green-50 text-green-700 border-green-200',
  'Off Duty': 'bg-slate-100 text-slate-500 border-slate-200',
  'On Leave': 'bg-amber-50 text-amber-700 border-amber-200',
};

const Section = ({ step, title, children }) => (
  <div className="space-y-3">
    <h3 className="flex items-center gap-2 text-xs font-bold text-slate-600 uppercase tracking-wider">
      <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px]">{step}</span>
      {title}
    </h3>
    {children}
  </div>
);

const PatientPortal = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [doctors, setDoctors] = useState([]);
  const [appointments, setAppointments] = useState(null);
  const [dept, setDept] = useState('All');
  const [doctorId, setDoctorId] = useState(null);
  const [days] = useState(() => Array.from({ length: DAYS_SHOWN }, (_, i) => localDateString(addDays(new Date(), i))));
  const [date, setDate] = useState(() => days[0]);
  const [time, setTime] = useState('');
  const [notes, setNotes] = useState('');
  const [reschedule, setReschedule] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [toast, showToast] = useToast();
  const requestKey = useRef(null);
  const ownChangeAt = useRef(0);
  const bookingPanel = useRef(null);

  const load = useCallback(async () => {
    try {
      const [doctorRows, mine] = await Promise.all([getPortalDoctors(), getMyAppointments()]);
      setDoctors(doctorRows);
      setAppointments(mine);
    } catch (error) {
      showToast('error', error.message);
    }
  }, [showToast]);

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

  // Tell the patient when the doctor or reception changes their booking.
  useEffect(() => subscribeEvents((event) => {
    const mine = event.patient_id && event.patient_id === user?.patient_id;
    if (mine && event.type === 'appointment.updated' && Date.now() - ownChangeAt.current > 4000) {
      showToast('info', `Your appointment with ${event.doctor_name} on ${formatDate(event.time)} is now ${event.status}.`);
    }
  }), [user?.patient_id, showToast]);

  const departments = useMemo(() => ['All', ...new Set(doctors.map((d) => d.department))], [doctors]);
  const visibleDoctors = doctors.filter((d) => dept === 'All' || d.department === dept);
  const doctor = doctors.find((d) => d.id === doctorId);

  const { upcoming, history } = useMemo(() => {
    const list = appointments || [];
    const isUpcoming = (a) => ACTIVE_STATUSES.includes(a.status) && new Date(a.appointment_time).getTime() >= now;
    return {
      upcoming: list.filter(isUpcoming),
      history: list.filter((a) => !isUpcoming(a)).reverse(),
    };
  }, [appointments, now]);

  const chooseDoctor = (id) => { setDoctorId(id); setTime(''); requestKey.current = null; };
  const chooseDate = (value) => { setDate(value); setTime(''); requestKey.current = null; };

  const startReschedule = (appointment) => {
    setReschedule(appointment);
    setDoctorId(appointment.doctor?.id ?? null);
    setDate(appointment.appointment_time.slice(0, 10));
    setTime('');
    bookingPanel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const submit = async () => {
    if (!doctor || !time || saving) return;
    setSaving(true);
    const appointmentTime = `${date}T${time}:00`;
    try {
      if (reschedule) {
        ownChangeAt.current = Date.now();
        await updateMyAppointment(reschedule.id, { appointment_time: appointmentTime });
        showToast('success', `Moved to ${formatDate(date)} at ${slotLabel(time)}.`);
        setReschedule(null);
      } else {
        requestKey.current ??= newRequestKey();
        await bookMyAppointment({
          doctor_id: doctor.id, appointment_time: appointmentTime,
          notes: notes.trim() || undefined, idempotency_key: requestKey.current,
        });
        requestKey.current = null;
        setNotes('');
        showToast('success', `Booked with ${doctor.name} on ${formatDate(date)} at ${slotLabel(time)}.`);
      }
      setTime('');
      load();
    } catch (error) {
      showToast('error', error.message);
    } finally {
      setSaving(false);
    }
  };

  const confirmCancel = async () => {
    const target = cancelTarget;
    setCancelTarget(null);
    try {
      ownChangeAt.current = Date.now();
      await updateMyAppointment(target.id, { status: 'Cancelled' });
      showToast('success', 'Appointment cancelled. The slot is free for other patients.');
      load();
    } catch (error) {
      showToast('error', error.message);
    }
  };

  const signOut = () => { logout(); navigate(ROUTES.LOGIN); };
  const next = upcoming[0];

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-10 bg-white border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center gap-3">
          <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
            <RiHospitalLine className="text-white" />
          </div>
          <div className="leading-tight">
            <p className="text-slate-800 font-bold text-sm">Proactive Care</p>
            <p className="text-slate-500 text-[10.5px]">Patient portal</p>
          </div>
          <LiveBadge />
          <div className="flex-1" />
          <div className="hidden sm:flex items-center gap-2">
            <div className="w-7 h-7 rounded-md bg-blue-100 text-blue-600 flex items-center justify-center font-bold text-xs">
              {initialsOf(user?.name)}
            </div>
            <span className="text-xs font-semibold text-slate-700">{user?.name}</span>
          </div>
          <button onClick={signOut} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-red-600 hover:bg-red-50">
            <RiLogoutBoxRLine /> Sign out
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">Hello, {user?.name?.split(' ')[0]}</h1>
          <p className="text-slate-500 text-sm mt-0.5">
            {next
              ? <>Your next visit: <b className="text-slate-700">{next.doctor?.name}</b> on {formatDate(next.appointment_time)} at {formatTime(next.appointment_time)}.</>
              : 'Book a visit with any of our doctors. Open times update live.'}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
          {/* Booking */}
          <section ref={bookingPanel} className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-6 scroll-mt-20">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="flex items-center gap-2 text-slate-800 font-semibold text-sm">
                <RiCalendarCheckLine className="text-blue-600" />
                {reschedule ? `Reschedule appointment #${reschedule.id}` : 'Book an appointment'}
              </h2>
              {reschedule && (
                <button onClick={() => { setReschedule(null); setTime(''); }}
                  className="flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-700">
                  <RiArrowGoBackLine /> Back to new booking
                </button>
              )}
            </div>

            <Section step={1} title="Choose a doctor">
              {!reschedule && (
                <div className="flex flex-wrap gap-1.5">
                  {departments.map((d) => (
                    <button key={d} onClick={() => setDept(d)}
                      className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-all
                        ${dept === d ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:border-blue-300'}`}>
                      {d}
                    </button>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
                {(reschedule ? doctors.filter((d) => d.id === doctorId) : visibleDoctors).map((d) => (
                  <button key={d.id} onClick={() => !reschedule && chooseDoctor(d.id)}
                    className={`flex items-center gap-3 p-2.5 rounded-lg border text-left transition-all
                      ${d.id === doctorId ? 'border-blue-500 bg-blue-50 ring-1 ring-blue-500' : 'border-slate-200 hover:border-blue-300'}`}>
                    <div className="w-9 h-9 rounded-md bg-slate-100 text-slate-600 flex items-center justify-center font-bold text-xs flex-shrink-0">
                      {initialsOf(d.name)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-slate-800 truncate">{d.name}</p>
                      <p className="text-[11px] text-slate-400 truncate">{d.department}</p>
                    </div>
                    <span className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded border ${AVAILABILITY_STYLE[d.availability] || AVAILABILITY_STYLE['Off Duty']}`}>
                      {d.availability}
                    </span>
                  </button>
                ))}
                {!doctors.length && <p className="text-xs text-slate-400">No doctors are registered yet.</p>}
              </div>
            </Section>

            <Section step={2} title="Pick a day">
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {days.map((d, i) => (
                  <button key={d} onClick={() => chooseDate(d)}
                    className={`flex-shrink-0 w-14 py-1.5 rounded-lg border text-center transition-all
                      ${d === date ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-600 hover:border-blue-300'}`}>
                    <span className="block text-[10px] font-semibold uppercase">{i === 0 ? 'Today' : formatDate(d, { weekday: 'short' })}</span>
                    <span className="block text-sm font-bold">{formatDate(d, { day: 'numeric' })}</span>
                    <span className="block text-[10px]">{formatDate(d, { month: 'short' })}</span>
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-500">
                Or another date:
                <input type="date" value={date} min={days[0]} onChange={(e) => e.target.value && chooseDate(e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-700 focus:outline-none focus:border-blue-500" />
              </label>
            </Section>

            <Section step={3} title="Pick a time">
              <SlotPicker doctorId={doctorId} date={date} value={time} onChange={setTime}
                onTaken={() => showToast('error', 'Someone just booked the time you picked. Please choose another.')} />
            </Section>

            {!reschedule && (
              <Section step={4} title="Reason for visit (optional)">
                <textarea rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)}
                  placeholder="Symptoms, follow-up, or anything the doctor should know"
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-500 focus:bg-white resize-none" />
              </Section>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
              <p className="text-xs text-slate-500">
                {doctor && time
                  ? <><b className="text-slate-700">{doctor.name}</b> · {formatDate(date)} · {slotLabel(time)}</>
                  : 'Select a doctor, day and time.'}
              </p>
              <button onClick={submit} disabled={!doctor || !time || saving}
                className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition-all disabled:opacity-40 disabled:cursor-not-allowed">
                {saving ? 'Saving…' : reschedule ? 'Confirm new time' : 'Book appointment'}
              </button>
            </div>
          </section>

          {/* My appointments */}
          <section className="lg:col-span-2 space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3">
              <h2 className="flex items-center gap-2 text-slate-800 font-semibold text-sm border-b border-slate-100 pb-3">
                <RiCalendarEventLine className="text-blue-600" /> Upcoming appointments
              </h2>
              {appointments === null && <p className="text-xs text-slate-400 animate-pulse">Loading…</p>}
              {appointments && !upcoming.length && <p className="text-xs text-slate-400">No upcoming appointments.</p>}
              {upcoming.map((a) => (
                <div key={a.id} className={`rounded-lg border p-3 space-y-2 ${reschedule?.id === a.id ? 'border-blue-400 bg-blue-50/40' : 'border-slate-200'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-800 flex items-center gap-1.5"><RiStethoscopeLine className="text-slate-400" />{a.doctor?.name}</p>
                      <p className="text-[11px] text-slate-400">{a.doctor?.department} · Ref #{a.id}</p>
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${STATUS_STYLE[a.status] || ''}`}>{a.status}</span>
                  </div>
                  <p className="text-xs text-slate-700 flex items-center gap-1.5">
                    <RiTimeLine className="text-slate-400" /> {formatDate(a.appointment_time)} at {formatTime(a.appointment_time)}
                  </p>
                  <div className="flex gap-2 pt-1">
                    <button onClick={() => startReschedule(a)}
                      className="px-3 py-1 rounded-md border border-slate-200 text-[11px] font-semibold text-slate-600 hover:bg-slate-50">
                      Reschedule
                    </button>
                    <button onClick={() => setCancelTarget(a)}
                      className="px-3 py-1 rounded-md border border-red-100 text-[11px] font-semibold text-red-600 hover:bg-red-50">
                      Cancel
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {history.length > 0 && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-2">
                <h2 className="text-slate-800 font-semibold text-sm border-b border-slate-100 pb-3">Past &amp; cancelled</h2>
                {history.slice(0, 10).map((a) => (
                  <div key={a.id} className="flex items-center justify-between gap-2 text-xs py-1">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-700 truncate">{a.doctor?.name}</p>
                      <p className="text-[11px] text-slate-400">{formatDate(a.appointment_time)} · {formatTime(a.appointment_time)}</p>
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${STATUS_STYLE[a.status] || ''}`}>{a.status}</span>
                  </div>
                ))}
              </div>
            )}
            <p className="text-[11px] text-slate-400 px-1">
              For emergencies call your local emergency number. This portal is for appointments only.
            </p>
          </section>
        </div>
      </main>

      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40">
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl shadow-lg p-6 text-center space-y-4">
            <RiCloseCircleLine className="text-red-600 text-3xl mx-auto" />
            <div>
              <h3 className="text-slate-800 font-bold text-base">Cancel this appointment?</h3>
              <p className="text-slate-500 text-xs mt-1">
                {cancelTarget.doctor?.name} · {formatDate(cancelTarget.appointment_time)} at {formatTime(cancelTarget.appointment_time)}
              </p>
            </div>
            <div className="flex gap-2 justify-center">
              <button onClick={() => setCancelTarget(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold">Keep it</button>
              <button onClick={confirmCancel} className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold">Cancel appointment</button>
            </div>
          </div>
        </div>
      )}
      <Toast toast={toast} />
    </div>
  );
};

export default PatientPortal;
