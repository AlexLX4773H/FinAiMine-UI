import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  clearCachedUiCsrf,
  fetchUiCsrf,
  getUiCsrfGeneration,
  setCachedUiCsrf,
} from '../app/auth/uiAuth';
import { useServiceStatus } from '../app/services/serviceStatus';
import { PanelError } from '../components/PanelError';
import { Skeleton } from '../components/Skeleton';
import type { AccessRequestRole, AccessRequestStatus, Profile as ProfileData, Role } from '../data/contract';
import { AccountChangedError, ActionError, AuthError } from '../data/errors';
import {
  useCreateAccessRequest,
  useMe,
  useProfile,
  useWithdrawAccessRequest,
  useUpdateEmail,
} from '../data/queries';
import { notifyUiAuthChanged, reportAccountChanged, reportSessionExpired } from '../data/session';
import { dataSource } from '../data/source';
import { env } from '../env';
import { fullDate, newsTime } from '../lib/format';
import styles from './Profile.module.css';

const ROLE_ORDER: Record<Role, number> = {
  viewer: 0,
  reader: 1,
  reader_plus: 2,
  writer: 3,
  contributor: 4,
  admin: 5,
};

const ROLE_LABELS: Record<Role, string> = {
  viewer: 'Viewer',
  reader: 'Reader',
  reader_plus: 'Reader+',
  writer: 'Writer',
  contributor: 'Contributor',
  admin: 'Admin',
};

const REQUESTABLE_ROLES: readonly AccessRequestRole[] = ['reader', 'reader_plus', 'writer', 'contributor'];

const ACCESS_LEVELS: readonly { role: Exclude<Role, 'admin'>; adds: string }[] = [
  {
    role: 'viewer',
    adds: 'Dashboard markets, stocks, funds, news, watchlists, tracking requests and the assistant.',
  },
  {
    role: 'reader',
    adds: 'Adds model predictions, plus tables, SQL and the wiki in the Data workspace. The workspace opens only on the home network at this level.',
  },
  {
    role: 'reader_plus',
    adds: 'Adds US stocks, to everything a Reader sees.',
  },
  {
    role: 'writer',
    adds: 'Adds running jobs in the Data workspace, on the home network only.',
  },
  {
    role: 'contributor',
    adds: 'Adds notebooks, custom code, settings, and opening the Data workspace over the internet if the admin has set that up. Trusted access: contributors can run code on the server.',
  },
];

const STATUS_META: Record<AccessRequestStatus, { label: string; className: string }> = {
  pending: { label: 'Pending', className: styles.pending },
  approved: { label: 'Approved', className: styles.approved },
  rejected: { label: 'Rejected', className: styles.rejected },
  withdrawn: { label: 'Withdrawn', className: styles.neutral },
  cancelled: { label: 'Cancelled', className: styles.neutral },
};

const FOCUS_RECHECK_COOLDOWN_MS = 1000;
const REASON_MAX = 500;
const PASSWORD_LENGTH_MESSAGE = 'Passwords are 12 to 256 characters.';
const PASSWORD_MISMATCH_MESSAGE = "The passwords don't match.";
const MISSING = '\u2014';

function formatTimestamp(value: string): string {
  const withTime = newsTime(value);
  if (withTime !== MISSING) return withTime;
  return fullDate(value);
}

function higherRequestableRoles(role: Role): AccessRequestRole[] {
  const rank = ROLE_ORDER[role];
  return REQUESTABLE_ROLES.filter((candidate) => ROLE_ORDER[candidate] > rank);
}

function describedBy(...ids: (string | false | null | undefined)[]): string | undefined {
  const joined = ids.filter((id): id is string => Boolean(id)).join(' ');
  return joined === '' ? undefined : joined;
}

interface PasswordFieldErrors {
  current?: string;
  new?: string;
  confirm?: string;
  form?: string;
}

function mapPasswordError(message: string): PasswordFieldErrors {
  if (message === 'Your current password is wrong.') return { current: message };
  if (message === PASSWORD_LENGTH_MESSAGE) return { new: message };
  if (message === PASSWORD_MISMATCH_MESSAGE) return { confirm: message };
  return { form: message };
}

interface RequestFieldErrors {
  role?: string;
  reason?: string;
  form?: string;
}

function mapRequestError(message: string): RequestFieldErrors {
  if (message === 'Choose a higher role.') return { role: message };
  if (message === 'Use 500 characters or fewer.') return { reason: message };
  return { form: message };
}

function isReadOnlyAccountMode(): boolean {
  return env.dataMode === 'sample' || env.authMode === 'dev';
}

function EmailSection({ profile, disabled }: { profile: ProfileData; disabled: boolean }) {
  const emailId = useId();
  const hintId = useId();
  const pendingHintId = useId();
  const errorId = useId();
  const updateEmail = useUpdateEmail();

  const [draft, setDraft] = useState(profile.email ?? '');
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const dirtyRef = useRef(false);
  const lastServerEmailRef = useRef<{ username: string; email: string | null }>({
    username: profile.username,
    email: profile.email,
  });

  useEffect(() => {
    const prev = lastServerEmailRef.current;
    if (prev.username !== profile.username) {
      dirtyRef.current = false;
      setDraft(profile.email ?? '');
      setError(null);
      setStatus(null);
      lastServerEmailRef.current = { username: profile.username, email: profile.email };
      return;
    }
    if (prev.email !== profile.email) {
      lastServerEmailRef.current = { username: profile.username, email: profile.email };
      if (!dirtyRef.current) {
        setDraft(profile.email ?? '');
      }
    }
  }, [profile.username, profile.email]);

  const hasPending = profile.access_request?.status === 'pending';

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (disabled || updateEmail.isPending) return;
    setError(null);
    setStatus(null);
    const trimmed = draft.trim();
    const expectedUser = profile.username;
    updateEmail.mutate(
      { body: { email: trimmed }, expectedUser },
      {
        onSuccess: () => {
          dirtyRef.current = false;
          setDraft(trimmed);
          lastServerEmailRef.current = { username: expectedUser, email: trimmed || null };
          setStatus(trimmed === '' ? 'Email removed.' : 'Email saved.');
        },
        onError: (err) => {
          if (err instanceof AuthError || err instanceof AccountChangedError) return;
          if (err instanceof ActionError) setError(err.message);
          else setError("Couldn't update your email right now. Try again.");
        },
      },
    );
  };

  return (
    <section className={styles.section} aria-labelledby="profile-email-heading">
      <h2 id="profile-email-heading" className={styles.sectionTitle}>
        Email
      </h2>
      <form className={styles.form} noValidate onSubmit={onSubmit}>
        <div className={styles.field}>
          <label htmlFor={emailId} className={styles.label}>
            Email address <span className={styles.optional}>(optional)</span>
          </label>
          <input
            id={emailId}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            maxLength={254}
            className={styles.input}
            value={draft}
            disabled={disabled || updateEmail.isPending}
            aria-invalid={Boolean(error)}
            aria-describedby={describedBy(hintId, hasPending && pendingHintId, error && errorId)}
            onChange={(event) => {
              dirtyRef.current = true;
              setDraft(event.target.value);
              if (error) setError(null);
              if (status) setStatus(null);
            }}
          />
          <p id={hintId} className={styles.hint}>
            Unverified. Used for access requests only, not for sign-in or password recovery. Leave blank and save to
            remove.
          </p>
          {hasPending && (
            <p id={pendingHintId} className={styles.hint}>
              Withdraw your pending access request before changing your email.
            </p>
          )}
          {error && (
            <p id={errorId} className={styles.error} role="alert">
              {error}
            </p>
          )}
        </div>
        <div className={styles.actions}>
          <button type="submit" className={styles.button} disabled={disabled || updateEmail.isPending}>
            {updateEmail.isPending ? 'Saving\u2026' : 'Save email'}
          </button>
        </div>
        {status && (
          <p className={styles.status} role="status" aria-live="polite">
            {status}
          </p>
        )}
      </form>
    </section>
  );
}

function PasswordSection({ username, disabled }: { username: string; disabled: boolean }) {
  const queryClient = useQueryClient();
  const currentId = useId();
  const newId = useId();
  const newHintId = useId();
  const confirmId = useId();
  const currentErrId = useId();
  const newErrId = useId();
  const confirmErrId = useId();
  const formErrId = useId();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<PasswordFieldErrors>({});
  const [status, setStatus] = useState<string | null>(null);

  // Defensively clear password inputs if username ever changes in place.
  useEffect(() => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setErrors({});
    setStatus(null);
  }, [username]);

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (disabled || saving) return;

    // Catch typing slips before sending, so the fields aren't wiped for a mistake the page can see.
    setStatus(null);
    const newLength = Array.from(newPassword).length;
    if (newLength < 12 || newLength > 256) {
      setErrors({ new: PASSWORD_LENGTH_MESSAGE });
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrors({ confirm: PASSWORD_MISMATCH_MESSAGE });
      return;
    }

    // Capture exact untrimmed password values, then clear state immediately so secrets never linger.
    const payload = { current: currentPassword, new: newPassword, confirm: confirmPassword };
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setErrors({});
    setStatus(null);
    setSaving(true);

    try {
      await dataSource.changePassword(payload, username);
      clearCachedUiCsrf();
      setStatus('Password changed. Other devices have been signed out.');
      notifyUiAuthChanged();
      void queryClient.invalidateQueries({ queryKey: ['me'] });
      void queryClient.invalidateQueries({ queryKey: ['profile', username] });

      const gen = getUiCsrfGeneration();
      try {
        const token = await fetchUiCsrf(env.workspaceUrl);
        if (token.username === username) {
          setCachedUiCsrf(token, gen);
        } else {
          reportAccountChanged(queryClient);
        }
      } catch (csrfErr) {
        if (csrfErr instanceof AuthError) {
          reportSessionExpired(queryClient);
        }
      }
    } catch (err) {
      if (err instanceof AuthError) {
        reportSessionExpired(queryClient);
      } else if (err instanceof AccountChangedError) {
        reportAccountChanged(queryClient);
      } else if (err instanceof ActionError) {
        setErrors(mapPasswordError(err.message));
      } else {
        setErrors({ form: "Couldn't change your password right now. Try again." });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={styles.section} aria-labelledby="profile-password-heading">
      <h2 id="profile-password-heading" className={styles.sectionTitle}>
        Password
      </h2>
      <p className={styles.hint}>
        Changing your password signs out your other devices and Data workspace sessions. This tab stays signed in.
      </p>
      <form className={styles.form} noValidate onSubmit={(event) => void onSubmit(event)}>
        <input
          type="text"
          name="username"
          autoComplete="username"
          value={username}
          readOnly
          tabIndex={-1}
          aria-hidden="true"
          className={styles.srOnly}
        />
        <div className={styles.field}>
          <label htmlFor={currentId} className={styles.label}>
            Current password
          </label>
          <input
            id={currentId}
            name="current-password"
            type="password"
            autoComplete="current-password"
            className={styles.input}
            value={currentPassword}
            disabled={disabled || saving}
            aria-invalid={Boolean(errors.current)}
            aria-describedby={describedBy(errors.current && currentErrId)}
            onChange={(event) => {
              setCurrentPassword(event.target.value);
              if (errors.current || errors.form) setErrors({});
              if (status) setStatus(null);
            }}
          />
          {errors.current && (
            <p id={currentErrId} className={styles.error} role="alert">
              {errors.current}
            </p>
          )}
        </div>

        <div className={styles.field}>
          <label htmlFor={newId} className={styles.label}>
            New password
          </label>
          <input
            id={newId}
            name="new-password"
            type="password"
            autoComplete="new-password"
            className={styles.input}
            value={newPassword}
            disabled={disabled || saving}
            aria-invalid={Boolean(errors.new)}
            aria-describedby={describedBy(newHintId, errors.new && newErrId)}
            onChange={(event) => {
              setNewPassword(event.target.value);
              if (errors.new || errors.form) setErrors({});
              if (status) setStatus(null);
            }}
          />
          <p id={newHintId} className={styles.hint}>
            12 to 256 characters.
          </p>
          {errors.new && (
            <p id={newErrId} className={styles.error} role="alert">
              {errors.new}
            </p>
          )}
        </div>

        <div className={styles.field}>
          <label htmlFor={confirmId} className={styles.label}>
            Confirm new password
          </label>
          <input
            id={confirmId}
            name="confirm-password"
            type="password"
            autoComplete="new-password"
            className={styles.input}
            value={confirmPassword}
            disabled={disabled || saving}
            aria-invalid={Boolean(errors.confirm)}
            aria-describedby={describedBy(errors.confirm && confirmErrId)}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              if (errors.confirm || errors.form) setErrors({});
              if (status) setStatus(null);
            }}
          />
          {errors.confirm && (
            <p id={confirmErrId} className={styles.error} role="alert">
              {errors.confirm}
            </p>
          )}
        </div>

        {errors.form && (
          <p id={formErrId} className={styles.error} role="alert">
            {errors.form}
          </p>
        )}

        <div className={styles.actions}>
          <button type="submit" className={styles.button} disabled={disabled || saving}>
            {saving ? 'Saving\u2026' : 'Change password'}
          </button>
        </div>
        {status && (
          <p className={styles.status} role="status" aria-live="polite">
            {status}
          </p>
        )}
      </form>
    </section>
  );
}

function AccessRequestSection({ profile, disabled }: { profile: ProfileData; disabled: boolean }) {
  const queryClient = useQueryClient();
  const roleSelectId = useId();
  const roleHintId = useId();
  const roleErrId = useId();
  const reasonId = useId();
  const reasonErrId = useId();
  const formErrId = useId();
  const withdrawErrId = useId();

  const createRequest = useCreateAccessRequest();
  const withdrawRequest = useWithdrawAccessRequest();

  const higherRoles = useMemo(() => higherRequestableRoles(profile.role), [profile.role]);
  const [selectedRole, setSelectedRole] = useState<AccessRequestRole | ''>(higherRoles[0] ?? '');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<RequestFieldErrors>({});
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    setSelectedRole((prev) => (prev !== '' && higherRoles.includes(prev) ? prev : (higherRoles[0] ?? '')));
  }, [higherRoles]);

  const latest = profile.access_request;
  const hasPending = latest?.status === 'pending';

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (disabled || createRequest.isPending || hasPending || selectedRole === '') return;
    setErrors({});
    setWithdrawError(null);
    setStatus(null);
    const expectedUser = profile.username;
    createRequest.mutate(
      { body: { requested_role: selectedRole, reason: reason.trim() }, expectedUser },
      {
        onSuccess: () => {
          setReason('');
          setStatus('Access request submitted.');
        },
        onError: (err) => {
          if (err instanceof AuthError || err instanceof AccountChangedError) return;
          if (err instanceof ActionError) {
            setErrors(mapRequestError(err.message));
            if (err.status === 409) {
              void queryClient.invalidateQueries({ queryKey: ['profile', expectedUser] });
              void queryClient.invalidateQueries({ queryKey: ['me'] });
            }
          } else {
            setErrors({ form: "Couldn't submit your access request right now. Try again." });
          }
        },
      },
    );
  };

  const onWithdraw = () => {
    if (disabled || !latest || latest.status !== 'pending' || withdrawRequest.isPending) return;
    setWithdrawError(null);
    setErrors({});
    setStatus(null);
    const expectedUser = profile.username;
    withdrawRequest.mutate(
      { id: latest.id, expectedUser },
      {
        onSuccess: () => {
          setStatus('Access request withdrawn.');
        },
        onError: (err) => {
          if (err instanceof AuthError || err instanceof AccountChangedError) return;
          if (err instanceof ActionError) {
            setWithdrawError(err.message);
            if (err.status === 409) {
              void queryClient.invalidateQueries({ queryKey: ['profile', expectedUser] });
              void queryClient.invalidateQueries({ queryKey: ['me'] });
            }
          } else {
            setWithdrawError("Couldn't withdraw your request right now. Try again.");
          }
        },
      },
    );
  };

  const roleHelp =
    selectedRole === 'contributor'
      ? 'Trusted access: contributors can run notebooks and code in the Data workspace and open it over the internet if the admin has set that up.'
      : selectedRole === 'reader_plus'
        ? 'Predictions and US stocks show here on the dashboard. At this level, the Data workspace opens only on the home network.'
        : selectedRole === 'reader' || selectedRole === 'writer'
          ? 'Predictions show here on the dashboard. At this level, the Data workspace opens only on the home network.'
          : '';

  return (
    <section className={styles.section} aria-labelledby="profile-access-heading">
      <h2 id="profile-access-heading" className={styles.sectionTitle}>
        Access request
      </h2>

      {latest && (
        <div className={styles.requestCard}>
          <div className={styles.requestMeta}>
            <span className={`${styles.badge} ${STATUS_META[latest.status].className}`}>
              {STATUS_META[latest.status].label}
            </span>
            <span className={styles.requestRole}>{ROLE_LABELS[latest.requested_role]}</span>
            <span className={styles.timestamp}>{formatTimestamp(latest.created_at)}</span>
          </div>
          {latest.reason && <p className={styles.reasonText}>{latest.reason}</p>}
          {latest.status === 'pending' && (
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={disabled || withdrawRequest.isPending}
                onClick={onWithdraw}
              >
                {withdrawRequest.isPending ? 'Withdrawing\u2026' : 'Withdraw request'}
              </button>
            </div>
          )}
          {withdrawError && (
            <p id={withdrawErrId} className={styles.error} role="alert">
              {withdrawError}
            </p>
          )}
        </div>
      )}

      {!hasPending && higherRoles.length === 0 && (
        <p className={styles.hint}>You already have Contributor access, the highest level you can request here.</p>
      )}

      {!hasPending && higherRoles.length > 0 && (
        <form className={styles.form} noValidate onSubmit={onSubmit}>
          {!profile.email && (
            <p className={styles.hint}>Add and save an email address above before requesting higher access.</p>
          )}
          <div className={styles.field}>
            <label htmlFor={roleSelectId} className={styles.label}>
              Requested access level
            </label>
            <select
              id={roleSelectId}
              name="requested_role"
              className={styles.select}
              value={selectedRole}
              disabled={disabled || createRequest.isPending}
              aria-invalid={Boolean(errors.role)}
              aria-describedby={describedBy(roleHelp && roleHintId, errors.role && roleErrId)}
              onChange={(event) => {
                setSelectedRole(event.target.value as AccessRequestRole);
                if (errors.role || errors.form) setErrors({});
                if (status) setStatus(null);
              }}
            >
              {higherRoles.map((role) => (
                <option key={role} value={role}>
                  {ROLE_LABELS[role]}
                </option>
              ))}
            </select>
            {roleHelp && (
              <p id={roleHintId} className={styles.hint}>
                {roleHelp}
              </p>
            )}
            {errors.role && (
              <p id={roleErrId} className={styles.error} role="alert">
                {errors.role}
              </p>
            )}
          </div>

          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label htmlFor={reasonId} className={styles.label}>
                Reason <span className={styles.optional}>(optional)</span>
              </label>
              <span className={styles.counter} aria-live="off">
                {`${reason.length}/${REASON_MAX}`}
              </span>
            </div>
            <textarea
              id={reasonId}
              name="reason"
              rows={3}
              maxLength={REASON_MAX}
              className={styles.textarea}
              value={reason}
              disabled={disabled || createRequest.isPending}
              aria-invalid={Boolean(errors.reason)}
              aria-describedby={describedBy(errors.reason && reasonErrId)}
              onChange={(event) => {
                setReason(event.target.value);
                if (errors.reason || errors.form) setErrors({});
                if (status) setStatus(null);
              }}
            />
            {errors.reason && (
              <p id={reasonErrId} className={styles.error} role="alert">
                {errors.reason}
              </p>
            )}
          </div>

          {errors.form && (
            <p id={formErrId} className={styles.error} role="alert">
              {errors.form}
            </p>
          )}

          <div className={styles.actions}>
            <button type="submit" className={styles.button} disabled={disabled || createRequest.isPending}>
              {createRequest.isPending ? 'Submitting\u2026' : 'Request access'}
            </button>
          </div>
        </form>
      )}

      {status && (
        <p className={styles.status} role="status" aria-live="polite">
          {status}
        </p>
      )}
    </section>
  );
}

/** Account settings page at `/profile` for every signed-in role. */
export default function Profile() {
  const queryClient = useQueryClient();
  const { dataUnavailable } = useServiceStatus();
  const meQuery = useMe();
  const username = meQuery.data?.username;
  const profileQuery = useProfile(username, !dataUnavailable);
  const lastFocusCheckRef = useRef(0);

  const readOnlyMode = isReadOnlyAccountMode();
  const busy = meQuery.isFetching || profileQuery.isFetching;

  // Recheck both /api/me and /api/me/profile when the user returns to the tab.
  useEffect(() => {
    if (!username || dataUnavailable) return;
    const recheck = () => {
      const now = Date.now();
      if (now - lastFocusCheckRef.current < FOCUS_RECHECK_COOLDOWN_MS) return;
      lastFocusCheckRef.current = now;
      void queryClient.invalidateQueries({ queryKey: ['me'] });
      void queryClient.invalidateQueries({ queryKey: ['profile', username] });
    };
    const onFocus = () => recheck();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') recheck();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [username, dataUnavailable, queryClient]);

  const refresh = () => {
    if (dataUnavailable) return;
    void meQuery.refetch();
    if (username) void profileQuery.refetch();
  };

  const profile = profileQuery.data;
  const isAdmin = profile?.role === 'admin';
  const controlsDisabled = dataUnavailable || readOnlyMode;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Account</h1>
          <p className={styles.subtitle}>Manage your email, password and access level.</p>
        </div>
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={dataUnavailable || busy}
          onClick={refresh}
        >
          {busy ? 'Refreshing\u2026' : 'Refresh'}
        </button>
      </header>

      {profileQuery.isError ? (
        <section className={styles.section} aria-labelledby="profile-identity-heading">
          <h2 id="profile-identity-heading" className={styles.sectionTitle}>
            Identity
          </h2>
          <PanelError error={profileQuery.error} onRetry={refresh} />
        </section>
      ) : !profile ? (
        <section className={styles.section} aria-labelledby="profile-identity-heading">
          <h2 id="profile-identity-heading" className={styles.sectionTitle}>
            Identity
          </h2>
          <div className={styles.skeleton} aria-hidden="true">
            <Skeleton height={24} />
            <Skeleton height={24} />
            <Skeleton height={24} />
          </div>
        </section>
      ) : (
        <>
          <section className={styles.section} aria-labelledby="profile-identity-heading">
            <h2 id="profile-identity-heading" className={styles.sectionTitle}>
              Identity
            </h2>
            <dl className={styles.facts}>
              <dt>Username</dt>
              <dd>{profile.username}</dd>
              <dt>Access level</dt>
              <dd>
                <span className={`${styles.badge} ${styles.currentBadge}`}>{ROLE_LABELS[profile.role]}</span>
              </dd>
              <dt>Email</dt>
              <dd>
                {profile.email ? (
                  <>
                    <span>{profile.email}</span>
                    <span className={styles.optional}>(unverified)</span>
                  </>
                ) : (
                  <span className={styles.optional}>Not set</span>
                )}
              </dd>
            </dl>
            {isAdmin && (
              <p className={styles.notice}>
                The admin account is managed outside the dashboard. Email, password and access requests are disabled
                here.
              </p>
            )}
            {!isAdmin && readOnlyMode && (
              <p className={styles.notice}>Account changes are disabled in sample or dev mode.</p>
            )}
          </section>

          <section className={styles.section} aria-labelledby="profile-levels-heading">
            <h2 id="profile-levels-heading" className={styles.sectionTitle}>
              Access levels
            </h2>
            <ul className={styles.levels}>
              {ACCESS_LEVELS.map((item) => (
                <li key={item.role} className={styles.levelItem}>
                  <div className={styles.levelHead}>
                    <span className={styles.levelName}>{ROLE_LABELS[item.role]}</span>
                    {profile.role === item.role && (
                      <span className={`${styles.badge} ${styles.currentBadge}`}>Current</span>
                    )}
                  </div>
                  <p className={styles.levelDesc}>{item.adds}</p>
                </li>
              ))}
            </ul>
          </section>

          {!isAdmin && (
            <>
              <EmailSection profile={profile} disabled={controlsDisabled} />
              <PasswordSection username={profile.username} disabled={controlsDisabled} />
              <AccessRequestSection profile={profile} disabled={controlsDisabled} />
            </>
          )}
        </>
      )}
    </div>
  );
}
