// Keep fixture reads in the split route loaders. The eager head callback only formats their result.
export function consoleHead({ loaderData }: { loaderData?: string | undefined }) {
  const title = loaderData
    ? [loaderData, 'Investigation Console'].join(' · ')
    : 'Investigation Console';
  return { meta: [{ title }] };
}
