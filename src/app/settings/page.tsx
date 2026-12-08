'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { browserAlertsEnabled, setBrowserAlerts } from '@/lib/chat/browser-alerts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  INTERESTS_LIST,
  MAX_BIO_LENGTH,
} from '@/lib/constants';
import {
  ArrowLeft,
  User,
  Shield,
  Palette,
  Trash2,
  LogOut,
  Loader2,
  Sun,
  Moon,
  Monitor,
  ChevronRight,
  Info,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import type { Profile } from '@/lib/supabase/types';
import { DISPLAY_NAME_COOLDOWN_DAYS, displayNameAvailableAt, displayNameLocalTime } from '@/lib/profile/display-name';
import Link from 'next/link';

export default function SettingsPage() {
  const router = useRouter();
  const supabase = createClient();
  const { theme, setTheme } = useTheme();

  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [messageAlerts, setMessageAlerts] = useState(false);
  const [settingAlerts, setSettingAlerts] = useState(false);
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  // Editable fields
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [interests, setInterests] = useState<string[]>([]);
  const [isVisible, setIsVisible] = useState(true);
  const [moodStatus, setMoodStatus] = useState('');
  const [readReceiptsVisible, setReadReceiptsVisible] = useState(true);
  const [savingMood, setSavingMood] = useState(false);

  // Delete account
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Edit mode
  const [editSection, setEditSection] = useState<string | null>(null);
  const [clockTime, setClockTime] = useState(() => Date.now());
  const lastNameChange = profile?.display_name_changed_at;
  const nameAvailableAt = displayNameAvailableAt(lastNameChange);
  const nameLocked = nameAvailableAt !== null && clockTime < nameAvailableAt.getTime();

  useEffect(() => {
    const until = displayNameAvailableAt(lastNameChange)?.getTime();
    if (until === undefined) return;
    const updateClock = () => setClockTime(Date.now());
    const timeout = setTimeout(updateClock, Math.min(Math.max(0, until - Date.now()) + 25, 2147483647));
    window.addEventListener('focus', updateClock);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener('focus', updateClock);
    };
  }, [lastNameChange]);

  useEffect(() => {
    async function loadProfile() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        router.push('/auth/login');
        return;
      }

      const { data: dataRaw, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', user.id)
        .single();
      const data = dataRaw as Profile | null;

      if (error || !data) {
        router.push('/onboarding');
        return;
      }

      setProfile(data);
      setMessageAlerts(browserAlertsEnabled(data.id));
      setDisplayName(data.display_name);
      setBio(data.bio || '');
      setInterests(data.interests || []);
      setIsVisible(data.is_visible);
      setMoodStatus(data.mood_status || '');
      setReadReceiptsVisible(data.read_receipts_visible ?? true);
      setLoading(false);
    }
    loadProfile();
  }, [supabase, router]);

  useEffect(() => {
    if (loading || window.location.hash !== '#edit-profile') return;
    const frame = requestAnimationFrame(() => {
      const heading = document.getElementById('edit-profile-heading');
      heading?.focus({ preventScroll: true });
      document.getElementById('edit-profile')?.scrollIntoView({ block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [loading]);

  async function toggleMessageAlerts() {
    if (!profile || settingAlerts) return;
    setSettingAlerts(true);
    try {
      setMessageAlerts(await setBrowserAlerts(profile.id, !messageAlerts));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not enable message alerts.');
    } finally {
      setSettingAlerts(false);
    }
  }

  async function handleSave() {
    const fields = editSection === 'name' ? { display_name: displayName }
      : editSection === 'bio' ? { bio }
      : editSection === 'interests' ? { interests } : null;
    if (!fields || saving) return;
    setSaving(true);
    try {
      const res = await fetch('/api/settings/update-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fields),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'DISPLAY_NAME_COOLDOWN' && data.profile && typeof data.availableAt === 'string') {
          const until = new Date(data.availableAt);
          setClockTime(Date.now());
          setProfile((previous) => previous ? { ...previous, ...data.profile } : previous);
          setDisplayName(data.profile.display_name);
          setEditSection(null);
          toast.error(`You can change your display name again on ${displayNameLocalTime(until)}.`);
        } else {
          toast.error(data.error || 'Could not save profile');
        }
        return;
      }

      if (data.profile) {
        setProfile((previous) => previous ? { ...previous, ...data.profile } : previous);
        if (editSection === 'name') {
          setClockTime(Date.now());
          setDisplayName(data.profile.display_name);
        }
      }
      toast.success('Profile saved');
      setEditSection(null);
    } catch {
      toast.error('Could not save profile. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteAccount() {
    if (deleteConfirmText !== 'DELETE') return;
    setDeleting(true);
    try {
      const res = await fetch('/api/settings/delete-account', { method: 'DELETE' });
      if (!res.ok) {
        toast.error('Failed to delete account');
        return;
      }
      await supabase.auth.signOut();
      router.push('/');
    } catch {
      toast.error('Error occurred while deleting account');
    } finally {
      setDeleting(false);
    }
  }

  async function handleVisibilityToggle() {
    const newValue = !isVisible;
    setIsVisible(newValue);
    const { error } = await supabase
      .from('profiles')
      .update({ is_visible: newValue })
      .eq('id', profile!.id);
    if (error) {
      setIsVisible(!newValue);
      toast.error('Failed to update visibility');
    } else {
      toast.success(
        newValue ? 'Profile visible in Discover' : 'Profile hidden from discovery'
      );
    }
  }

  async function handleSaveMood(nextMood?: string) {
    const valueToSave = nextMood !== undefined ? nextMood : moodStatus;
    setSavingMood(true);
    try {
      const res = await fetch('/api/settings/mood', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mood_status: valueToSave }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to update status');
        return;
      }
      setMoodStatus(data.mood_status || '');
      setProfile((prev) =>
        prev ? { ...prev, mood_status: data.mood_status, mood_updated_at: data.mood_updated_at } : prev
      );
      setEditSection(null);
      toast.success(data.mood_status ? 'Status updated' : 'Status cleared');
    } catch {
      toast.error('Network failure updating status');
    } finally {
      setSavingMood(false);
    }
  }

  async function handleReadReceiptsToggle() {
    const newValue = !readReceiptsVisible;
    setReadReceiptsVisible(newValue);
    try {
      const res = await fetch('/api/settings/update-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ read_receipts_visible: newValue }),
      });
      if (!res.ok) {
        const data = await res.json();
        setReadReceiptsVisible(!newValue);
        toast.error(data.error || 'Failed to update read receipts preference');
        return;
      }
      toast.success(newValue ? 'Read receipts enabled' : 'Read receipts hidden');
    } catch {
      setReadReceiptsVisible(!newValue);
      toast.error('Network failure updating setting');
    }
  }

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
      window.location.replace('/');
    } catch {
      toast.error('Could not sign out. Please try again.');
      setSigningOut(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--color-bg)] flex items-center justify-center font-sans text-xs text-[var(--color-muted)]">
        <Loader2 className="h-5 w-5 animate-spin text-[var(--color-primary)] mr-2" />
        <span>Loading parameters...</span>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--color-bg)] text-[var(--color-text)] antialiased selection:bg-[var(--color-primary)] selection:text-[var(--color-primary-foreground)]">
      {/* Header */}
      <div className="sticky top-0 z-10 bg-[var(--color-surface)] border-b border-[var(--color-border)]">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => router.push('/dashboard')}
            className="p-1 rounded text-[var(--color-muted)] hover:text-[var(--color-text)] transition-colors"
            aria-label="Back to dashboard"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-primary)]" />
            <h1 className="text-sm font-sans font-medium normal-case tracking-normal text-[var(--color-text)]">
              System Parameters � Settings
            </h1>
          </div>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
        <section aria-label="Account session" className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3">
          <div>
            <p className="text-sm font-medium">Account session</p>
            <p className="text-xs text-[var(--color-muted)]">Sign out on this device.</p>
          </div>
          <Button type="button" variant="outline" onClick={handleSignOut} disabled={signingOut} className="min-h-11 shrink-0 gap-2">
            <LogOut aria-hidden="true" className="h-4 w-4" />
            {signingOut ? 'Signing out…' : 'Sign out'}
          </Button>
        </section>
        {/* Profile Section */}
        <section id="edit-profile" aria-labelledby="edit-profile-heading" className="scroll-mt-16 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-[var(--color-border)] flex flex-wrap items-center justify-between gap-2">
            <h2 id="edit-profile-heading" tabIndex={-1} className="flex items-center gap-2 text-sm font-semibold">
              <User aria-hidden="true" className="h-4 w-4 text-[var(--color-primary)]" />
              Edit profile
            </h2>
            <Link href="/dashboard/profile" className="inline-flex min-h-11 items-center rounded-md border border-[var(--color-border)] px-3 text-sm font-medium hover:bg-[var(--color-surface-raised)]">
              View profile
            </Link>
          </div>

          <div className="divide-y divide-[var(--color-border)] text-xs">
            {/* Display Name */}
            <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-medium text-[var(--color-text)]">Display name</p>
                <p className="text-xs text-[var(--color-muted)] mt-0.5">{profile?.display_name}</p>
                {nameLocked && nameAvailableAt ? (
                  <p className="mt-1 text-xs text-[var(--color-muted)]">
                    You can change it again on <time dateTime={nameAvailableAt.toISOString()}>{displayNameLocalTime(nameAvailableAt)}</time>.
                  </p>
                ) : <p className="mt-1 text-xs text-[var(--color-muted)]">Change it once every {DISPLAY_NAME_COOLDOWN_DAYS} days.</p>}
              </div>
              <button
                type="button"
                disabled={nameLocked || saving}
                aria-expanded={editSection === 'name' && !nameLocked}
                onClick={() => setEditSection(editSection === 'name' ? null : 'name')}
                className="min-h-11 px-2 text-xs text-[var(--color-primary)] hover:underline disabled:text-[var(--color-muted)] disabled:no-underline"
              >
                {nameLocked ? 'Name locked' : 'Edit display name'}
              </button>
            </div>
            {editSection === 'name' && !nameLocked && (
              <div className="px-4 py-3 space-y-3 bg-[var(--color-surface-raised)] font-sans">
                <Input
                  value={displayName}
                  onChange={(e) =>
                    setDisplayName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                  }
                  aria-label="New display name"
                  placeholder="New display name"
                  maxLength={30}
                  className="text-xs"
                />
                <div className="flex justify-end gap-2 text-xs">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setDisplayName(profile!.display_name);
                      setEditSection(null);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button size="sm" onClick={handleSave} disabled={saving}>
                    {saving ? 'Saving...' : 'Save'}
                  </Button>
                </div>
              </div>
            )}

            {/* Bio */}
            <div className="px-4 py-3.5 flex items-center justify-between">
              <div className="min-w-0 pr-4">
                <p className="font-medium text-[var(--color-text)]">Broadcast Bio</p>
                <p className="text-xs text-[var(--color-text-secondary)] line-clamp-1 mt-0.5">
                  {profile?.bio || 'No bio configured'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditSection(editSection === 'bio' ? null : 'bio')}
                className="font-sans text-xs text-[var(--color-primary)] hover:underline shrink-0"
              >
                Edit
              </button>
            </div>
            {editSection === 'bio' && (
              <div className="px-4 py-3 space-y-3 bg-[var(--color-surface-raised)]">
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  maxLength={MAX_BIO_LENGTH}
                  rows={3}
                  className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-xs text-[var(--color-text)] resize-none focus:outline-none"
                />
                <div className="flex items-center justify-between font-sans text-xs text-[var(--color-muted)]">
                  <span>
                    {bio.length}/{MAX_BIO_LENGTH}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setBio(profile!.bio || '');
                        setEditSection(null);
                      }}
                      className="font-sans text-xs"
                    >
                      Cancel
                    </Button>
                    <Button size="sm" onClick={handleSave} disabled={saving} className="font-sans text-xs">
                      {saving ? 'Saving...' : 'Save'}
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Interests */}
            <div className="px-4 py-3.5 flex items-center justify-between">
              <div>
                <p className="font-medium text-[var(--color-text)]">Topic Tags</p>
                <div className="flex flex-wrap gap-1 mt-1 font-sans">
                  {(profile?.interests || []).slice(0, 4).map((i) => (
                    <span
                      key={i}
                      className="text-xs bg-[var(--color-surface-raised)] border border-[var(--color-border)] text-[var(--color-text-secondary)] px-2 py-0.5 rounded"
                    >
                      #{i}
                    </span>
                  ))}
                  {(profile?.interests?.length || 0) > 4 && (
                    <span className="text-xs text-[var(--color-muted)] px-1">
                      +{(profile?.interests?.length || 0) - 4} more
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditSection(editSection === 'interests' ? null : 'interests')}
                className="font-sans text-xs text-[var(--color-primary)] hover:underline shrink-0"
              >
                Edit
              </button>
            </div>
            {editSection === 'interests' && (
              <div className="px-4 py-3 space-y-3 bg-[var(--color-surface-raised)]">
                <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto font-sans text-xs">
                  {INTERESTS_LIST.map((interest) => (
                    <button
                      key={interest}
                      type="button"
                      onClick={() =>
                        setInterests((prev) =>
                          prev.includes(interest)
                            ? prev.filter((i) => i !== interest)
                            : prev.length < 10
                            ? [...prev, interest]
                            : prev
                        )
                      }
                      className={`px-2.5 py-1 rounded text-xs transition-colors ${
                        interests.includes(interest)
                          ? 'bg-[var(--color-primary)] text-[var(--color-primary-foreground)] font-medium'
                          : 'bg-[var(--color-surface)] text-[var(--color-text-secondary)] border border-[var(--color-border)] hover:border-[var(--color-text-secondary)]'
                      }`}
                    >
                      #{interest}
                    </button>
                  ))}
                </div>
                <div className="flex justify-end gap-2 font-sans text-xs">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setInterests(profile!.interests || []);
                      setEditSection(null);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button size="sm" onClick={handleSave} disabled={saving}>
                    {saving ? 'Saving...' : 'Save'}
                  </Button>
                </div>
              </div>
            )}

            {/* Mood Status */}
            <div className="px-4 py-3.5 flex items-center justify-between">
              <div className="min-w-0 pr-4">
                <p className="font-medium text-[var(--color-text)]">Mood Status</p>
                <p className="font-sans text-xs text-[var(--color-muted)] line-clamp-1 mt-0.5">
                  {profile?.mood_status || 'No status set'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditSection(editSection === 'mood' ? null : 'mood')}
                className="font-sans text-xs text-[var(--color-primary)] hover:underline shrink-0"
              >
                Edit
              </button>
            </div>
            {editSection === 'mood' && (
              <div className="px-4 py-3 space-y-3 bg-[var(--color-surface-raised)] font-sans">
                <Input
                  value={moodStatus}
                  onChange={(e) => setMoodStatus(e.target.value)}
                  placeholder="What are you up to? (max 60 chars)"
                  maxLength={60}
                  className="text-xs"
                />
                <div className="flex items-center justify-between text-xs text-[var(--color-muted)]">
                  <span>{moodStatus.length}/60</span>
                  <div className="flex gap-2">
                    {profile?.mood_status && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleSaveMood('')}
                        disabled={savingMood}
                      >
                        Clear
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setMoodStatus(profile?.mood_status || '');
                        setEditSection(null);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button size="sm" onClick={() => handleSaveMood()} disabled={savingMood}>
                      {savingMood ? 'Saving...' : 'Save'}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-medium text-[var(--color-text)]">Browser alerts</h2>
              <p className="mt-1 text-xs text-[var(--color-muted)]">Show private alerts for messages and connection requests while Anon Connect is open in another tab.</p>
            </div>
            <Button type="button" variant="outline" disabled={settingAlerts} aria-pressed={messageAlerts} onClick={toggleMessageAlerts}>
              {messageAlerts ? 'Turn off' : 'Enable'}
            </Button>
          </div>
        </section>

        {/* Privacy Section */}
        <section className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center gap-2 font-sans text-xs text-[var(--color-text)] font-semibold normal-case tracking-normal">
            <Shield className="h-3.5 w-3.5 text-emerald-500" />
            <span>Broadcast Discovery</span>
          </div>
          <div className="divide-y divide-[var(--color-border)]">
            <div className="px-4 py-3.5 flex items-center justify-between text-xs">
              <div>
                <p className="font-medium text-[var(--color-text)]">Active in Directory Pool</p>
                <p className="text-xs text-[var(--color-muted)] mt-0.5">
                  When disabled, peers cannot find your profile in Discover
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isVisible}
                onClick={handleVisibilityToggle}
                className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                  isVisible ? 'bg-emerald-500' : 'bg-[var(--color-border)]'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${
                    isVisible ? 'translate-x-4' : ''
                  }`}
                />
              </button>
            </div>

            <div className="px-4 py-3.5 flex items-center justify-between text-xs">
              <div className="pr-4">
                <p className="font-medium text-[var(--color-text)]">Read Receipts</p>
                <p className="text-xs text-[var(--color-muted)] mt-0.5">
                  Allow peers to see when you have read their messages
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={readReceiptsVisible}
                onClick={handleReadReceiptsToggle}
                className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${
                  readReceiptsVisible ? 'bg-emerald-500' : 'bg-[var(--color-border)]'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${
                    readReceiptsVisible ? 'translate-x-4' : ''
                  }`}
                />
              </button>
            </div>
          </div>
        </section>

        {/* Appearance Section */}
        <section className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center gap-2 font-sans text-xs text-[var(--color-text)] font-semibold normal-case tracking-normal">
            <Palette className="h-3.5 w-3.5 text-[var(--color-primary)]" />
            <span>Visual Theme</span>
          </div>
          <div className="p-4">
            <div className="grid grid-cols-3 gap-2 font-sans text-xs">
              {[
                { value: 'light', icon: Sun, label: 'Light' },
                { value: 'dark', icon: Moon, label: 'Dark' },
                { value: 'system', icon: Monitor, label: 'System' },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setTheme(opt.value)}
                  className={`flex flex-col items-center gap-1.5 py-2.5 rounded-lg border transition-colors ${
                    theme === opt.value
                      ? 'border-[var(--color-primary)] bg-[var(--color-surface-raised)] text-[var(--color-text)] font-medium ring-1 ring-[var(--color-primary)]'
                      : 'border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-muted)] hover:text-[var(--color-text)]'
                  }`}
                >
                  <opt.icon className="h-4 w-4" />
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Danger Zone */}
        <section className="bg-[var(--color-surface)] border border-red-500/20 rounded-xl overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-red-500/20 flex items-center gap-2 font-sans text-xs text-red-500 font-semibold normal-case tracking-normal">
            <Trash2 className="h-3.5 w-3.5" />
            <span>Danger Zone � Purge Account</span>
          </div>
          <div className="p-4">
            {!showDeleteConfirm ? (
              <Button
                variant="destructive"
                size="sm"
                className="w-full font-sans text-xs h-8"
                onClick={() => setShowDeleteConfirm(true)}
              >
                Delete Account & Purge Identity
              </Button>
            ) : (
              <div className="space-y-3 font-sans text-xs">
                <p className="text-red-500 font-medium">
                  Irreversible operation: all messages, contacts, and presence data will be purged.
                </p>
                <p className="text-xs text-[var(--color-muted)]">
                  Type <strong>DELETE</strong> to confirm purge:
                </p>
                <Input
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="Type DELETE"
                  className="text-xs font-sans h-8"
                />
                <div className="flex gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="flex-1 text-xs"
                    onClick={() => {
                      setShowDeleteConfirm(false);
                      setDeleteConfirmText('');
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    className="flex-1 text-xs"
                    onClick={handleDeleteAccount}
                    disabled={deleteConfirmText !== 'DELETE' || deleting}
                  >
                    {deleting ? 'Purging...' : 'Confirm Purge'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* About & Guidelines */}
        <section className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl overflow-hidden shadow-sm font-sans text-xs">
          <div className="px-4 py-3 border-b border-[var(--color-border)] flex items-center gap-2 text-[var(--color-text)] font-semibold normal-case tracking-normal">
            <Info className="h-3.5 w-3.5 text-[var(--color-muted)]" />
            <span>Network Architecture</span>
          </div>
          <div className="divide-y divide-[var(--color-border)]">
            <div className="px-4 py-3 flex items-center justify-between">
              <span className="text-[var(--color-text)]">Network Build</span>
              <span className="text-[var(--color-muted)]">Anon Connect</span>
            </div>
            <Link
              href="/safety"
              className="px-4 py-3 flex items-center justify-between hover:bg-[var(--color-surface-raised)] transition-colors"
            >
              <span className="text-[var(--color-text)]">Safety Center</span>
              <ChevronRight className="h-3.5 w-3.5 text-[var(--color-muted)]" />
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}

