'use client';

import { useRef, useState, type FormEvent } from 'react';
import { MapPin, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getBrowserLocation, getBrowserLocationContext } from '@/lib/location/browser-geolocation';
import { type EventZone, type ZoneJoinMode, eventSchedule, formatLocalTimeInput, parseEventPin, parsePastedEventPin, venueMapUrl } from '@/lib/events/zones';

const selectStyle = 'min-h-11 min-w-0 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 text-base text-[var(--color-text)]';

export function CreateEventZone({ onClose, onCreated }: { onClose(): void; onCreated(zone: EventZone): void }) {
  const [start, setStart] = useState(() => formatLocalTimeInput(new Date()));
  const [end, setEnd] = useState(() => formatLocalTimeInput(new Date(Date.now() + 3 * 3600000)));
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [venueName, setVenueName] = useState('');
  const [address, setAddress] = useState('');
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  const [coordinates, setCoordinates] = useState('');
  const [locating, setLocating] = useState(false);
  const [radius, setRadius] = useState(500);
  const [capacity, setCapacity] = useState<50 | 100>(50);
  const [mode, setMode] = useState<ZoneJoinMode>('open');
  const [passkey, setPasskey] = useState('');
  const [error, setError] = useState('');
  const [pinError, setPinError] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  async function setPinFromCurrentLocation() {
    if (locating || saving) return;
    setLocating(true);
    setPinError('');
    try {
      const pos = await getBrowserLocation(getBrowserLocationContext(), true);
      setLat(pos.lat.toFixed(6));
      setLon(pos.lon.toFixed(6));
    } catch {
      setPinError('Could not get your location. Check browser permissions or enter the venue coordinates.');
    } finally {
      setLocating(false);
    }
  }

  function usePastedPin() {
    const pin = parsePastedEventPin(coordinates);
    if (!pin) {
      setPinError('Enter a valid pair, for example 17.6868, 83.2185.');
      return;
    }
    setLat(String(pin.latitude));
    setLon(String(pin.longitude));
    setPinError('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current || locating) return;
    setError('');
    if (!venueName.trim() || !address.trim()) {
      setError('Enter a public venue name and address.');
      return;
    }
    const schedule = eventSchedule(start, end);
    if (!schedule || Date.parse(schedule.ends_at) <= Date.now()) {
      setError('Choose an end time after the start and later than now.');
      return;
    }
    const pin = parseEventPin(lat, lon);
    if ((lat.trim() || lon.trim()) && !pin) {
      setError('Enter both valid venue coordinates or clear both fields.');
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const response = await fetch('/api/nearby/zones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          venue_name: venueName.trim() || undefined,
          venue_address: address.trim() || undefined,
          ...pin,
          radius_meters: radius,
          ...schedule,
          capacity,
          join_mode: mode,
          passkey: passkey.trim() || undefined,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.zone) throw new Error(data?.error || 'Could not create the event. Try again.');
      onCreated(data.zone);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the event. Try again.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const pin = parseEventPin(lat, lon);
  const map = pin && venueMapUrl({ ...pin, venue_name: null, venue_address: null });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-5">
      <div role="dialog" aria-modal="true" aria-labelledby="event-create-title" className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6" onKeyDown={event => { if (event.key === 'Escape' && !saving) onClose(); }}>
        <header className="mb-4 flex items-center justify-between gap-2">
          <h2 id="event-create-title" className="text-xl font-semibold">Create an event zone</h2>
          <Button size="lg" variant="ghost" type="button" aria-label="Close" onClick={onClose} disabled={saving}><X className="h-5 w-5" /></Button>
        </header>
        <form onSubmit={submit} className="space-y-4">
          <Input label="Event title" required minLength={2} maxLength={80} value={name} onChange={event => setName(event.target.value)} className="min-h-11 text-base" />
          <label className="block space-y-1.5 text-sm font-medium">
            <span>Description (optional)</span>
            <textarea className="block w-full resize-y rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-2.5 text-base" rows={2} maxLength={300} value={description} onChange={event => setDescription(event.target.value)} />
          </label>
          <p className="text-sm text-[var(--color-muted)]">Your venue, address, and map pin are visible to people viewing this event. Use a public venue, not a private address. This is separate from sharing a personal location in Nearby.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Venue name" required maxLength={120} value={venueName} onChange={event => setVenueName(event.target.value)} placeholder="Main auditorium" className="min-h-11 text-base" />
            <Input label="Venue address" required maxLength={250} value={address} onChange={event => setAddress(event.target.value)} placeholder="Street, campus, or landmark" className="min-h-11 text-base" />
          </div>
          <fieldset className="space-y-3 rounded-lg border border-[var(--color-border)] p-3">
            <legend className="px-1 text-sm font-medium">Venue pin (optional)</legend>
            <p className="text-sm text-[var(--color-muted)]">Add a public venue pin. Only use your current location if you’re at the venue; don’t share a private address.</p>
            <Button type="button" size="lg" variant="outline" onClick={() => void setPinFromCurrentLocation()} isLoading={locating} disabled={saving}><MapPin className="mr-2 h-4 w-4" /> Use current location</Button>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-44 flex-1"><Input label="Paste map coordinates" value={coordinates} onChange={event => setCoordinates(event.target.value)} placeholder="Latitude, longitude" className="min-h-11 text-base" /></div>
              <Button type="button" size="lg" variant="outline" disabled={!coordinates.trim() || saving} onClick={usePastedPin}>Set pin</Button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input label="Latitude" inputMode="decimal" maxLength={20} value={lat} onChange={event => setLat(event.target.value)} className="min-h-11 text-base" />
              <Input label="Longitude" inputMode="decimal" maxLength={20} value={lon} onChange={event => setLon(event.target.value)} className="min-h-11 text-base" />
            </div>
            {map && <a href={map} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center text-sm underline">Preview pin in OpenStreetMap</a>}
            {pinError && <p role="alert" className="text-sm text-[var(--color-text)]">{pinError}</p>}
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Starts" type="datetime-local" required value={start} onChange={event => setStart(event.target.value)} className="min-h-11 text-base" />
            <Input label="Ends" type="datetime-local" required value={end} onChange={event => setEnd(event.target.value)} className="min-h-11 text-base" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="grid gap-1.5 text-sm font-medium">Geofence radius
              <select value={radius} onChange={event => setRadius(Number(event.target.value))} className={selectStyle}>
                <option value={200}>200 m</option><option value={500}>500 m</option><option value={1000}>1 km</option><option value={2000}>2 km</option>
              </select>
            </label>
            <label className="grid gap-1.5 text-sm font-medium">Capacity
              <select value={capacity} onChange={event => setCapacity(event.target.value === '100' ? 100 : 50)} className={selectStyle}>
                <option value={50}>50 total</option><option value={100}>100 total</option>
              </select>
            </label>
          </div>
          <p className="text-sm text-[var(--color-muted)]">Capacity includes you, the host.</p>
          <label className="grid gap-1.5 text-sm font-medium">How people join
            <select value={mode} onChange={event => setMode(event.target.value === 'approval' ? 'approval' : 'open')} className={selectStyle}>
              <option value="open">Anyone can join</option>
              <option value="approval">Host approves requests</option>
            </select>
          </label>
          <Input label="Passkey (optional)" type="password" autoComplete="new-password" maxLength={64} value={passkey} onChange={event => setPasskey(event.target.value)} className="min-h-11 text-base" />
          <p className="text-sm text-[var(--color-muted)]">Your private invite link bypasses passkeys and approval. Only share it with people you trust.</p>
          {error && <p role="alert" className="rounded-lg border border-[var(--color-border)] p-2.5 text-sm">{error}</p>}
          <footer className="flex flex-wrap justify-end gap-2 border-t border-[var(--color-border)] pt-3">
            <Button type="button" size="lg" variant="ghost" disabled={saving} onClick={onClose}>Cancel</Button>
            <Button type="submit" size="lg" isLoading={saving} disabled={locating || !name.trim() || !venueName.trim() || !address.trim()}>Create event</Button>
          </footer>
        </form>
      </div>
    </div>
  );
}
