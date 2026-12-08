import React, { useState, useRef, useCallback, useEffect } from 'react';
import { Keyboard, Clock as ClockIcon, RotateCcw, Check } from 'lucide-react';

interface ClockTimePickerProps {
  value: string | null;
  onChange: (nextTime: string | null) => void;
}

type DialMode = 'hour' | 'minute';
type Period = 'AM' | 'PM';

function formatTimeOutput(hour12: number, minute: number, period: Period): string {
  const mm = String(minute).padStart(2, '0');
  return `${hour12}:${mm} ${period.toLowerCase()}`;
}

function parseTimeString(val: string | null): {
  hour12: number | null;
  minute: number | null;
  period: Period;
} {
  if (!val) return { hour12: null, minute: null, period: 'AM' };
  const match = val.trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)$/i);
  if (!match) return { hour12: null, minute: null, period: 'AM' };
  const h = Math.min(12, Math.max(1, parseInt(match[1], 10)));
  const m = Math.min(59, Math.max(0, parseInt(match[2], 10)));
  const p: Period = match[3].toUpperCase() === 'PM' ? 'PM' : 'AM';
  return { hour12: h, minute: m, period: p };
}

const HOUR_NUMBERS = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const MINUTE_NUMBERS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

export const ClockTimePicker: React.FC<ClockTimePickerProps> = ({ value, onChange }) => {
  const parsed = parseTimeString(value);
  const [hour, setHour] = useState<number | null>(parsed.hour12);
  const [minute, setMinute] = useState<number | null>(parsed.minute);
  const [period, setPeriod] = useState<Period>(parsed.period);
  const [mode, setMode] = useState<DialMode>('hour');
  const [keyboardMode, setKeyboardMode] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [hourInput, setHourInput] = useState('');
  const [minuteInput, setMinuteInput] = useState('');

  const dialRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const next = parseTimeString(value);
    setHour(next.hour12);
    setMinute(next.minute);
    if (value) setPeriod(next.period);
    if (next.hour12 !== null && next.minute !== null) {
      setHourInput(String(next.hour12).padStart(2, '0'));
      setMinuteInput(String(next.minute).padStart(2, '0'));
    } else if (!value) {
      setHourInput('');
      setMinuteInput('');
    }
  }, [value]);

  const commitTime = useCallback(
    (nextHour: number | null, nextMinute: number | null, nextPeriod: Period) => {
      if (nextHour === null) {
        onChange(null);
        return;
      }
      const resolvedMin = nextMinute === null ? 0 : nextMinute;
      setHour(nextHour);
      setMinute(resolvedMin);
      setPeriod(nextPeriod);
      onChange(formatTimeOutput(nextHour, resolvedMin, nextPeriod));
    },
    [onChange]
  );

  const pickFromCoordinates = useCallback(
    (clientX: number, clientY: number) => {
      const dial = dialRef.current;
      if (!dial) return;
      const rect = dial.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;

      // Angle in degrees where 12 o'clock (top) is 0°, clockwise 0..360
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
      if (deg < 0) deg += 360;

      if (mode === 'hour') {
        const step = Math.round(deg / 30) % 12;
        const pickedHour = step === 0 ? 12 : step;
        commitTime(pickedHour, minute, period);
      } else {
        const pickedMinute = Math.round(deg / 6) % 60;
        const resolvedHour = hour ?? 12;
        commitTime(resolvedHour, pickedMinute, period);
      }
    },
    [mode, hour, minute, period, commitTime]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    pickFromCoordinates(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    pickFromCoordinates(e.clientX, e.clientY);
  };

  const handlePointerUp = () => {
    if (!isDragging) return;
    setIsDragging(false);
    if (mode === 'hour') {
      setMode('minute');
    }
  };

  const handlePeriodChange = (nextPeriod: Period) => {
    setPeriod(nextPeriod);
    if (hour !== null) {
      commitTime(hour, minute, nextPeriod);
    }
  };

  const handleClear = () => {
    setHour(null);
    setMinute(null);
    setHourInput('');
    setMinuteInput('');
    setMode('hour');
    onChange(null);
  };

  const handleKeyboardApply = () => {
    const hNum = parseInt(hourInput, 10);
    const mNum = parseInt(minuteInput || '0', 10);
    if (!Number.isNaN(hNum) && hNum >= 1 && hNum <= 12 && !Number.isNaN(mNum) && mNum >= 0 && mNum <= 59) {
      commitTime(hNum, mNum, period);
      setKeyboardMode(false);
    }
  };

  // Compute hand angle in degrees (0deg = straight up at 12)
  const hasSelection = hour !== null;
  const activeHandAngle =
    mode === 'hour'
      ? hour !== null
        ? (hour % 12) * 30
        : null
      : minute !== null
        ? minute * 6
        : null;

  const displayHour = hour !== null ? String(hour).padStart(2, '0') : '--';
  const displayMinute = minute !== null ? String(minute).padStart(2, '0') : '--';

  return (
    <div className="flex flex-col gap-3.5 select-none">
      {/* Header micro-label + Digital HH : MM + AM/PM block */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="font-mono text-[10px] uppercase tracking-[0.18em] font-semibold text-text-secondary">
            Select Time
          </span>
          {hasSelection && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-text-secondary hover:text-accent transition-colors cursor-pointer"
            >
              <RotateCcw size={11} />
              <span>Clear</span>
            </button>
          )}
        </div>

        <div className="flex items-center justify-center gap-2 sm:gap-2.5">
          {keyboardMode ? (
            <>
              <input
                type="number"
                min={1}
                max={12}
                value={hourInput}
                onChange={(e) => setHourInput(e.target.value.slice(0, 2))}
                placeholder="09"
                aria-label="Hour (1 to 12)"
                className="w-[72px] h-[56px] rounded-xl text-center text-2xl sm:text-3xl font-bold tabular-nums liquid-input focus:!border-accent outline-none text-accent dark:text-sky-300"
              />
              <span className="text-2xl font-bold text-text-primary pb-0.5">:</span>
              <input
                type="number"
                min={0}
                max={59}
                value={minuteInput}
                onChange={(e) => setMinuteInput(e.target.value.slice(0, 2))}
                placeholder="00"
                aria-label="Minute (0 to 59)"
                className="w-[72px] h-[56px] rounded-xl text-center text-2xl sm:text-3xl font-bold tabular-nums liquid-input focus:!border-accent outline-none text-text-primary"
              />
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setMode('hour')}
                aria-label="Select hour"
                className={`w-[72px] h-[56px] rounded-xl text-2xl sm:text-3xl font-bold tabular-nums flex items-center justify-center transition-all cursor-pointer ${
                  mode === 'hour'
                    ? 'bg-accent/18 border border-accent/45 text-accent shadow-[0_8px_20px_-6px_rgba(29,108,224,0.28)]'
                    : 'liquid-input text-text-primary hover:border-accent/40'
                }`}
              >
                {displayHour}
              </button>

              <span className="text-2xl font-bold text-text-primary pb-0.5">:</span>

              <button
                type="button"
                onClick={() => setMode('minute')}
                aria-label="Select minute"
                className={`w-[72px] h-[56px] rounded-xl text-2xl sm:text-3xl font-bold tabular-nums flex items-center justify-center transition-all cursor-pointer ${
                  mode === 'minute'
                    ? 'bg-accent/18 border border-accent/45 text-accent shadow-[0_8px_20px_-6px_rgba(29,108,224,0.28)]'
                    : 'liquid-input text-text-primary hover:border-accent/40'
                }`}
              >
                {displayMinute}
              </button>
            </>
          )}

          {/* Stacked AM / PM Selector matching reference */}
          <div className="flex flex-col h-[56px] w-[46px] rounded-xl overflow-hidden border border-border-subtle liquid-input p-0">
            <button
              type="button"
              onClick={() => handlePeriodChange('AM')}
              aria-pressed={period === 'AM'}
              className={`flex-1 text-[11px] font-bold tracking-wider transition-colors cursor-pointer ${
                period === 'AM'
                  ? 'bg-accent/20 text-accent'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              AM
            </button>
            <div className="h-[1px] bg-border-subtle" />
            <button
              type="button"
              onClick={() => handlePeriodChange('PM')}
              aria-pressed={period === 'PM'}
              className={`flex-1 text-[11px] font-bold tracking-wider transition-colors cursor-pointer ${
                period === 'PM'
                  ? 'bg-accent/20 text-accent'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              PM
            </button>
          </div>
        </div>
      </div>

      {/* Circular Analog Clock Face */}
      {!keyboardMode ? (
        <div className="flex flex-col items-center">
          <div
            ref={dialRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            role="slider"
            aria-label={mode === 'hour' ? 'Clock hour selector' : 'Clock minute selector'}
            aria-valuemin={mode === 'hour' ? 1 : 0}
            aria-valuemax={mode === 'hour' ? 12 : 59}
            aria-valuenow={mode === 'hour' ? (hour ?? 12) : (minute ?? 0)}
            className="relative w-[208px] h-[208px] rounded-full bg-slate-200/65 dark:bg-white/[0.08] border border-white/70 dark:border-white/15 shadow-[inset_0_2px_10px_rgba(15,37,71,0.08)] cursor-pointer touch-none"
          >
            {/* Center Pivot Dot */}
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-accent z-20 pointer-events-none" />

            {/* Radial Selector Hand */}
            {activeHandAngle !== null && (
              <div
                style={{
                  transform: `translate(-50%, -100%) rotate(${activeHandAngle}deg)`,
                  transformOrigin: 'bottom center',
                }}
                className={`absolute left-1/2 top-1/2 w-[2px] h-[80px] bg-accent/90 z-10 pointer-events-none ${
                  isDragging ? '' : 'transition-transform duration-150 ease-out'
                }`}
              >
                {/* Active Dial Badge Circle centered dead-on the 80px label orbit */}
                <div className="w-7 h-7 rounded-full bg-accent shadow-[0_6px_16px_rgba(29,108,224,0.45)] -translate-x-[13px] -translate-y-[14px]" />
              </div>
            )}

            {/* 12 Perimeter Dial Labels */}
            {(mode === 'hour' ? HOUR_NUMBERS : MINUTE_NUMBERS).map((num, idx) => {
              const angleRad = ((idx * 30 - 90) * Math.PI) / 180;
              const radiusPct = 38.5;
              const leftPct = 50 + Math.cos(angleRad) * radiusPct;
              const topPct = 50 + Math.sin(angleRad) * radiusPct;
              const isSelectedNum =
                mode === 'hour' ? hour === num : minute === num;
              const label = mode === 'minute' ? String(num).padStart(2, '0') : String(num);

              return (
                <span
                  key={num}
                  style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold tabular-nums z-20 pointer-events-none transition-colors duration-150 ${
                    isSelectedNum
                      ? 'text-white font-bold'
                      : 'text-text-primary/85'
                  }`}
                >
                  {label}
                </span>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="py-5 px-4 rounded-xl frosted-panel text-center space-y-3">
          <p className="text-xs text-text-secondary">
            Enter hour (1–12), minute (00–59), and choose AM or PM above.
          </p>
          <button
            type="button"
            onClick={handleKeyboardApply}
            className="crystal-button !px-4 !py-1.5 !rounded-lg !text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Check size={13} />
            <span>Apply Time</span>
          </button>
        </div>
      )}

      {/* Bottom Material-style Utility Row */}
      <div className="flex items-center justify-between pt-1 px-1">
        <button
          type="button"
          onClick={() => setKeyboardMode((prev) => !prev)}
          title={keyboardMode ? 'Switch to analog clock dial' : 'Enter time via keyboard'}
          aria-label={keyboardMode ? 'Switch to analog clock dial' : 'Enter time via keyboard'}
          className="w-11 h-11 rounded-xl flex items-center justify-center text-text-secondary hover:text-accent hover:bg-white/60 dark:hover:bg-white/10 transition-colors cursor-pointer"
        >
          {keyboardMode ? <ClockIcon size={20} /> : <Keyboard size={20} />}
        </button>

        <div className="flex items-center gap-2.5 text-sm font-bold tracking-wide">
          <button
            type="button"
            onClick={() => {
              setKeyboardMode(false);
              setMode('hour');
            }}
            className={`px-4 py-2 rounded-lg transition-colors cursor-pointer ${
              !keyboardMode && mode === 'hour'
                ? 'text-accent bg-accent/15'
                : 'text-text-secondary hover:text-text-primary hover:bg-white/50 dark:hover:bg-white/10'
            }`}
          >
            HOUR
          </button>
          <button
            type="button"
            onClick={() => {
              setKeyboardMode(false);
              setMode('minute');
            }}
            className={`px-4 py-2 rounded-lg transition-colors cursor-pointer ${
              !keyboardMode && mode === 'minute'
                ? 'text-accent bg-accent/15'
                : 'text-text-secondary hover:text-text-primary hover:bg-white/50 dark:hover:bg-white/10'
            }`}
          >
            MIN
          </button>
        </div>
      </div>
    </div>
  );
};
