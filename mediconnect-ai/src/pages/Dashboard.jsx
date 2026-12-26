import { subscribeAppointments } from '../services/realtime';
import { useCallback, useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAllPatients } from '../services/patientService';
import { getAllAppointments } from '../services/appointmentService';
import { getAllNotifications } from '../services/notificationService';
import {
  RiUserHeartLine, RiCalendarCheckLine, RiMessageLine,
  RiTimeLine, RiUserAddLine, RiFileListLine, RiCalendarLine, RiDownloadLine, RiPulseLine,
} from 'react-icons/ri';
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts';
import { ROUTES } from '../utils/constants';
import LiveBadge from '../components/common/LiveBadge';
import { ACTIVE_STATUSES, addDays, formatDate, formatTime, initialsOf, localDateString } from '../utils/format';

const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;

function downloadAppointmentsCsv(appointments) {
  const header = ['ID', 'Patient', 'Phone', 'Doctor', 'Department', 'Date', 'Time', 'Status', 'Notes'];
  const rows = appointments.map((a) => [
    a.id, a.patient?.name, a.patient?.phone, a.doctor?.name, a.doctor?.department,
    a.appointment_time.slice(0, 10), a.appointment_time.slice(11, 16), a.status, a.notes,
  ]);
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  link.download = `appointments-${localDateString()}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

const Dashboard = () => {
  const navigate = useNavigate();

  const [patients, setPatients] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  const loadData = useCallback(async () => {
    try {
      const [pts, appts, notifs] = await Promise.all([
        getAllPatients(),
        getAllAppointments(),
        getAllNotifications()
      ]);
      setPatients(pts || []);
      setAppointments(appts || []);
      setNotifications(notifs.notifications || notifs || []);
    } catch (e) {
      console.error("Failed to load dashboard data", e);
    }
  }, []);

  useEffect(() => {
    // HTTP data loading updates state after the awaited network response.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData();

    // Set up WebSocket to automatically sync new voice registrations/bookings in real-time
    return subscribeAppointments(loadData);
  }, [loadData]);
  // ── Stats Calculations ───────────────────────────────────────
  const totalPatients = patients.length;
  const today = localDateString(new Date(now));
  const todays = appointments.filter(a => a.appointment_time?.slice(0, 10) === today && a.status !== 'Cancelled');
  const remainingToday = todays.filter(a => ACTIVE_STATUSES.includes(a.status) && new Date(a.appointment_time).getTime() >= now).length;
  const upcomingTotal = appointments.filter(a => ACTIVE_STATUSES.includes(a.status) && new Date(a.appointment_time).getTime() >= now).length;

  const totalMessages = notifications.length;
  const pendingNotifications = notifications.filter(n => n.status?.toLowerCase() === 'pending').length;

  const kpis = [
    {
      id: 1, label: 'Total Patients', value: totalPatients.toString(),
      change: `${upcomingTotal}`, up: true, sub: 'upcoming visits booked',
      Icon: RiUserHeartLine,
      iconBg: 'bg-blue-50', iconColor: 'text-blue-600',
    },
    {
      id: 2, label: "Today's Appointments", value: todays.length.toString(),
      change: `${remainingToday}`, up: true, sub: 'still to be seen today',
      Icon: RiCalendarCheckLine,
      iconBg: 'bg-emerald-50', iconColor: 'text-emerald-600',
    },
    {
      id: 3, label: 'Messages Sent', value: totalMessages.toString(),
      change: '', up: true, sub: 'notifications logged',
      Icon: RiMessageLine,
      iconBg: 'bg-indigo-50', iconColor: 'text-indigo-600',
    },
    {
      id: 4, label: 'Pending Notifications', value: pendingNotifications.toString(),
      change: '', up: false, sub: 'awaiting dispatch',
      Icon: RiTimeLine,
      iconBg: 'bg-amber-50', iconColor: 'text-amber-600',
    },
  ];

  // ── Dynamic Chart Data ───────────────────────────────────────
  const deptData = useMemo(() => {
    const counts = appointments.reduce((acc, apt) => {
      const d = apt.doctor?.department || 'General';
      acc[d] = (acc[d] || 0) + 1;
      return acc;
    }, {});
    const colors = ['#2563EB', '#4F46E5', '#059669', '#D97706', '#DC2626'];
    const total = appointments.length || 1;
    return Object.keys(counts).map((name, i) => ({
      name,
      value: Math.round((counts[name] / total) * 100),
      color: colors[i % colors.length]
    }));
  }, [appointments]);

  const apptByDay = useMemo(() => {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const counts = { 'Sun': 0, 'Mon': 0, 'Tue': 0, 'Wed': 0, 'Thu': 0, 'Fri': 0, 'Sat': 0 };
    
    appointments.forEach(apt => {
      if (apt.appointment_time) {
        try {
          const dayName = days[new Date(apt.appointment_time).getDay()];
          counts[dayName] = (counts[dayName] || 0) + 1;
        } catch { /* Ignore malformed records. */ }
      }
    });

    return Object.keys(counts).map(day => ({
      day,
      count: counts[day]
    }));
  }, [appointments]);

  // Bookings per day for the next two weeks (active vs cancelled).
  const patientTrend = useMemo(() => {
    const start = new Date(now);
    return Array.from({ length: 14 }, (_, i) => {
      const day = localDateString(addDays(start, i));
      const onDay = appointments.filter(a => a.appointment_time?.slice(0, 10) === day);
      return {
        month: formatDate(day, { day: 'numeric', month: 'short' }),
        admitted: onDay.filter(a => a.status !== 'Cancelled').length,
        discharged: onDay.filter(a => a.status === 'Cancelled').length,
      };
    });
  }, [appointments, now]);

  const upcomingAppts = useMemo(() => {
    return appointments
      .filter(apt => ACTIVE_STATUSES.includes(apt.status) && new Date(apt.appointment_time).getTime() >= now)
      .sort((a, b) => a.appointment_time.localeCompare(b.appointment_time))
      .slice(0, 5)
      .map(apt => ({
        id: apt.id,
        patient: apt.patient?.name || 'Unknown patient',
        doctor: apt.doctor?.name || 'Unassigned',
        dept: apt.doctor?.department || 'General',
        time: `${apt.appointment_time.slice(0, 10) === today ? 'Today' : formatDate(apt.appointment_time, { day: 'numeric', month: 'short' })} ${formatTime(apt.appointment_time)}`,
        status: apt.status,
        avatar: initialsOf(apt.patient?.name),
      }));
  }, [appointments, now, today]);

  // Most recently created bookings (highest IDs first).
  const recentActivities = useMemo(() => {
    return [...appointments].sort((a, b) => b.id - a.id).slice(0, 5).map(a => ({
      id: a.id,
      text: `${a.patient?.name || 'A patient'} → ${a.doctor?.name || 'doctor'} (${a.status})`,
      time: formatDate(a.appointment_time) + ' · ' + formatTime(a.appointment_time),
      Icon: a.status === 'Cancelled' ? RiTimeLine : RiUserAddLine,
      color: a.status === 'Cancelled' ? 'text-red-600' : 'text-blue-600',
      bg: a.status === 'Cancelled' ? 'bg-red-50' : 'bg-blue-50',
    }));
  }, [appointments]);

  const QUICK_ACTIONS = [
    { label: 'Register Patient',  Icon: RiUserAddLine,    onClick: () => navigate(ROUTES.PATIENTS),      color: 'text-blue-600 bg-blue-50 border-blue-100 hover:bg-blue-100/70' },
    { label: 'Book Appointment',  Icon: RiCalendarLine,   onClick: () => navigate(ROUTES.APPOINTMENTS),  color: 'text-emerald-600 bg-emerald-50 border-emerald-100 hover:bg-emerald-100/70' },
    { label: 'AI Notification',   Icon: RiMessageLine,    onClick: () => navigate(ROUTES.AI_NOTIFICATIONS), color: 'text-indigo-600 bg-indigo-50 border-indigo-100 hover:bg-indigo-100/70' },
    { label: 'Export CSV',        Icon: RiDownloadLine,   onClick: () => downloadAppointmentsCsv(appointments), color: 'text-slate-600 bg-slate-50 border-slate-200 hover:bg-slate-100' },
    { label: 'View Analytics',    Icon: RiPulseLine,      onClick: () => navigate(ROUTES.ANALYTICS),     color: 'text-amber-600 bg-amber-50 border-amber-100 hover:bg-amber-100/70' },
    { label: 'System Settings',   Icon: RiFileListLine,   onClick: () => navigate(ROUTES.SETTINGS),      color: 'text-teal-600 bg-teal-50 border-teal-100 hover:bg-teal-100/70' },
  ];

  return (
    <div className="space-y-6">
      
      {/* Title */}
      <div>
        <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">Dashboard <LiveBadge /></h1>
        <p className="text-slate-500 text-sm mt-0.5">
          Live hospital overview — updates instantly as patients, doctors and staff make changes.
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        {kpis.map(({ id, label, value, change, up, sub, Icon, iconBg, iconColor }) => (
          <div key={id} className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs flex items-center justify-between">
            <div className="space-y-1">
              <p className="text-slate-500 text-xs font-semibold uppercase tracking-wider">{label}</p>
              <p className="text-2xl font-bold text-slate-800">{value}</p>
              <div className="flex items-center gap-1.5 pt-0.5">
                <span className={`text-xs font-bold ${up ? 'text-green-600' : 'text-amber-600'}`}>
                  {change}
                </span>
                <span className="text-[10.5px] text-slate-400 font-medium">{sub}</span>
              </div>
            </div>
            <div className={`w-12 h-12 rounded-lg ${iconBg} flex items-center justify-center`}>
              <Icon className={`text-2xl ${iconColor}`} />
            </div>
          </div>
        ))}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Patient Trend Line Chart */}
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-slate-800 font-semibold text-sm">Bookings — Next 14 Days</h3>
              <p className="text-slate-400 text-xs mt-0.5">Active and cancelled appointments per day</p>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={patientTrend} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="colorAdmitted" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#2563EB" stopOpacity={0.15}/>
                  <stop offset="95%" stopColor="#2563EB" stopOpacity={0}/>
                </linearGradient>
                <linearGradient id="colorDischarged" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#059669" stopOpacity={0.15}/>
                  <stop offset="95%" stopColor="#059669" stopOpacity={0}/>
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="month" tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '12px' }} />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />
              <Area type="monotone" dataKey="admitted" name="Booked" stroke="#2563EB" strokeWidth={2} fillOpacity={1} fill="url(#colorAdmitted)" />
              <Area type="monotone" dataKey="discharged" name="Cancelled" stroke="#DC2626" strokeWidth={2} fillOpacity={1} fill="url(#colorDischarged)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Department Share Pie Chart */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-slate-800 font-semibold text-sm">Distribution by Dept</h3>
            <p className="text-slate-400 text-xs mt-0.5">Active patients share</p>
          </div>
          <div className="flex justify-center relative">
            <ResponsiveContainer width="100%" height={150}>
              <PieChart>
                <Pie
                  data={deptData}
                  cx="50%"
                  cy="50%"
                  innerRadius={40}
                  outerRadius={60}
                  paddingAngle={3}
                  dataKey="value"
                >
                  {deptData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ fontSize: '11px', borderRadius: '6px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs pt-1">
            {deptData.map((d) => (
              <div key={d.name} className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: d.color }} />
                <span className="text-slate-600 truncate">{d.name} ({d.value}%)</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Weekly Activity Bar Chart */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
        <div className="border-b border-slate-100 pb-3">
          <h3 className="text-slate-800 font-semibold text-sm">Weekly Analytics</h3>
          <p className="text-slate-400 text-xs mt-0.5">Consultations conducted daily</p>
        </div>
        <ResponsiveContainer width="100%" height={180}>
          <BarChart data={apptByDay} margin={{ top: 5, right: 10, left: -20, bottom: 0 }} barSize={32}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
            <XAxis dataKey="day" tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
            <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '6px' }} cursor={{ fill: '#f8fafc' }} />
            <Bar dataKey="count" name="Appointments" fill="#2563EB" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Bottom Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Recent Activities */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-slate-800 font-semibold text-sm">Recent Activity</h3>
            <p className="text-slate-400 text-xs mt-0.5">Latest clinical and system logs</p>
          </div>
          <div className="space-y-4">
            {recentActivities.map(({ id, text, time, Icon, color, bg }) => (
              <div key={id} className="flex gap-3 items-start">
                <div className={`p-2 rounded-lg ${bg} ${color} flex-shrink-0 mt-0.5`}>
                  <Icon className="text-sm" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-slate-700 leading-snug font-medium">{text}</p>
                  <p className="text-[10px] text-slate-400 mt-1 flex items-center gap-1">
                    <RiTimeLine /> {time}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Upcoming appointments */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-slate-800 font-semibold text-sm">Upcoming Appointments</h3>
            <p className="text-slate-400 text-xs mt-0.5">Awaiting check-in</p>
          </div>
          <div className="space-y-3.5">
            {upcomingAppts.map(({ id, patient, doctor, dept, time, status, avatar }) => (
              <div key={id} className="flex items-center gap-3 p-1 rounded-lg">
                <div className="w-8 h-8 rounded-md bg-slate-100 text-slate-600 flex items-center justify-center font-bold text-xs flex-shrink-0">
                  {avatar}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-slate-800 truncate">{patient}</p>
                  <p className="text-[10px] text-slate-400 truncate">{doctor} · {dept}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-bold text-slate-700">{time}</p>
                  <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full
                    ${status === 'Confirmed' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                    {status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Quick Actions Panel */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="text-slate-800 font-semibold text-sm">Quick Actions</h3>
            <p className="text-slate-400 text-xs mt-0.5">Common administrative routes</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {QUICK_ACTIONS.map(({ label, Icon, onClick, color }) => (
              <button
                key={label}
                onClick={onClick}
                className={`flex flex-col items-center justify-center gap-2 p-4 rounded-xl border text-center transition-all ${color}`}
              >
                <Icon className="text-lg" />
                <span className="text-[11px] font-semibold leading-tight">{label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
