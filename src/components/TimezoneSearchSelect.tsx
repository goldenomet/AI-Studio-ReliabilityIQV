import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Globe, Search, ChevronDown, Check, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

export interface TimezoneOption {
  value: string;
  label: string;
  searchText: string;
  offsetMinutes: number;
}

const COUNTRY_SEARCH_ALIASES: Record<string, string> = {
  'Africa/Lagos': 'Nigeria Abuja Lagos West Africa WAT',
  'Africa/Accra': 'Ghana Accra GMT',
  'Africa/Nairobi': 'Kenya Nairobi East Africa EAT',
  'Africa/Johannesburg': 'South Africa Cape Town Pretoria Johannesburg SAST',
  'Africa/Cairo': 'Egypt Cairo EET',
  'Africa/Casablanca': 'Morocco Rabat Casablanca',
  'Africa/Addis_Ababa': 'Ethiopia Addis Ababa',
  'Africa/Algiers': 'Algeria Algiers',
  'Africa/Tunis': 'Tunisia Tunis',
  'Africa/Kampala': 'Uganda Kampala',
  'Africa/Kigali': 'Rwanda Kigali',
  'Africa/Dar_es_Salaam': 'Tanzania Dar es Salaam',
  'Africa/Abidjan': 'Ivory Coast Cote dIvoire Abidjan',
  'Africa/Dakar': 'Senegal Dakar',
  'Europe/London': 'United Kingdom UK England Britain London GMT BST',
  'Europe/Dublin': 'Ireland Dublin',
  'Europe/Paris': 'France Paris CET CEST',
  'Europe/Berlin': 'Germany Berlin Munich Frankfurt CET',
  'Europe/Madrid': 'Spain Madrid Barcelona',
  'Europe/Rome': 'Italy Rome Milan',
  'Europe/Amsterdam': 'Netherlands Holland Amsterdam',
  'Europe/Brussels': 'Belgium Brussels',
  'Europe/Zurich': 'Switzerland Zurich Geneva',
  'Europe/Vienna': 'Austria Vienna',
  'Europe/Stockholm': 'Sweden Stockholm',
  'Europe/Oslo': 'Norway Oslo',
  'Europe/Copenhagen': 'Denmark Copenhagen',
  'Europe/Helsinki': 'Finland Helsinki',
  'Europe/Warsaw': 'Poland Warsaw',
  'Europe/Lisbon': 'Portugal Lisbon',
  'Europe/Athens': 'Greece Athens',
  'Europe/Istanbul': 'Turkey Turkiye Istanbul Ankara',
  'Europe/Kyiv': 'Ukraine Kyiv Kiev',
  'Europe/Moscow': 'Russia Moscow',
  'America/New_York': 'United States USA US Eastern EST EDT New York Miami Atlanta Boston',
  'America/Chicago': 'United States USA US Central CST CDT Chicago Dallas Houston',
  'America/Denver': 'United States USA US Mountain MST MDT Denver',
  'America/Los_Angeles': 'United States USA US Pacific PST PDT Los Angeles San Francisco Seattle',
  'America/Phoenix': 'United States USA Arizona Phoenix',
  'America/Anchorage': 'United States USA Alaska',
  'Pacific/Honolulu': 'United States USA Hawaii Honolulu',
  'America/Toronto': 'Canada Ontario Toronto Ottawa Eastern',
  'America/Vancouver': 'Canada British Columbia Vancouver Pacific',
  'America/Mexico_City': 'Mexico Mexico City',
  'America/Sao_Paulo': 'Brazil Sao Paulo Rio de Janeiro Brasilia',
  'America/Argentina/Buenos_Aires': 'Argentina Buenos Aires',
  'America/Bogota': 'Colombia Bogota',
  'America/Lima': 'Peru Lima',
  'America/Santiago': 'Chile Santiago',
  'America/Jamaica': 'Jamaica Kingston',
  'Asia/Dubai': 'United Arab Emirates UAE Dubai Abu Dhabi GST',
  'Asia/Riyadh': 'Saudi Arabia Riyadh',
  'Asia/Qatar': 'Qatar Doha',
  'Asia/Kuwait': 'Kuwait',
  'Asia/Bahrain': 'Bahrain Manama',
  'Asia/Muscat': 'Oman Muscat',
  'Asia/Jerusalem': 'Israel Tel Aviv Jerusalem',
  'Asia/Kolkata': 'India Mumbai Delhi Bangalore Chennai Kolkata IST',
  'Asia/Karachi': 'Pakistan Karachi Islamabad Lahore PKT',
  'Asia/Dhaka': 'Bangladesh Dhaka',
  'Asia/Colombo': 'Sri Lanka Colombo',
  'Asia/Kathmandu': 'Nepal Kathmandu',
  'Asia/Bangkok': 'Thailand Bangkok',
  'Asia/Ho_Chi_Minh': 'Vietnam Hanoi Ho Chi Minh',
  'Asia/Jakarta': 'Indonesia Jakarta',
  'Asia/Singapore': 'Singapore SGT',
  'Asia/Kuala_Lumpur': 'Malaysia Kuala Lumpur',
  'Asia/Manila': 'Philippines Manila',
  'Asia/Hong_Kong': 'Hong Kong China',
  'Asia/Shanghai': 'China Beijing Shanghai Shenzhen CST',
  'Asia/Taipei': 'Taiwan Taipei',
  'Asia/Seoul': 'South Korea Korea Seoul KST',
  'Asia/Tokyo': 'Japan Tokyo Osaka JST',
  'Australia/Sydney': 'Australia Sydney Melbourne Canberra AEST',
  'Australia/Perth': 'Australia Perth AWST',
  'Australia/Brisbane': 'Australia Brisbane',
  'Australia/Adelaide': 'Australia Adelaide',
  'Pacific/Auckland': 'New Zealand Auckland Wellington NZST',
  'UTC': 'Coordinated Universal Time UTC GMT',
};

const FALLBACK_TIMEZONES = Object.keys(COUNTRY_SEARCH_ALIASES);

function parseOffsetMinutes(offsetLabel: string): number {
  if (offsetLabel === 'GMT' || offsetLabel === 'UTC') return 0;
  const match = offsetLabel.match(/(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?/);
  if (!match) return 0;
  const sign = match[1] === '-' ? -1 : 1;
  const hours = parseInt(match[2], 10) || 0;
  const mins = parseInt(match[3] || '0', 10) || 0;
  return sign * (hours * 60 + mins);
}

function formatUtcOffset(offsetMinutes: number): string {
  if (offsetMinutes === 0) return 'UTC+00:00';
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hh}:${mm}`;
}

export function getAllCountryTimezones(): TimezoneOption[] {
  const intlAny = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  const supported = intlAny.supportedValuesOf?.('timeZone');
  const zoneIds = Array.from(
    new Set([...(supported && supported.length ? supported : FALLBACK_TIMEZONES), 'UTC'])
  );
  const now = new Date();

  return zoneIds
    .map((tz) => {
      let shortOffset = 'UTC';
      let longName = '';
      try {
        const offsetParts = new Intl.DateTimeFormat('en-US', {
          timeZone: tz,
          timeZoneName: 'shortOffset',
        }).formatToParts(now);
        shortOffset = offsetParts.find((p) => p.type === 'timeZoneName')?.value || 'UTC';
      } catch {
        shortOffset = 'UTC';
      }
      try {
        const longParts = new Intl.DateTimeFormat('en-US', {
          timeZone: tz,
          timeZoneName: 'longGeneric',
        }).formatToParts(now);
        longName = longParts.find((p) => p.type === 'timeZoneName')?.value || '';
      } catch {
        longName = '';
      }

      const offsetMinutes = parseOffsetMinutes(shortOffset);
      const cleanPath = tz.replace(/_/g, ' ');
      const suffix =
        longName && !longName.startsWith('GMT') && !longName.startsWith('UTC')
          ? ` — ${longName}`
          : '';
      const label = `(${formatUtcOffset(offsetMinutes)}) ${cleanPath}${suffix}`;
      const aliases = COUNTRY_SEARCH_ALIASES[tz] || '';

      return {
        value: tz,
        offsetMinutes,
        label,
        searchText: `${label} ${tz} ${aliases}`.toLowerCase(),
      };
    })
    .sort((a, b) => a.offsetMinutes - b.offsetMinutes || a.value.localeCompare(b.value));
}

interface TimezoneSearchSelectProps {
  value: string;
  options: TimezoneOption[];
  onChange: (zoneValue: string) => void;
}

export const TimezoneSearchSelect: React.FC<TimezoneSearchSelectProps> = ({
  value,
  options,
  onChange,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => opt.searchText.includes(q));
  }, [options, query]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      setQuery('');
    }
  }, [isOpen]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  return (
    <div ref={containerRef} className="relative">
      {/* Trigger Bar */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-label="Search and select timezone"
        className="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl liquid-input hover:border-accent/50 text-xs text-left transition-colors cursor-pointer"
      >
        <Globe size={14} className="text-accent shrink-0" />
        <span className="text-text-secondary whitespace-nowrap shrink-0">Timezone</span>
        <span className="flex-1 min-w-0 font-semibold text-accent dark:text-sky-300 truncate">
          {selectedOption?.label || value}
        </span>
        <ChevronDown
          size={14}
          className={`text-accent shrink-0 transition-transform duration-200 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {/* Searchable Popover Dropdown */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="absolute left-0 right-0 bottom-full mb-2 z-50 frosted-dropdown-panel rounded-2xl p-2 shadow-2xl overflow-hidden"
          >
            {/* Search Input */}
            <div className="relative flex items-center gap-2 px-3 py-2 mb-1.5 rounded-xl liquid-input">
              <Search size={13} className="text-accent shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && filteredOptions.length > 0) {
                    e.preventDefault();
                    onChange(filteredOptions[0].value);
                    setIsOpen(false);
                  }
                }}
                placeholder="Search country, city, or UTC (+01:00)..."
                aria-label="Search timezones"
                className="flex-1 min-w-0 bg-transparent text-xs text-text-primary placeholder:text-text-secondary/55 outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear timezone search"
                  className="text-text-secondary hover:text-text-primary cursor-pointer"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {/* Matching Results List */}
            <div
              role="listbox"
              aria-label="Timezones"
              className="max-h-56 overflow-y-auto space-y-0.5 pr-1"
            >
              {filteredOptions.length === 0 ? (
                <div className="px-3 py-4 text-center text-xs text-text-secondary">
                  No timezones match "{query}"
                </div>
              ) : (
                filteredOptions.map((tz) => {
                  const active = tz.value === value;
                  return (
                    <button
                      key={tz.value}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        onChange(tz.value);
                        setIsOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-accent/15 text-accent font-semibold'
                          : 'text-text-primary hover:bg-white/75 dark:hover:bg-white/10'
                      }`}
                    >
                      <span className="truncate">{tz.label}</span>
                      {active && <Check size={13} className="text-accent shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
