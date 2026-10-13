import type { Me } from '@mars/contracts';

export function Home({ me }: { me: Me; onChange: () => Promise<void> }) {
  return (
    <section className="card">
      <h1>Signed in</h1>
      <p className="muted">Time zone: {me.timezone}</p>
      <p>{me.journey === null ? 'No exam journey yet.' : `Preparing for ${me.journey.examName}.`}</p>
    </section>
  );
}
