import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/useAuth';
import { ROUTES } from '../../utils/constants';
import { initialsOf, timeAgo } from '../../utils/format';
import { subscribeEvents } from '../../services/realtime';
import LiveBadge from '../common/LiveBadge';
import {
  RiMenuLine, RiBellLine, RiSettings3Line, RiLogoutBoxRLine,
  RiCalendarCheckLine, RiUserAddLine, RiStethoscopeLine,
} from 'react-icons/ri';

const FEED_ICON = {
  appointment: { Icon: RiCalendarCheckLine, color: 'text-blue-600 bg-blue-50' },
  patient: { Icon: RiUserAddLine, color: 'text-emerald-600 bg-emerald-50' },
  doctor: { Icon: RiStethoscopeLine, color: 'text-indigo-600 bg-indigo-50' },
};

const Navbar = ({ onMenuClick }) => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [feed, setFeed] = useState([]);
  const [unread, setUnread] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const notifRef = useRef(null);
  const profileRef = useRef(null);

  // Live activity from every portal: bookings, cancellations, registrations, roster changes.
  useEffect(() => subscribeEvents((event) => {
    if (!event.message || event.type === 'slots.changed') return;
    setFeed((items) => [{ id: `${event.type}-${Date.now()}-${Math.random()}`, text: event.message,
      kind: event.type.split('.')[0], at: Date.now() }, ...items].slice(0, 30));
    setUnread((n) => n + 1);
  }), []);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const handler = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false);
      if (profileRef.current && !profileRef.current.contains(e.target)) setProfileOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const toggleFeed = () => {
    setNotifOpen((open) => !open);
    setProfileOpen(false);
    setNow(Date.now());
    setUnread(0);
  };

  return (
    <header className="sticky top-0 z-10 h-15 bg-white border-b border-slate-200 flex items-center px-4 gap-3">
      <button onClick={onMenuClick} aria-label="Open menu"
        className="lg:hidden p-2 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors">
        <RiMenuLine className="text-xl" />
      </button>

      <div className="flex items-center gap-2.5 mr-2 flex-shrink-0">
        <div className="w-8 h-8 bg-blue-600 rounded-lg flex items-center justify-center">
          <span className="text-white font-black text-xs">M+</span>
        </div>
        <div className="leading-tight">
          <p className="text-slate-800 font-bold text-sm">MediConnect AI</p>
          <p className="text-slate-500 text-[10.5px] font-medium tracking-wide">Intelligent Hospital System</p>
        </div>
      </div>
      <LiveBadge />

      <div className="flex-1" />

      <div className="flex items-center gap-2">
        <div ref={notifRef} className="relative">
          <button onClick={toggleFeed} aria-label="Live activity"
            className="relative p-2 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors">
            <RiBellLine className="text-lg" />
            {unread > 0 && (
              <span className="absolute top-1 right-1 min-w-4 h-4 px-1 bg-red-500 rounded-full text-white text-[9px] font-bold flex items-center justify-center ring-2 ring-white">
                {unread > 9 ? '9+' : unread}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 top-11 w-80 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden z-50">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100 bg-slate-50">
                <p className="text-slate-700 font-semibold text-xs">Live activity</p>
                {feed.length > 0 && (
                  <button onClick={() => setFeed([])} className="text-[10.5px] font-semibold text-slate-400 hover:text-slate-600">Clear</button>
                )}
              </div>
              <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {!feed.length && (
                  <p className="px-4 py-6 text-center text-xs text-slate-400">
                    Bookings, cancellations and roster changes from every portal appear here as they happen.
                  </p>
                )}
                {feed.map((item) => {
                  const { Icon, color } = FEED_ICON[item.kind] || FEED_ICON.appointment;
                  return (
                    <div key={item.id} className="flex gap-3 px-4 py-3">
                      <div className={`p-1.5 h-fit rounded-md ${color}`}><Icon className="text-sm" /></div>
                      <div className="space-y-0.5">
                        <p className="text-xs text-slate-700 leading-snug">{item.text}</p>
                        <p className="text-[10px] text-slate-400">{timeAgo(item.at, now)}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div ref={profileRef} className="relative">
          <button onClick={() => { setProfileOpen((p) => !p); setNotifOpen(false); }}
            className="flex items-center gap-2 pl-2 pr-2.5 py-1 rounded-lg hover:bg-slate-100 transition-colors">
            <div className="w-7 h-7 rounded-md bg-blue-100 text-blue-600 flex items-center justify-center font-bold text-xs">
              {initialsOf(user?.name)}
            </div>
            <div className="hidden md:block text-left leading-tight">
              <p className="text-xs font-semibold text-slate-800">{user?.name}</p>
              <p className="text-[9.5px] text-slate-400 capitalize">{user?.role}</p>
            </div>
          </button>

          {profileOpen && (
            <div className="absolute right-0 top-11 w-52 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden z-50">
              <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50">
                <p className="text-slate-700 font-semibold text-xs">{user?.name}</p>
                <p className="text-slate-400 text-[10px] truncate">{user?.email}</p>
              </div>
              <div className="py-1">
                <button onClick={() => { setProfileOpen(false); navigate(ROUTES.SETTINGS); }}
                  className="flex items-center gap-2.5 w-full px-4 py-2 text-xs text-slate-600 hover:text-slate-800 hover:bg-slate-50 transition-colors">
                  <RiSettings3Line className="text-sm text-slate-400" /> Settings
                </button>
              </div>
              <div className="border-t border-slate-100 py-1">
                <button onClick={() => { logout(); navigate(ROUTES.LOGIN); }}
                  className="flex items-center gap-2.5 w-full px-4 py-2 text-xs text-red-600 hover:bg-red-50 transition-colors">
                  <RiLogoutBoxRLine className="text-sm" /> Logout
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

export default Navbar;
