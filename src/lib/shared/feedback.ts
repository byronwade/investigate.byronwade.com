export type FeedbackInput = {
  name: string;
  message: string;
};

export type FeedbackFieldErrors = Partial<Record<keyof FeedbackInput, string>>;

type FeedbackIssue = {
  path: Array<keyof FeedbackInput>;
  message: string;
};

type FeedbackSafeParseResult =
  | { success: true; data: FeedbackInput }
  | { success: false; error: { issues: FeedbackIssue[] } };

function parseFeedbackInput(input: unknown): FeedbackSafeParseResult {
  const issues: FeedbackIssue[] = [];
  const rec =
    input !== null && typeof input === 'object' && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : null;

  const rawName = rec?.name;
  let name = '';
  if (typeof rawName !== 'string') {
    issues.push({ path: ['name'], message: 'Name must be at least 2 characters' });
  } else {
    name = rawName.trim();
    if (name.length < 2) {
      issues.push({ path: ['name'], message: 'Name must be at least 2 characters' });
    } else if (name.length > 80) {
      issues.push({ path: ['name'], message: 'Name must be 80 characters or fewer' });
    }
  }

  const rawMessage = rec?.message;
  let message = '';
  if (typeof rawMessage !== 'string') {
    issues.push({ path: ['message'], message: 'Message must be at least 10 characters' });
  } else {
    message = rawMessage.trim();
    if (message.length < 10) {
      issues.push({ path: ['message'], message: 'Message must be at least 10 characters' });
    } else if (message.length > 500) {
      issues.push({ path: ['message'], message: 'Message must be 500 characters or fewer' });
    }
  }

  if (issues.length > 0) {
    return { success: false, error: { issues } };
  }

  return { success: true, data: { name, message } };
}

export const feedbackSchema = {
  safeParse: parseFeedbackInput,
  parse(input: unknown): FeedbackInput {
    const parsed = parseFeedbackInput(input);
    if (!parsed.success) {
      const detail = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
        .join('; ');
      throw new Error(detail);
    }
    return parsed.data;
  },
};

export function validateFeedback(
  input: unknown,
): { success: true; data: FeedbackInput } | { success: false; fieldErrors: FeedbackFieldErrors } {
  const parsed = feedbackSchema.safeParse(input);
  if (parsed.success) {
    return { success: true, data: parsed.data };
  }

  const fieldErrors: FeedbackFieldErrors = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path[0];
    if (key && !fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }

  return { success: false, fieldErrors };
}
