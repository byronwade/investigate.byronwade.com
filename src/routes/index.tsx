import { ArrowRight } from '@phosphor-icons/react/dist/csr/ArrowRight';
import { ArrowUpRight } from '@phosphor-icons/react/dist/csr/ArrowUpRight';
import { createFileRoute, Link } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import { ConsolePreview } from '#/features/home/console-preview';
import { FeedbackForm } from '#/features/home/feedback-form';
import { getPublicEnv } from '#/lib/shared/env';
import { feedbackSchema } from '#/lib/shared/feedback';

const submitFeedback = createServerFn({ method: 'POST' })
  .validator((data: unknown) => feedbackSchema.parse(data))
  .handler(async ({ data }) => {
    // Extension point: persist feedback / send to queue later.
    return {
      ok: true as const,
      message: `Feedback accepted for ${data.name}`,
    };
  });

export const Route = createFileRoute('/')({
  component: HomePage,
  head: () => {
    const { VITE_APP_NAME } = getPublicEnv();
    return {
      meta: [
        { title: `${VITE_APP_NAME} · Foundation` },
        {
          name: 'description',
          content:
            'Follow a case from the first tip through the evidence and decisions in the investigation console.',
        },
      ],
    };
  },
});

function HomePage() {
  return (
    <div className="container-content">
      <section className="site-hero">
        <h1>See the whole case.</h1>
        <p>Follow a lead, trace the evidence, and see which decisions still need your review.</p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
          <Link tabIndex={0} to="/console" className="commit">
            Open console <ArrowRight aria-hidden="true" size={16} />
          </Link>
          <Link
            tabIndex={0}
            to="/foundation"
            className="inline-flex min-h-11 items-center text-sm font-medium hover:underline"
          >
            Explore foundation
          </Link>
        </div>
      </section>
      <ConsolePreview />
      <div className="site-chapter">
        <section aria-labelledby="foundation-heading">
          <h2 id="foundation-heading">Platform foundation</h2>
          <p className="mt-4 max-w-[42ch] leading-relaxed text-muted-foreground">
            TanStack Start renders each page on the server. Typed routes connect the console, and
            server functions validate submissions.
          </p>
          <dl className="mt-7 space-y-5 text-sm leading-relaxed">
            <div>
              <dt className="font-medium">Design system</dt>
              <dd className="mt-1 text-muted-foreground">
                Shared color, type, spacing and motion across both themes, with keyboard focus and
                mobile layouts.
              </dd>
            </div>
            <div>
              <dt className="font-medium">Quality checks</dt>
              <dd className="mt-1 text-muted-foreground">
                Strict TypeScript, Biome, Vitest, Playwright, axe and Knip run in self-hosted CI.
              </dd>
            </div>
          </dl>
          <a
            tabIndex={0}
            href="https://tanstack.com/start/latest"
            className="mt-5 inline-flex min-h-11 items-center gap-1.5 text-sm font-medium hover:underline"
            rel="noopener noreferrer"
            target="_blank"
          >
            TanStack Start docs <ArrowUpRight aria-hidden="true" size={15} />
          </a>
        </section>
        <FeedbackForm onSubmitFeedback={async (input) => submitFeedback({ data: input })} />
      </div>
    </div>
  );
}
