import { useEffect, useState } from 'react';
import { subscribeEvents } from '../../services/realtime';

/** Green "Live" while the real-time connection is up; amber while it reconnects. */
const LiveBadge = () => {
  const [online, setOnline] = useState(false);
  useEffect(() => subscribeEvents((event) => {
    if (event.type === 'connection') setOnline(event.online);
  }), []);
  return (
    <span title={online ? 'Real-time updates connected' : 'Reconnecting — the page still refreshes every 30 seconds'}
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border text-[10.5px] font-semibold
        ${online ? 'bg-green-50 border-green-200 text-green-700' : 'bg-amber-50 border-amber-200 text-amber-700'}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${online ? 'bg-green-500 animate-pulse' : 'bg-amber-500'}`} />
      {online ? 'Live' : 'Connecting'}
    </span>
  );
};

export default LiveBadge;
