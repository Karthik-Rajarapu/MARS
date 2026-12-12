import { Link } from 'react-router-dom';
import type { Dashboard, JourneyProgress } from '@mars/contracts';
import { statCards } from '../dashboard-stats.ts';

/**
 * The dashboard's stat row, directly under the readiness section (audit Q-55). Values come from the dashboard and
 * progress responses already loaded (dashboard-stats.ts). A card that opens Progress is a link with a ↗ link mark.
 */
export function StatCards({ readiness, progress }: { readiness: Dashboard['readiness']; progress: JourneyProgress | null }) {
  return (
    <section className="dash-section" aria-labelledby="dash-stats-title">
      <p className="sec-tag" aria-hidden="true">
        03 · AT A GLANCE
      </p>
      <h2 id="dash-stats-title" className="visually-hidden">
        At a glance
      </h2>
      <ul className="stat-row">
        {statCards(readiness, progress).map((card) => {
          const body = (
            <>
              {card.opensProgress && (
                <span className="stat-arrow" aria-hidden="true">
                  ↗
                </span>
              )}
              <span className={card.none ? 'stat-value stat-none' : 'stat-value'}>{card.value}</span>
              <span className="stat-label">{card.label}</span>
            </>
          );
          return (
            <li key={card.key}>
              {card.opensProgress ? (
                <Link to="/progress" className="stat-card" aria-label={card.ariaLabel}>
                  {body}
                </Link>
              ) : (
                <div className="stat-card" role="group" aria-label={card.ariaLabel}>
                  {body}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
