import { Link } from '@tanstack/react-router';
import { Badge } from '#/components/ui/badge';
import type { ReportView } from '#/lib/server/research-view';
import { ManifestLink, ReadLink, ResearchCallout, ReviewBadges, Section } from './research-common';
import { Context, Pairs } from './research-observations';

function Revisions({ report }: { report: ReportView }) {
  return (
    <Section title="Publication history" id="editions">
      <ul className="space-y-3 text-sm">
        {report.history.map((item) => (
          <li key={item.version}>
            <Link to={item.href} className="font-medium underline underline-offset-4">
              {item.label}
            </Link>
            <span className="ml-2 text-muted-foreground">{item.dateLabel}</span>
          </li>
        ))}
        {report.removed.map((item) => (
          <li key={item.version} className="text-muted-foreground">
            Version {item.version} · withdrawn · {item.dateLabel}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function ReportPage({ report }: { report: ReportView }) {
  const isComplete = report.status === 'completed';

  return (
    <article data-report-sha256={report.sha256} className="pt-9 sm:pt-12">
      <Link
        to="/research"
        hash="investigations"
        className="inline-flex items-center gap-2 text-sm hover:underline"
      >
        <span aria-hidden="true">←</span> All investigations
      </Link>
      <div className="mb-10 mt-7 max-w-4xl space-y-5">
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span className="font-mono">{report.id}</span>
          <Badge className="capitalize" variant="outline">
            {report.status}
          </Badge>
          {isComplete ? (
            <span>
              Version {report.version} · {report.issuedLabel}
            </span>
          ) : null}
        </div>
        <h1 className="font-display text-balance text-4xl font-semibold tracking-tight sm:text-5xl">
          {report.title}
        </h1>
        {isComplete ? <ReviewBadges badges={report.badges} /> : null}
        {report.isSuperseded ? (
          <ResearchCallout title="Superseded edition" tone="warning">
            <Link to={report.latestHref} className="underline">
              Read the current report
            </Link>
          </ResearchCallout>
        ) : null}
        {!report.isSuperseded && report.notice === 'correction' ? (
          <ResearchCallout title="Corrected report">
            Earlier editions appear in the publication history.
          </ResearchCallout>
        ) : null}
      </div>
      {report.status === 'proposed' ? (
        <div className="max-w-3xl space-y-6">
          <p className="text-xl leading-9">{report.question}</p>
          <ResearchCallout title="Awaiting independent review">
            This question is registered in <code>research/index.jsonl</code> with no experimental
            results, approval, or provider authorization. No manifest download is available.
          </ResearchCallout>
          <Revisions report={report} />
        </div>
      ) : report.status === 'withdrawn' ? (
        <>
          <p className="mb-6">The report and its downloadable evidence have been withdrawn.</p>
          <Revisions report={report} />
        </>
      ) : (
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_17rem] lg:gap-20">
          <div className="min-w-0 leading-7">
            {isComplete ? (
              <>
                <Section title="Question and hypotheses" id="question">
                  <p className="font-medium">{report.question}</p>
                  <p className="text-muted-foreground">{report.conditionIntro}</p>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-3">
                    <dt className="font-mono">H₁</dt>
                    <dd>{report.hypothesis}</dd>
                    <dt className="font-mono">H₀</dt>
                    <dd>{report.alternative}</dd>
                  </dl>
                </Section>
                <Section title="Protocol and inputs" id="method">
                  <p className="text-muted-foreground">{report.methodIntro}</p>
                  <Context rows={report.contextRows} />
                  <figure className="space-y-3 rounded-lg bg-muted/60 p-5">
                    <figcaption className="font-medium">
                      Paired difference for each input
                    </figcaption>
                    <div className="font-mono text-sm leading-7">
                      Δ = (structured verified links − flat verified links) / total links
                    </div>
                    {report.firstSeedNote ? (
                      <p className="text-sm leading-6 text-muted-foreground">
                        {report.firstSeedNote}
                      </p>
                    ) : null}
                  </figure>
                  <p className="text-muted-foreground">{report.methodRule}</p>
                </Section>
                <Section title="Results and sensitivity" id="results">
                  <p className="text-lg font-medium leading-8">{report.outcomeText}</p>
                  <p className="text-muted-foreground">{report.meanSummary}</p>
                  <Pairs rows={report.panelRows} />
                  <p className="text-muted-foreground">{report.sensitivitySummary}</p>
                </Section>
                <Section title="Verification and limits" id="limits">
                  <p className="text-muted-foreground">{report.reviewNote}</p>
                  <p className="text-muted-foreground">{report.limits}</p>
                  {report.hasDispute ? (
                    <ResearchCallout title="Contradictory evidence" tone="warning">
                      The conclusion is under review. See the recorded challenges below.
                    </ResearchCallout>
                  ) : null}
                  <h3 className="text-lg font-semibold">Conclusion</h3>
                  <p className="text-muted-foreground">{report.conclusionText}</p>
                </Section>
                <Section title="Evidence and reproduction" id="reproduce">
                  <p className="text-muted-foreground">
                    <a className="font-medium underline underline-offset-4" href={report.sourceUrl}>
                      Primary source specification
                    </a>{' '}
                    documents the audit-log provenance model.
                  </p>
                  {report.manifestHref ? <ManifestLink href={report.manifestHref} /> : null}
                  <p className="break-all font-mono text-xs text-muted-foreground">
                    {report.sha256}
                  </p>
                  <pre className="overflow-x-auto rounded-lg bg-muted p-4 font-mono text-sm leading-7">
                    <code>node research/verify-evidence.mjs</code>
                  </pre>
                  <details className="rounded-lg border border-border px-4">
                    <summary className="cursor-pointer py-4 font-medium">
                      Source and evidence checksums
                    </summary>
                    <dl className="divide-y divide-border">
                      {report.checksumRows.map(([key, value]) => (
                        <div key={key} className="grid gap-1 py-3 text-sm">
                          <dt>{key}</dt>
                          <dd className="break-all font-mono text-xs text-muted-foreground">
                            {value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                </Section>
              </>
            ) : (
              <Section id="question" title="Active question">
                <p>{report.question}</p>
                <p className="text-muted-foreground">{report.hypothesis}</p>
              </Section>
            )}
            <Section id="translation" title="Research and engineering">
              {report.milestones.map((event) => (
                <div key={event.key}>
                  <p>{event.label}</p>
                  {event.hashes.map((hash) => (
                    <p className="break-all font-mono text-xs text-muted-foreground" key={hash}>
                      {hash}
                    </p>
                  ))}
                </div>
              ))}
              {report.noEngineeringNote ? (
                <p className="text-muted-foreground">{report.noEngineeringNote}</p>
              ) : null}
            </Section>
            <Revisions report={report} />
          </div>
          <aside className="min-w-0">
            <div className="sticky top-24 space-y-8">
              {isComplete ? (
                <nav aria-label="On this page" className="grid gap-3 text-sm">
                  <h2 className="font-semibold">{report.conditionLabel}</h2>
                  {[
                    ['question', 'Question'],
                    ['method', 'Protocol'],
                    ['results', 'Results'],
                    ['limits', 'Verification and limits'],
                    ['reproduce', 'Reproduce'],
                    ['editions', 'Editions'],
                  ].map(([anchor, label]) => (
                    <a
                      key={anchor}
                      className="text-muted-foreground hover:text-foreground"
                      href={`#${anchor}`}
                    >
                      {label}
                    </a>
                  ))}
                </nav>
              ) : null}
              {report.related.length > 0 ? (
                <div className="grid gap-3 text-sm">
                  <h2 className="font-semibold">Related investigations</h2>
                  {report.related.map((item) => (
                    <ReadLink key={item.id} href={item.href}>
                      {item.title}
                    </ReadLink>
                  ))}
                </div>
              ) : null}
            </div>
          </aside>
        </div>
      )}
    </article>
  );
}
