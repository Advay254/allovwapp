import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link2, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { CapabilityList, GatewaySession, LinkMethod, LinkStatus } from '@allov/shared';
import { Banner } from '../components/banner';
import { Button } from '../components/button';
import { Card } from '../components/card';
import { TextField } from '../components/field';
import { QrCode } from '../components/qr-code';
import { CardSkeleton } from '../components/skeleton';
import { ApiError, api } from '../lib/api';
import { formatCountdown } from '../lib/format';
import { useCanWrite } from '../lib/use-write-access';

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/** Linking a phone. It polls while an attempt is active and shows the code or QR to people who may change sessions. */
export function SessionLinkPanel({ session }: { session: GatewaySession }) {
  const queryClient = useQueryClient();
  const canWrite = useCanWrite();
  const [method, setMethod] = useState<LinkMethod>('pairing_code');
  const [phone, setPhone] = useState('');

  const capabilities = useQuery({
    queryKey: ['gw-capabilities', session.id],
    queryFn: () => api.get<CapabilityList>(`/sessions/${session.id}/capabilities`),
    staleTime: 5 * 60_000,
  });
  const link = useQuery({
    queryKey: ['gw-link', session.id],
    queryFn: () => api.get<LinkStatus>(`/sessions/${session.id}/link`),
    // 2 seconds while an attempt is running, 10 seconds otherwise. React Query pauses both while the tab is hidden.
    refetchInterval: (query) => (query.state.data?.active ? 2000 : 10_000),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['gw-link', session.id] });
    void queryClient.invalidateQueries({ queryKey: ['gw-session', session.id] });
    void queryClient.invalidateQueries({ queryKey: ['gw-sessions'] });
  };
  const start = useMutation({
    mutationFn: () =>
      api.post<LinkStatus>(
        `/sessions/${session.id}/link`,
        method === 'qr' ? { method } : { method, phone },
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(['gw-link', session.id], data);
      refresh();
    },
  });
  const cancel = useMutation({
    mutationFn: () => api.del<LinkStatus>(`/sessions/${session.id}/link`),
    onSuccess: refresh,
  });

  const active = link.data?.active === true;
  const now = useNow(active);
  const secondsLeft =
    active && link.data?.expiresAt
      ? Math.max(0, Math.ceil((new Date(link.data.expiresAt).getTime() - now) / 1000))
      : 0;

  if (session.linked) return null;
  const available = new Set(
    (capabilities.data?.items ?? []).filter((item) => item.available).map((item) => item.id),
  );
  const methods = [
    ...(available.has('session.link.pairing_code')
      ? [{ value: 'pairing_code', label: 'Pairing code' }]
      : []),
    ...(available.has('session.link.qr') ? [{ value: 'qr', label: 'QR code' }] : []),
  ];
  const phoneInvalid = method === 'pairing_code' && !/^[1-9][0-9]{6,14}$/.test(phone);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!phoneInvalid) start.mutate();
  };

  return (
    <Card
      title="Link a phone"
      description="Connect a WhatsApp number to this session. The phone stays the owner of the account."
    >
      {link.isPending || capabilities.isPending ? (
        <CardSkeleton rows={3} />
      ) : !canWrite ? (
        <Banner tone="info" title="You can view this session only">
          Owners, admins and developers can link a phone. Codes are never shown to read only
          accounts.
        </Banner>
      ) : active && link.data ? (
        <div className="space-y-4">
          {link.data.method === 'pairing_code' ? (
            link.data.pairingCode ? (
              <div className="space-y-3">
                <p className="text-sm text-muted">Enter this code on the phone:</p>
                <p
                  aria-label={`Pairing code ${link.data.pairingCode.split('').join(' ')}`}
                  className="inline-block rounded-md border border-line-strong bg-canvas px-4 py-3 font-mono text-2xl font-semibold tracking-widest text-ink"
                >
                  {link.data.pairingCode}
                </p>
                <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
                  <li>Open WhatsApp on the phone.</li>
                  <li>Go to Linked devices, then Link a device.</li>
                  <li>Choose Link with phone number instead, and type the code.</li>
                </ol>
              </div>
            ) : (
              <p role="status" className="text-sm text-muted">
                Asking WhatsApp for a pairing code...
              </p>
            )
          ) : link.data.qr ? (
            <div className="space-y-3">
              <QrCode value={link.data.qr} />
              <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
                <li>Open WhatsApp on the phone.</li>
                <li>Go to Linked devices, then Link a device.</li>
                <li>Point the camera at this code. It refreshes by itself.</li>
              </ol>
            </div>
          ) : (
            <p role="status" className="text-sm text-muted">
              Waiting for WhatsApp to produce a QR code...
            </p>
          )}
          <p className="text-sm text-muted">
            This attempt ends in <span className="font-mono">{formatCountdown(secondsLeft)}</span>.
          </p>
          {cancel.error instanceof ApiError ? (
            <Banner tone="warning" title={cancel.error.message} />
          ) : null}
          <Button
            variant="secondary"
            icon={X}
            loading={cancel.isPending}
            onClick={() => cancel.mutate()}
          >
            Cancel linking
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="max-w-md space-y-4" noValidate>
          {link.data &&
          link.data.failureReason &&
          (link.data.state === 'failed' || link.data.state === 'expired') ? (
            <Banner tone="warning" title="The last attempt did not finish">
              {link.data.failureReason}
            </Banner>
          ) : null}
          {methods.length === 0 ? (
            <Banner tone="info" title="Linking is not available">
              This connection provider cannot link phones.
            </Banner>
          ) : (
            <>
              <div>
                <p id="link-method-label" className="text-sm font-medium text-ink">
                  How to link
                </p>
                <div
                  role="tablist"
                  aria-labelledby="link-method-label"
                  className="mt-1 flex rounded-md border border-line-strong bg-canvas p-1"
                  onKeyDown={(event) => {
                    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                    const index = methods.findIndex((item) => item.value === method);
                    const next =
                      methods[
                        (index + (event.key === 'ArrowRight' ? 1 : methods.length - 1)) %
                          methods.length
                      ];
                    if (next) setMethod(next.value as LinkMethod);
                  }}
                >
                  {methods.map((item) => (
                    <button
                      key={item.value}
                      type="button"
                      role="tab"
                      id={`link-tab-${item.value}`}
                      aria-selected={method === item.value}
                      aria-controls="link-tab-panel"
                      tabIndex={method === item.value ? 0 : -1}
                      onClick={() => setMethod(item.value as LinkMethod)}
                      className={`min-h-11 flex-1 rounded-sm px-3 text-sm ${
                        method === item.value
                          ? 'bg-surface font-semibold text-ink shadow-card'
                          : 'text-muted hover:text-ink'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
              <div
                id="link-tab-panel"
                role="tabpanel"
                aria-labelledby={`link-tab-${method}`}
                className="space-y-4"
              >
                {method === 'pairing_code' ? (
                  <TextField
                    label="Phone number"
                    info="The number you are linking, starting with the country code."
                    name="phone"
                    inputMode="numeric"
                    autoComplete="off"
                    value={phone}
                    maxLength={20}
                    placeholder="254712345678"
                    error={
                      phone && phoneInvalid
                        ? 'Use digits only, with the country code, 7 to 15 digits.'
                        : null
                    }
                    helper="The number you are linking, starting with the country code."
                    onChange={(event) => {
                      setPhone(event.target.value.replace(/[\s+()-]/g, '').replace(/^00/, ''));
                      start.reset();
                    }}
                  />
                ) : null}
                {method === 'qr' ? (
                  <p className="text-sm text-muted">
                    A QR code will appear here. You scan it from WhatsApp on the phone.
                  </p>
                ) : null}
              </div>
              <div aria-live="polite" className="space-y-2">
                {start.error instanceof ApiError ? (
                  <Banner tone="warning" title={start.error.message}>
                    {start.error.retryAfterSeconds
                      ? `Try again in about ${Math.ceil(start.error.retryAfterSeconds / 60)} min.`
                      : undefined}
                  </Banner>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  type="submit"
                  icon={Link2}
                  loading={start.isPending}
                  disabled={phoneInvalid}
                >
                  Start linking
                </Button>
                {link.data ? (
                  <span className="text-sm text-muted">
                    {link.data.attemptsLeftThisHour} attempts left this hour
                  </span>
                ) : null}
              </div>
            </>
          )}
        </form>
      )}
    </Card>
  );
}
