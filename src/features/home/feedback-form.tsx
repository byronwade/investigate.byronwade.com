import { useHydrated } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { ActionButton } from '#/components/ui/action-button';
import { type FeedbackFieldErrors, validateFeedback } from '#/lib/shared/feedback';

type SubmitState =
  | { status: 'idle' }
  | { status: 'submitting' }
  | { status: 'success'; name: string }
  | { status: 'error'; message: string; fieldErrors?: FeedbackFieldErrors };

type FeedbackFormProps = {
  onSubmitFeedback: (input: { name: string; message: string }) => Promise<{
    ok: boolean;
    message: string;
  }>;
};

export function FeedbackForm({ onSubmitFeedback }: FeedbackFormProps) {
  const hydrated = useHydrated();
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [state, setState] = useState<SubmitState>({ status: 'idle' });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.status === 'submitting') return;

    const validated = validateFeedback({ name, message });
    if (!validated.success) {
      setState({
        status: 'error',
        message: 'Please correct the highlighted fields.',
        fieldErrors: validated.fieldErrors,
      });
      return;
    }

    setState({ status: 'submitting' });
    try {
      const result = await onSubmitFeedback(validated.data);
      if (!result.ok) {
        setState({ status: 'error', message: result.message });
        return;
      }
      setState({ status: 'success', name: validated.data.name });
      setName('');
      setMessage('');
    } catch {
      setState({
        status: 'error',
        message: 'Something went wrong. Please try again.',
      });
    }
  }

  const fieldErrors = state.status === 'error' ? state.fieldErrors : undefined;

  return (
    <form
      className="flex min-w-0 flex-col gap-5"
      onSubmit={handleSubmit}
      noValidate
      aria-busy={state.status === 'submitting'}
    >
      <div>
        <h2 className="site-subtitle">Share feedback</h2>
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          The server checks this demo form without saving your message or forwarding it to a team.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="feedback-name" className="text-sm font-medium">
          Name
        </label>
        <input
          id="feedback-name"
          name="name"
          disabled={!hydrated}
          readOnly={state.status === 'submitting'}
          autoComplete="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-invalid={Boolean(fieldErrors?.name)}
          aria-describedby={fieldErrors?.name ? 'feedback-name-error' : undefined}
          className="h-11 site-field px-3"
        />
        {fieldErrors?.name ? (
          <p id="feedback-name-error" role="alert" className="text-sm text-[var(--color-danger)]">
            {fieldErrors.name}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="feedback-message" className="text-sm font-medium">
          Message
        </label>
        <textarea
          id="feedback-message"
          name="message"
          disabled={!hydrated}
          readOnly={state.status === 'submitting'}
          rows={4}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          aria-invalid={Boolean(fieldErrors?.message)}
          aria-describedby={fieldErrors?.message ? 'feedback-message-error' : undefined}
          className="site-field px-3 py-2"
        />
        {fieldErrors?.message ? (
          <p
            id="feedback-message-error"
            role="alert"
            className="text-sm text-[var(--color-danger)]"
          >
            {fieldErrors.message}
          </p>
        ) : null}
      </div>

      {state.status === 'error' && !fieldErrors ? (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          {state.message}
        </p>
      ) : null}

      {state.status === 'success' ? (
        <output className="block rounded-[var(--radius-md)] bg-[var(--color-success-bg)] px-3 py-2 text-sm text-[var(--color-success)]">
          Thanks, {state.name}. Feedback accepted locally.
        </output>
      ) : null}

      <div>
        <ActionButton
          type="submit"
          className="commit min-w-40 disabled:cursor-wait disabled:opacity-70 max-sm:w-full"
          aria-busy={state.status === 'submitting'}
          disabled={state.status === 'submitting'}
        >
          {state.status === 'submitting' ? 'Sending…' : 'Submit feedback'}
        </ActionButton>
      </div>
    </form>
  );
}
