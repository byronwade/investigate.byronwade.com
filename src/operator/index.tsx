import { ArrowsClockwise } from '@phosphor-icons/react/dist/csr/ArrowsClockwise';
import { LockKey } from '@phosphor-icons/react/dist/csr/LockKey';
import { ShieldCheck } from '@phosphor-icons/react/dist/csr/ShieldCheck';
import { SignOut } from '@phosphor-icons/react/dist/csr/SignOut';
import { Stack } from '@phosphor-icons/react/dist/csr/Stack';
import { StopCircle } from '@phosphor-icons/react/dist/csr/StopCircle';
import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { Input } from '#/components/ui/input';
import { cn } from '#/lib/utils';
import {
  type Challenge,
  command,
  type Details,
  Locked,
  label,
  type Packet,
  type Study,
  type Summary,
  utc,
} from './api';
import { Approvals, Costs, Protocol, Timeline } from './records';

const tabs = ['Protocol', 'Approvals', 'Execution & evidence', 'Usage'] as const;
const never = 'CONNECTIVITY';
const cardStyles = 'rounded-[var(--radius-lg)] border bg-card p-5 shadow-sm md:p-7';

function Operator() {
  const [token, setToken] = useState('');
  const [status, setStatus] = useState<Summary | undefined>();
  const [study, setStudy] = useState<Study | undefined>();
  const [detail, setDetail] = useState<Details | undefined>();
  const [round, setRound] = useState('');
  const [subject, setSubject] = useState('');
  const [tab, setTab] = useState<string>(tabs[0]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const locked = useCallback(() => {
    setStatus(undefined);
    setStudy(undefined);
    setDetail(undefined);
    setToken('');
    setRound('');
    setSubject('');
    setTab(tabs[0]);
    setNotice('');
  }, []);

  const fail = useCallback(
    (err: unknown) => {
      if (err instanceof Locked) locked();
      setError(err instanceof Error ? err.message : 'Operator unreachable');
    },
    [locked],
  );

  const loadStatus = useCallback(
    async (activeToken: string) => {
      try {
        const data = await command<Summary>({ op: 'status' }, activeToken);
        setStatus(data);
      } catch (err) {
        fail(err);
      }
    },
    [fail],
  );

  const refresh = useCallback(() => {
    if (token) void loadStatus(token);
  }, [token, loadStatus]);

  const selected = round || status?.investigations.at(-1)?.id || '';
  const current = status?.investigations.find((item) => item.id === selected);
  const studies = [
    ...(status?.investigations ?? []),
    ...(status?.plans.some((item) => item.study === never)
      ? [{ id: never, title: 'Provider check', status: 'Connectivity only', question: null }]
      : []),
  ];
  const plans = status?.plans.filter((item) => item.study === selected.split('-R')[0]) ?? [];
  const plan = plans.find((item) => item.id === subject) ?? plans[0];
  const job = status?.jobs.find((item) => item.subject === plan?.id);
  const selectedId = plan?.id;

  useEffect(() => {
    if (!token) return;
    void loadStatus(token);
  }, [token, loadStatus]);

  useEffect(() => {
    if (!token) return;
    const timer = window.setInterval(
      () => void loadStatus(token),
      status?.active.length ? 2000 : 12000,
    );
    return () => clearInterval(timer);
  }, [token, status?.active.length, loadStatus]);

  useEffect(() => {
    let fresh = true;
    setStudy(undefined);
    if (selected && selected !== never && token) {
      command<Study>({ op: 'study', round: selected }, token)
        .then((value) => {
          if (fresh) setStudy(value);
        })
        .catch((err) => {
          if (fresh) fail(err);
        });
    }
    return () => {
      fresh = false;
    };
  }, [selected, token, fail]);

  useEffect(() => {
    let fresh = true;
    if (selectedId && token) {
      command<Details>({ op: 'inspect', subject: selectedId }, token)
        .then((value) => {
          if (fresh) setDetail(value);
        })
        .catch((err) => {
          if (fresh) fail(err);
        });
    } else {
      setDetail(undefined);
    }
    return () => {
      fresh = false;
    };
  }, [selectedId, token, fail]);

  async function send(packet: Packet): Promise<Challenge | undefined> {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const result = await command<Challenge>(packet, token);
      if (packet.op !== 'challenge') {
        setNotice(
          packet.op === 'sign'
            ? 'Signature verified and recorded.'
            : `Recorded ${label(String(packet.op))}.`,
        );
        refresh();
      }
      return result;
    } catch (err) {
      fail(err);
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  function select(id: string) {
    setRound(id);
    setSubject('');
    setTab(tabs[0]);
    setError('');
    setDetail(undefined);
    setNotice('');
  }

  function apply(op: string) {
    const target =
      op === 'emergency'
        ? 'all jobs and revoke active authorizations'
        : `${plan?.run ?? ''} · ${plan?.rate?.model ?? 'offline'}${job ? ` · job ${job.id}` : ''}`;
    if (window.confirm(`${label(op).toUpperCase()} ${target}?`)) {
      void send({ op, job: job?.id, subject: plan?.id });
    }
  }

  const ready = Boolean(status?.operate && plan?.ready && (!plan.rate || status.live));
  const transition = !job
    ? 'start'
    : ['paused', 'suspended', 'stopped'].includes(job.state)
      ? 'resume'
      : job.state === 'queued' ||
          (job.state === 'running' && (job.expires ?? 0) <= (status?.now ?? 0))
        ? 'recover'
        : '';
  const inactive = !job || ['complete', 'stopped', 'failed'].includes(job.state);
  const fault = error ? (
    <p
      role="alert"
      className="my-4 rounded-[var(--radius-md)] border border-destructive p-3 text-sm text-destructive"
    >
      {error}
    </p>
  ) : null;

  return (
    <>
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 md:px-8">
          <div className="flex items-center gap-2">
            <Stack className="size-6 text-primary" aria-hidden="true" />
            <span className="font-[family-name:var(--font-display)] text-xl font-semibold tracking-tight">
              Investigate
            </span>
            <span className="ml-2 border-l pl-4 text-sm text-muted-foreground">
              Research operator
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              <LockKey aria-hidden="true" /> Local only
            </Badge>
            {status ? (
              <>
                <Badge variant="secondary">{status.operate ? 'Operator' : 'Read only'}</Badge>
                <Button aria-label="Refresh status" variant="ghost" size="icon" onClick={refresh}>
                  <ArrowsClockwise aria-hidden="true" />
                </Button>
                <Button
                  aria-label="Lock console"
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    void command({ op: 'logout' }, token).catch(() => {});
                    locked();
                  }}
                >
                  <SignOut aria-hidden="true" />
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </header>
      {!token ? (
        <main className="mx-auto max-w-lg px-4 pt-16 md:pt-32">
          <div className={cardStyles}>
            <ShieldCheck className="mb-6 size-9 text-primary" aria-hidden="true" />
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight">
              Open the research ledger
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Use the temporary passphrase set in this computer’s terminal. Keep API keys and
              signing keys out of the browser.
            </p>
            {fault}
            <form
              className="mt-6 space-y-3"
              onSubmit={async (event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const passphrase = new FormData(form).get('local');
                form.reset();
                setBusy(true);
                setError('');
                try {
                  const res = await command<{ token: string }>({ op: 'login', passphrase });
                  setToken(res.token);
                } catch (err) {
                  fail(err);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <div className="space-y-2 text-sm">
                <label htmlFor="console-passphrase" className="block">
                  Console passphrase
                </label>
                <Input
                  id="console-passphrase"
                  name="local"
                  type="password"
                  required
                  autoComplete="off"
                  maxLength={128}
                />
              </div>
              <Button type="submit" className="w-full" disabled={busy}>
                Unlock console
              </Button>
            </form>
          </div>
        </main>
      ) : !status ? (
        <main className="mx-auto max-w-lg p-8">{fault ?? 'Opening the local ledger…'}</main>
      ) : (
        <main className="mx-auto max-w-6xl px-4 py-8 md:px-8">
          <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-[family-name:var(--font-display)] text-3xl font-semibold tracking-tight">
                Research ledger
              </h1>
              <p className="mt-2 font-[family-name:var(--font-mono)] text-xs text-muted-foreground">
                {status.live
                  ? 'Provider dispatch permitted for signed plans'
                  : 'Provider dispatch disabled'}
                {status.enrolled
                  ? ` · Epoch ${status.epoch}`
                  : ' · Archive only · Signing authorities not enrolled'}
              </p>
            </div>
            {status.operate ? (
              <Button
                variant="outline"
                className="text-destructive"
                onClick={() => apply('emergency')}
              >
                <StopCircle aria-hidden="true" /> Emergency stop
              </Button>
            ) : null}
          </div>
          {fault}
          <output className="mb-4 block text-sm empty:hidden">{notice}</output>
          <div className="grid items-start gap-6 md:grid-cols-[15rem_minmax(0,1fr)]">
            <label className="grid min-w-0 gap-2 text-sm md:hidden">
              Select investigation
              <select
                className="min-w-0 max-w-full rounded-[var(--radius-md)] border bg-card p-3"
                value={selected}
                onChange={(event) => select(event.target.value)}
              >
                {studies.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id} · {label(item.status)}
                  </option>
                ))}
              </select>
            </label>
            <aside className="hidden gap-2 md:grid" aria-label="Investigations">
              <h2 className="mb-1 text-sm font-medium">Investigations</h2>
              {studies.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => select(item.id)}
                  aria-current={item.id === selected ? 'true' : undefined}
                  className={cn(
                    'rounded-[var(--radius-md)] border px-4 py-3 text-left transition-colors hover:bg-muted',
                    item.id === selected && 'border-primary bg-secondary',
                  )}
                >
                  <span className="font-[family-name:var(--font-mono)] text-xs">{item.id}</span>
                  <span className="my-1 block text-sm font-medium leading-snug">{item.title}</span>
                  <span className="text-xs capitalize text-muted-foreground">
                    {label(item.status)}
                  </span>
                </button>
              ))}
            </aside>
            <section className={cn(cardStyles, 'min-w-0 text-sm leading-relaxed break-words')}>
              <span className="font-[family-name:var(--font-mono)] text-xs text-muted-foreground">
                {selected}
              </span>
              <h2 className="mb-5 mt-2 font-[family-name:var(--font-display)] text-xl font-semibold tracking-tight md:text-2xl">
                {current?.title ?? 'Provider check'}
              </h2>
              {plan ? (
                <div className="mb-4 space-y-3 border-y py-4">
                  <label className="flex flex-wrap items-center gap-3">
                    Plan
                    <select
                      className="min-w-0 max-w-full rounded-[var(--radius-sm)] border bg-background p-1"
                      value={plan.id}
                      onChange={(event) => {
                        setSubject(event.target.value);
                        setDetail(undefined);
                      }}
                    >
                      {plans.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.run} · {item.mode}
                        </option>
                      ))}
                    </select>
                    <Badge variant="outline">
                      {job?.state ??
                        (plan.decisions.includes('reject')
                          ? 'Rejected'
                          : plan.expires <= status.now
                            ? 'Expired'
                            : plan.ready
                              ? 'Authorized'
                              : 'Approval pending')}
                    </Badge>
                  </label>
                  <div>
                    {plan.rate?.model ?? 'Offline'} · Deadline {utc(plan.expires)}
                  </div>
                  <p className="font-[family-name:var(--font-mono)] text-xs">
                    {plan.decisions.join(' · ') || 'No active approvals'}
                  </p>
                  {job ? (
                    <>
                      <p>
                        Job {job.id} · {job.step} of {job.total} checkpoints{' '}
                        {job.role ? `· ${label(job.role)}` : ''}
                      </p>
                      {status.referrals.some((x) => x.job === job.id) ? (
                        <p>
                          Transferred to private publication review. Disclosure requires a separate
                          decision.
                        </p>
                      ) : null}
                      {status.pending_referrals.some((x) => x.job === job.id) ? (
                        <p role="alert">
                          Publication handoff pending. After restoring the private register, run{' '}
                          <code>python -B -E -m research.assisted refer {job.id}</code>.
                        </p>
                      ) : null}
                      <div
                        role="progressbar"
                        aria-label="Checkpoint progress"
                        aria-valuenow={job.step}
                        aria-valuemin={0}
                        aria-valuemax={job.total}
                        className="flex gap-1"
                      >
                        {Array.from({ length: job.total }, (_, i) => i + 1).map((stepNumber) => (
                          <span
                            key={`step-${stepNumber}`}
                            className={cn(
                              'h-2 flex-1 rounded',
                              stepNumber <= job.step ? 'bg-primary' : 'bg-muted',
                            )}
                          />
                        ))}
                      </div>
                    </>
                  ) : null}
                  {status.operate ? (
                    <div className="flex flex-wrap gap-2">
                      {transition ? (
                        <Button
                          className="capitalize"
                          disabled={busy || !ready || status.active.length > 0}
                          onClick={() => apply(transition)}
                        >
                          {transition}
                        </Button>
                      ) : null}
                      <Button
                        variant="outline"
                        disabled={busy || !['queued', 'running'].includes(job?.state ?? '')}
                        onClick={() => apply('pause')}
                      >
                        Pause
                      </Button>
                      <Button
                        variant="outline"
                        disabled={busy || inactive}
                        onClick={() => apply('stop')}
                      >
                        Stop
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="mb-5 rounded-[var(--radius-md)] bg-muted p-3">
                  {status.enrolled
                    ? 'No execution plan registered. Prepare a bounded plan in the local CLI before signing.'
                    : 'Archive access only. Approval, spending and execution are locked.'}
                </p>
              )}
              <nav
                aria-label="Investigation detail"
                className="mb-6 grid grid-cols-2 gap-x-2 gap-y-1 border-b sm:flex sm:flex-wrap sm:gap-x-5"
              >
                {tabs.map((item) => (
                  <button
                    type="button"
                    key={item}
                    className={cn(
                      'border-b-2 py-2 text-left transition-colors',
                      item === tab
                        ? 'border-primary font-semibold'
                        : 'border-transparent text-muted-foreground hover:text-foreground',
                    )}
                    aria-current={item === tab ? 'true' : undefined}
                    onClick={() => setTab(item)}
                  >
                    {item}
                  </button>
                ))}
              </nav>
              {tab === tabs[0] ? (
                selected === never ? (
                  'One request for READY. No scientific prompts or experiments.'
                ) : study ? (
                  <Protocol study={study} />
                ) : (
                  'Loading protocol…'
                )
              ) : null}
              {tab === tabs[1] ? (
                plan && detail ? (
                  <Approvals
                    key={`${plan.id}-${status.epoch}`}
                    plan={plan}
                    detail={detail}
                    operate={status.operate}
                    send={send}
                  />
                ) : (
                  'No decisions to sign.'
                )
              ) : null}
              {tab === tabs[2] ? (
                detail ? (
                  <Timeline detail={detail} job={job} roles={status.roles} />
                ) : (
                  'No active execution. Historical results are under Protocol.'
                )
              ) : null}
              {tab === tabs[3] ? <Costs plan={plan} job={job} usage={status.usage} /> : null}
            </section>
          </div>
        </main>
      )}
    </>
  );
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Operator root element not found.');
}
createRoot(rootElement).render(<Operator />);
