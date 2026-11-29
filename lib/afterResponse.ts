// Runs work once the response has gone out, so the person who triggered it isn't kept waiting.
// The task must handle its own errors. (Loaded on demand: `next/server` can't be imported in
// the component tests that pull in server actions.)
export async function afterResponse(task: () => Promise<void>): Promise<void> {
  const { after } = await import('next/server')
  after(task)
}
