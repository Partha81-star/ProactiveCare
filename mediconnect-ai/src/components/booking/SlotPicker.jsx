import { useCallback, useEffect, useRef, useState } from 'react';
import { getDoctorSlots } from '../../services/portalService';
import { subscribeEvents } from '../../services/realtime';

const STYLE = {
  open:        'bg-white border-slate-200 text-slate-700 hover:border-blue-400 hover:bg-blue-50',
  selected:    'bg-blue-600 border-blue-600 text-white shadow-sm',
  booked:      'bg-slate-50 border-slate-100 text-slate-300 line-through cursor-not-allowed',
  past:        'bg-slate-50 border-slate-100 text-slate-300 cursor-not-allowed',
  unavailable: 'bg-slate-50 border-slate-100 text-slate-300 cursor-not-allowed',
};

/**
 * Live 30-minute slot grid for one doctor and day.
 * `value`/`onChange` use 'HH:MM'. `onTaken` fires if the selected slot is
 * booked by someone else while the picker is open.
 */
const SlotPicker = ({ doctorId, date, value, onChange, onTaken }) => {
  const key = doctorId && date ? `${doctorId}:${date}` : null;
  const [state, setState] = useState({ key: null, slots: [], availability: 'On Duty', error: '' });
  const selection = useRef({ value, onChange, onTaken });
  useEffect(() => { selection.current = { value, onChange, onTaken }; });

  const load = useCallback(async () => {
    if (!key) return;
    try {
      const data = await getDoctorSlots(doctorId, date);
      setState({ key, slots: data.slots, availability: data.availability, error: '' });
      const { value: chosen, onChange: change, onTaken: taken } = selection.current;
      const slot = data.slots.find((s) => s.time === chosen);
      if (chosen && slot && !slot.available) {
        change('');
        taken?.(slot);
      }
    } catch (error) {
      setState({ key, slots: [], availability: 'On Duty', error: error.message || 'Could not load slots.' });
    }
  }, [key, doctorId, date]);

  useEffect(() => {
    if (!key) return undefined;
    // State is set after the awaited network response, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
    return subscribeEvents((event) => {
      const sameDoctor = Number(event.doctor_id) === Number(doctorId);
      if ((sameDoctor && (!event.date || event.date === date)) || (event.type === 'ready' && event.reconnect)) load();
    });
  }, [key, load, doctorId, date]);

  if (!key) return <p className="text-xs text-slate-400">Choose a doctor and date to see open times.</p>;
  if (state.key !== key) return <p className="text-xs text-slate-400 animate-pulse">Loading live availability…</p>;
  if (state.error) return <p className="text-xs text-red-600">{state.error}</p>;

  const open = state.slots.filter((s) => s.available).length;
  if (!open) {
    const reason = state.availability !== 'On Duty'
      ? `This doctor is ${state.availability.toLowerCase()} — no slots can be booked.`
      : 'No open slots on this day. Try another date.';
    return <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">{reason}</p>;
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2">
        {state.slots.map((slot) => {
          const style = slot.time === value ? 'selected' : slot.status;
          return (
            <button key={slot.time} type="button" disabled={!slot.available}
              onClick={() => onChange(slot.time)}
              title={slot.available ? 'Open' : slot.status === 'booked' ? 'Already booked' : 'Not available'}
              className={`px-2 py-1.5 rounded-lg border text-xs font-semibold transition-all ${STYLE[style]}`}>
              {slot.label}
            </button>
          );
        })}
      </div>
      <p className="text-[11px] text-slate-400">
        <span className="font-semibold text-emerald-600">{open} open</span> · updates live as others book
      </p>
    </div>
  );
};

export default SlotPicker;
