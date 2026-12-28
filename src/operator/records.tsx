import { CheckCircle } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { CircleDashed } from '@phosphor-icons/react/dist/csr/CircleDashed';
import { FileArrowDown } from '@phosphor-icons/react/dist/csr/FileArrowDown';
import { PlayCircle } from '@phosphor-icons/react/dist/csr/PlayCircle';
import { useState } from 'react';
import { Badge } from '#/components/ui/badge';
import { Button } from '#/components/ui/button';
import { Input } from '#/components/ui/input';
import { Textarea } from '#/components/ui/textarea';
import {
  type Challenge,
  type Details,
  type Job,
  label,
  money,
  type Packet,
  type Plan,
  type Study,
  type Summary,
  utc,
} from './api';

export function RecordText({ value }: { value: unknown }) {
  return (
    <pre className="my-3 max-h-96 overflow-auto whitespace-pre-wrap rounded-[var(--radius-md)] bg-muted p-4 font-[family-name:var(--font-mono)] text-xs leading-relaxed break-words">
      {typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
    </pre>
  );
}

export function Protocol({ study }: { study: Study }) {
  const keys = study.protocol ? Object.keys(study.protocol) : [];
  const defaultSection = keys[0] ?? '';
  const [section, setSection] = useState(defaultSection);
  const activeKey = study.protocol && section in study.protocol ? section : defaultSection;
  const archive = study.archive;
  return (
    <div className="space-y-5">
      {study.protocol ? (
        <>
          <p className="font-medium">{study.restriction}</p>
          <div className="flex flex-wrap gap-2">
            {keys.map((key) => (
              <Button
                key={key}
                variant={activeKey === key ? 'default' : 'outline'}
                size="sm"
                onClick={() => setSection(key)}
              >
                {key}
              </Button>
            ))}
          </div>
          <article className="max-w-prose whitespace-pre-wrap text-sm leading-7 break-words">
            {study.protocol[activeKey] ?? ''}
          </article>
        </>
      ) : null}
      {archive ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant="outline">{archive.result.verdict}</Badge>
            <span className="font-[family-name:var(--font-mono)] text-xs">
              Mean paired Δ {archive.result.mean_delta}
            </span>
          </div>
          <h3 className="text-lg font-semibold">{archive.question}</h3>
          <p>
            <strong>Hypothesis</strong> · {archive.hypothesis}
          </p>
          <p>
            <strong>Alternative</strong> · {archive.alternative}
          </p>
          <RecordText value={archive.equation} />
          <h4 className="font-semibold">Scope and limitations</h4>
          <RecordText value={archive.limits} />
          <details>
            <summary className="cursor-pointer font-medium">Source and manifest</summary>
            <RecordText value={{ source: archive.source, sha256: archive.manifestSha256 }} />
          </details>
          <details>
            <summary className="cursor-pointer font-medium">Archived evidence</summary>
            <RecordText value={archive} />
          </details>
        </>
      ) : null}
    </div>
  );
}

export function Timeline({
  detail,
  job,
  roles,
}: {
  detail: Details;
  job: Job | undefined;
  roles: Summary['roles'];
}) {
  const items = detail.record?.checkpoints ?? [];
  return (
    <div className="space-y-6">
      <ol>
        {detail.plan.flow.map((role, i) => {
          const checkpoint = items[i];
          const current = job?.step === i && job.state === 'running';
          return (
            <li key={role} className="grid grid-cols-[1.5rem_1fr] items-start gap-3 border-b py-4">
              {checkpoint ? (
                <CheckCircle
                  className="mt-0.5 size-5 text-[var(--color-success)]"
                  aria-hidden="true"
                />
              ) : current ? (
                <PlayCircle className="mt-0.5 size-5 text-primary" aria-hidden="true" />
              ) : (
                <CircleDashed className="mt-0.5 size-5 text-muted-foreground" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap justify-between gap-1">
                  <h4 className="font-medium capitalize">{label(role)}</h4>
                  <span className="font-[family-name:var(--font-mono)] text-xs">
                    {checkpoint
                      ? `${(checkpoint.elapsed_ns / 1e9).toFixed(3)} s`
                      : current
                        ? 'Running'
                        : 'Pending'}
                  </span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  {roles[role] ?? 'Deterministic local step'}
                </p>
                {checkpoint ? (
                  <details className="mt-2" open={role === 'writer' || role === 'crosscheck'}>
                    <summary className="cursor-pointer">
                      Checkpoint {i + 1} · {roles[role] ? 'Private advisory' : 'Calculation record'}
                    </summary>
                    <RecordText value={checkpoint.evidence} />
                  </details>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
      {detail.record ? (
        <>
          <div className="text-sm">
            <b>Evidence chain</b>
            <RecordText value={detail.record.digest} />
          </div>
          <details>
            <summary className="cursor-pointer font-medium">Execution history</summary>
            {detail.record.events
              .slice()
              .reverse()
              .map((event) => (
                <div
                  className="flex flex-wrap justify-between gap-2 border-b py-2 text-sm"
                  key={`${event.at}-${event.kind}-${event.cause ?? ''}`}
                >
                  <time className="font-[family-name:var(--font-mono)] text-xs">
                    {utc(event.at)}
                  </time>
                  <span>
                    {event.kind} {event.cause ?? ''}
                  </span>
                </div>
              ))}
          </details>
        </>
      ) : null}
    </div>
  );
}

export function Costs({
  plan,
  job,
  usage,
}: {
  plan: Plan | undefined;
  job: Job | undefined;
  usage: Summary['usage'];
}) {
  const entries = job ? usage.entries.filter((x) => x.job === job.id) : [];
  return (
    <div className="space-y-5">
      <h3 className="font-semibold">Whole ledger · USD</h3>
      <dl className="flex flex-wrap gap-x-8 gap-y-2">
        {[
          ['Committed', money(usage.committed)],
          ['Reconciled amount', money(usage.billed)],
          ['Unmatched', usage.unmatched.toString()],
        ].map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-muted-foreground">{k}</dt>
            <dd className="mt-1 font-[family-name:var(--font-mono)] text-lg">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-muted-foreground">
        Committed includes unresolved reservations. Usage comes from provider receipts. A finance
        signature links a separate billing record.
      </p>
      {plan ? (
        <>
          <h3 className="font-semibold">Requested limits</h3>
          <dl className="divide-y">
            {Object.entries(plan.budget).map(([k, v]) => (
              <div key={k} className="flex flex-wrap justify-between gap-2 py-2">
                <dt className="capitalize">{label(k)}</dt>
                <dd className="font-[family-name:var(--font-mono)]">
                  {plan.rate && k !== 'requests' ? money(v) : String(v)}
                </dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-muted-foreground">
            {plan.rate
              ? `Maximum reservation per call ${money(plan.rate.reserved_nano)}`
              : 'Local execution only. No provider budget.'}
          </p>
        </>
      ) : null}
      {entries.map((entry) => (
        <article className="border-t pt-3 text-sm" key={entry.step}>
          <div className="flex flex-wrap justify-between gap-2">
            <b>
              Step {entry.step} · {entry.role}
            </b>
            <Badge variant="outline">
              {entry.status ?? (entry.actual === null ? 'Reserved' : 'Unmatched')}
            </Badge>
          </div>
          <div className="my-1 text-muted-foreground">{entry.model}</div>
          <p className="font-[family-name:var(--font-mono)]">
            {money(entry.committed)} committed ·{' '}
            {entry.amount === null ? 'No settlement' : `${money(entry.amount)} settled`}
          </p>
          <p>
            {entry.input ?? '—'} input · {entry.cached ?? '—'} cached · {entry.output ?? '—'} output
          </p>
        </article>
      ))}
    </div>
  );
}

const providerActions = [
  'review',
  'reject',
  'budget',
  'execute',
  'verify',
  'dispute',
  'settle',
] as const;

export function Approvals({
  plan,
  detail,
  operate,
  send,
}: {
  plan: Plan;
  detail: Details;
  operate: boolean;
  send: (packet: Packet) => Promise<Challenge | undefined>;
}) {
  const [action, setAction] = useState<string>('review');
  const [challenge, setChallenge] = useState<Challenge | undefined>();
  const [signature, setSignature] = useState('');
  const [step, setStep] = useState('');
  const [amount, setAmount] = useState('');
  const [proof, setProof] = useState('');
  const [busy, setBusy] = useState(false);
  const settlement = action === 'settle';

  const reset = () => {
    setChallenge(undefined);
    setSignature('');
  };

  async function issue(op: string) {
    setBusy(true);
    try {
      const payload: Packet = { op, action, subject: plan.id, signature };
      if (settlement) {
        payload.detail = { step: Number(step), amount: Number(amount), proof };
      }
      const result = await send(payload);
      if (op === 'challenge') setChallenge(result);
      else reset();
    } finally {
      setBusy(false);
    }
  }

  function download() {
    if (!challenge) return;
    const objectUrl = URL.createObjectURL(
      new Blob([challenge.message], { type: 'application/json' }),
    );
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = `${action}-${challenge.sha256}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
  }

  return (
    <div className="space-y-4">
      <h3 className="font-semibold">Signed decisions</h3>
      {detail.approvals.length === 0 ? <p>No decisions recorded.</p> : null}
      {detail.approvals.map((entry) => (
        <div
          key={`${entry.action}-${entry.epoch}-${entry.at}-${entry.actor}`}
          className="border-b pb-3"
        >
          <div className="flex flex-wrap justify-between gap-1">
            <b className="capitalize">
              {entry.action} · epoch {entry.epoch}
            </b>
            <time className="text-xs">{utc(entry.at)}</time>
          </div>
          <code className="block font-[family-name:var(--font-mono)] text-xs break-all">
            {entry.actor}
          </code>
        </div>
      ))}
      <p className="text-muted-foreground">
        Review the complete plan and budget below. Sign the downloaded file on the authorized
        signer’s device. Enter only the detached signature.
      </p>
      <details>
        <summary className="cursor-pointer font-medium">
          Exact plan · {plan.id.slice(0, 12)}
        </summary>
        <RecordText value={detail.plan} />
      </details>
      <div className="flex flex-wrap gap-2">
        {providerActions.map((key) => (
          <Button
            variant={action === key ? 'default' : 'outline'}
            key={key}
            disabled={busy}
            size="sm"
            onClick={() => {
              reset();
              setAction(key);
            }}
          >
            {key}
          </Button>
        ))}
      </div>
      {settlement ? (
        <div className="space-y-3">
          <div className="space-y-1 text-sm">
            <label htmlFor="settlement-step" className="block">
              Receipt step (zero-based)
            </label>
            <Input
              id="settlement-step"
              value={step}
              onChange={(event) => {
                reset();
                setStep(event.target.value);
              }}
            />
          </div>
          <div className="space-y-1 text-sm">
            <label htmlFor="settlement-amount" className="block">
              External amount in integer nanodollars
            </label>
            <Input
              id="settlement-amount"
              value={amount}
              onChange={(event) => {
                reset();
                setAmount(event.target.value);
              }}
            />
          </div>
          <div className="space-y-1 text-sm">
            <label htmlFor="settlement-proof" className="block">
              SHA-256 of independently retained proof
            </label>
            <Input
              id="settlement-proof"
              value={proof}
              onChange={(event) => {
                reset();
                setProof(event.target.value);
              }}
            />
          </div>
        </div>
      ) : null}
      <Button
        variant="outline"
        disabled={busy || (settlement && (!step || !amount || !proof))}
        onClick={() => void issue('challenge')}
      >
        Prepare {action} decision
      </Button>
      {challenge ? (
        <>
          <RecordText value={challenge.message} />
          <Button variant="secondary" onClick={download}>
            <FileArrowDown aria-hidden="true" /> Download exact bytes
          </Button>
          <p className="font-[family-name:var(--font-mono)] text-xs break-all">
            {challenge.namespace} · SHA-256 {challenge.sha256}
          </p>
          {operate ? (
            <>
              <div className="space-y-1 text-sm">
                <label htmlFor="ssh-signature" className="block">
                  Detached SSH signature
                </label>
                <Textarea
                  id="ssh-signature"
                  value={signature}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => setSignature(event.target.value)}
                />
              </div>
              <Button
                disabled={busy || !signature.startsWith('-----BEGIN SSH SIGNATURE-----')}
                onClick={() => void issue('sign')}
              >
                Verify and record {action}
              </Button>
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
